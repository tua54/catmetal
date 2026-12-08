// F2.5: recepción, órdenes de compra con PDF y asignaciones (R10, supuestos 5 y 6).
import {
  type AsignacionOrdenCompra,
  type DetalleOrdenCompra,
  type DetalleOrdenProduccion,
  type ListaOrdenesCompra,
  type OrdenCompra,
  type OrdenProduccion,
  type Producto,
  type TipoNovedadEtapa,
  uuidv7,
} from '@catmetal/shared';
import { env, exports } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { sha256Hex } from '../src/dominio/evidencias';
import { BASE, cabecerasCliente, ORIGEN } from './auth-helpers';
import { PDF_PRUEBA, subirPdfPrueba } from './v2-pdf';
import { jpeg } from './fase2-consumos-helpers';
import {
  api,
  auditoriaDesde,
  esperarError,
  sesion,
  type SesionDeRol,
  ultimoSeq,
} from './fase2-helpers';

let admin: SesionDeRol;
let coordinador: SesionDeRol;
let supervisor: SesionDeRol;
let sistema: TipoNovedadEtapa;

beforeAll(async () => {
  [admin, coordinador, supervisor] = await Promise.all([
    sesion('admin'),
    sesion('coordinador_logistica'),
    sesion('supervisor'),
  ]);
  const lista = await (
    await api('/incident-types', { token: coordinador.token })
  ).json<{ tipos: TipoNovedadEtapa[] }>();
  sistema = lista.tipos.find((t) => t.sistema)!;
});

async function nuevoProducto(): Promise<Producto> {
  return (
    await api('/products', {
      token: coordinador.token,
      body: {
        codigo: `RC-${uuidv7().slice(-12)}`,
        cliente: 'CLI2',
        descripcion: 'Buje',
        material: 'Bronce',
        peso_kg: 1,
      },
    })
  ).json<Producto>();
}

/** Orden con la fundición terminada: `cantidad` buenas listas para recibir. */
async function ordenFundida(cantidad: number, producto?: Producto): Promise<OrdenProduccion> {
  const p = producto ?? (await nuevoProducto());
  const o = await (
    await api('/mfg-orders', {
      token: coordinador.token,
      body: {
        codigo: `RO-${uuidv7().slice(-12)}`,
        product_id: p.id,
        cantidad,
        fecha_entrega: '2027-05-31',
        ruta: 'fundicion',
      },
    })
  ).json<OrdenProduccion>();
  for (const cuerpo of [
    { etapa: 'fundicion', tipo: 'inicio' },
    { etapa: 'fundicion', tipo: 'avance', buenas: cantidad, fin: true },
  ]) {
    const r = await api(`/mfg-orders/${o.id}/reports`, {
      token: supervisor.token,
      body: { id: uuidv7(), client_created_at: new Date().toISOString(), ...cuerpo },
    });
    expect(r.status).toBe(201);
  }
  return o;
}

function recibir(orderId: string, cuerpo: Record<string, unknown>, token = coordinador.token) {
  return api(`/mfg-orders/${orderId}/receptions`, {
    token,
    body: { id: uuidv7(), client_created_at: new Date().toISOString(), ...cuerpo },
  });
}

async function detalle(id: string) {
  return (await api(`/mfg-orders/${id}`, { token: admin.token })).json<DetalleOrdenProduccion>();
}

