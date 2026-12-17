/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument -- las respuestas JSON de la API se leen sin tipar en esta prueba de contrato */
// v3 · V1/V1b/V3b/V3c (ADR 0052, 0056, 0058, 0059): requerimiento, cascada, consolidado, impresión sin
// duplicados, asignación al cliente (solo inventario aprobado) y devoluciones con reposición.
import { uuidv7 } from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { api, esperarError } from './fase2-helpers';
import { type Actores, crearActores, nuevaOrdenCompra, nuevoProducto } from './v2-helpers';

let a: Actores;
let prod: { id: string; codigo: string };

const linea = (extra: Record<string, unknown> = {}) => ({
  id: uuidv7(),
  prioridad: 2,
  cliente: 'CLI-V3',
  product_id: prod.id,
  unidades: 10,
  fecha_entrega: '2099-01-01',
  ...extra,
});

async function crear(lineas: Record<string, unknown>[], token = a.coordinador.token) {
  return api('/req-lines', { token, body: { lineas } });
}
async function lista(estado?: string) {
  const r = await api(`/req-lines${estado ? `?estado=${estado}` : ''}`, {
    token: a.coordinador.token,
  });
  return r.json<Record<string, any>[]>();
}
async function coladaAprobada(buenas: number, aprobar = buenas) {
  const item = uuidv7();
  const id = uuidv7();
  const r = await api('/pours', {
    token: a.supervisor.token,
    body: {
      id,
      client_created_at: new Date().toISOString(),
      cuba: 'hierro_300',
      familia: 'gris',
      clase: 'cl20',
      cargas: [{ tipo: 'material', clave: 'chatarra_hr', cantidad: 5000, unidad: 'kg' }],
      renglones: [{ id: item, product_id: prod.id, buenas, malas: 0 }],
    },
  });
  expect(r.status).toBe(201);
  await api(`/pours/${id}/close`, { token: a.supervisor.token, body: {} });
  if (aprobar > 0) {
    await api(`/pours/${id}/decisions`, {
      token: a.coordinador.token,
      body: { decisiones: [{ id: uuidv7(), item_id: item, tipo: 'aprobar', piezas: aprobar }] },
    });
  }
  return { id, item };
}

beforeAll(async () => {
  a = await crearActores();
  prod = await nuevoProducto(a, { peso_kg: 2 });
  await env.DB.prepare(
    "UPDATE products SET familia3='gris', clase='cl20', version=version+1 WHERE id=?",
  )
    .bind(prod.id)
    .run();
});

