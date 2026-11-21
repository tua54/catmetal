// Lectura de novedades de etapa (v2, ADR 0033, 0034): la cola del administrador y las novedades
// rechazadas que el autor debe corregir (tablero de planta). El administrador y el coordinador ven
// todas; el supervisor solo las que él reportó. Con fotos (sin `storage_key`) y `falta_foto`.

import {
  LIMITE_PAGINA_DEFECTO,
  type ListaNovedadesEtapa,
  type ListarNovedadesEtapaQuery,
  type NovedadEtapa,
} from '@catmetal/shared';
import type { Contexto } from './contexto';

type FilaNovedadCola = ListaNovedadesEtapa['novedades'][number];

type FilaCruda = Omit<FilaNovedadCola, 'fotos' | 'falta_foto' | 'reponer_desde_inicio'> & {
  reponer_desde_inicio: number;
  tipo_exige_foto: number;
};

const SELECT_NOVEDAD = `SELECT i.id, i.order_id, i.etapa, i.tipo_id, i.cantidad, i.descripcion,
    i.estado, i.corrige_a, i.reponer_desde_inicio, i.decidida_por, i.decidida_at, i.motivo_decision,
    i.reportado_por, i.client_created_at, i.server_received_at, i.version, i.created_at,
    i.updated_at, o.codigo AS orden_codigo, t.nombre AS tipo_nombre, t.exige_foto AS tipo_exige_foto
  FROM stage_incidents AS i
  JOIN mfg_orders AS o ON o.id = i.order_id
  JOIN incident_types AS t ON t.id = i.tipo_id`;

/** Agrega las fotos y la marca derivada `falta_foto` a las filas leídas. */
async function hidratar(db: D1Database, filas: readonly FilaCruda[]): Promise<FilaNovedadCola[]> {
  const ids = filas.map((n) => n.id);
  const fotos =
    ids.length === 0
      ? []
      : (
          await db
            .prepare(
              `SELECT id, incident_id, mime, tamano_bytes, sha256, subido, subido_at, created_at,
                      updated_at
               FROM incident_photos WHERE incident_id IN (SELECT value FROM json_each(?))
               ORDER BY created_at, id`,
            )
            .bind(JSON.stringify(ids))
            .all<Omit<FilaNovedadCola['fotos'][number], 'subido'> & { subido: number }>()
        ).results;
  return filas.map(({ tipo_exige_foto, reponer_desde_inicio, ...n }) => {
    const suyas = fotos
      .filter((f) => f.incident_id === n.id)
      .map((f) => ({ ...f, subido: f.subido === 1 }));
    return {
      ...n,
      reponer_desde_inicio: reponer_desde_inicio === 1,
      fotos: suyas,
      falta_foto: tipo_exige_foto === 1 && suyas.length === 0,
    };
  });
}

/** `GET /stage-incidents?estado=&orden=&cursor=&limite=`. */
export async function listarNovedadesEtapa(
  ctx: Contexto,
  query: ListarNovedadesEtapaQuery,
): Promise<ListaNovedadesEtapa> {
  const limite = query.limite ?? LIMITE_PAGINA_DEFECTO;
  const soloMias = ctx.actor.rol === 'supervisor' ? ctx.actor.id : null;
  const { results } = await ctx.db
    .prepare(
      `${SELECT_NOVEDAD}
       WHERE i.id > ?1 AND (?2 IS NULL OR i.estado = ?2) AND (?3 IS NULL OR i.order_id = ?3)
         AND (?4 IS NULL OR i.reportado_por = ?4)
       ORDER BY i.id LIMIT ?5`,
    )
    .bind(query.cursor ?? '', query.estado ?? null, query.orden ?? null, soloMias, limite + 1)
    .all<FilaCruda>();
  const pagina = results.slice(0, limite);
  const ultimo = pagina.at(-1);
  return {
    novedades: await hidratar(ctx.db, pagina),
    siguiente_cursor: results.length > limite && ultimo !== undefined ? ultimo.id : null,
  };
}

/**
 * Novedades RECHAZADAS del propio usuario que todavía puede corregir (sin una novedad que ya las
 * corrija), para el tablero de planta. Un tope de 100: si hubiera más, quedan las más antiguas por
 * corregir en la siguiente actualización.
 */
export async function novedadesPorCorregir(ctx: Contexto): Promise<NovedadEtapa[]> {
  const { results } = await ctx.db
    .prepare(
      `${SELECT_NOVEDAD}
       WHERE i.estado = 'rechazada' AND i.reportado_por = ?
         AND NOT EXISTS (SELECT 1 FROM stage_incidents AS c WHERE c.corrige_a = i.id)
       ORDER BY i.id LIMIT 100`,
    )
    .bind(ctx.actor.id)
    .all<FilaCruda>();
  const hidratadas = await hidratar(ctx.db, results);
  // Sin los campos de la cola del administrador (`orden_codigo`, `tipo_nombre`).
  return hidratadas.map((n) => ({
    id: n.id,
    order_id: n.order_id,
    etapa: n.etapa,
    tipo_id: n.tipo_id,
    cantidad: n.cantidad,
    descripcion: n.descripcion,
    estado: n.estado,
    corrige_a: n.corrige_a,
    reponer_desde_inicio: n.reponer_desde_inicio,
    decidida_por: n.decidida_por,
    decidida_at: n.decidida_at,
    motivo_decision: n.motivo_decision,
    reportado_por: n.reportado_por,
    client_created_at: n.client_created_at,
    server_received_at: n.server_received_at,
    version: n.version,
    created_at: n.created_at,
    updated_at: n.updated_at,
    fotos: n.fotos,
    falta_foto: n.falta_foto,
  }));
}
