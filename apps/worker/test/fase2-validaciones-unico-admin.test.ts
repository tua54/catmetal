// S9 / P1: si el único admin registró el consumo, no puede validarlo y queda pendiente (el
// coordinador tampoco valida, ADR 0031). Desde la v2 solo el supervisor registra consumos: el admin
// "autor" es un supervisor ascendido a admin después de registrar. Archivo propio: cada archivo de
// pruebas tiene su propia D1, así este admin es el único de la base.
import { type ColaValidacion, uuidv7 } from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { cuerpoConsumo, escenarioOrden, registrarOk } from './fase2-consumos-helpers';
import { api, cambiarRolDirecto, esperarError, sesion } from './fase2-helpers';

describe('único admin', () => {
  it('no aprueba su propio consumo, el coordinador tampoco, y sigue en la cola como propio', async () => {
    const [autor, coordinador] = await Promise.all([
      sesion('supervisor'),
      sesion('coordinador_logistica'),
    ]);
    const { orden, material } = await escenarioOrden(coordinador, autor);
    const propio = await registrarOk(autor.token, cuerpoConsumo(orden, material));
    await cambiarRolDirecto(autor.usuario.id, 'admin');
    const admins = await env.DB.prepare(
      `SELECT count(*) AS n FROM users WHERE rol = 'admin' AND activo = 1`,
    ).first<{ n: number }>();
    expect(admins?.n).toBe(1);

    const body = { id: uuidv7(), version: 1, client_created_at: new Date().toISOString() };
    await esperarError(
      await api(`/consumptions/${propio.id}/approve`, { token: autor.token, body }),
      403,
      'AUTOAPROBACION',
    );
    await esperarError(
      await api(`/consumptions/${propio.id}/approve`, { token: coordinador.token, body }),
      403,
      'PERMISO_DENEGADO',
    );
    const cola = await (
      await api(`/validations/queue?orden=${orden}`, { token: autor.token })
    ).json<ColaValidacion>();
    expect(cola.pendientes).toBe(1);
    expect(cola.elementos[0]).toMatchObject({ id: propio.id, propio: true, estado: 'pendiente' });
  });
});
