// v2.1 · A5 (cierre automático de la orden de compra) y A6 (PDF obligatorio).
import {
  type DetalleOrdenCompra,
  type ListaOrdenesCompra,
  type Producto,
  uuidv7,
} from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { api, auditoriaDesde, esperarError, ultimoSeq } from './fase2-helpers';
import {
  type Actores,
  asignar,
  crearActores,
  nuevaOrden,
  nuevoProducto,
  producir,
  recibir,
} from './v2-helpers';
import { PDF_PRUEBA, subirPdfPrueba } from './v2-pdf';

let a: Actores;
let p: Producto;
// v2.2 (B5): el PDF de las órdenes de compra de estas pruebas es real y se sube al crearlas.
const PDF = PDF_PRUEBA.meta;

beforeAll(async () => {
  a = await crearActores();
  p = await nuevoProducto(a);
});

/** Orden de producción del producto con `piezas` recibidas por el coordinador. */
async function ordenRecibida(piezas: number) {
  const o = await nuevaOrden(a, piezas, 'fundicion', p);
  await producir(a, o.id, 'fundicion', piezas);
  await recibir(a, o.id, piezas, { fin: true });
  return o;
}

async function crearOc(lineas: number[], extra: Record<string, unknown> = {}) {
  const r = await api('/purchase-orders', {
    token: a.coordinador.token,
    body: {
      numero: `OC-${uuidv7().slice(-10)}`,
      cliente: 'CLI-A5',
      fecha: '2027-08-01',
      lineas: lineas.map((cantidad) => ({
        product_id: p.id,
        descripcion: 'Buje',
        cantidad,
      })),
      pdf: PDF,
      ...extra,
    },
  });
  expect(r.status).toBe(201);
  const creada = await r.json<DetalleOrdenCompra>();
  await subirPdfPrueba(a.coordinador.token, creada.orden_compra.id);
  return detalleOc(creada.orden_compra.id);
}

async function detalleOc(id: string) {
  return (await api(`/purchase-orders/${id}`, { token: a.admin.token })).json<DetalleOrdenCompra>();
}

