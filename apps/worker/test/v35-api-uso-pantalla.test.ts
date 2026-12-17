/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument -- filas de auditoría leídas sin tipar */
// v3.5 · J10 (I9): Imprimir Pantalla, impresiones y descargas quedan en la auditoría (idempotente).
import { uuidv7 } from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { api, esperarError } from './fase2-helpers';
import { type Actores, crearActores } from './v2-helpers';

let a: Actores;
beforeAll(async () => {
  a = await crearActores();
});
const evento = (extra: Record<string, unknown> = {}) => ({
  id: uuidv7(),
  tipo: 'captura_pantalla',
  pantalla: '/informes',
  ocurrido_at: '2026-12-17T10:00:00.000Z',
  ...extra,
});

describe('registro de uso de pantalla', () => {
  it('cada rol registra su evento con usuario, pantalla y hora; repetir el id no duplica', async () => {
    for (const rol of [a.supervisor, a.coordinador, a.admin]) {
      const e = evento();
      expect((await api('/usage-events', { token: rol.token, body: e })).status).toBe(201);
      expect((await api('/usage-events', { token: rol.token, body: e })).status).toBe(201);
      const { results } = await env.DB.prepare(
        'SELECT actor_id, accion, datos_despues FROM audit_log WHERE id = ?',
      )
        .bind(e.id)
        .all<any>();
      expect(results).toHaveLength(1);
      expect(results[0].accion).toBe('uso.captura_pantalla');
      expect(results[0].actor_id).toBe(rol.usuario.id);
      expect(JSON.parse(results[0].datos_despues)).toMatchObject({
        pantalla: '/informes',
        ocurrido_at: '2026-12-17T10:00:00.000Z',
      });
    }
  });

  it('registra impresiones y descargas y rechaza tipos y horas inválidos; exige sesión', async () => {
    for (const tipo of ['impresion', 'descarga']) {
      const e = evento({ tipo, detalle: 'Informe de coladas' });
      expect((await api('/usage-events', { token: a.coordinador.token, body: e })).status).toBe(
        201,
      );
    }
    await esperarError(
      await api('/usage-events', { token: a.admin.token, body: evento({ tipo: 'otra' }) }),
      400,
      'VALIDACION',
    );
    await esperarError(
      await api('/usage-events', { token: a.admin.token, body: evento({ ocurrido_at: 'ayer' }) }),
      400,
      'VALIDACION',
    );
    expect((await api('/usage-events', { body: evento() })).status).toBe(401);
  });
});
