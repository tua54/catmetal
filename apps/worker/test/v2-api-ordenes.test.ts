// F2.2: API de órdenes de producción (crear con ruta, copia del producto, lecturas con saldos).
import {
  type DetalleOrdenProduccion,
  type OrdenProduccion,
  type Producto,
  uuidv7,
} from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  api,
  auditoriaDesde,
  esperarError,
  json,
  sesion,
  type SesionDeRol,
  ultimoSeq,
} from './fase2-helpers';

let admin: SesionDeRol;
let coordinador: SesionDeRol;
let supervisor: SesionDeRol;

beforeAll(async () => {
  [admin, coordinador, supervisor] = await Promise.all([
    sesion('admin'),
    sesion('coordinador_logistica'),
    sesion('supervisor'),
  ]);
});

async function nuevoProducto(extra: Record<string, unknown> = {}): Promise<Producto> {
  const r = await api('/products', {
    token: coordinador.token,
    body: {
      codigo: `PO-${uuidv7().slice(-12)}`,
      cliente: 'CLI9',
      descripcion: 'Buje',
      material: 'Bronce',
      peso_kg: 2.5,
      ...extra,
    },
  });
  expect(r.status).toBe(201);
  return r.json<Producto>();
}

function datosOrden(productId: string, extra: Record<string, unknown> = {}) {
  return {
    codigo: `OP-${uuidv7().slice(-12)}`,
    product_id: productId,
    cantidad: 1000,
    fecha_entrega: '2027-01-31',
    ruta: 'fundicion,mecanizado,alistamiento',
    ...extra,
  };
}

describe('crear orden de producción', () => {
  it('el coordinador crea con la ruta elegida, copia el producto y audita', async () => {
    const p = await nuevoProducto({ ruta_habitual: 'fundicion,alistamiento' });
    const seq = await ultimoSeq();
    const r = await api('/mfg-orders', {
      token: coordinador.token,
      body: datosOrden(p.id, { ruta: 'mecanizado' }),
    });
    expect(r.status).toBe(201);
    const o = await r.json<OrdenProduccion>();
    expect(o).toMatchObject({
      ruta: 'mecanizado',
      estado: 'abierta',
      parent_id: null,
      raiz_id: o.id,
      producto_codigo: p.codigo,
      producto_cliente: 'CLI9',
      producto_peso_kg: 2.5,
      creada_por: coordinador.usuario.id,
      version: 1,
    });
    const filas = await auditoriaDesde(seq);
    expect(filas.map((f) => f.accion)).toEqual(['orden_produccion.crear']);
    expect(filas[0]!.order_id).toBe(o.id);
    expect(json(filas[0]!.datos_despues)?.ruta).toBe('mecanizado');
  });

  it('cambiar el producto después no cambia la copia de la orden', async () => {
    const p = await nuevoProducto();
    const o = await (
      await api('/mfg-orders', { token: coordinador.token, body: datosOrden(p.id) })
    ).json<OrdenProduccion>();
    const e = await api(`/products/${p.id}`, {
      method: 'PATCH',
      token: coordinador.token,
      body: { version: 1, descripcion: 'Otra', peso_kg: 9 },
    });
    expect(e.status).toBe(200);
    const d = await (
      await api(`/mfg-orders/${o.id}`, { token: admin.token })
    ).json<DetalleOrdenProduccion>();
    expect(d.orden).toMatchObject({ producto_descripcion: 'Buje', producto_peso_kg: 2.5 });
  });

  it('solo el coordinador crea; supervisor y admin → 403', async () => {
    const p = await nuevoProducto();
    for (const s of [supervisor, admin]) {
      await esperarError(
        await api('/mfg-orders', { token: s.token, body: datosOrden(p.id) }),
        403,
        'PERMISO_DENEGADO',
      );
    }
  });

  it('código repetido → 409; sufijo -S<n> reservado → 400; producto inexistente → 404', async () => {
    const p = await nuevoProducto();
    const datos = datosOrden(p.id);
    expect((await api('/mfg-orders', { token: coordinador.token, body: datos })).status).toBe(201);
    await esperarError(
      await api('/mfg-orders', { token: coordinador.token, body: datos }),
      409,
      'CONFLICTO',
    );
    const reservado = await api('/mfg-orders', {
      token: coordinador.token,
      body: datosOrden(p.id, { codigo: 'OP-1-S2' }),
    });
    expect(reservado.status).toBe(400);
    await esperarError(
      await api('/mfg-orders', {
        token: coordinador.token,
        body: datosOrden(uuidv7()),
      }),
      404,
      'NO_ENCONTRADO',
    );
  });

  it('producto inactivo → 400 y no se escribe nada', async () => {
    const p = await nuevoProducto();
    await api(`/products/${p.id}`, {
      method: 'PATCH',
      token: coordinador.token,
      body: { version: 1, activo: false },
    });
    const seq = await ultimoSeq();
    const r = await api('/mfg-orders', { token: coordinador.token, body: datosOrden(p.id) });
    expect(r.status).toBe(400);
    expect(await auditoriaDesde(seq)).toHaveLength(0);
  });

  it('cantidad o ruta inválidas → 400', async () => {
    const p = await nuevoProducto();
    for (const extra of [{ cantidad: 0 }, { cantidad: 1.5 }, { ruta: 'alistamiento,fundicion' }]) {
      const r = await api('/mfg-orders', {
        token: coordinador.token,
        body: datosOrden(p.id, extra),
      });
      expect(r.status).toBe(400);
    }
  });
});