describe('A5 · cierre automático de la orden de compra', () => {
  it('Abierta → Parcial → Cerrada, y el cierre lleva su auditoría en el mismo batch', async () => {
    const o = await ordenRecibida(200);
    const oc = await crearOc([100, 60]);
    expect(oc.orden_compra).toMatchObject({
      estado: 'abierta',
      cerrada_at: null,
      falta_pdf: false,
    });
    const [l1, l2] = oc.lineas.map((l) => l.id) as [string, string];

    const seq1 = await ultimoSeq();
    expect((await asignar(a, l1, o.id, 100)).status).toBe(201);
    expect((await detalleOc(oc.orden_compra.id)).orden_compra.estado).toBe('parcial');
    expect((await auditoriaDesde(seq1)).map((f) => f.accion)).toEqual(['asignacion.crear']);

    const seq2 = await ultimoSeq();
    expect((await asignar(a, l2, o.id, 60)).status).toBe(201);
    const cerrada = await detalleOc(oc.orden_compra.id);
    expect(cerrada.orden_compra.estado).toBe('cerrada');
    expect(cerrada.orden_compra.cerrada_at).not.toBeNull();
    expect((await auditoriaDesde(seq2)).map((f) => f.accion)).toEqual([
      'asignacion.crear',
      'orden_compra.cerrar',
    ]);
  });

  it('una orden de compra cerrada no acepta más asignaciones; nunca se asigna más de lo pedido', async () => {
    const o = await ordenRecibida(300);
    const oc = await crearOc([100]);
    const linea = oc.lineas[0]!.id;
    await esperarError(await asignar(a, linea, o.id, 101), 409, 'ASIGNACION_EXCEDE_LINEA');
    expect((await detalleOc(oc.orden_compra.id)).orden_compra.estado).toBe('abierta');
    expect((await asignar(a, linea, o.id, 100)).status).toBe(201);
    expect((await detalleOc(oc.orden_compra.id)).orden_compra.estado).toBe('cerrada');
    const seq = await ultimoSeq();
    await esperarError(await asignar(a, linea, o.id, 1), 409, 'ORDEN_COMPRA_CERRADA');
    expect(await auditoriaDesde(seq)).toHaveLength(0);
  });

  it('una corrección que reduce una asignación reabre la orden de compra (Parcial), con auditoría', async () => {
    const o = await ordenRecibida(100);
    const oc = await crearOc([100]);
    const linea = oc.lineas[0]!.id;
    const asignacion = await (await asignar(a, linea, o.id, 100)).json<{ id: string }>();
    expect((await detalleOc(oc.orden_compra.id)).orden_compra.estado).toBe('cerrada');

    const seq = await ultimoSeq();
    const r = await api('/corrections', {
      token: a.admin.token,
      body: {
        entidad: 'po_allocations',
        entidad_id: asignacion.id,
        campo: 'cantidad',
        valor_anterior: '100',
        valor_nuevo: '70',
        motivo: 'Se asignó de más a esta orden de compra',
      },
    });
    expect(r.status).toBe(201);
    const d = await detalleOc(oc.orden_compra.id);
    expect(d.orden_compra).toMatchObject({ estado: 'parcial', cerrada_at: null });
    expect((await auditoriaDesde(seq)).map((f) => f.accion)).toEqual([
      'correccion.crear',
      'correccion.aplicada',
      'orden_compra.reabrir',
    ]);
    // Reabierta: vuelve a admitir asignaciones y se cierra de nuevo al completarse.
    expect((await asignar(a, linea, o.id, 30)).status).toBe(201);
    expect((await detalleOc(oc.orden_compra.id)).orden_compra.estado).toBe('cerrada');
  });

  it('una corrección que baja la cantidad pedida hasta lo asignado cierra la orden de compra', async () => {
    const o = await ordenRecibida(60);
    const oc = await crearOc([100]);
    const linea = oc.lineas[0]!.id;
    expect((await asignar(a, linea, o.id, 60)).status).toBe(201);
    expect((await detalleOc(oc.orden_compra.id)).orden_compra.estado).toBe('parcial');
    const r = await api('/corrections', {
      token: a.admin.token,
      body: {
        entidad: 'purchase_order_lines',
        entidad_id: linea,
        campo: 'cantidad',
        valor_anterior: '100',
        valor_nuevo: '60',
        motivo: 'El cliente redujo el pedido',
      },
    });
    expect(r.status).toBe(201);
    expect((await detalleOc(oc.orden_compra.id)).orden_compra.estado).toBe('cerrada');
  });

  it('la lista filtra por estado y los indicadores muestran el estado', async () => {
    const o = await ordenRecibida(40);
    const oc = await crearOc([40]);
    const abiertas = await (
      await api(`/purchase-orders?estado=abierta&q=${oc.orden_compra.numero}`, {
        token: a.coordinador.token,
      })
    ).json<ListaOrdenesCompra>();
    expect(abiertas.ordenes_compra.map((x) => x.id)).toContain(oc.orden_compra.id);
    expect((await asignar(a, oc.lineas[0]!.id, o.id, 40)).status).toBe(201);
    const cerradas = await (
      await api(`/purchase-orders?estado=cerrada&q=${oc.orden_compra.numero}`, {
        token: a.coordinador.token,
      })
    ).json<ListaOrdenesCompra>();
    expect(cerradas.ordenes_compra.map((x) => x.id)).toContain(oc.orden_compra.id);
    expect(cerradas.ordenes_compra.every((x) => x.estado === 'cerrada')).toBe(true);
    const parciales = await (
      await api(`/purchase-orders?estado=parcial&q=${oc.orden_compra.numero}`, {
        token: a.coordinador.token,
      })
    ).json<ListaOrdenesCompra>();
    expect(parciales.ordenes_compra.map((x) => x.id)).not.toContain(oc.orden_compra.id);
    const ind = await // v2.2 (B4): los indicadores son solo del administrador.
    (
      await api('/indicators', { token: a.admin.token })
    ).json<{
      avance_ordenes_compra: { orden_compra_id: string; estado: string }[];
    }>();
    expect(
      ind.avance_ordenes_compra.find((f) => f.orden_compra_id === oc.orden_compra.id)?.estado,
    ).toBe('cerrada');
  });

  it('concurrencia: dos asignaciones que completan la misma línea no pasan lo pedido (prueba determinista)', async () => {
    const o = await ordenRecibida(200);
    const oc = await crearOc([100]);
    const linea = oc.lineas[0]!.id;
    // 60 + 60 = 120 > 100: solo una entra; la orden queda Parcial y coherente.
    const rs = await Promise.all([asignar(a, linea, o.id, 60), asignar(a, linea, o.id, 60)]);
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409]);
    const d = await detalleOc(oc.orden_compra.id);
    expect(d.lineas[0]!.asignado).toBe(60);
    expect(d.orden_compra.estado).toBe('parcial');
  });

  it('concurrencia: dos asignaciones que juntas completan la línea cierran la orden una sola vez', async () => {
    const o = await ordenRecibida(200);
    const oc = await crearOc([100]);
    const linea = oc.lineas[0]!.id;
    const seq = await ultimoSeq();
    const rs = await Promise.all([asignar(a, linea, o.id, 50), asignar(a, linea, o.id, 50)]);
    // Una de las dos puede encontrar la orden ya cerrada solo si entra después de completarla; con
    // 50 + 50 ambas caben, y la segunda es la que cierra.
    expect(rs.map((r) => r.status).sort()).toEqual([201, 201]);
    const d = await detalleOc(oc.orden_compra.id);
    expect(d.lineas[0]!.asignado).toBe(100);
    expect(d.orden_compra.estado).toBe('cerrada');
    const cierres = (await auditoriaDesde(seq)).filter((f) => f.accion === 'orden_compra.cerrar');
    expect(cierres).toHaveLength(1);
  });

  it('el trigger impide cerrar una orden incompleta y reabrir una completa (SQL directo)', async () => {
    const o = await ordenRecibida(30);
    const oc = await crearOc([50]);
    const ahora = new Date().toISOString();
    await expect(
      env.DB.prepare("UPDATE purchase_orders SET estado = 'cerrada', cerrada_at = ? WHERE id = ?")
        .bind(ahora, oc.orden_compra.id)
        .run(),
    ).rejects.toThrow(/ORDEN_COMPRA_INCOMPLETA/);
    expect((await asignar(a, oc.lineas[0]!.id, o.id, 30)).status).toBe(201);
    await expect(
      env.DB.prepare("UPDATE purchase_orders SET estado = 'cerrada', cerrada_at = ? WHERE id = ?")
        .bind(ahora, oc.orden_compra.id)
        .run(),
    ).rejects.toThrow(/ORDEN_COMPRA_INCOMPLETA/);
  });
});

