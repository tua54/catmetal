/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument -- las respuestas JSON de la API se leen sin tipar en esta prueba de contrato */
// v3.1 · D2 (ADR 0063): pantalla de devoluciones del coordinador — lo disponible por producto, estado de
// reposición, evidencia opcional (foto o PDF) y permisos.
import { uuidv7 } from '@catmetal/shared';
import { env, exports } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { BASE, cabecerasCliente, ORIGEN } from './auth-helpers';
import { api, esperarError } from './fase2-helpers';
import { type Actores, crearActores, nuevaOrdenCompra, nuevoProducto } from './v2-helpers';

let a: Actores;
let p: { id: string; codigo: string };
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
