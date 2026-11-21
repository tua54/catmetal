// Lectura de la cola de novedades de etapa (v2, ADR 0033). El administrador y el coordinador ven
// todas; el supervisor solo las que él reportó. Con fotos (sin `storage_key`) y `falta_foto`.

import {
  LIMITE_PAGINA_DEFECTO,
  type ListaNovedadesEtapa,
  type ListarNovedadesEtapaQuery,
} from '@catmetal/shared';
import type { Contexto } from './contexto';

type FilaNovedadCola = ListaNovedadesEtapa['novedades'][number];

/** `GET /stage-incidents?estado=&orden=&cursor=&limite=`. */
export async function listarNovedadesEtapa(
  ctx: Contexto,
  query: ListarNovedadesEtapaQuery,
): Promise<ListaNovedadesEtapa> {
  const limite = query.limite ?? LIMITE_PAGINA_DEFECTO;
  const soloMias = ctx.actor.rol === 'supervisor' ? ctx.actor.id : null;
  const { results } = await ctx.db
    .prepare(
      `SELECT i.id, i.order_id, i.etapa, i.tipo_id, i.cantidad, i.descripcion, i.estado, i.corrige_a,
              i.reponer_desde_inicio, i.decidida_por, i.decidida_at, i.motivo_decision,
              i.reportado_por, i.client_created_at, i.server_received_at, i.version, i.created_at,
              i.updated_at, o.codigo AS orden_codigo, t.nombre AS tipo_nombre,
              t.exige_foto AS tipo_exige_foto
       FROM stage_incidents AS i
       JOIN mfg_orders AS o ON o.id = i.order_id
       JOIN incident_types AS t ON t.id = i.tipo_id
       WHERE i.id > ?1 AND (?2 IS NULL OR i.estado = ?2) AND (?3 IS NULL OR i.order_id = ?3)
         AND (?4 IS NULL OR i.reportado_por = ?4)
       ORDER BY i.id LIMIT ?5`,
    )
    .bind(query.cursor ?? '', query.estado ?? null, query.orden ?? null, soloMias, limite + 1)
    .all<
      Omit<FilaNovedadCola, 'fotos' | 'falta_foto' | 'reponer_desde_inicio'> & {
        reponer_desde_inicio: number;
        tipo_exige_foto: number;
      }
    >();
  const pagina = results.slice(0, limite);
  const ids = pagina.map((n) => n.id);
  const fotos =
    ids.length === 0
      ? []
      : (
          await ctx.db
            .prepare(
              `SELECT id, incident_id, mime, tamano_bytes, sha256, subido, subido_at, created_at,
                      updated_at
               FROM incident_photos WHERE incident_id IN (SELECT value FROM json_each(?))
               ORDER BY created_at, id`,
            )
            .bind(JSON.stringify(ids))
            .all<Omit<FilaNovedadCola['fotos'][number], 'subido'> & { subido: number }>()
        ).results;
  const ultimo = pagina.at(-1);
  return {
    novedades: pagina.map(({ tipo_exige_foto, reponer_desde_inicio, ...n }) => {
      const suyas = fotos
        .filter((f) => f.incident_id === n.id)
        .map((f) => ({ ...f, subido: f.subido === 1 }));
      return {
        ...n,
        reponer_desde_inicio: reponer_desde_inicio === 1,
        fotos: suyas,
        falta_foto: tipo_exige_foto === 1 && suyas.length === 0,
      };
    }),
    siguiente_cursor: results.length > limite && ultimo !== undefined ? ultimo.id : null,
  };
}
