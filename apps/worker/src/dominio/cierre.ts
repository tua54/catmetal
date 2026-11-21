// Cierre automático de órdenes de producción (v2, ADR 0036; AR-16). Una orden se cierra sola cuando
// está completa (cantidad = piezas recibidas + piezas de novedades aprobadas; sin novedades
// pendientes ni rechazadas; cada aprobada con piezas tiene su suborden) y todas sus subórdenes
// directas están cerradas. Al cerrarse una suborden puede cerrarse su padre, y así hasta la raíz.
//
// Todo va en el MISMO batch que el cambio que lo provoca: una sentencia `UPDATE` por la orden y por
// cada ancestro, de abajo hacia arriba, cada una con la condición de completitud en su `WHERE` (si
// no se cumple, no cambia nada y no hay auditoría). El trigger `mfg_orders_cierre` de la 0012 es la
// red de seguridad: repite la misma regla en SQL.

import { MAX_PROFUNDIDAD_SUBORDENES } from '@catmetal/shared';
import { nuevaMarca, porMarca, sentenciaAuditoriaCondicional } from '../auditoria/auditar';
import { ErrorApi } from '../errores';
import type { Contexto } from './contexto';

/** Orden y sus ancestros (hasta la raíz), de la orden hacia arriba. */
export async function cadenaDeOrden(db: D1Database, orderId: string): Promise<string[]> {
  const { results } = await db
    .prepare(
      `WITH RECURSIVE cadena(id, parent_id, nivel) AS (
         SELECT id, parent_id, 0 FROM mfg_orders WHERE id = ?1
         UNION ALL
         SELECT o.id, o.parent_id, cadena.nivel + 1
         FROM mfg_orders AS o JOIN cadena ON o.id = cadena.parent_id
       )
       SELECT id FROM cadena ORDER BY nivel`,
    )
    .bind(orderId)
    .all<{ id: string }>();
  return results.map((fila) => fila.id);
}

/**
 * Profundidad que tendría una suborden nueva del `padreId` (la raíz es 0, sus hijas 1…). Si pasa
 * del tope → 422 `PROFUNDIDAD_MAXIMA` (AR-16).
 */
export async function exigirProfundidadPermitida(db: D1Database, padreId: string): Promise<void> {
  const cadena = await cadenaDeOrden(db, padreId);
  // `cadena` incluye al padre: el padre está a `cadena.length - 1` de la raíz.
  if (cadena.length > MAX_PROFUNDIDAD_SUBORDENES) {
    throw new ErrorApi('PROFUNDIDAD_MAXIMA', { maximo: MAX_PROFUNDIDAD_SUBORDENES });
  }
}

const SQL_CIERRE = `
  UPDATE mfg_orders
  SET estado = 'cerrada', cerrada_at = ?1, version = version + 1, updated_at = ?1, escritura_id = ?2
  WHERE id = ?3 AND estado = 'abierta'
    AND cantidad = COALESCE((SELECT sum(r.buenas) FROM stage_reports AS r
                             WHERE r.order_id = ?3 AND r.etapa = 'recepcion'), 0)
                 + COALESCE((SELECT sum(i.cantidad) FROM stage_incidents AS i
                             WHERE i.order_id = ?3 AND i.estado = 'aprobada'), 0)
    AND NOT EXISTS (SELECT 1 FROM stage_incidents AS i
                    WHERE i.order_id = ?3 AND i.estado IN ('pendiente', 'rechazada'))
    AND NOT EXISTS (SELECT 1 FROM mfg_orders AS h WHERE h.parent_id = ?3 AND h.estado <> 'cerrada')
    AND NOT EXISTS (SELECT 1 FROM stage_incidents AS i
                    WHERE i.order_id = ?3 AND i.estado = 'aprobada' AND i.cantidad > 0
                      AND NOT EXISTS (SELECT 1 FROM mfg_orders AS h WHERE h.origen_novedad_id = i.id))`;

/**
 * Sentencias que intentan cerrar `orderId` y, en cascada, sus ancestros, para agregar al FINAL del
 * batch del cambio que las provoca. Cada cierre efectivo deja su auditoría `orden_produccion.cerrar`.
 */
export async function sentenciasDeCierre(
  ctx: Contexto,
  orderId: string,
): Promise<D1PreparedStatement[]> {
  const sentencias: D1PreparedStatement[] = [];
  for (const id of await cadenaDeOrden(ctx.db, orderId)) {
    const marca = nuevaMarca();
    sentencias.push(
      ctx.db.prepare(SQL_CIERRE).bind(ctx.ahora, marca, id),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'mfg_orders',
          entidad_id: id,
          accion: 'orden_produccion.cerrar',
          order_id: id,
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          antes: { estado: 'abierta' },
          despues: { estado: 'cerrada', cerrada_at: ctx.ahora },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        porMarca('mfg_orders', { id }, marca),
      ),
    );
  }
  return sentencias;
}
