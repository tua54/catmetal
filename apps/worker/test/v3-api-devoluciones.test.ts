/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return -- las respuestas JSON de la API se leen sin tipar en esta prueba de contrato */
// v3.1 · D2 (ADR 0063): pantalla de devoluciones del coordinador — lo disponible por producto, estado de
// reposición, evidencia opcional (foto o PDF) y permisos.
import { uuidv7 } from '@catmetal/shared';
import { env, exports } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { BASE, cabecerasCliente, ORIGEN } from './auth-helpers';
import { api, esperarError } from './fase2-helpers';
import { type Actores, crearActores, nuevaOrdenCompra, nuevoProducto } from './v2-helpers';

let a: Actores;
let p: Awaited<ReturnType<typeof nuevoProducto>>;
let oc: { id: string; linea: string };

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const PDF = new TextEncoder().encode('%PDF-1.4 prueba');

const devolucion = (cantidad: number) => ({
  id: uuidv7(),
  purchase_order_id: oc.id,
  product_id: p.id,
  cantidad,
  motivo: 'dimension',
  fecha: '2099-01-02',
  fecha_entrega: '2099-02-01',
  req_line_id: uuidv7(),
});
const subir = (id: string, bytes: Uint8Array, tipo: string, token = a.coordinador.token) => {
  const headers = cabecerasCliente({ Origin: ORIGEN });
  headers.set('Content-Type', tipo);
  headers.set('Authorization', `Bearer ${token}`);
  return exports.default.fetch(
    new Request(`${BASE}/api/v1/returns/${id}/evidence`, {
      method: 'PUT',
      headers,
      body: bytes as BodyInit,
    }),
  );
};

beforeAll(async () => {
  a = await crearActores();
  p = await nuevoProducto(a, { peso_kg: 2 });
  await env.DB.prepare(
    "UPDATE products SET familia3='gris', clase='cl20', version=version+1 WHERE id=?",
  )
    .bind(p.id)
    .run();
  oc = await nuevaOrdenCompra(a, p, 10, 'CLI-D2');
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
      renglones: [{ id: item, product_id: p.id, buenas: 10, malas: 0 }],
    },
  });
  await api(`/pours/${id}/close`, { token: a.supervisor.token, body: {} });
  await api(`/pours/${id}/decisions`, {
    token: a.coordinador.token,
    body: { decisiones: [{ id: uuidv7(), item_id: item, tipo: 'aprobar', piezas: 10 }] },
  });
  const r = await api('/po-assignments', {
    token: a.coordinador.token,
    body: { id: uuidv7(), purchase_order_line_id: oc.linea, cantidad: 8 },
  });
  expect(r.status).toBe(201);
});

describe('GET /returns/available', () => {
  it('muestra lo entregado, lo ya devuelto y lo disponible por producto de la orden', async () => {
    const ruta = `/returns/available?purchase_order_id=${oc.id}`;
    let filas = await (await api(ruta, { token: a.coordinador.token })).json<any[]>();
    expect(filas).toEqual([
      expect.objectContaining({ product_id: p.id, entregado: 8, devuelto: 0, disponible: 8 }),
    ]);
    expect(
      (await api('/returns', { token: a.coordinador.token, body: devolucion(3) })).status,
    ).toBe(201);
    filas = await (await api(ruta, { token: a.admin.token })).json<any[]>();
    expect(filas[0]).toMatchObject({ entregado: 8, devuelto: 3, disponible: 5 });
  });
  it('el supervisor no lo ve y la orden es obligatoria', async () => {
    await esperarError(
      await api(`/returns/available?purchase_order_id=${oc.id}`, { token: a.supervisor.token }),
      403,
      'PERMISO_DENEGADO',
    );
    expect((await api('/returns/available', { token: a.coordinador.token })).status).toBe(400);
  });
});