describe('leer órdenes de producción', () => {
  it('detalle de una orden nueva: saldos por paso de la ruta, todo pendiente', async () => {
    const p = await nuevoProducto();
    const o = await (
      await api('/mfg-orders', {
        token: coordinador.token,
        body: datosOrden(p.id, { cantidad: 40, ruta: 'fundicion,alistamiento' }),
      })
    ).json<OrdenProduccion>();
    const d = await (
      await api(`/mfg-orders/${o.id}`, { token: supervisor.token })
    ).json<DetalleOrdenProduccion>();
    expect(d.saldos.map((s) => [s.etapa, s.entradas, s.buenas, s.en_proceso, s.estado])).toEqual([
      ['fundicion', 40, 0, 40, 'pendiente'],
      ['alistamiento', 0, 0, 0, 'pendiente'],
      ['recepcion', 0, 0, 0, 'pendiente'],
    ]);
    expect(d.reportes).toEqual([]);
    expect(d.subordenes).toEqual([]);
    await esperarError(
      await api(`/mfg-orders/${uuidv7()}`, { token: admin.token }),
      404,
      'NO_ENCONTRADO',
    );
  });

  it('el detalle refleja reportes y novedades con la misma cuenta que la vista', async () => {
    const p = await nuevoProducto();
    const o = await (
      await api('/mfg-orders', {
        token: coordinador.token,
        body: datosOrden(p.id, { cantidad: 100, ruta: 'fundicion,mecanizado' }),
      })
    ).json<OrdenProduccion>();
    const tipo = await (
      await api('/incident-types', {
        token: supervisor.token,
        body: { nombre: `Poro ${uuidv7().slice(-8)}`, exige_foto: true },
      })
    ).json<{ id: string }>();
    const ahora = new Date().toISOString();
    const reporte = (tipoReporte: string, buenas: number) =>
      env.DB.prepare(
        `INSERT INTO stage_reports (id, order_id, etapa, tipo, buenas, fin, reportado_por,
           client_created_at, server_received_at, created_at, updated_at)
         VALUES (?,?,'fundicion',?,?,0,?,?,?,?,?)`,
      ).bind(
        uuidv7(),
        o.id,
        tipoReporte,
        buenas,
        supervisor.usuario.id,
        ahora,
        ahora,
        ahora,
        ahora,
      );
    await env.DB.batch([
      reporte('inicio', 0),
      reporte('avance', 80),
      env.DB.prepare(
        `INSERT INTO stage_incidents (id, order_id, etapa, tipo_id, cantidad, descripcion, estado,
           reponer_desde_inicio, reportado_por, client_created_at, server_received_at, version,
           created_at, updated_at)
         VALUES (?,?,'fundicion',?,15,'Poros','pendiente',0,?,?,?,1,?,?)`,
      ).bind(uuidv7(), o.id, tipo.id, supervisor.usuario.id, ahora, ahora, ahora, ahora),
    ]);
    const d = await (
      await api(`/mfg-orders/${o.id}`, { token: admin.token })
    ).json<DetalleOrdenProduccion>();
    expect(
      d.saldos.map((s) => [s.etapa, s.entradas, s.buenas, s.detenidas, s.en_proceso, s.estado]),
    ).toEqual([
      ['fundicion', 100, 80, 15, 5, 'en_proceso'],
      ['mecanizado', 80, 0, 0, 80, 'pendiente'],
      ['recepcion', 0, 0, 0, 0, 'pendiente'],
    ]);
    const { results } = await env.DB.prepare(
      'SELECT etapa, entradas, buenas, detenidas, en_proceso FROM stage_balance WHERE order_id = ? ORDER BY posicion',
    )
      .bind(o.id)
      .all();
    expect(
      d.saldos.map(({ etapa, entradas, buenas, detenidas, en_proceso }) => ({
        etapa,
        entradas,
        buenas,
        detenidas,
        en_proceso,
      })),
    ).toEqual(results);
    expect(d.reportes.map((r) => [r.tipo, r.buenas, r.fin])).toEqual([
      ['inicio', 0, false],
      ['avance', 80, false],
    ]);
    expect(d.novedades).toHaveLength(1);
    expect(d.novedades[0]).toMatchObject({
      cantidad: 15,
      estado: 'pendiente',
      falta_foto: true,
      fotos: [],
    });
  });

  it('listar: filtros por estado, q y raíz, paginado, con saldos; sin sesión → 401', async () => {
    const p = await nuevoProducto();
    const marca = uuidv7().slice(-9);
    for (const n of [1, 2]) {
      await api('/mfg-orders', {
        token: coordinador.token,
        body: datosOrden(p.id, { codigo: `LST-${marca}-${n}` }),
      });
    }
    const pagina = await (
      await api(`/mfg-orders?q=lst-${marca}&limite=1`, { token: admin.token })
    ).json<{ ordenes: { saldos: unknown[] }[]; siguiente_cursor: string | null }>();
    expect(pagina.ordenes).toHaveLength(1);
    expect(pagina.ordenes[0]!.saldos).toHaveLength(4);
    expect(pagina.siguiente_cursor).not.toBeNull();
    const todas = await (
      await api(`/mfg-orders?q=lst-${marca}&estado=abierta&raiz=true`, { token: coordinador.token })
    ).json<{ ordenes: unknown[] }>();
    expect(todas.ordenes).toHaveLength(2);
    const cerradas = await (
      await api(`/mfg-orders?q=lst-${marca}&estado=cerrada`, { token: coordinador.token })
    ).json<{ ordenes: unknown[] }>();
    expect(cerradas.ordenes).toHaveLength(0);
    expect((await api('/mfg-orders')).status).toBe(401);
  });
});