describe('B5 · el PDF debe estar subido (no solo declarado) para asignar', () => {
  it('con el PDF declarado y sin subir no admite asignaciones; al subirlo, sí', async () => {
    const o = await ordenRecibida(40);
    // Se crea con el PDF declarado, pero la subida de los bytes todavía no ocurrió.
    const r = await api('/purchase-orders', {
      token: a.coordinador.token,
      body: {
        numero: `OC-B5-${uuidv7().slice(-10)}`,
        cliente: 'CLI-B5',
        fecha: '2027-08-01',
        lineas: [{ product_id: p.id, descripcion: 'Buje', cantidad: 40 }],
        pdf: PDF_PRUEBA.meta,
      },
    });
    expect(r.status).toBe(201);
    const creada = await r.json<DetalleOrdenCompra>();
    expect(creada.orden_compra).toMatchObject({ pdf_subido: false, falta_pdf: true });
    const id = creada.orden_compra.id;
    const linea = creada.lineas[0]!.id;

    const seq0 = await ultimoSeq();
    const bloqueada = await asignar(a, linea, o.id, 10);
    await esperarError(bloqueada, 409, 'ORDEN_COMPRA_SIN_PDF');
    expect(await auditoriaDesde(seq0)).toHaveLength(0);
    // Tampoco por SQL directo: lo exige el trigger.
    await expect(
      env.DB.prepare(
        `INSERT INTO po_allocations (id, line_id, order_id, cantidad, asignada_por, created_at, updated_at)
         VALUES (?, ?, ?, 10, ?, ?, ?)`,
      )
        .bind(
          uuidv7(),
          linea,
          o.id,
          a.coordinador.usuario.id,
          new Date().toISOString(),
          new Date().toISOString(),
        )
        .run(),
    ).rejects.toThrow(/ORDEN_COMPRA_SIN_PDF/);

    await subirPdfPrueba(a.coordinador.token, id);
    expect((await detalleOc(id)).orden_compra).toMatchObject({
      pdf_subido: true,
      falta_pdf: false,
    });
    expect((await asignar(a, linea, o.id, 10)).status).toBe(201);
  });
});

