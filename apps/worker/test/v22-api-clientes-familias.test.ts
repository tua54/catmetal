// v2.2 · B2 (ADR 0047) y familias de material (ADR 0046): la orden de producción se vincula (opcional)
// a una orden de compra, que define el cliente; las subórdenes lo heredan; cambiarlo es una
// corrección auditada. Los productos tienen familia: automática al crear o importar y corregible.
import type {
  DetalleOrdenProduccion,
  ListaProductos,
  OrdenProduccion,
  Producto,
} from '@catmetal/shared';
import { uuidv7 } from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { api, auditoriaDesde, esperarError, ultimoSeq } from './fase2-helpers';
import {
  type Actores,
  crearActores,
  detalle,
  nuevaOrden,
  nuevaOrdenCompra,
  nuevoProducto,
  producir,
  recibir,
  reportar,
} from './v2-helpers';

let a: Actores;
let p: Producto;

beforeAll(async () => {
  a = await crearActores();
  p = await nuevoProducto(a, { material: 'ACERO AL CARBONO', peso_kg: 2 });
});

describe('vínculo de la orden de producción con la orden de compra (el cliente)', () => {
  it('la orden se crea para una orden de compra y expone su número y su cliente', async () => {
    const oc = await nuevaOrdenCompra(a, p, 100, 'ACME S.A.');
    const o = await nuevaOrden(a, 50, 'fundicion', p, { purchase_order_id: oc.id });
    expect(o).toMatchObject({
      purchase_order_id: oc.id,
      cliente: 'ACME S.A.',
      producto_familia: 'acero',
    });
    expect(o.orden_compra_numero).toMatch(/^OC-/);
    const d = await detalle(a, o.id);
    expect(d.orden).toMatchObject({ purchase_order_id: oc.id, cliente: 'ACME S.A.' });
    const lista = await (
      await api('/mfg-orders?limite=100', { token: a.coordinador.token })
    ).json<{ ordenes: OrdenProduccion[] }>();
    expect(lista.ordenes.find((x) => x.id === o.id)?.cliente).toBe('ACME S.A.');
  });

  it('es opcional: sin orden de compra, la orden queda "sin cliente"', async () => {
    const o = await nuevaOrden(a, 10, 'fundicion', p);
    expect(o).toMatchObject({ purchase_order_id: null, cliente: null, orden_compra_numero: null });
  });

  it('una orden de compra inexistente es 404 y no escribe nada', async () => {
    const seq = await ultimoSeq();
    const r = await api('/mfg-orders', {
      token: a.coordinador.token,
      body: {
        codigo: `OC404-${uuidv7().slice(-10)}`,
        product_id: p.id,
        cantidad: 5,
        fecha_entrega: '2027-07-31',
        ruta: 'fundicion',
        purchase_order_id: uuidv7(),
      },
    });
    await esperarError(r, 404, 'NO_ENCONTRADO');
    expect(await auditoriaDesde(seq)).toHaveLength(0);
  });

  it('las subórdenes heredan el vínculo (y por tanto el cliente)', async () => {
    const oc = await nuevaOrdenCompra(a, p, 100, 'CLI-HEREDA');
    const o = await nuevaOrden(a, 100, 'fundicion', p, { purchase_order_id: oc.id });
    await reportar(a, o.id, { etapa: 'fundicion', tipo: 'inicio' });
    const nov = await (
      await api(`/mfg-orders/${o.id}/incidents`, {
        token: a.supervisor.token,
        body: {
          id: uuidv7(),
          etapa: 'fundicion',
          tipo_id: a.tipo.id,
          cantidad: 10,
          descripcion: 'Poros',
          fotos: [],
          client_created_at: new Date().toISOString(),
        },
      })
    ).json<{ id: string; version: number }>();
    const r = await api(`/stage-incidents/${nov.id}/approve`, {
      token: a.admin.token,
      body: { version: nov.version },
    });
    expect(r.status).toBe(200);
    const suborden = (await detalle(a, o.id)).subordenes[0]!;
    expect(suborden).toMatchObject({ purchase_order_id: oc.id, cliente: 'CLI-HEREDA' });
    // Y una suborden de suborden, también.
    await reportar(a, suborden.id, { etapa: 'fundicion', tipo: 'inicio' });
    const nov2 = await (
      await api(`/mfg-orders/${suborden.id}/incidents`, {
        token: a.supervisor.token,
        body: {
          id: uuidv7(),
          etapa: 'fundicion',
          tipo_id: a.tipo.id,
          cantidad: 2,
          descripcion: 'Otra',
          fotos: [],
          client_created_at: new Date().toISOString(),
        },
      })
    ).json<{ id: string; version: number }>();
    await api(`/stage-incidents/${nov2.id}/approve`, {
      token: a.admin.token,
      body: { version: nov2.version },
    });
    expect((await detalle(a, suborden.id)).subordenes[0]).toMatchObject({
      purchase_order_id: oc.id,
    });
  });

  it('por SQL directo: una suborden con otro vínculo que su padre se rechaza', async () => {
    const oc = await nuevaOrdenCompra(a, p, 50, 'CLI-A');
    const otra = await nuevaOrdenCompra(a, p, 50, 'CLI-B');
    const o = await nuevaOrden(a, 100, 'fundicion', p, { purchase_order_id: oc.id });
    await reportar(a, o.id, { etapa: 'fundicion', tipo: 'inicio' });
    const nov = await (
      await api(`/mfg-orders/${o.id}/incidents`, {
        token: a.supervisor.token,
        body: {
          id: uuidv7(),
          etapa: 'fundicion',
          tipo_id: a.tipo.id,
          cantidad: 5,
          descripcion: 'Rebaba',
          fotos: [],
          client_created_at: new Date().toISOString(),
        },
      })
    ).json<{ id: string; version: number }>();
    await api(`/stage-incidents/${nov.id}/approve`, {
      token: a.admin.token,
      body: { version: nov.version },
    });
    const ahora = new Date().toISOString();
    await expect(
      env.DB.prepare(
        `INSERT INTO mfg_orders (id, codigo, product_id, producto_codigo, producto_cliente,
           producto_descripcion, producto_material, producto_peso_kg, cantidad, fecha_entrega, ruta,
           parent_id, raiz_id, origen_novedad_id, estado, creada_por, purchase_order_id, version,
           created_at, updated_at)
         SELECT ?, ?, product_id, producto_codigo, producto_cliente, producto_descripcion,
           producto_material, producto_peso_kg, 5, fecha_entrega, 'fundicion', id, raiz_id, ?,
           'abierta', creada_por, ?, 1, ?, ?
         FROM mfg_orders WHERE id = ?`,
      )
        .bind(uuidv7(), `${o.codigo}-S9`, nov.id, otra.id, ahora, ahora, o.id)
        .run(),
    ).rejects.toThrow(/SUBORDEN_INVALIDA/);
  });
});

