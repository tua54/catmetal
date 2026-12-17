/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call -- las respuestas JSON de la API se leen sin tipar en esta prueba de contrato */
// v3.1 · D4 (ADR 0064): filtros del informe del administrador (familia, clase, cuba, producto, cliente),
// serie por mes y marca de «cambios pendientes».
import { diaBogota, uuidv7 } from '@catmetal/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { api, esperarError } from './fase2-helpers';
import { type Actores, crearActores, nuevaOrdenCompra, nuevoProducto } from './v2-helpers';

let a: Actores;
let p1: Awaited<ReturnType<typeof nuevoProducto>>;
let p2: Awaited<ReturnType<typeof nuevoProducto>>;
const hoy = diaBogota(new Date().toISOString());
const mes = hoy.slice(0, 7);

async function colada(cuba: string, clase: string, productId: string, buenas: number, malas = 0) {
  const id = uuidv7();
  const item = uuidv7();
  const r = await api('/pours', {
    token: a.supervisor.token,
    body: {
      id,
      client_created_at: new Date().toISOString(),
      cuba,
      familia: 'gris',
      clase,
      cargas: [{ tipo: 'material', clave: 'chatarra_hr', cantidad: 400, unidad: 'kg' }],
      renglones: [{ id: item, product_id: productId, buenas, malas }],
    },
  });
  expect(r.status).toBe(201);
  await api(`/pours/${id}/close`, { token: a.supervisor.token, body: {} });
  await api(`/pours/${id}/decisions`, {
    token: a.coordinador.token,
    body: { decisiones: [{ id: uuidv7(), item_id: item, tipo: 'aprobar', piezas: buenas }] },
  });
  return id;
}
const informe = async (qs = '') =>
  (await (
    await api(`/reports/v3?desde=${mes}-01&hasta=${hoy}${qs}`, { token: a.admin.token })
  ).json()) as any;

beforeAll(async () => {
  a = await crearActores();
  p1 = await nuevoProducto(a, { peso_kg: 2 });
  p2 = await nuevoProducto(a, { peso_kg: 5 });
  for (const p of [p1, p2]) {
    await nuevaOrdenCompra(a, p, 1, 'CLI-FIL');
  }
});

describe('GET /reports/v3 con filtros', () => {
  it('filtra por cuba, clase, familia y producto, y trae la serie por mes', async () => {
    const c1 = await colada('hierro_300', 'cl20', p1.id, 10);
    const c2 = await colada('hierro_500', 'cl30', p2.id, 4);
    const todo = await informe();
    const ids = todo.por_colada.map((c: any) => c.id);
    expect(ids).toEqual(expect.arrayContaining([c1, c2]));
    expect(todo.por_mes.find((m: any) => m.mes === mes)).toMatchObject({ coladas: ids.length });

    const porCuba = await informe('&cuba=hierro_500');
    expect(porCuba.por_colada.map((c: any) => c.id)).toEqual([c2]);
    expect(porCuba.por_cuba).toEqual([expect.objectContaining({ cuba: 'hierro_500', coladas: 1 })]);

    const porClase = await informe('&clase=cl20');
    expect(porClase.por_colada.map((c: any) => c.id)).toEqual([c1]);

    const porProducto = await informe(`&producto=${p2.codigo}`);
    expect(porProducto.por_colada.map((c: any) => c.id)).toEqual([c2]);
    expect(porProducto.por_producto.map((x: any) => x.codigo)).toEqual([p2.codigo]);

    const vacio = await informe('&familia=aceros');
    expect(vacio.por_colada).toEqual([]);
    expect(vacio.total.coladas).toBe(0);
  });

  it('v3.5 (I6): por producto trae kg malos y el % bueno y % malo sobre lo producido', async () => {
    const prod = await nuevoProducto(a, { peso_kg: 4 });
    await colada('hierro_300', 'cl20', prod.id, 8, 2);
    const r = await informe(`&producto=${prod.codigo}`);
    expect(r.por_producto).toHaveLength(1);
    expect(r.por_producto[0]).toMatchObject({
      buenas: 8,
      malas: 2,
      kg_buenos: 32,
      kg_malos: 8,
      pct_buenas: 80,
      pct_malas: 20,
    });
  });

  it('las coladas con una corrección pendiente se marcan', async () => {
    const id = await colada('hierro_300', 'cl20', p1.id, 6);
    const r = await api(`/pours/${id}/corrections`, {
      token: a.supervisor.token,
      body: {
        id: uuidv7(),
        motivo: 'Conteo',
        renglones: [],
      },
    });
    // Sin renglones es inválido; con el renglón real se acepta.
    expect(r.status).toBe(400);
    const det = await (await api(`/pours/${id}`, { token: a.supervisor.token })).json<any>();
    const ok = await api(`/pours/${id}/corrections`, {
      token: a.supervisor.token,
      body: {
        id: uuidv7(),
        motivo: 'Conteo',
        renglones: [{ id: det.renglones[0].id, product_id: p1.id, buenas: 7, malas: 0 }],
      },
    });
    expect(ok.status).toBe(201);
    const inf = await informe();
    expect(inf.por_colada.find((c: any) => c.id === id).cambios_pendientes).toBe(true);
  });

  it('un filtro inválido o un rol sin permiso se rechazan; el cliente filtra las devoluciones', async () => {
    expect((await api('/reports/v3?familia=plata', { token: a.admin.token })).status).toBe(400);
    await esperarError(
      await api('/reports/v3', { token: a.coordinador.token }),
      403,
      'PERMISO_DENEGADO',
    );
    const dev = await api(`/reports/returns?desde=${mes}-01&hasta=${hoy}&cliente=NINGUNO`, {
      token: a.coordinador.token,
    });
    expect(dev.status).toBe(200);
    expect(((await dev.json()) as any).piezas_devueltas).toBe(0);
  });
});
