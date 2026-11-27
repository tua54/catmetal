// Decisiones del administrador sobre las novedades de etapa (v2, ADR 0033; R7, R8, R9).
//
// - Solo el admin decide (`novedades.decidir`) y nunca sobre lo suyo (`AUTOAPROBACION`).
// - Aprobar una novedad con piezas crea, en el MISMO batch, su suborden ligada: nace abierta, con la
//   cantidad de la novedad, la copia del producto del padre, la misma raíz y la ruta que fija
//   `rutaDeSuborden` (E-02: ruta y código se calculan aquí, no en SQL). El código es
//   `<padre>-S<n>`, con `n` calculado DENTRO del INSERT (dos aprobaciones simultáneas del mismo
//   padre no repiten número). `UNIQUE(origen_novedad_id)` impide dos subórdenes por novedad.
// - Rechazar exige motivo; las piezas siguen detenidas hasta que el autor corrija (ADR 0033).
// - Después de decidir se intenta el cierre automático en cascada (`dominio/cierre.ts`).
// - La decisión guarda con la `version` de la novedad que vio el administrador (si cambió → 409) y
//   con `estado = 'pendiente'` (si otro ya decidió → 409 `NOVEDAD_NO_PENDIENTE`).

import {
  type AprobarNovedadEtapa,
  codigoDeSuborden,
  type Etapa,
  type RechazarNovedadEtapa,
  rutaDeSuborden,
  type Ruta,
  uuidv7,
} from '@catmetal/shared';
import {
  MARCADOR_CONDICION,
  nuevaMarca,
  porMarca,
  sentenciaAuditoriaCondicional,
  sentenciaDependiente,
} from '../auditoria/auditar';
import { ErrorApi } from '../errores';
import { exigirProfundidadPermitida, sentenciasDeCierre } from './cierre';
import type { Contexto } from './contexto';
import type { PlanDeEscritura } from './plan';

interface FilaNovedadDecision {
  id: string;
  order_id: string;
  etapa: Etapa;
  cantidad: number;
  estado: string;
  version: number;
  reportado_por: string;
  escritura_id: string | null;
}

export interface ResultadoDecision {
  novedad_id: string;
  estado: 'aprobada' | 'rechazada';
  version: number;
  /** Id de la suborden creada (solo al aprobar una novedad con piezas). */
  suborden_id: string | null;
}