describe('cambiar el vínculo es una corrección auditada', () => {
  function corregir(orderId: string, anterior: string, nuevo: string, token = a.admin.token) {
    return api('/corrections', {
      token,
      body: {
        entidad: 'mfg_orders',
        entidad_id: orderId,
        campo: 'purchase_order_id',
        valor_anterior: anterior,
        valor_nuevo: nuevo,
        motivo: 'La orden era para otro cliente',
      },
    });
  }

  it('del vacío a una orden de compra y de vuelta; con su corrección y su auditoría', async () => {
    const oc = await nuevaOrdenCompra(a, p, 100, 'CLI-CORR');
    const o = await nuevaOrden(a, 20, 'fundicion', p);
    const seq = await ultimoSeq();
    expect((await corregir(o.id, '', oc.id)).status).toBe(201);
    expect((await detalle(a, o.id)).orden).toMatchObject({
      purchase_order_id: oc.id,
      cliente: 'CLI-CORR',
      version: 2,
    });
    expect((await auditoriaDesde(seq)).map((f) => f.accion)).toEqual([
      'correccion.crear',
      'correccion.aplicada',
    ]);
    // El valor anterior debe ser el actual.
    await esperarError(await corregir(o.id, '', oc.id), 409, 'CORRECCION_DESACTUALIZADA');
    expect((await corregir(o.id, oc.id, '')).status).toBe(201);
    expect((await detalle(a, o.id)).orden).toMatchObject({
      purchase_order_id: null,
      cliente: null,
    });
  });

  it('una orden de compra que no existe, la orden cerrada y los demás roles se rechazan', async () => {
    const o = await nuevaOrden(a, 10, 'fundicion', p);
    await esperarError(await corregir(o.id, '', uuidv7()), 422, 'CORRECCION_INVALIDA');
    for (const t of [a.supervisor.token, a.coordinador.token]) {
      await esperarError(await corregir(o.id, '', uuidv7(), t), 403, 'PERMISO_DENEGADO');
    }
    const cerrada = await nuevaOrden(a, 5, 'fundicion', p);
    await producir(a, cerrada.id, 'fundicion', 5);
    await recibir(a, cerrada.id, 5, { fin: true });
    const oc = await nuevaOrdenCompra(a, p, 5, 'CLI-TARDE');
    await esperarError(await corregir(cerrada.id, '', oc.id), 409, 'ORDEN_CERRADA');
  });

  it('por SQL directo el vínculo tampoco cambia sin corrección', async () => {
    const oc = await nuevaOrdenCompra(a, p, 10, 'CLI-SQL');
    const o = await nuevaOrden(a, 10, 'fundicion', p);
    await expect(
      env.DB.prepare(
        'UPDATE mfg_orders SET purchase_order_id = ?, version = version + 1 WHERE id = ?',
      )
        .bind(oc.id, o.id)
        .run(),
    ).rejects.toThrow(/solo cambian por corrección/);
  });
});