describe('requerimiento y cascada', () => {
  it('código automático único, solo el coordinador crea, la cascada cumple por prioridad y fecha', async () => {
    await esperarError(await crear([linea()], a.supervisor.token), 403, 'PERMISO_DENEGADO');
    const p1 = linea({ prioridad: 1, unidades: 4, fecha_entrega: '2099-02-01' });
    const p2 = linea({ prioridad: 2, unidades: 6, fecha_entrega: '2099-01-01' });
    const p3 = linea({ prioridad: 1, unidades: 5, fecha_entrega: '2099-01-15' });
    const r = await crear([p1, p2, p3]);
    expect(r.status).toBe(201);
    expect((await crear([p1, p2, p3])).status).toBe(200);
    await coladaAprobada(7, 3); // 3 aprobadas + 4 por aprobar
    const todas = await lista();
    const por = (id: string) => todas.find((l) => l.id === id)!;
    expect(por(p3.id)).toMatchObject({ cumplidas: 5, pendientes: 0 });
    expect(por(p1.id)).toMatchObject({ cumplidas: 2, pendientes: 2 });
    expect(por(p2.id)).toMatchObject({ cumplidas: 0, pendientes: 6 });
    expect(por(p3.id).por_aprobar + por(p1.id).por_aprobar).toBe(4);
    expect(new Set(todas.map((l) => l.codigo)).size).toBe(todas.length);
    // v3.5 (I1): una orden (OP-0012) con sus líneas numeradas (OP-0012-1…), todas del mismo cliente.
    expect(por(p1.id).codigo).toMatch(/^OP-\d{4}-\d+$/);
    const orden = por(p1.id).orden_codigo as string;
    expect(orden).toMatch(/^OP-\d{4}$/);
    expect([p1, p2, p3].map((x) => por(x.id).orden_codigo)).toEqual([orden, orden, orden]);
    expect([p1, p2, p3].map((x) => por(x.id).linea)).toEqual([1, 2, 3]);
    expect([p1, p2, p3].map((x) => por(x.id).codigo)).toEqual([
      `${orden}-1`,
      `${orden}-2`,
      `${orden}-3`,
    ]);
  });

  it('el coordinador ajusta el código (único) y anula con motivo', async () => {
    const l = linea();
    await crear([l]);
    const otro = (await lista()).find((x) => x.id !== l.id)!.codigo as string;
    const dup = await api(`/req-lines/${l.id}`, {
      token: a.coordinador.token,
      method: 'PATCH',
      body: { codigo: otro },
    });
    expect(dup.status).toBe(409);
    expect(
      (
        await api(`/req-lines/${l.id}`, {
          token: a.coordinador.token,
          method: 'PATCH',
          body: { codigo: `ESP-${l.id.slice(-8)}` },
        })
      ).status,
    ).toBe(200);
    expect(
      (await api(`/req-lines/${l.id}/cancel`, { token: a.coordinador.token, body: {} })).status,
    ).toBe(400);
    expect(
      (
        await api(`/req-lines/${l.id}/cancel`, {
          token: a.coordinador.token,
          body: { motivo: 'error' },
        })
      ).status,
    ).toBe(200);
    expect((await lista('anulada')).some((x) => x.id === l.id)).toBe(true);
  });
});

describe('consolidado', () => {
  it('el supervisor no ve órdenes ni clientes; el coordinador sí; rojo con ≤ 5 días', async () => {
    const roja = await nuevoProducto(a, { peso_kg: 1 });
    await crear([linea({ product_id: roja.id, fecha_entrega: '2000-01-01', unidades: 3 })]);
    const sup = await (
      await api('/consolidated', { token: a.supervisor.token })
    ).json<Record<string, any>[]>();
    const coord = await (
      await api('/consolidated', { token: a.coordinador.token })
    ).json<Record<string, any>[]>();
    const fs = sup.find((f) => f.product_id === roja.id)!;
    expect(fs).toMatchObject({ pendientes: 3, semaforo: 'rojo' });
    expect(fs.lineas).toBeUndefined();
    expect(coord.find((f) => f.product_id === roja.id)!.lineas).toHaveLength(1);
    expect(sup[0]!.fecha_mas_cercana <= sup[sup.length - 1]!.fecha_mas_cercana).toBe(true);
  });
});

