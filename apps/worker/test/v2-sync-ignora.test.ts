// F1.2 (ADR 0030 y 0034): el pull y el snapshot del módulo de consumo ignoran las entidades de la
// v2 (las sirve el tablero de planta). Sus filas de auditoría llevan `order_id` = la orden de
// producción (sin FK, migración 0003): no deben llegar a ninguna tablet ni revocar nada, y el
// cursor del pull avanza por encima de ellas. Worker real, sesiones reales y D1 local real.
import { ENTIDADES_SYNC, uuidv7 } from '@catmetal/shared';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { sesion, type SesionDeRol, ultimoSeq } from './fase2-helpers';
import { crearAuditoria } from './fixtures-db';
import { pullTodo, snapshotCompleto } from './fase3-helpers';
import { crearNovedad, crearTipo, crearEscena, producir } from './v2-fixtures';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const ENTIDADES_V2 = [
  'products',
  'incident_types',
  'mfg_orders',
  'stage_reports',
  'stage_incidents',
  'incident_photos',
  'purchase_orders',
  'purchase_order_lines',
  'po_allocations',
  'corrections',
  'import_batches',
  'import_rows',
];

let sesiones: SesionDeRol[] = [];

beforeAll(async () => {
  sesiones = await Promise.all([
    sesion('supervisor'),
    sesion('coordinador_logistica'),
    sesion('admin'),
  ]);
});

describe('pull y snapshot del módulo de consumo frente a la v2', () => {
  it('las entidades v2 no están en ENTIDADES_SYNC', () => {
    for (const entidad of ENTIDADES_V2) {
      expect(ENTIDADES_SYNC as readonly string[]).not.toContain(entidad);
    }
  });

  it('el pull no entrega filas v2 a ningún rol y el cursor pasa por encima de ellas', async () => {
    const cursor = await ultimoSeq();
    const e = await crearEscena({ cantidad: 50 });
    await producir(e.orden, 'fundicion', 10, e.a.supervisor);
    const novedad = await crearNovedad(
      e.orden,
      'fundicion',
      await crearTipo(e.a.supervisor),
      2,
      e.a.supervisor,
    );
    // Auditoría como la escribirá la API v2 (F2): una fila por entidad, con la orden de producción.
    for (const [entidad, entidadId] of [
      ['products', e.producto.id],
      ['mfg_orders', e.orden],
      ['stage_incidents', novedad],
      ['corrections', uuidv7()],
    ] as const) {
      await crearAuditoria({
        entidad,
        entidad_id: entidadId,
        accion: `${entidad}.prueba`,
        order_id: entidad === 'products' ? null : e.orden,
        datos_despues: JSON.stringify({ id: entidadId }),
      });
    }
    const final = await ultimoSeq();
    expect(final).toBeGreaterThan(cursor);
    for (const s of sesiones) {
      const { cambios, cursor: alcanzado } = await pullTodo(s.token, cursor);
      expect(
        cambios.filter((c) => ENTIDADES_V2.includes(c.entidad)),
        s.usuario.rol,
      ).toEqual([]);
      expect(alcanzado, s.usuario.rol).toBeGreaterThanOrEqual(final);
    }
  });

  it('el snapshot inicial no trae entidades v2', async () => {
    await crearEscena();
    for (const s of sesiones) {
      const { entidades } = await snapshotCompleto(s.token, 'alcance=inicial');
      const nombres = new Set(entidades.map((x) => x.entidad));
      for (const entidad of ENTIDADES_V2) {
        expect(nombres.has(entidad), `${s.usuario.rol}: ${entidad}`).toBe(false);
      }
    }
  });
});
