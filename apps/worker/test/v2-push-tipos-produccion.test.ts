// F1.3: los tipos de mutación de la producción por etapas (ADR 0034) ya son parte del contrato
// (`mutacionSchema`), pero sus comandos de dominio llegan en F3.1. Hasta entonces el push los
// responde `rechazada VALIDACION` SIN guardarlos en `sync_mutations`, para que la misma mutación
// pueda aplicarse cuando el servidor los procese. Worker real y D1 local real.
import { ID_TIPO_NOVEDAD_DIFERENCIA_RECEPCION, mutacionSchema, uuidv7 } from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { sesion } from './fase2-helpers';
import { mutacion, pushOk } from './fase3-helpers';
import type { SesionDeRol } from './permisos-helpers';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let supervisor: SesionDeRol;

beforeAll(async () => {
  supervisor = await sesion('supervisor');
});

describe('push con mutaciones de producción por etapas (antes de F3.1)', () => {
  it('se responden rechazada VALIDACION y no quedan guardadas', async () => {
    const ahora = new Date().toISOString();
    const orden = uuidv7();
    const mutaciones = [
      mutacion('etapa.reportar', {
        id: uuidv7(),
        order_id: orden,
        etapa: 'fundicion',
        tipo: 'inicio',
        client_created_at: ahora,
      }),
      mutacion('novedad_etapa.crear', {
        id: uuidv7(),
        order_id: orden,
        etapa: 'fundicion',
        tipo_id: ID_TIPO_NOVEDAD_DIFERENCIA_RECEPCION,
        cantidad: 0,
        descripcion: 'Parada de máquina',
        fotos: [],
        client_created_at: ahora,
      }),
      mutacion('novedad_etapa.corregir', {
        id: uuidv7(),
        corrige_a: uuidv7(),
        tipo_id: uuidv7(),
        cantidad: 1,
        descripcion: 'Corrección',
        fotos: [],
        client_created_at: ahora,
      }),
    ];
    // Son mutaciones válidas del contrato v3…
    for (const m of mutaciones) {
      expect(mutacionSchema.safeParse(m).success, m.tipo).toBe(true);
    }
    // …que el servidor todavía no procesa.
    const resultados = await pushOk(supervisor.token, supervisor.usuario.id, mutaciones);
    expect(resultados).toEqual(
      mutaciones.map((m, indice) => ({
        indice,
        mutation_id: m.mutation_id,
        resultado: 'rechazada',
        code: 'VALIDACION',
        message: 'Este tipo de registro todavía no se puede sincronizar.',
      })),
    );
    const guardadas = await env.DB.prepare(
      `SELECT count(*) AS n FROM sync_mutations WHERE mutation_id IN (?, ?, ?)`,
    )
      .bind(...mutaciones.map((m) => m.mutation_id))
      .first<{ n: number }>();
    expect(guardadas?.n).toBe(0);
  });
});