describe('impresión sin duplicados', () => {
  it('la segunda descarga no repite las activas; la copia no cambia estados; simultáneas son disjuntas', async () => {
    await crear([linea(), linea()]);
    const p1 = await (
      await api('/req-lines/print', { token: a.coordinador.token, body: { formato: 'pdf' } })
    ).json<any>();
    expect(p1.lineas.length).toBeGreaterThanOrEqual(2);
    expect(p1.lineas.every((l: any) => l.estado === 'activa')).toBe(true);
    const p2 = await (
      await api('/req-lines/print', { token: a.coordinador.token, body: { formato: 'excel' } })
    ).json<any>();
    expect(p2.lineas).toHaveLength(0);
    const copia = await (
      await api('/req-lines/print', {
        token: a.coordinador.token,
        body: { formato: 'pdf', copia_de_lote: p1.lote.numero },
      })
    ).json<any>();
    expect(copia.copia).toBe(true);
    expect(copia.lineas).toHaveLength(p1.lineas.length);
    await crear([linea(), linea(), linea()]);
    const [x, y] = await Promise.all([
      api('/req-lines/print', { token: a.coordinador.token, body: { formato: 'pdf' } }).then((r) =>
        r.json<any>(),
      ),
      api('/req-lines/print', { token: a.coordinador.token, body: { formato: 'pdf' } }).then((r) =>
        r.json<any>(),
      ),
    ]);
    const ids = [...x.lineas, ...y.lineas].map((l: any) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(3);
    await esperarError(
      await api('/req-lines/print', { token: a.supervisor.token, body: { formato: 'pdf' } }),
      403,
      'PERMISO_DENEGADO',
    );
  });
});

describe('asignación al cliente y devoluciones', () => {
  it('lo pendiente no se asigna; lo aprobado sí; la devolución crea su reposición y reabre la OC', async () => {
    const p = await nuevoProducto(a, { peso_kg: 3 });
    await env.DB.prepare(
      "UPDATE products SET familia3='gris', clase='cl20', version=version+1 WHERE id=?",
    )
      .bind(p.id)
      .run();
    const oc = await nuevaOrdenCompra(a, p, 5, 'CLI-DEV');
    const auto = (await lista()).find((l) => l.purchase_order_line_id === oc.linea)!;
    expect(auto).toMatchObject({ unidades: 5, cliente: 'CLI-DEV', tipo: 'normal' });
    const asignar = (cantidad: number, extra = {}) =>
      api('/po-assignments', {
        token: a.coordinador.token,
        body: { id: uuidv7(), purchase_order_line_id: oc.linea, cantidad, ...extra },
      });
    await esperarError(await asignar(5), 422, 'INVENTARIO_INSUFICIENTE');
    // colada con el producto p: 5 pendientes no se asignan; 5 aprobadas sí.
    const item = uuidv7();
    const id = uuidv7();
    await api('/pours', {
      token: a.supervisor.token,
      body: {
        id,
        client_created_at: new Date().toISOString(),
        cuba: 'hierro_300',
        familia: 'gris',
        clase: 'cl20',
        cargas: [{ tipo: 'material', clave: 'chatarra_hr', cantidad: 500, unidad: 'kg' }],
        renglones: [{ id: item, product_id: p.id, buenas: 5, malas: 0 }],
      },
    });
    await api(`/pours/${id}/close`, { token: a.supervisor.token, body: {} });
    await esperarError(await asignar(5), 422, 'INVENTARIO_INSUFICIENTE');
    await api(`/pours/${id}/decisions`, {
      token: a.coordinador.token,
      body: { decisiones: [{ id: uuidv7(), item_id: item, tipo: 'aprobar', piezas: 5 }] },
    });
    await esperarError(await asignar(6), 422, 'INVENTARIO_INSUFICIENTE');
    expect((await asignar(5)).status).toBe(201);
    const estadoOc = async () =>
      (await (await api(`/purchase-orders/${oc.id}`, { token: a.coordinador.token })).json<any>())
        .orden_compra.estado;
    expect(await estadoOc()).toBe('cerrada');
    // Devolución: tope de lo entregado, OC obligatoria, supervisor no puede.
    const dev = (cantidad: number, extra = {}) => ({
      id: uuidv7(),
      purchase_order_id: oc.id,
      product_id: p.id,
      cantidad,
      motivo: 'dimension',
      fecha: '2099-01-02',
      fecha_entrega: '2099-02-01',
      req_line_id: uuidv7(),
      ...extra,
    });
    await esperarError(
      await api('/returns', { token: a.supervisor.token, body: dev(1) }),
      403,
      'PERMISO_DENEGADO',
    );
    await esperarError(
      await api('/returns', { token: a.coordinador.token, body: dev(6) }),
      422,
      'DEVOLUCION_EXCEDE_ENTREGADO',
    );
    await esperarError(
      await api('/returns', {
        token: a.coordinador.token,
        body: { ...dev(1), purchase_order_id: undefined },
      }),
      400,
      'VALIDACION',
    );
    const d = dev(2);
    const [r1, r2] = await Promise.all([
      api('/returns', { token: a.coordinador.token, body: d }),
      api('/returns', { token: a.coordinador.token, body: dev(4) }),
    ]);
    // 2 + 4 > 5: no pueden pasar las dos.
    expect([r1.status, r2.status].filter((s) => s === 201)).toHaveLength(1);
    const exitosa = r1.status === 201 ? d : null;
    expect(await estadoOc()).toBe('parcial');
    const rep = (await lista()).find(
      (l) => l.tipo === 'devolucion' && l.purchase_order_id === oc.id,
    )!;
    expect(rep).toBeTruthy();
    expect(rep.return_id).toBeTruthy();
    if (exitosa) expect(rep.unidades).toBe(2);
    // El supervisor no ve el tipo en el consolidado.
    const sup = await (await api('/consolidated', { token: a.supervisor.token })).json<any[]>();
    expect(JSON.stringify(sup)).not.toContain('"tipo"');
  });
});

describe('interruptores y catálogos', () => {
  it('solo el administrador cambia; la fundición no se apaga', async () => {
    const put = (etapa: string, activa: boolean, token: string) =>
      api(`/stage-switches/${etapa}`, { token, method: 'PUT', body: { activa } });
    await esperarError(await put('mecanizado', true, a.coordinador.token), 403, 'PERMISO_DENEGADO');
    expect((await put('mecanizado', true, a.admin.token)).status).toBe(200);
    expect((await put('mecanizado', false, a.admin.token)).status).toBe(200);
    await esperarError(await put('fundicion', false, a.admin.token), 400, 'VALIDACION');
    const cat = await (await api('/catalogs', { token: a.supervisor.token })).json<any[]>();
    expect(cat.filter((c) => c.tipo === 'cuba')).toHaveLength(4);
    const nuevo = await api('/catalogs', {
      token: a.admin.token,
      body: { tipo: 'cuba', clave: 'hierro_800', nombre: 'Hierro 800 kg' },
    });
    expect(nuevo.status).toBe(201);
    await esperarError(
      await api('/catalogs', {
        token: a.coordinador.token,
        body: { tipo: 'cuba', clave: 'x', nombre: 'x' },
      }),
      403,
      'PERMISO_DENEGADO',
    );
  });
});

describe('datos de productos: familia y clase (v3)', () => {
  it('el coordinador clasifica, se valida la clase contra el catálogo y queda auditado', async () => {
    const p = await nuevoProducto(a, { peso_kg: 3 });
    const sin = await api('/product-classes/missing', { token: a.coordinador.token });
    expect((await sin.json<{ id: string }[]>()).some((x) => x.id === p.id)).toBe(true);
    const mala = await api(`/product-classes/${p.id}`, {
      token: a.coordinador.token,
      method: 'PUT',
      body: { familia: 'gris', clase: 'inox_304' },
    });
    await esperarError(mala, 422, 'CLASE_NO_ES_DE_FAMILIA');
    const ok = await api(`/product-classes/${p.id}`, {
      token: a.coordinador.token,
      method: 'PUT',
      body: { familia: 'gris', clase: 'cl20' },
    });
    expect(ok.status).toBe(200);
    const fila = await env.DB.prepare('SELECT familia3, clase, version FROM products WHERE id = ?')
      .bind(p.id)
      .first();
    expect(fila).toMatchObject({ familia3: 'gris', clase: 'cl20', version: 2 });
    const aud = await env.DB.prepare(
      "SELECT count(*) AS n FROM audit_log WHERE entidad_id = ? AND accion = 'producto.clasificar_clase'",
    )
      .bind(p.id)
      .first<{ n: number }>();
    expect(aud?.n).toBe(1);
    const sup = await api(`/product-classes/${p.id}`, {
      token: a.supervisor.token,
      method: 'PUT',
      body: { familia: 'gris', clase: 'cl30' },
    });
    expect(sup.status).toBe(403);
  });
});