describe('lista y evidencia', () => {
  it('la lista trae el estado de reposición (pendiente, parcial, repuesta) y si hay evidencia', async () => {
    const d = devolucion(2);
    expect((await api('/returns', { token: a.coordinador.token, body: d })).status).toBe(201);
    const lista = () =>
      api('/returns', { token: a.coordinador.token }).then((r) => r.json<any[]>());
    const mia = async () => (await lista()).find((x) => x.id === d.id);
    expect(await mia()).toMatchObject({
      reposicion: 'pendiente',
      repuestas: 0,
      tiene_evidencia: 0,
    });
    // Evidencia: PNG y PDF válidos, tipo falso rechazado, una sola vez.
    await esperarError(await subir(d.id, PDF, 'image/png'), 415, 'EVIDENCIA_TIPO_INVALIDO');
    expect((await subir(d.id, PNG, 'image/png')).status).toBe(200);
    await esperarError(await subir(d.id, PDF, 'application/pdf'), 409, 'EVIDENCIA_YA_SUBIDA');
    expect((await mia()).tiene_evidencia).toBe(1);
    const bajada = await api(`/returns/${d.id}/evidence`, { token: a.admin.token });
    expect(bajada.status).toBe(200);
    expect(bajada.headers.get('Content-Type')).toBe('image/png');
    expect(new Uint8Array(await bajada.arrayBuffer())).toEqual(PNG);
    const otra = devolucion(1);
    await api('/returns', { token: a.coordinador.token, body: otra });
    expect((await subir(otra.id, PDF, 'application/pdf')).status).toBe(200);
  });
  it('solo el coordinador sube; el supervisor no descarga', async () => {
    const d = devolucion(1);
    await api('/returns', { token: a.coordinador.token, body: d });
    await esperarError(await subir(d.id, PNG, 'image/png', a.admin.token), 403, 'PERMISO_DENEGADO');
    await esperarError(
      await api(`/returns/${d.id}/evidence`, { token: a.supervisor.token }),
      403,
      'PERMISO_DENEGADO',
    );
    await esperarError(
      await api(`/returns/${d.id}/evidence`, { token: a.coordinador.token }),
      404,
      'NO_ENCONTRADO',
    );
  });
});

// v3.5 · J3 (I5): devolución por cliente con varios productos en una sola devolución.
async function entregar(producto: { id: string }, cliente: string, cantidad: number) {
  await env.DB.prepare(
    "UPDATE products SET familia3='gris', clase='cl20', version=version+1 WHERE id=?",
  )
    .bind(producto.id)
    .run();
  const orden = await nuevaOrdenCompra(a, producto as never, cantidad, cliente);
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
      renglones: [{ id: item, product_id: producto.id, buenas: cantidad, malas: 0 }],
    },
  });
  await api(`/pours/${id}/close`, { token: a.supervisor.token, body: {} });
  await api(`/pours/${id}/decisions`, {
    token: a.coordinador.token,
    body: { decisiones: [{ id: uuidv7(), item_id: item, tipo: 'aprobar', piezas: cantidad }] },
  });
  const r = await api('/po-assignments', {
    token: a.coordinador.token,
    body: { id: uuidv7(), purchase_order_line_id: orden.linea, cantidad },
  });
  expect(r.status).toBe(201);
  return orden;
}

