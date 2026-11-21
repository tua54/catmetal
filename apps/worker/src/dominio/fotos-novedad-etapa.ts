// Fotos de las novedades de etapa (v2, ADR 0034): mismo contrato que las evidencias de la v1. Solo
// quien registró la novedad sube la foto; el tipo se decide por magic bytes (`validarArchivo`) y el
// sha256 debe coincidir con el declarado. Marcar como subida es un UPDATE guardado por `subido = 0`
// con su auditoría condicionada a la marca de escritura (ADR 0028). B4: el Worker nunca borra
// objetos de R2.

import type { FotoNovedadEtapa, MimeEvidencia } from '@catmetal/shared';
import { nuevaMarca, porMarca, sentenciaAuditoriaCondicional } from '../auditoria/auditar';
import { ErrorApi } from '../errores';
import type { Contexto } from './contexto';
import type { PlanDeEscritura } from './plan';

export interface FilaFotoNovedadEtapa {
  id: string;
  incident_id: string;
  storage_key: string;
  mime: MimeEvidencia;
  tamano_bytes: number;
  sha256: string;
  subido: number;
  subido_at: string | null;
  created_at: string;
  updated_at: string;
  /** Autor de la novedad (único que puede subir la foto). */
  novedad_reportada_por: string;
  order_id: string;
}

export async function buscarFotoNovedadEtapa(
  db: D1Database,
  id: string,
): Promise<FilaFotoNovedadEtapa | null> {
  return db
    .prepare(
      `SELECT p.id, p.incident_id, p.storage_key, p.mime, p.tamano_bytes, p.sha256, p.subido,
         p.subido_at, p.created_at, p.updated_at,
         i.reportado_por AS novedad_reportada_por, i.order_id
       FROM incident_photos AS p JOIN stage_incidents AS i ON i.id = p.incident_id
       WHERE p.id = ?`,
    )
    .bind(id)
    .first<FilaFotoNovedadEtapa>();
}

/** La foto sin la clave de R2 (nunca sale por la API). */
export function fotoPublica(fila: FilaFotoNovedadEtapa): FotoNovedadEtapa {
  return {
    id: fila.id,
    incident_id: fila.incident_id,
    mime: fila.mime,
    tamano_bytes: fila.tamano_bytes,
    sha256: fila.sha256,
    subido: fila.subido === 1,
    subido_at: fila.subido_at,
    created_at: fila.created_at,
    updated_at: fila.updated_at,
  };
}

export function planMarcarFotoSubida(
  ctx: Contexto,
  foto: FilaFotoNovedadEtapa,
): PlanDeEscritura<FotoNovedadEtapa> {
  const marca = nuevaMarca();
  const aplicada = porMarca('incident_photos', { id: foto.id }, marca);
  const antes = fotoPublica(foto);
  const despues: FotoNovedadEtapa = {
    ...antes,
    subido: true,
    subido_at: ctx.ahora,
    updated_at: ctx.ahora,
  };
  return {
    sentencias: [
      ctx.db
        .prepare(
          'UPDATE incident_photos SET subido = 1, subido_at = ?, updated_at = ?, escritura_id = ? WHERE id = ? AND subido = 0',
        )
        .bind(ctx.ahora, ctx.ahora, marca, foto.id),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'incident_photos',
          entidad_id: foto.id,
          accion: 'foto_novedad_etapa.subida',
          order_id: foto.order_id,
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          antes: { ...antes },
          despues: { ...despues },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        aplicada,
      ),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    aplicada,
    respuesta: despues,
    siNoAplica: new ErrorApi('EVIDENCIA_YA_SUBIDA'),
  };
}