async function leerNovedad(ctx: Contexto, id: string): Promise<FilaNovedadDecision> {
  const fila = await ctx.db
    .prepare(
      `SELECT id, order_id, etapa, cantidad, estado, version, reportado_por, escritura_id
       FROM stage_incidents WHERE id = ?`,
    )
    .bind(id)
    .first<FilaNovedadDecision>();
  if (fila === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  return fila;
}

/** Validaciones comunes, en el orden en que dan el error más útil (E-03). */
function exigirDecidible(ctx: Contexto, novedad: FilaNovedadDecision, version: number): void {
  if (novedad.reportado_por === ctx.actor.id) {
    throw new ErrorApi('AUTOAPROBACION');
  }
  if (novedad.estado !== 'pendiente') {
    throw new ErrorApi('NOVEDAD_NO_PENDIENTE');
  }
  if (novedad.version !== version) {
    throw new ErrorApi('CONFLICTO', { version_actual: novedad.version });
  }
}

async function exigirOrdenAbierta(ctx: Contexto, orderId: string): Promise<void> {
  const orden = await ctx.db
    .prepare('SELECT estado FROM mfg_orders WHERE id = ?')
    .bind(orderId)
    .first<{ estado: string }>();
  if (orden === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  if (orden.estado !== 'abierta') {
    throw new ErrorApi('ORDEN_CERRADA');
  }
}

/** `POST /stage-incidents/:id/approve`. */
export async function aprobarNovedadEtapa(
  ctx: Contexto,
  incidenteId: string,
  entrada: AprobarNovedadEtapa,
): Promise<PlanDeEscritura<ResultadoDecision>> {
  const novedad = await leerNovedad(ctx, incidenteId);
  exigirDecidible(ctx, novedad, entrada.version);
  await exigirOrdenAbierta(ctx, novedad.order_id);

  const padre = await ctx.db
    .prepare(
      `SELECT id, codigo, product_id, producto_codigo, producto_cliente, producto_descripcion,
              producto_material, producto_peso_kg, fecha_entrega, ruta, raiz_id, responsable_id,
              purchase_order_id
       FROM mfg_orders WHERE id = ?`,
    )
    .bind(novedad.order_id)
    .first<{
      id: string;
      codigo: string;
      product_id: string;
      producto_codigo: string;
      producto_cliente: string;
      producto_descripcion: string;
      producto_material: string;
      producto_peso_kg: number | null;
      fecha_entrega: string;
      ruta: Ruta;
      raiz_id: string;
      responsable_id: string | null;
      purchase_order_id: string | null;
    }>();
  if (padre === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }

  const marca = nuevaMarca();
  const aplicada = porMarca('stage_incidents', { id: novedad.id }, marca);
  const versionNueva = novedad.version + 1;
  const sentencias: D1PreparedStatement[] = [
    ctx.db
      .prepare(
        `UPDATE stage_incidents
         SET estado = 'aprobada', decidida_por = ?, decidida_at = ?, motivo_decision = ?,
             reponer_desde_inicio = ?, version = ?, updated_at = ?, escritura_id = ?
         WHERE id = ? AND version = ? AND estado = 'pendiente' AND escritura_id IS ?`,
      )
      .bind(
        ctx.actor.id,
        ctx.ahora,
        entrada.motivo ?? null,
        entrada.reponer_desde_inicio ? 1 : 0,
        versionNueva,
        ctx.ahora,
        marca,
        novedad.id,
        novedad.version,
        novedad.escritura_id,
      ),
    sentenciaAuditoriaCondicional(
      ctx.db,
      {
        entidad: 'stage_incidents',
        entidad_id: novedad.id,
        accion: 'novedad_etapa.aprobar',
        order_id: novedad.order_id,
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        antes: { estado: 'pendiente', version: novedad.version },
        despues: {
          estado: 'aprobada',
          decidida_por: ctx.actor.id,
          decidida_at: ctx.ahora,
          motivo_decision: entrada.motivo ?? null,
          reponer_desde_inicio: entrada.reponer_desde_inicio,
          version: versionNueva,
        },
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      },
      aplicada,
    ),
  ];

  let subordenId: string | null = null;
  if (novedad.cantidad > 0) {
    await exigirProfundidadPermitida(ctx.db, padre.id);
    const raiz = await ctx.db
      .prepare('SELECT ruta FROM mfg_orders WHERE id = ?')
      .bind(padre.raiz_id)
      .first<{ ruta: Ruta }>();
    if (raiz === null) {
      throw new ErrorApi('NO_ENCONTRADO');
    }
    subordenId = uuidv7();
    const ruta = rutaDeSuborden({
      rutaPadre: padre.ruta,
      rutaRaiz: raiz.ruta,
      etapa: novedad.etapa,
      reponerDesdeInicio: entrada.reponer_desde_inicio,
    });
    // El número `n` se calcula dentro del INSERT; la parte `<padre>-S` sale de `codigoDeSuborden`.
    const prefijo = codigoDeSuborden(padre.codigo, 0).slice(0, -1);
    sentencias.push(
      sentenciaDependiente(
        ctx.db,
        `INSERT INTO mfg_orders (id, codigo, product_id, producto_codigo, producto_cliente,
           producto_descripcion, producto_material, producto_peso_kg, cantidad, fecha_entrega, ruta,
           parent_id, raiz_id, origen_novedad_id, estado, cerrada_at, creada_por, responsable_id,
           purchase_order_id, version, created_at, updated_at)
         SELECT ?, ? || (SELECT count(*) + 1 FROM mfg_orders AS h WHERE h.parent_id = ?),
           ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'abierta', NULL, ?, ?, ?, 1, ?, ?
         WHERE ${MARCADOR_CONDICION}`,
        [
          subordenId,
          prefijo,
          padre.id,
          padre.product_id,
          padre.producto_codigo,
          padre.producto_cliente,
          padre.producto_descripcion,
          padre.producto_material,
          padre.producto_peso_kg,
          novedad.cantidad,
          padre.fecha_entrega,
          ruta,
          padre.id,
          padre.raiz_id,
          novedad.id,
          ctx.actor.id,
          padre.responsable_id,
          padre.purchase_order_id,
          ctx.ahora,
          ctx.ahora,
        ],
        aplicada,
      ),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'mfg_orders',
          entidad_id: subordenId,
          accion: 'orden_produccion.crear_suborden',
          order_id: subordenId,
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          despues: {
            id: subordenId,
            parent_id: padre.id,
            raiz_id: padre.raiz_id,
            origen_novedad_id: novedad.id,
            cantidad: novedad.cantidad,
            ruta,
            estado: 'abierta',
          },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        aplicada,
      ),
    );
  }
  sentencias.push(...(await sentenciasDeCierre(ctx, novedad.order_id)));
  return {
    sentencias,
    principal: { indice: 0, cambiosEsperados: 1 },
    aplicada,
    respuesta: {
      novedad_id: novedad.id,
      estado: 'aprobada',
      version: versionNueva,
      suborden_id: subordenId,
    },
    siNoAplica: new ErrorApi('NOVEDAD_NO_PENDIENTE'),
  };
}

/** `POST /stage-incidents/:id/reject`. */
export async function rechazarNovedadEtapa(
  ctx: Contexto,
  incidenteId: string,
  entrada: RechazarNovedadEtapa,
): Promise<PlanDeEscritura<ResultadoDecision>> {
  const novedad = await leerNovedad(ctx, incidenteId);
  exigirDecidible(ctx, novedad, entrada.version);
  await exigirOrdenAbierta(ctx, novedad.order_id);
  const marca = nuevaMarca();
  const aplicada = porMarca('stage_incidents', { id: novedad.id }, marca);
  const versionNueva = novedad.version + 1;
  return {
    sentencias: [
      ctx.db
        .prepare(
          `UPDATE stage_incidents
           SET estado = 'rechazada', decidida_por = ?, decidida_at = ?, motivo_decision = ?,
               version = ?, updated_at = ?, escritura_id = ?
           WHERE id = ? AND version = ? AND estado = 'pendiente' AND escritura_id IS ?`,
        )
        .bind(
          ctx.actor.id,
          ctx.ahora,
          entrada.motivo,
          versionNueva,
          ctx.ahora,
          marca,
          novedad.id,
          novedad.version,
          novedad.escritura_id,
        ),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'stage_incidents',
          entidad_id: novedad.id,
          accion: 'novedad_etapa.rechazar',
          order_id: novedad.order_id,
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          antes: { estado: 'pendiente', version: novedad.version },
          despues: {
            estado: 'rechazada',
            decidida_por: ctx.actor.id,
            decidida_at: ctx.ahora,
            motivo_decision: entrada.motivo,
            version: versionNueva,
          },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        aplicada,
      ),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    aplicada,
    respuesta: {
      novedad_id: novedad.id,
      estado: 'rechazada',
      version: versionNueva,
      suborden_id: null,
    },
    siNoAplica: new ErrorApi('NOVEDAD_NO_PENDIENTE'),
  };
}
