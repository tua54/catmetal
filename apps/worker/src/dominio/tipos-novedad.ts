// Tipos de novedad de etapa (v2, ADR 0033). Los mantiene el supervisor (y el admin). El tipo de
// sistema ("Diferencia en recepción") lo siembra la migración 0011 y no se modifica (trigger).
// El nombre se compara normalizado (sin tildes ni mayúsculas): UNIQUE en `nombre_normalizado`.

import {
  type CrearTipoNovedad,
  type EditarTipoNovedad,
  type ListaTiposNovedad,
  normalizarNombreTipoNovedad,
  type TipoNovedadEtapa,
  uuidv7,
} from '@catmetal/shared';
import {
  nuevaMarca,
  porMarca,
  sentenciaAuditoria,
  sentenciaAuditoriaCondicional,
} from '../auditoria/auditar';
import { ErrorApi } from '../errores';
import type { Contexto } from './contexto';
import type { PlanDeEscritura } from './plan';

export const COLUMNAS_TIPO_NOVEDAD =
  'id, nombre, nombre_normalizado, exige_foto, activo, sistema, creado_por, version, created_at, updated_at';

interface FilaTipoNovedad {
  id: string;
  nombre: string;
  nombre_normalizado: string;
  exige_foto: number;
  activo: number;
  sistema: number;
  creado_por: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export function tipoNovedadDe(fila: FilaTipoNovedad): TipoNovedadEtapa {
  return {
    id: fila.id,
    nombre: fila.nombre,
    exige_foto: fila.exige_foto === 1,
    activo: fila.activo === 1,
    sistema: fila.sistema === 1,
    version: fila.version,
    creado_por: fila.creado_por,
    created_at: fila.created_at,
    updated_at: fila.updated_at,
  };
}

/** `GET /incident-types`: son pocos; sin paginación. Orden estable por nombre normalizado. */
export async function listarTiposNovedad(
  db: D1Database,
  activo: boolean | undefined,
): Promise<ListaTiposNovedad> {
  const { results } = await db
    .prepare(
      `SELECT ${COLUMNAS_TIPO_NOVEDAD} FROM incident_types
       WHERE (?1 IS NULL OR activo = ?1) ORDER BY nombre_normalizado`,
    )
    .bind(activo === undefined ? null : activo ? 1 : 0)
    .all<FilaTipoNovedad>();
  return { tipos: results.map(tipoNovedadDe) };
}

/** `POST /incident-types`. Un nombre repetido (normalizado) falla por UNIQUE → 409. */
export function crearTipoNovedad(
  ctx: Contexto,
  entrada: CrearTipoNovedad,
): PlanDeEscritura<TipoNovedadEtapa> {
  const fila: FilaTipoNovedad = {
    id: uuidv7(),
    nombre: entrada.nombre,
    nombre_normalizado: normalizarNombreTipoNovedad(entrada.nombre),
    exige_foto: entrada.exige_foto ? 1 : 0,
    activo: 1,
    sistema: 0,
    creado_por: ctx.actor.id,
    version: 1,
    created_at: ctx.ahora,
    updated_at: ctx.ahora,
  };
  return {
    sentencias: [
      ctx.db
        .prepare(
          `INSERT INTO incident_types (${COLUMNAS_TIPO_NOVEDAD}) VALUES (?,?,?,?,1,0,?,1,?,?)`,
        )
        .bind(
          fila.id,
          fila.nombre,
          fila.nombre_normalizado,
          fila.exige_foto,
          fila.creado_por,
          ctx.ahora,
          ctx.ahora,
        ),
      sentenciaAuditoria(ctx.db, {
        entidad: 'incident_types',
        entidad_id: fila.id,
        accion: 'tipo_novedad.crear',
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        despues: { ...fila },
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      }),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    respuesta: tipoNovedadDe(fila),
  };
}

/** `PATCH /incident-types/:id`. Versión desactualizada → 409; el tipo de sistema → 409 (trigger). */
export async function editarTipoNovedad(
  ctx: Contexto,
  id: string,
  entrada: EditarTipoNovedad,
): Promise<PlanDeEscritura<TipoNovedadEtapa>> {
  const leido = await ctx.db
    .prepare(`SELECT ${COLUMNAS_TIPO_NOVEDAD}, escritura_id FROM incident_types WHERE id = ?`)
    .bind(id)
    .first<FilaTipoNovedad & { escritura_id: string | null }>();
  if (leido === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  const { escritura_id: marcaPrevia, ...actual } = leido;
  if (entrada.version !== actual.version) {
    throw new ErrorApi('CONFLICTO', { version_actual: actual.version });
  }
  const marca = nuevaMarca();
  const aplicada = porMarca('incident_types', { id }, marca);
  const nombre = entrada.nombre ?? actual.nombre;
  const nuevo: FilaTipoNovedad = {
    ...actual,
    nombre,
    nombre_normalizado:
      entrada.nombre === undefined
        ? actual.nombre_normalizado
        : normalizarNombreTipoNovedad(nombre),
    exige_foto: entrada.exige_foto === undefined ? actual.exige_foto : entrada.exige_foto ? 1 : 0,
    activo: entrada.activo === undefined ? actual.activo : entrada.activo ? 1 : 0,
    version: actual.version + 1,
    updated_at: ctx.ahora,
  };
  return {
    sentencias: [
      ctx.db
        .prepare(
          `UPDATE incident_types SET nombre = ?, nombre_normalizado = ?, exige_foto = ?, activo = ?,
             version = ?, updated_at = ?, escritura_id = ?
           WHERE id = ? AND version = ? AND escritura_id IS ?`,
        )
        .bind(
          nuevo.nombre,
          nuevo.nombre_normalizado,
          nuevo.exige_foto,
          nuevo.activo,
          nuevo.version,
          ctx.ahora,
          marca,
          id,
          actual.version,
          marcaPrevia,
        ),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'incident_types',
          entidad_id: id,
          accion: 'tipo_novedad.editar',
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          antes: { ...actual },
          despues: { ...nuevo },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        aplicada,
      ),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    aplicada,
    respuesta: tipoNovedadDe(nuevo),
  };
}
