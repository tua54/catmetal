// Etapas posteriores a la fundición detrás de su interruptor (v3, ADR 0053). Con la etapa encendida,
// el supervisor reporta las piezas que salen de ella; el trigger de la migración 0019 exige que la
// etapa esté encendida y que no salga más de lo que entró (aprobadas de las coladas, o la salida de la
// etapa anterior activa).

import { tienePermiso } from '@catmetal/shared';
import { sentenciaAuditoria } from '../auditoria/auditar';
import { ErrorApi } from '../errores';
import type { Contexto } from './contexto';
import { planSinCambios, type PlanDeEscritura } from './plan';
import { contablesPorProducto, ultimaEtapaActiva } from './requerimiento';

export async function registrarSalidaEtapa(
  ctx: Contexto,
  e: { id: string; etapa: 'mecanizado' | 'alistamiento'; product_id: string; piezas: number },
): Promise<PlanDeEscritura<{ id: string; ya_registrada: boolean }>> {
  if (!tienePermiso(ctx.actor.rol, 'produccion.reportar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  const previa = await ctx.db
    .prepare('SELECT piezas, product_id, etapa FROM stage_outputs WHERE id = ?')
    .bind(e.id)
    .first<{ piezas: number; product_id: string; etapa: string }>();
  if (previa !== null) {
    if (
      previa.piezas !== e.piezas ||
      previa.product_id !== e.product_id ||
      previa.etapa !== e.etapa
    ) {
      throw new ErrorApi('ID_DUPLICADO', { entidad: 'stage_outputs', campos: ['id'] });
    }
    return planSinCambios({ id: e.id, ya_registrada: true });
  }
  return {
    sentencias: [
      ctx.db
        .prepare(
          'INSERT INTO stage_outputs (id, etapa, product_id, piezas, registrada_por, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .bind(e.id, e.etapa, e.product_id, e.piezas, ctx.actor.id, ctx.ahora),
      sentenciaAuditoria(ctx.db, {
        entidad: 'stage_outputs',
        entidad_id: e.id,
        accion: 'etapa.salida',
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        despues: { ...e, registrada_por: ctx.actor.id, created_at: ctx.ahora },
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      }),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    respuesta: { id: e.id, ya_registrada: false },
  };
}

/** Flujo por producto: entrada (aprobadas de colada) y salida de cada etapa activa. */
export async function flujoDeEtapas(db: D1Database) {
  const contables = await contablesPorProducto(db);
  const { results: salidas } = await db
    .prepare(
      'SELECT product_id, etapa, SUM(piezas) AS n FROM stage_outputs GROUP BY product_id, etapa',
    )
    .all<{ product_id: string; etapa: string; n: number }>();
  const { results: aprobadas } = await db
    .prepare(
      `SELECT i.product_id, SUM(d.piezas) AS n FROM pour_decisions d JOIN pour_items i ON i.id = d.item_id
       WHERE d.tipo IN ('aprobar', 'recuperar') GROUP BY i.product_id`,
    )
    .all<{ product_id: string; n: number }>();
  const ids = new Set([...contables.keys(), ...salidas.map((s) => s.product_id)]);
  const sal = (id: string, etapa: string) =>
    salidas.find((s) => s.product_id === id && s.etapa === etapa)?.n ?? 0;
  return {
    ultima_etapa_activa: await ultimaEtapaActiva(db),
    productos: [...ids].map((id) => ({
      product_id: id,
      fundicion_aprobadas: aprobadas.find((a) => a.product_id === id)?.n ?? 0,
      mecanizado: sal(id, 'mecanizado'),
      alistamiento: sal(id, 'alistamiento'),
      cumple_requerimiento: contables.get(id)?.aprobadas ?? 0,
    })),
  };
}
