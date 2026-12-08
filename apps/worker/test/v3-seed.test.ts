// El seed v3 se aplica a la D1 real con todos sus triggers (decisiones, cierre, asignación, devolución):
// si viola una invariante, falla aquí. Es idempotente.
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { USUARIOS_SEED, construirSqlV2 } from '../../../scripts/seed-v2.mjs';
import { construirSqlV3 } from '../../../scripts/seed-v3.mjs';

const AHORA = new Date('2026-12-08T12:00:00.000Z');

async function n(sql: string): Promise<number> {
  return (await env.DB.prepare(sql).first<{ n: number }>())!.n;
}

describe('seed v3', () => {
  it('deja la escena de la colada, el requerimiento y la devolución, y es idempotente', async () => {
    const roles = {
      [USUARIOS_SEED.admin]: 'admin',
      [USUARIOS_SEED.coordinador]: 'coordinador_logistica',
      [USUARIOS_SEED.supervisor1]: 'supervisor',
      [USUARIOS_SEED.supervisor2]: 'supervisor',
    };
    const t = AHORA.toISOString();
    await env.DB.batch(
      Object.entries(roles).map(([id, rol]) =>
        env.DB.prepare(
          'INSERT INTO users (id, nombre, email, password_hash, rol, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ).bind(
          id,
          `Usuario ${rol}`,
          `${id}@catmetal.test`,
          'pbkdf2-sha256$100000$c2Fs$aGFzaA',
          rol,
          t,
          t,
        ),
      ),
    );
    await env.DB.batch(construirSqlV2(AHORA).sentencias.map((q: string) => env.DB.prepare(q)));
    for (let vuelta = 0; vuelta < 2; vuelta += 1) {
      await env.DB.batch(construirSqlV3(AHORA).sentencias.map((q) => env.DB.prepare(q)));
      expect(await n('SELECT count(*) AS n FROM pours')).toBe(4);
      expect(await n("SELECT count(*) AS n FROM pours WHERE aprobacion = 'aprobada'")).toBe(3);
      expect(await n('SELECT count(DISTINCT familia) AS n FROM pours')).toBe(3);
      expect(await n('SELECT count(*) AS n FROM pours WHERE sinterizacion = 1')).toBe(1);
      expect(
        await n("SELECT count(*) AS n FROM pour_decisions WHERE tipo IN ('reproceso', 'rechazo')"),
      ).toBe(2);
      expect(await n('SELECT count(*) AS n FROM req_lines')).toBe(4);
      expect(await n('SELECT count(*) AS n FROM customer_returns')).toBe(1);
      expect(await n('SELECT sum(cantidad) AS n FROM po_assignments WHERE reposicion = 1')).toBe(2);
      expect(
        await n(
          "SELECT count(*) AS n FROM audit_log WHERE accion = 'seed' AND entidad IN ('pours', 'req_lines', 'customer_returns')",
        ),
      ).toBe(9);
    }
  });
});