describe('recepción', () => {
  it('entregas parciales: suma recibidas, audita e idempotente por id', async () => {
    const o = await ordenFundida(100);
    const seq = await ultimoSeq();
    const id = uuidv7();
    const cuerpo = { id, recibidas: 60, client_created_at: new Date().toISOString() };
    const r = await api(`/mfg-orders/${o.id}/receptions`, {
      token: coordinador.token,
      body: cuerpo,
    });
    expect(r.status).toBe(201);
    expect((await recibir(o.id, { recibidas: 30 })).status).toBe(201);
    const repetida = await api(`/mfg-orders/${o.id}/receptions`, {
      token: coordinador.token,
      body: cuerpo,
    });
    expect(repetida.status).toBe(200);
    expect(await repetida.json()).toMatchObject({ ya_registrado: true });
    const d = await detalle(o.id);
    expect(d.saldos.at(-1)).toMatchObject({
      etapa: 'recepcion',
      entradas: 100,
      buenas: 90,
      en_proceso: 10,
    });
    expect((await auditoriaDesde(seq)).map((f) => f.accion)).toEqual([
      'recepcion.registrar',
      'recepcion.registrar',
    ]);
    expect(d.orden.estado).toBe('abierta');
  });

  it('solo el coordinador recibe; no se puede recibir más de lo entregado', async () => {
    const o = await ordenFundida(50);
    for (const s of [supervisor, admin]) {
      await esperarError(await recibir(o.id, { recibidas: 1 }, s.token), 403, 'PERMISO_DENEGADO');
    }
    const seq = await ultimoSeq();
    await esperarError(await recibir(o.id, { recibidas: 51 }), 409, 'CONSERVACION_ETAPA');
    expect(await auditoriaDesde(seq)).toHaveLength(0);
    await esperarError(await recibir(uuidv7(), { recibidas: 1 }), 404, 'NO_ENCONTRADO');
  });

  it('la diferencia se declara como novedad del tipo de sistema; la aprueba el admin y repone', async () => {
    const o = await ordenFundida(100);
    const r = await recibir(o.id, {
      recibidas: 90,
      fin: true,
      novedad: {
        id: uuidv7(),
        tipo_id: sistema.id,
        cantidad: 10,
        descripcion: 'Llegaron 90 de 100',
        fotos: [],
      },
    });
    expect(r.status).toBe(201);
    const d = await detalle(o.id);
    expect(d.saldos.at(-1)).toMatchObject({ buenas: 90, detenidas: 10, en_proceso: 0 });
    expect(d.novedades[0]).toMatchObject({ etapa: 'recepcion', estado: 'pendiente', cantidad: 10 });
    const aprobada = await api(`/stage-incidents/${d.novedades[0]!.id}/approve`, {
      token: admin.token,
      body: { version: d.novedades[0]!.version },
    });
    expect(aprobada.status).toBe(200);
    const despues = await detalle(o.id);
    // La suborden de una diferencia en recepción sigue la ruta completa de la raíz.
    expect(despues.subordenes[0]).toMatchObject({ cantidad: 10, ruta: 'fundicion' });
    expect(despues.orden.estado).toBe('abierta');
  });

  it('el tipo de sistema no se usa en una etapa productiva', async () => {
    const o = await ordenFundida(10);
    const r = await api(`/mfg-orders/${o.id}/incidents`, {
      token: supervisor.token,
      body: {
        id: uuidv7(),
        tipo_id: sistema.id,
        etapa: 'fundicion',
        cantidad: 0,
        descripcion: 'No corresponde',
        fotos: [],
        client_created_at: new Date().toISOString(),
      },
    });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.status).toBeLessThan(500);
  });

  it('una recepción completa cierra la orden y la repetición sigue siendo idempotente', async () => {
    const o = await ordenFundida(10);
    const seq = await ultimoSeq();
    const id = uuidv7();
    const cuerpo = { id, recibidas: 10, fin: true, client_created_at: new Date().toISOString() };
    const r = await api(`/mfg-orders/${o.id}/receptions`, {
      token: coordinador.token,
      body: cuerpo,
    });
    expect(r.status).toBe(201);
    expect((await detalle(o.id)).orden.estado).toBe('cerrada');
    expect((await auditoriaDesde(seq)).map((f) => f.accion)).toEqual([
      'recepcion.registrar',
      'orden_produccion.cerrar',
    ]);
    const otra = await api(`/mfg-orders/${o.id}/receptions`, {
      token: coordinador.token,
      body: cuerpo,
    });
    expect(otra.status).toBe(200);
    await esperarError(await recibir(o.id, { recibidas: 1 }), 409, 'ORDEN_CERRADA');
  });
});

function pdfBytes(extra = '', relleno = 0): Uint8Array {
  return new TextEncoder().encode(
    `%PDF-1.4\n% orden de compra de prueba ${extra}${'x'.repeat(relleno)}\n%%EOF\n`,
  );
}

