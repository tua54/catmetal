// v3 · V4 (ADR 0057): corrección de una colada cerrada con aprobación del administrador; antes y
// después; mismo mes para el supervisor; el inventario se actualiza solo al aprobar; el administrador
// ve el listado pendiente; permisos.
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access -- las respuestas JSON de la API se leen sin tipar en esta prueba de contrato */
import { uuidv7 } from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { api, esperarError } from './fase2-helpers';
import { type Actores, crearActores, nuevoProducto } from './v2-helpers';

let a: Actores;
let prod: { id: string };

async function coladaCerrada(buenas: number, aprobar = 0) {
  const id = uuidv7();
  const item = uuidv7();
  await api('/pours', {
    token: a.supervisor.token,
    body: {
      id,
      client_created_at: new Date().toISOString(),
      cuba: 'hierro_300',
      familia: 'gris',
      clase: 'cl20',
      cargas: [{ tipo: 'material', clave: 'chatarra_hr', cantidad: 800, unidad: 'kg' }],
      renglones: [{ id: item, product_id: prod.id, buenas, malas: 0 }],
    },
  });
  await api(`/pours/${id}/close`, { token: a.supervisor.token, body: {} });
  if (aprobar > 0) {
    await api(`/pours/${id}/decisions`, {
      token: a.coordinador.token,
      body: { decisiones: [{ id: uuidv7(), item_id: item, tipo: 'aprobar', piezas: aprobar }] },
    });
  }
  return { id, item };
}
const corr = (item: string, buenas: number, malas = 0) => ({
  id: uuidv7(),
  motivo: 'conteo mal digitado',
  renglones: [{ id: item, product_id: prod.id, buenas, malas }],
});

beforeAll(async () => {
  a = await crearActores();
  prod = await nuevoProducto(a, { peso_kg: 2 });
  await env.DB.prepare(
    "UPDATE products SET familia3='gris', clase='cl20', version=version+1 WHERE id=?",
  )
    .bind(prod.id)
    .run();
});

describe('corrección con aprobación', () => {
  it('queda pendiente, el administrador aprueba y los renglones cambian', async () => {
    const { id, item } = await coladaCerrada(10);
    const r = await api(`/pours/${id}/corrections`, {
      token: a.supervisor.token,
      body: corr(item, 8, 1),
    });
    expect(r.status).toBe(201);
    expect((await r.json<{ correccion_pendiente: number }>()).correccion_pendiente).toBe(1);
    expect(
      (await (await api(`/pours/${id}`, { token: a.admin.token })).json<any>()).renglones[0].buenas,
    ).toBe(10);
    await esperarError(
      await api(`/pours/${id}/corrections`, { token: a.supervisor.token, body: corr(item, 7) }),
      409,
      'CORRECCION_PENDIENTE',
    );
    const lista = await (
      await api('/pours/corrections/list', { token: a.admin.token })
    ).json<any[]>();
    const pend = lista.find((c) => c.pour_id === id);
    expect(pend.antes[0].buenas).toBe(10);
    expect(pend.despues[0].buenas).toBe(8);
    await esperarError(
      await api(`/pours/${id}/corrections/decide`, {
        token: a.coordinador.token,
        body: { aprobar: true },
      }),
      403,
      'PERMISO_DENEGADO',
    );
    const d = await api(`/pours/${id}/corrections/decide`, {
      token: a.admin.token,
      body: { aprobar: true },
    });
    expect(d.status).toBe(200);
    const p = await d.json<any>();
    expect(p.renglones[0]).toMatchObject({ buenas: 8, malas: 1 });
    expect(p.correccion_pendiente).toBe(0);
  });

  it('rechazar la deja sin cambios', async () => {
    const { id, item } = await coladaCerrada(10);
    await api(`/pours/${id}/corrections`, { token: a.supervisor.token, body: corr(item, 5) });
    const d = await api(`/pours/${id}/corrections/decide`, {
      token: a.admin.token,
      body: { aprobar: false, motivo: 'no procede' },
    });
    expect((await d.json<any>()).renglones[0].buenas).toBe(10);
  });

  it('no deja las piezas por debajo de lo ya aprobado por el coordinador', async () => {
    const { id, item } = await coladaCerrada(10, 10);
    await api(`/pours/${id}/corrections`, { token: a.supervisor.token, body: corr(item, 6) });
    await esperarError(
      await api(`/pours/${id}/corrections/decide`, {
        token: a.admin.token,
        body: { aprobar: true },
      }),
      422,
      'PIEZAS_POR_DEBAJO_DE_DECISIONES',
    );
  });

  it('fuera del mes solo el administrador; una colada abierta no se corrige', async () => {
    // Colada de un mes anterior sembrada por SQL (la fecha de una colada nunca cambia por la API).
    const id = uuidv7();
    const item = uuidv7();
    const t = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO pours (id, fecha, numero, cuba, familia, clase, sinterizacion, campana, estado, aprobacion, registrada_por,
           client_created_at, server_received_at, version, created_at, updated_at)
         VALUES (?, '2020-01-15', 1, 'hierro_300', 'gris', 'cl20', 0, 1, 'abierta', 'pendiente', ?, ?, ?, 1, ?, ?)`,
      ).bind(id, a.supervisor.usuario.id, t, t, t, t),
      env.DB.prepare(
        `INSERT INTO pour_items (id, pour_id, product_id, buenas, malas, peso_kg, created_at, updated_at)
         VALUES (?, ?, ?, 5, 0, 2, ?, ?)`,
      ).bind(item, id, prod.id, t, t),
      env.DB.prepare(
        "UPDATE pours SET estado = 'cerrada', cerrada_at = ?, version = 2, updated_at = ? WHERE id = ?",
      ).bind(t, t, id),
    ]);
    await esperarError(
      await api(`/pours/${id}/corrections`, { token: a.supervisor.token, body: corr(item, 4) }),
      422,
      'FUERA_DE_MES',
    );
    expect(
      (await api(`/pours/${id}/corrections`, { token: a.admin.token, body: corr(item, 4) })).status,
    ).toBe(201);
    const abierta = uuidv7();
    await api('/pours', {
      token: a.supervisor.token,
      body: {
        id: abierta,
        client_created_at: t,
        cuba: 'hierro_300',
        familia: 'gris',
        clase: 'cl20',
        cargas: [{ tipo: 'material', clave: 'retorno', cantidad: 10, unidad: 'kg' }],
        renglones: [],
      },
    });
    await esperarError(
      await api(`/pours/${abierta}/corrections`, {
        token: a.supervisor.token,
        body: corr(uuidv7(), 1),
      }),
      422,
      'COLADA_NO_CERRADA',
    );
  });
});