describe('devolución por cliente con varios productos (I5)', () => {
  const cliente = `CLI-I5-${uuidv7().slice(-8)}`;
  let pa: Awaited<ReturnType<typeof nuevoProducto>>;
  let pb: Awaited<ReturnType<typeof nuevoProducto>>;
  let ocA: { id: string; linea: string };
  let ocB: { id: string; linea: string };
  const grupo = (lineas: { oc: { id: string }; p: { id: string }; n: number }[]) => ({
    id: uuidv7(),
    motivo: 'dimension',
    fecha: '2099-01-02',
    fecha_entrega: '2099-02-01',
    observacion: 'Llegaron con rebaba',
    lineas: lineas.map((l) => ({
      id: uuidv7(),
      purchase_order_id: l.oc.id,
      product_id: l.p.id,
      cantidad: l.n,
      req_line_id: uuidv7(),
    })),
  });

  beforeAll(async () => {
    pa = await nuevoProducto(a, { peso_kg: 2 });
    pb = await nuevoProducto(a, { peso_kg: 3 });
    ocA = await entregar(pa, cliente, 6);
    ocB = await entregar(pb, cliente, 4);
  });

  it('lista los clientes y lo entregado a un cliente, por producto y orden', async () => {
    const clientes = await (
      await api('/returns/customers', { token: a.coordinador.token })
    ).json<string[]>();
    expect(clientes).toContain(cliente);
    const filas = await (
      await api(`/returns/available?cliente=${encodeURIComponent(cliente)}`, {
        token: a.coordinador.token,
      })
    ).json<any[]>();
    expect(filas.map((f) => [f.codigo, f.purchase_order_id, f.entregado, f.disponible])).toEqual(
      [
        [pa.codigo, ocA.id, 6, 6],
        [pb.codigo, ocB.id, 4, 4],
      ].sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
    );
    expect(filas[0]).toHaveProperty('descripcion');
    await esperarError(
      await api(`/returns/available?cliente=X&purchase_order_id=${ocA.id}`, {
        token: a.coordinador.token,
      }),
      400,
      'VALIDACION',
    );
  });

  it('una devolución con dos productos crea dos líneas, una reposición por línea y se anula completa', async () => {
    const g = grupo([
      { oc: ocA, p: pa, n: 2 },
      { oc: ocB, p: pb, n: 1 },
    ]);
    const r = await api('/returns/group', { token: a.coordinador.token, body: g });
    expect(r.status).toBe(201);
    expect((await r.json<any>()).lineas).toHaveLength(2);
    // v3.5 (I1): la reposición es UNA orden de producción con una línea por producto devuelto.
    const reqs = (
      await (await api('/req-lines', { token: a.coordinador.token })).json<any[]>()
    ).filter((x) => g.lineas.some((l) => l.req_line_id === x.id));
    expect(reqs).toHaveLength(2);
    expect(new Set(reqs.map((x) => x.orden_codigo)).size).toBe(1);
    expect(reqs.map((x) => x.linea).sort()).toEqual([1, 2]);
    expect(reqs.every((x) => x.tipo === 'devolucion')).toBe(true);
    // Repetir con el mismo id es idempotente.
    expect((await api('/returns/group', { token: a.coordinador.token, body: g })).status).toBe(200);
    const lista = (
      await (await api('/returns', { token: a.coordinador.token })).json<any[]>()
    ).filter((d) => d.group_id === g.id);
    expect(lista.map((d) => d.cantidad).sort()).toEqual([1, 2]);
    expect(lista.every((d) => d.observacion === 'Llegaron con rebaba' && d.req_line_id)).toBe(true);
    // Una sola evidencia para toda la devolución.
    const subir = await exports.default.fetch(
      new Request(`${BASE}/api/v1/returns/${g.lineas[0]!.id}/evidence`, {
        method: 'PUT',
        headers: (() => {
          const h = cabecerasCliente({ Origin: ORIGEN });
          h.set('Content-Type', 'image/png');
          h.set('Authorization', `Bearer ${a.coordinador.token}`);
          return h;
        })(),
        body: PNG as BodyInit,
      }),
    );
    expect(subir.status).toBe(200);
    const otra = await api('/returns', { token: a.coordinador.token });
    expect(
      (await otra.json<any[]>())
        .filter((d) => d.group_id === g.id)
        .every((d) => d.tiene_evidencia === 1),
    ).toBe(true);
    // Anular completa: todas las líneas quedan anuladas con el mismo motivo.
    const an = await api(`/returns/${g.lineas[1]!.id}/cancel`, {
      token: a.coordinador.token,
      body: { motivo: 'Error de digitación', completa: true },
    });
    expect(an.status).toBe(200);
    const despues = (
      await (await api('/returns', { token: a.coordinador.token })).json<any[]>()
    ).filter((d) => d.group_id === g.id);
    expect(despues.every((d) => d.estado === 'anulada')).toBe(true);
  });

  it('si una línea pasa de lo entregado no se guarda ninguna (todo o nada)', async () => {
    const g = grupo([
      { oc: ocA, p: pa, n: 1 },
      { oc: ocB, p: pb, n: 99 },
    ]);
    await esperarError(
      await api('/returns/group', { token: a.coordinador.token, body: g }),
      422,
      'DEVOLUCION_EXCEDE_ENTREGADO',
    );
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM customer_returns WHERE group_id = ?')
      .bind(g.id)
      .first<{ n: number }>();
    expect(n?.n).toBe(0);
  });

  it('líneas de clientes distintos, o con producto ajeno a la orden, se rechazan', async () => {
    const otraOc = await nuevaOrdenCompra(a, pa, 1, 'OTRO-CLIENTE');
    await esperarError(
      await api('/returns/group', {
        token: a.coordinador.token,
        body: grupo([
          { oc: ocA, p: pa, n: 1 },
          { oc: otraOc, p: pa, n: 1 },
        ]),
      }),
      400,
      'VALIDACION',
    );
    await esperarError(
      await api('/returns/group', {
        token: a.coordinador.token,
        body: grupo([{ oc: ocA, p: pb, n: 1 }]),
      }),
      422,
      'DEVOLUCION_PRODUCTO_NO_ES_DE_LA_ORDEN',
    );
  });

  it('dos devoluciones simultáneas del mismo producto no pasan de lo entregado', async () => {
    const [r1, r2] = await Promise.all([
      api('/returns/group', {
        token: a.coordinador.token,
        body: grupo([{ oc: ocB, p: pb, n: 3 }]),
      }),
      api('/returns/group', {
        token: a.coordinador.token,
        body: grupo([{ oc: ocB, p: pb, n: 3 }]),
      }),
    ]);
    expect([r1.status, r2.status].filter((s) => s === 201)).toHaveLength(1);
  });

  it('el supervisor no puede registrar devoluciones', async () => {
    await esperarError(
      await api('/returns/group', {
        token: a.supervisor.token,
        body: grupo([{ oc: ocA, p: pa, n: 1 }]),
      }),
      403,
      'PERMISO_DENEGADO',
    );
  });
});