describe('A6 · PDF obligatorio en la orden de compra', () => {
  it('no se crea sin el PDF (validación del servidor) ni con un PDF inválido', async () => {
    const base = {
      numero: `OC-${uuidv7().slice(-10)}`,
      cliente: 'CLI-A6',
      fecha: '2027-08-01',
      lineas: [{ product_id: p.id, descripcion: 'Buje', cantidad: 5 }],
    };
    const sin = await api('/purchase-orders', { token: a.coordinador.token, body: base });
    expect(sin.status).toBe(400);
    expect(JSON.stringify(await sin.json())).toContain('Adjunte el PDF de la orden de compra.');
    expect(
      (await api('/purchase-orders', { token: a.coordinador.token, body: { ...base, pdf: null } }))
        .status,
    ).toBe(400);
    // Se mantienen las validaciones de tamaño (más de 10 MB) y de sha256.
    expect(
      (
        await api('/purchase-orders', {
          token: a.coordinador.token,
          body: { ...base, pdf: { tamano_bytes: 11 * 1024 * 1024, sha256: 'a'.repeat(64) } },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await api('/purchase-orders', {
          token: a.coordinador.token,
          body: { ...base, pdf: { tamano_bytes: 10, sha256: 'xyz' } },
        })
      ).status,
    ).toBe(400);
  });

  /** Orden de compra anterior a la v2.1: sin PDF (INSERT directo, como los datos locales de prueba). */
  async function ocLegada() {
    const id = uuidv7();
    const linea = uuidv7();
    const ahora = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO purchase_orders (id, numero, cliente, fecha, creada_por, created_at, updated_at)
         VALUES (?, ?, 'CLI-A6', '2027-08-01', ?, ?, ?)`,
      ).bind(id, `OC-LEG-${id.slice(-8)}`, a.coordinador.usuario.id, ahora, ahora),
      env.DB.prepare(
        `INSERT INTO purchase_order_lines (id, purchase_order_id, product_id, descripcion, cantidad,
           created_at, updated_at) VALUES (?, ?, ?, 'Buje', 50, ?, ?)`,
      ).bind(linea, id, p.id, ahora, ahora),
    ]);
    return { id, linea };
  }

  it('una orden de compra sin PDF se marca "Falta PDF", no admite asignaciones y se adjunta con auditoría', async () => {
    const o = await ordenRecibida(50);
    const { id, linea } = await ocLegada();
    const d = await detalleOc(id);
    expect(d.orden_compra).toMatchObject({ falta_pdf: true, pdf_tamano_bytes: null });
    const sinPdf = await (
      await api(`/purchase-orders?falta_pdf=true&q=OC-LEG-${id.slice(-8)}`, {
        token: a.coordinador.token,
      })
    ).json<ListaOrdenesCompra>();
    expect(sinPdf.ordenes_compra.map((x) => x.id)).toContain(id);

    const seq0 = await ultimoSeq();
    await esperarError(await asignar(a, linea, o.id, 10), 409, 'ORDEN_COMPRA_SIN_PDF');
    expect(await auditoriaDesde(seq0)).toHaveLength(0);
    // Tampoco por SQL directo: lo exige el trigger.
    await expect(
      env.DB.prepare(
        `INSERT INTO po_allocations (id, line_id, order_id, cantidad, asignada_por, created_at, updated_at)
         VALUES (?, ?, ?, 10, ?, ?, ?)`,
      )
        .bind(
          uuidv7(),
          linea,
          o.id,
          a.coordinador.usuario.id,
          new Date().toISOString(),
          new Date().toISOString(),
        )
        .run(),
    ).rejects.toThrow(/ORDEN_COMPRA_SIN_PDF/);

    // Solo el coordinador adjunta; queda auditado y la orden admite asignaciones.
    for (const s of [a.supervisor, a.admin]) {
      await esperarError(
        await api(`/purchase-orders/${id}/pdf`, { token: s.token, body: PDF }),
        403,
        'PERMISO_DENEGADO',
      );
    }
    const seq = await ultimoSeq();
    const r = await api(`/purchase-orders/${id}/pdf`, { token: a.coordinador.token, body: PDF });
    expect(r.status).toBe(201);
    // v2.2 (B5): declarado, pero falta subir los bytes para que admita asignaciones.
    expect(await r.json()).toMatchObject({
      falta_pdf: true,
      pdf_subido: false,
      pdf_tamano_bytes: PDF.tamano_bytes,
    });
    expect((await auditoriaDesde(seq)).map((f) => f.accion)).toEqual(['orden_compra.adjuntar_pdf']);
    // Mismo PDF: idempotente (sin escribir). Otro distinto: conflicto.
    const seq2 = await ultimoSeq();
    expect(
      (await api(`/purchase-orders/${id}/pdf`, { token: a.coordinador.token, body: PDF })).status,
    ).toBe(201);
    expect(await auditoriaDesde(seq2)).toHaveLength(0);
    await esperarError(
      await api(`/purchase-orders/${id}/pdf`, {
        token: a.coordinador.token,
        body: { ...PDF, sha256: 'b'.repeat(64) },
      }),
      409,
      'CONFLICTO',
    );
    // Con el PDF declarado todavía no admite asignaciones (B5): primero se suben los bytes.
    await esperarError(await asignar(a, linea, o.id, 10), 409, 'ORDEN_COMPRA_SIN_PDF');
    await subirPdfPrueba(a.coordinador.token, id);
    expect((await asignar(a, linea, o.id, 10)).status).toBe(201);
    expect((await detalleOc(id)).orden_compra.estado).toBe('parcial');
  });
});