function cuerpoOrdenCompra(producto: Producto, extra: Record<string, unknown> = {}) {
  return {
    numero: `OC-${uuidv7().slice(-10)}`,
    cliente: 'CLI2',
    fecha: '2027-05-01',
    fecha_envio: '2027-06-01',
    observaciones: 'Entrega en dos tandas',
    // v2.1 (A6): el PDF es obligatorio al crear la orden de compra.
    pdf: { tamano_bytes: 1000, sha256: 'a'.repeat(64) },
    lineas: [
      {
        product_id: producto.id,
        descripcion: 'Buje de bronce',
        cantidad: 50,
        unidad: 'und',
        precio_unitario: 1200,
      },
    ],
    ...extra,
  };
}

async function subirPdf(
  token: string,
  id: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<Response> {
  const headers = cabecerasCliente({ Origin: ORIGEN });
  headers.set('Content-Type', contentType);
  headers.set('Authorization', `Bearer ${token}`);
  return exports.default.fetch(
    new Request(`${BASE}/api/v1/purchase-orders/${id}/pdf`, {
      method: 'PUT',
      headers,
      body: bytes,
    }),
  );
}

describe('órdenes de compra', () => {
  it('crear con líneas y audit; ver: coordinador y admin; el supervisor no', async () => {
    const p = await nuevoProducto();
    const seq = await ultimoSeq();
    const r = await api('/purchase-orders', {
      token: coordinador.token,
      body: cuerpoOrdenCompra(p),
    });
    expect(r.status).toBe(201);
    const creada = await r.json<DetalleOrdenCompra>();
    expect(creada.lineas).toHaveLength(1);
    expect((await auditoriaDesde(seq)).map((f) => f.accion)).toEqual([
      'orden_compra.crear',
      'orden_compra.linea_crear',
      // v3 (V1): la línea de la orden de compra genera su línea del requerimiento.
      'requerimiento.crear_desde_oc',
    ]);
    const vista = await (
      await api(`/purchase-orders/${creada.orden_compra.id}`, { token: admin.token })
    ).json<DetalleOrdenCompra>();
    expect(vista.lineas[0]).toMatchObject({ cantidad: 50, asignado: 0, product_id: p.id });
    expect(JSON.stringify(vista)).not.toContain('storage_key');
    await esperarError(
      await api(`/purchase-orders/${creada.orden_compra.id}`, { token: supervisor.token }),
      403,
      'PERMISO_DENEGADO',
    );
    await esperarError(
      await api('/purchase-orders', { token: admin.token, body: cuerpoOrdenCompra(p) }),
      403,
      'PERMISO_DENEGADO',
    );
    const lista = await (
      await api(`/purchase-orders?q=${creada.orden_compra.numero.toLowerCase()}`, {
        token: admin.token,
      })
    ).json<ListaOrdenesCompra>();
    expect(lista.ordenes_compra.map((o) => o.id)).toEqual([creada.orden_compra.id]);
  });

  it('número repetido del mismo cliente → 409; producto inexistente → 404 sin escribir', async () => {
    const p = await nuevoProducto();
    const datos = cuerpoOrdenCompra(p);
    expect((await api('/purchase-orders', { token: coordinador.token, body: datos })).status).toBe(
      201,
    );
    await esperarError(
      await api('/purchase-orders', { token: coordinador.token, body: datos }),
      409,
      'CONFLICTO',
    );
    const seq = await ultimoSeq();
    await esperarError(
      await api('/purchase-orders', {
        token: coordinador.token,
        body: cuerpoOrdenCompra(p, {
          lineas: [{ product_id: uuidv7(), descripcion: 'x', cantidad: 1 }],
        }),
      }),
      404,
      'NO_ENCONTRADO',
    );
    expect(await auditoriaDesde(seq)).toHaveLength(0);
  });

  it('el PDF se declara al crear y se sube verificado; idempotente y solo descargable ya subido', async () => {
    const p = await nuevoProducto();
    const bytes = pdfBytes('a');
    const r = await api('/purchase-orders', {
      token: coordinador.token,
      body: cuerpoOrdenCompra(p, {
        pdf: { tamano_bytes: bytes.byteLength, sha256: await sha256Hex(bytes) },
      }),
    });
    const { orden_compra: oc } = await r.json<DetalleOrdenCompra>();
    expect(oc).toMatchObject({ pdf_subido: false, pdf_tamano_bytes: bytes.byteLength });
    expect((await api(`/purchase-orders/${oc.id}/pdf`, { token: admin.token })).status).toBe(404);
    // Tipo inválido, tamaño o contenido distinto: no se acepta.
    expect(
      (await subirPdf(coordinador.token, oc.id, jpeg(bytes.byteLength), 'application/pdf')).status,
    ).toBe(415);
    expect((await subirPdf(coordinador.token, oc.id, bytes, 'image/jpeg')).status).toBe(415);
    expect(
      (await subirPdf(coordinador.token, oc.id, pdfBytes('bb'), 'application/pdf')).status,
    ).toBe(400);
    const seq = await ultimoSeq();
    const ok = await subirPdf(coordinador.token, oc.id, bytes, 'application/pdf');
    expect(ok.status).toBe(200);
    expect(await ok.json<OrdenCompra>()).toMatchObject({ pdf_subido: true });
    expect((await auditoriaDesde(seq)).map((f) => f.accion)).toEqual(['orden_compra.pdf_subido']);
    expect((await subirPdf(coordinador.token, oc.id, bytes, 'application/pdf')).status).toBe(200);
    expect((await auditoriaDesde(seq)).length).toBe(1);
    await esperarError(
      await subirPdf(coordinador.token, oc.id, pdfBytes('Z'), 'application/pdf'),
      409,
      'EVIDENCIA_YA_SUBIDA',
    );
    const descarga = await api(`/purchase-orders/${oc.id}/pdf`, { token: admin.token });
    expect(descarga.status).toBe(200);
    expect(descarga.headers.get('Content-Type')).toBe('application/pdf');
    expect(descarga.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(new Uint8Array(await descarga.arrayBuffer())).toEqual(bytes);
    await esperarError(
      await api(`/purchase-orders/${oc.id}/pdf`, { token: supervisor.token }),
      403,
      'PERMISO_DENEGADO',
    );
    await esperarError(
      await subirPdf(admin.token, oc.id, bytes, 'application/pdf'),
      403,
      'PERMISO_DENEGADO',
    );
  });

  it('un PDF de varios cientos de KB pasa el límite general de 64 KB de la API', async () => {
    const p = await nuevoProducto();
    const bytes = pdfBytes('grande', 300_000);
    const { orden_compra: oc } = await (
      await api('/purchase-orders', {
        token: coordinador.token,
        body: cuerpoOrdenCompra(p, {
          pdf: { tamano_bytes: bytes.byteLength, sha256: await sha256Hex(bytes) },
        }),
      })
    ).json<DetalleOrdenCompra>();
    expect((await subirPdf(coordinador.token, oc.id, bytes, 'application/pdf')).status).toBe(200);
  });

  it('subir un PDF a una orden que no declaró ninguno (anterior a la v2.1) → 404', async () => {
    // Desde la v2.1 la API ya no crea órdenes sin PDF: se simula una anterior con un INSERT directo.
    const id = uuidv7();
    const ahora = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO purchase_orders (id, numero, cliente, fecha, creada_por, created_at, updated_at)
       VALUES (?, ?, 'CLI2', '2027-05-01', ?, ?, ?)`,
    )
      .bind(id, `OC-LEGADA-${id.slice(-8)}`, coordinador.usuario.id, ahora, ahora)
      .run();
    expect((await subirPdf(coordinador.token, id, pdfBytes(), 'application/pdf')).status).toBe(404);
  });
});

describe('asignaciones', () => {
  async function lineaDe(producto: Producto, cantidad: number): Promise<string> {
    const r = await api('/purchase-orders', {
      token: coordinador.token,
      body: cuerpoOrdenCompra(producto, {
        pdf: PDF_PRUEBA.meta,
        lineas: [{ product_id: producto.id, descripcion: 'Buje', cantidad }],
      }),
    });
    const detalle = await r.json<DetalleOrdenCompra>();
    // v2.2 (B5): el PDF debe estar subido para asignar.
    await subirPdfPrueba(coordinador.token, detalle.orden_compra.id);
    return detalle.lineas[0]!.id;
  }

  function asignar(lineId: string, orderId: string, cantidad: number, token = coordinador.token) {
    return api('/allocations', { token, body: { line_id: lineId, order_id: orderId, cantidad } });
  }

  it('asigna piezas recibidas a una línea, con auditoría y avance por línea', async () => {
    const p = await nuevoProducto();
    const o = await ordenFundida(100, p);
    await recibir(o.id, { recibidas: 60 });
    const linea = await lineaDe(p, 50);
    const seq = await ultimoSeq();
    const r = await asignar(linea, o.id, 30);
    expect(r.status).toBe(201);
    expect(await r.json<AsignacionOrdenCompra>()).toMatchObject({
      cantidad: 30,
      asignada_por: coordinador.usuario.id,
    });
    const filas = await auditoriaDesde(seq);
    expect(filas.map((f) => [f.accion, f.order_id])).toEqual([['asignacion.crear', o.id]]);
  });

  it('no asigna más de lo recibido ni más de lo que pide la línea, y deja todo igual', async () => {
    const p = await nuevoProducto();
    const o = await ordenFundida(100, p);
    await recibir(o.id, { recibidas: 60 });
    const grande = await lineaDe(p, 500);
    const chica = await lineaDe(p, 20);
    const seq = await ultimoSeq();
    await esperarError(await asignar(chica, o.id, 21), 409, 'ASIGNACION_EXCEDE_LINEA');
    expect(await auditoriaDesde(seq)).toHaveLength(0);
    expect((await asignar(grande, o.id, 50)).status).toBe(201);
    const seq2 = await ultimoSeq();
    await esperarError(await asignar(grande, o.id, 11), 409, 'ASIGNACION_EXCEDE_RECIBIDO');
    expect(await auditoriaDesde(seq2)).toHaveLength(0);
    expect((await asignar(grande, o.id, 10)).status).toBe(201);
  });

  it('el producto de la línea debe ser el de la orden; solo el coordinador asigna', async () => {
    const p = await nuevoProducto();
    const o = await ordenFundida(10, p);
    await recibir(o.id, { recibidas: 10 });
    const otraLinea = await lineaDe(await nuevoProducto(), 10);
    await esperarError(await asignar(otraLinea, o.id, 5), 422, 'PRODUCTO_NO_COINCIDE');
    const linea = await lineaDe(p, 10);
    for (const s of [supervisor, admin]) {
      await esperarError(await asignar(linea, o.id, 1, s.token), 403, 'PERMISO_DENEGADO');
    }
    await esperarError(await asignar(uuidv7(), o.id, 1), 404, 'NO_ENCONTRADO');
    await esperarError(await asignar(linea, uuidv7(), 1), 404, 'NO_ENCONTRADO');
  });

  it('el detalle de la orden de compra muestra lo asignado y sus asignaciones', async () => {
    const p = await nuevoProducto();
    const o = await ordenFundida(40, p);
    await recibir(o.id, { recibidas: 40 });
    const r = await api('/purchase-orders', {
      token: coordinador.token,
      body: cuerpoOrdenCompra(p, {
        pdf: PDF_PRUEBA.meta,
        lineas: [{ product_id: p.id, descripcion: 'Buje', cantidad: 100 }],
      }),
    });
    const { orden_compra: oc, lineas } = await r.json<DetalleOrdenCompra>();
    await subirPdfPrueba(coordinador.token, oc.id);
    await asignar(lineas[0]!.id, o.id, 25);
    await asignar(lineas[0]!.id, o.id, 15);
    const d = await (
      await api(`/purchase-orders/${oc.id}`, { token: admin.token })
    ).json<DetalleOrdenCompra>();
    expect(d.lineas[0]!.asignado).toBe(40);
    expect(d.asignaciones.map((a) => a.cantidad).sort()).toEqual([15, 25]);
  });
});