describe('familias de material de los productos (ADR 0046)', () => {
  it('al crear, la regla automática deduce la familia; también se puede indicar o dejar vacía', async () => {
    expect((await nuevoProducto(a, { material: 'HIERRO NODULAR 65-45-12' })).familia).toBe(
      'nodular',
    );
    expect((await nuevoProducto(a, { material: 'Acero inoxidable 304' })).familia).toBe(
      'inoxidable',
    );
    expect((await nuevoProducto(a, { material: 'Bronce' })).familia).toBeNull();
    // Explícita: manda lo indicado (aunque el texto sugiera otra cosa).
    expect(
      (await nuevoProducto(a, { material: 'HIERRO GRIS', familia: 'alto_cromo' })).familia,
    ).toBe('alto_cromo');
    // Explícitamente sin familia.
    expect((await nuevoProducto(a, { material: 'ACERO', familia: null })).familia).toBeNull();
  });

  it('el coordinador corrige la familia con la versión; queda auditado; el supervisor no', async () => {
    const prod = await nuevoProducto(a, { material: 'Bronce' });
    const seq = await ultimoSeq();
    const r = await api(`/products/${prod.id}`, {
      token: a.coordinador.token,
      method: 'PATCH',
      body: { version: prod.version, familia: 'acero' },
    });
    expect(r.status).toBe(200);
    expect(await r.json<Producto>()).toMatchObject({ familia: 'acero', version: 2 });
    const filas = await auditoriaDesde(seq);
    expect(filas.map((f) => f.accion)).toEqual(['producto.editar']);
    expect(JSON.stringify(filas[0]?.datos_despues)).toContain('acero');
    await esperarError(
      await api(`/products/${prod.id}`, {
        token: a.supervisor.token,
        method: 'PATCH',
        body: { version: 2, familia: 'nodular' },
      }),
      403,
      'PERMISO_DENEGADO',
    );
    // Versión vieja: conflicto.
    await esperarError(
      await api(`/products/${prod.id}`, {
        token: a.coordinador.token,
        method: 'PATCH',
        body: { version: 1, familia: 'nodular' },
      }),
      409,
      'CONFLICTO',
    );
  });

  it('la lista filtra los productos sin familia y "Clasificar automáticamente" solo completa esos', async () => {
    const reconocible = await nuevoProducto(a, { material: 'ACERO AL MANGANESO', familia: null });
    const manual = await nuevoProducto(a, { material: 'ACERO', familia: 'alto_cromo' });
    const raro = await nuevoProducto(a, { material: 'ALUMINIO' });
    const sin = await (
      await api('/products?sin_familia=true&limite=100', { token: a.coordinador.token })
    ).json<ListaProductos>();
    expect(sin.productos.map((x) => x.id)).toEqual(
      expect.arrayContaining([reconocible.id, raro.id]),
    );
    expect(sin.productos.map((x) => x.id)).not.toContain(manual.id);

    const seq = await ultimoSeq();
    const r = await api('/products/classify-families', { token: a.coordinador.token, body: {} });
    expect(r.status).toBe(200);
    const { clasificados, sin_familia } = await r.json<{
      clasificados: number;
      sin_familia: number;
    }>();
    expect(clasificados).toBeGreaterThanOrEqual(1);
    expect(sin_familia).toBeGreaterThanOrEqual(1);
    const ver = async (id: string) =>
      (
        await (
          await api('/products?limite=100&q=' + encodeURIComponent((await codigoDe(id)) ?? ''), {
            token: a.coordinador.token,
          })
        ).json<ListaProductos>()
      ).productos.find((x) => x.id === id);
    async function codigoDe(id: string) {
      const f = await env.DB.prepare('SELECT codigo FROM products WHERE id = ?')
        .bind(id)
        .first<{ codigo: string }>();
      return f?.codigo;
    }
    expect((await ver(reconocible.id))?.familia).toBe('acero_manganeso');
    expect((await ver(reconocible.id))?.version).toBe(2);
    // Nunca pisa lo manual ni inventa una familia para lo irreconocible.
    expect((await ver(manual.id))?.familia).toBe('alto_cromo');
    expect((await ver(raro.id))?.familia).toBeNull();
    expect(
      (await auditoriaDesde(seq)).some((f) => f.accion === 'producto.clasificar_familia'),
    ).toBe(true);
    // Repetirla no cambia nada: ya no queda nada reconocible por clasificar.
    const seq2 = await ultimoSeq();
    const otra = await (
      await api('/products/classify-families', { token: a.coordinador.token, body: {} })
    ).json<{ clasificados: number }>();
    expect(otra.clasificados).toBe(0);
    expect(await auditoriaDesde(seq2)).toHaveLength(0);
  });

  it('solo el coordinador clasifica', async () => {
    for (const t of [a.supervisor.token, a.admin.token]) {
      await esperarError(
        await api('/products/classify-families', { token: t, body: {} }),
        403,
        'PERMISO_DENEGADO',
      );
    }
  });

  it('la importación de productos nuevos también aplica la regla automática', async () => {
    const codigo = `FAM-${uuidv7().slice(-10).toUpperCase()}`;
    const previa = await api('/product-imports', {
      token: a.coordinador.token,
      body: {
        nombre_archivo: 'familias.xlsx',
        filas: [
          {
            numero_fila: 1,
            codigo,
            cliente: 'CLI7',
            descripcion: 'Camisa',
            material: 'HIERRO GRIS FC250',
            peso: '4,2',
          },
        ],
      },
    });
    expect(previa.status).toBe(201);
    const lote = await previa.json<{ lote: { id: string } }>();
    const ok = await api(`/product-imports/${lote.lote.id}/aplicar`, {
      token: a.coordinador.token,
      body: {},
    });
    expect(ok.status).toBeLessThan(300);
    const lista = await (
      await api(`/products?q=${encodeURIComponent(codigo)}`, { token: a.coordinador.token })
    ).json<ListaProductos>();
    expect(lista.productos[0]).toMatchObject({ codigo, familia: 'hierro_gris' });
    const aud = await env.DB.prepare(
      "SELECT json_extract(datos_despues, '$.familia') AS familia FROM audit_log WHERE accion = 'producto.importar_crear' AND entidad_id = ?",
    )
      .bind(lista.productos[0]!.id)
      .first<{ familia: string }>();
    expect(aud?.familia).toBe('hierro_gris');
  });
});

describe('detalle de orden: cliente de la orden de compra (no el del producto)', () => {
  it('el producto es de un cliente y la orden se fabrica para otro', async () => {
    const prod = await nuevoProducto(a, { cliente: 'CLIENTE-DEL-PRODUCTO' });
    const oc = await nuevaOrdenCompra(a, prod, 10, 'CLIENTE-DE-LA-OC');
    const o = await nuevaOrden(a, 10, 'fundicion', prod, { purchase_order_id: oc.id });
    const d: DetalleOrdenProduccion = await detalle(a, o.id);
    expect(d.orden.producto_cliente).toBe('CLIENTE-DEL-PRODUCTO');
    expect(d.orden.cliente).toBe('CLIENTE-DE-LA-OC');
  });
});
