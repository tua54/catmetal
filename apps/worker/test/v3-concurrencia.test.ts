/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument -- las respuestas JSON de la API se leen sin tipar en esta prueba de contrato */
// v3.1 · D5: concurrencia determinista. Todas las peticiones salen a la vez sobre el MISMO estado de
// partida; las invariantes valen sea cual sea el orden: devoluciones ≤ entregado, un lote de impresión
// nunca repite una orden, asignaciones al cliente ≤ inventario aprobado.
import { uuidv7 } from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { api } from './fase2-helpers';
import { type Actores, crearActores, nuevaOrdenCompra, nuevoProducto } from './v2-helpers';

let a: Actores;

async function productoConInventario(aprobadas: number) {
  const p = await nuevoProducto(a, { peso_kg: 2 });
  await env.DB.prepare(
    "UPDATE products SET familia3='gris', clase='cl20', version=version+1 WHERE id=?",
  )
    .bind(p.id)
    .run();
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
      cargas: [{ tipo: 'material', clave: 'chatarra_hr', cantidad: 500, unidad: 'kg' }],
      renglones: [{ id: item, product_id: p.id, buenas: aprobadas, malas: 0 }],
    },
  });
  expect(r.status).toBe(201);
  await api(`/pours/${id}/close`, { token: a.supervisor.token, body: {} });
  await api(`/pours/${id}/decisions`, {
    token: a.coordinador.token,
    body: { decisiones: [{ id: uuidv7(), item_id: item, tipo: 'aprobar', piezas: aprobadas }] },
  });
  return p;
}

const asignar = (linea: string, cantidad: number) =>
  api('/po-assignments', {
    token: a.coordinador.token,
    body: { id: uuidv7(), purchase_order_line_id: linea, cantidad },
  });

beforeAll(async () => {
  a = await crearActores();
});

describe('concurrencia v3', () => {
  it('dos devoluciones simultáneas no superan lo entregado', async () => {
    const p = await productoConInventario(8);
    const oc = await nuevaOrdenCompra(a, p, 8, 'CLI-CONC');
    expect((await asignar(oc.linea, 8)).status).toBe(201);
    const dev = (cantidad: number) => ({
      id: uuidv7(),
      purchase_order_id: oc.id,
      product_id: p.id,
      cantidad,
      motivo: 'dimension',
      fecha: '2099-01-02',
      fecha_entrega: '2099-02-01',
      req_line_id: uuidv7(),
    });
    const respuestas = await Promise.all([
      api('/returns', { token: a.coordinador.token, body: dev(5) }),
      api('/returns', { token: a.coordinador.token, body: dev(5) }),
    ]);
    expect(respuestas.map((r) => r.status).sort()).toEqual([201, 422]);
    const perdedora = respuestas.find((r) => r.status === 422)!;
    expect((await perdedora.json<any>()).code).toBe('DEVOLUCION_EXCEDE_ENTREGADO');
    const filas = await (
      await api(`/returns/available?purchase_order_id=${oc.id}`, { token: a.coordinador.token })
    ).json<any[]>();
    expect(filas[0]).toMatchObject({ entregado: 8, devuelto: 5, disponible: 3 });
  });

  it('dos lotes de impresión simultáneos no sacan la misma orden', async () => {
    const p = await nuevoProducto(a, { peso_kg: 1 });
    const antes = await (
      await api('/req-lines?estado=nueva', { token: a.coordinador.token })
    ).json<any[]>();
    // Se imprimen primero las que hubiera, para partir de un estado conocido: solo 4 nuevas.
    if (antes.length > 0) {
      await api('/req-lines/print', { token: a.coordinador.token, body: { formato: 'pdf' } });
    }
    const lineas = Array.from({ length: 4 }, () => ({
      id: uuidv7(),
      prioridad: 2,
      cliente: 'CLI-IMP',
      product_id: p.id,
      unidades: 5,
      fecha_entrega: '2099-01-01',
    }));
    expect((await api('/req-lines', { token: a.coordinador.token, body: { lineas } })).status).toBe(
      201,
    );
    const lotes = await Promise.all(
      [0, 1, 2].map(() =>
        api('/req-lines/print', { token: a.coordinador.token, body: { formato: 'excel' } }).then(
          (r) => r.json<any>(),
        ),
      ),
    );
    const ids = lotes.flatMap((l) => l.lineas.map((x: any) => x.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(lineas.map((l) => l.id).sort());
    const activas = await (
      await api('/req-lines?estado=activa', { token: a.coordinador.token })
    ).json<any[]>();
    expect(activas.filter((l) => lineas.some((x) => x.id === l.id))).toHaveLength(4);
  });

  it('dos asignaciones simultáneas al cliente no superan el inventario disponible', async () => {
    const p = await productoConInventario(8);
    const oc1 = await nuevaOrdenCompra(a, p, 6, 'CLI-A');
    const oc2 = await nuevaOrdenCompra(a, p, 6, 'CLI-B');
    const respuestas = await Promise.all([asignar(oc1.linea, 6), asignar(oc2.linea, 6)]);
    expect(respuestas.map((r) => r.status).sort()).toEqual([201, 422]);
    const perdedora = respuestas.find((r) => r.status === 422)!;
    expect((await perdedora.json<any>()).code).toBe('INVENTARIO_INSUFICIENTE');
    const inv = await (await api('/inventory', { token: a.coordinador.token })).json<any[]>();
    const fila = inv.find((x) => x.product_id === p.id);
    expect(fila).toBeTruthy();
    expect(fila.disponible ?? fila.aprobadas - fila.asignadas).toBe(2);
  });
});
