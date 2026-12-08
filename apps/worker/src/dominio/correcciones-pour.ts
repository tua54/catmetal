// Corrección de una colada cerrada con aprobación del administrador (V4, ADR 0057). El supervisor la
// pide dentro del mismo mes (en hora de Bogotá); el administrador puede pedirla en cualquier mes
// ("reabrir"). Los cambios quedan pendientes: el administrador ve el antes y el después y aprueba o
// rechaza. Solo al aprobar se actualizan los renglones (con `correccion_id`) y, con ellos, el
// inventario; los informes usan datos aprobados y marcan las coladas con cambios pendientes.

import { diaBogota, tienePermiso } from '@catmetal/shared';
import { sentenciaAuditoria } from '../auditoria/auditar';
import { ErrorApi } from '../errores';
import type { Contexto } from './contexto';
import { planSinCambios, type PlanDeEscritura } from './plan';
import { leerRenglones } from './pours';

export interface RenglonCorreccion {
  id: string;
  product_id: string;
  buenas: number;
  malas: number;
}

export interface CorreccionPour {
  id: string;
  pour_id: string;
  motivo: string;
  estado: string;
  solicitada_por: string;
  antes: RenglonCorreccion[];
  despues: RenglonCorreccion[];
  decidida_por: string | null;
  motivo_decision: string | null;
  created_at: string;
}

interface FilaCorreccion {
  id: string;
  pour_id: string;
  motivo: string;
  estado: string;
  solicitada_por: string;
  antes_json: string;
  despues_json: string;
  decidida_por: string | null;
  motivo_decision: string | null;
  created_at: string;
}

function correccionDe(f: FilaCorreccion): CorreccionPour {
  return {
    id: f.id,
    pour_id: f.pour_id,
    motivo: f.motivo,
    estado: f.estado,
    solicitada_por: f.solicitada_por,
    antes: JSON.parse(f.antes_json) as RenglonCorreccion[],
    despues: JSON.parse(f.despues_json) as RenglonCorreccion[],
    decidida_por: f.decidida_por,
    motivo_decision: f.motivo_decision,
    created_at: f.created_at,
  };
}

export async function listarCorrecciones(
  db: D1Database,
  estado?: string,
  pourId?: string,
): Promise<CorreccionPour[]> {
  const cond: string[] = [];
  const p: string[] = [];
  if (estado !== undefined) {
    cond.push('estado = ?');
    p.push(estado);
  }
  if (pourId !== undefined) {
    cond.push('pour_id = ?');
    p.push(pourId);
  }
  const { results } = await db
    .prepare(
      `SELECT id, pour_id, motivo, estado, solicitada_por, antes_json, despues_json, decidida_por, motivo_decision, created_at
       FROM pour_corrections ${cond.length > 0 ? `WHERE ${cond.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT 200`,
    )
    .bind(...p)
    .all<FilaCorreccion>();
  return results.map(correccionDe);
}

/** Solicitud de corrección (supervisor dentro del mes; administrador en cualquier mes). */
export async function solicitarCorreccion(
  ctx: Contexto,
  pourId: string,
  e: { id: string; motivo: string; renglones: readonly RenglonCorreccion[] },
): Promise<PlanDeEscritura<null>> {
  const esSupervisor = tienePermiso(ctx.actor.rol, 'produccion.reportar');
  const esAdmin = tienePermiso(ctx.actor.rol, 'correcciones.registrar');
  if (!esSupervisor && !esAdmin) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  const previa = await ctx.db
    .prepare('SELECT pour_id FROM pour_corrections WHERE id = ?')
    .bind(e.id)
    .first<{ pour_id: string }>();
  if (previa !== null) {
    return previa.pour_id === pourId
      ? planSinCambios(null)
      : (() => {
          throw new ErrorApi('ID_DUPLICADO', { entidad: 'pour_corrections', campos: ['id'] });
        })();
  }
  const p = await ctx.db
    .prepare('SELECT estado, fecha, version, correccion_pendiente FROM pours WHERE id = ?')
    .bind(pourId)
    .first<{ estado: string; fecha: string; version: number; correccion_pendiente: number }>();
  if (p === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  if (p.estado !== 'cerrada') {
    throw new ErrorApi('COLADA_NO_CERRADA');
  }
  if (p.correccion_pendiente === 1) {
    throw new ErrorApi('CORRECCION_PENDIENTE');
  }
  if (!esAdmin && diaBogota(ctx.ahora).slice(0, 7) !== p.fecha.slice(0, 7)) {
    throw new ErrorApi('FUERA_DE_MES');
  }
  const actuales = await leerRenglones(ctx.db, pourId);
  const antes = actuales.map((r) => ({
    id: r.id,
    product_id: r.product_id,
    buenas: r.buenas,
    malas: r.malas,
  }));
  const idsActuales = new Set(antes.map((r) => r.id));
  for (const r of e.renglones) {
    const a = antes.find((x) => x.id === r.id);
    if (a !== undefined && a.product_id !== r.product_id) {
      throw new ErrorApi('VALIDACION', { campo: 'product_id' });
    }
    if (!idsActuales.has(r.id) && r.buenas + r.malas < 1) {
      throw new ErrorApi('VALIDACION', { campo: 'renglones' });
    }
  }
  const despues = [...e.renglones];
  return {
    sentencias: [
      ctx.db
        .prepare(
          `INSERT INTO pour_corrections (id, pour_id, solicitada_por, motivo, antes_json, despues_json, estado, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'pendiente', ?, ?)`,
        )
        .bind(
          e.id,
          pourId,
          ctx.actor.id,
          e.motivo,
          JSON.stringify(antes),
          JSON.stringify(despues),
          ctx.ahora,
          ctx.ahora,
        ),
      ctx.db
        .prepare(
          'UPDATE pours SET correccion_pendiente = 1, version = version + 1, updated_at = ? WHERE id = ? AND version = ?',
        )
        .bind(ctx.ahora, pourId, p.version),
      sentenciaAuditoria(ctx.db, {
        entidad: 'pour_corrections',
        entidad_id: e.id,
        accion: 'colada3.correccion_solicitar',
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        despues: {
          id: e.id,
          pour_id: pourId,
          solicitada_por: ctx.actor.id,
          motivo: e.motivo,
          antes_json: JSON.stringify(antes),
          despues_json: JSON.stringify(despues),
          estado: 'pendiente',
          created_at: ctx.ahora,
          updated_at: ctx.ahora,
        },
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      }),
    ],
    principal: { indice: 1, cambiosEsperados: 1 },
    respuesta: null,
  };
}

/** El administrador aprueba (aplica) o rechaza la corrección pendiente. */
export async function decidirCorreccion(
  ctx: Contexto,
  pourId: string,
  aprobar: boolean,
  motivo: string | undefined,
): Promise<PlanDeEscritura<null>> {
  if (!tienePermiso(ctx.actor.rol, 'correcciones.registrar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  const f = await ctx.db
    .prepare(
      `SELECT id, pour_id, motivo, estado, solicitada_por, antes_json, despues_json, decidida_por, motivo_decision, created_at
       FROM pour_corrections WHERE pour_id = ? AND estado = 'pendiente'`,
    )
    .bind(pourId)
    .first<FilaCorreccion>();
  if (f === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  if (f.solicitada_por === ctx.actor.id && !aprobar) {
    // Quien pidió puede retirarla; aprobar lo propio lo evita la regla siguiente.
  }
  const c = correccionDe(f);
  const pour = await ctx.db
    .prepare('SELECT version FROM pours WHERE id = ?')
    .bind(pourId)
    .first<{ version: number }>();
  const sentencias: D1PreparedStatement[] = [
    ctx.db
      .prepare(
        `UPDATE pour_corrections SET estado = ?, decidida_por = ?, decidida_at = ?, motivo_decision = ?, updated_at = ?
         WHERE id = ? AND estado = 'pendiente'`,
      )
      .bind(
        aprobar ? 'aprobada' : 'rechazada',
        ctx.actor.id,
        ctx.ahora,
        motivo ?? null,
        ctx.ahora,
        c.id,
      ),
    sentenciaAuditoria(ctx.db, {
      entidad: 'pour_corrections',
      entidad_id: c.id,
      accion: aprobar ? 'colada3.correccion_aprobar' : 'colada3.correccion_rechazar',
      actor_id: ctx.actor.id,
      device_id: ctx.deviceId,
      antes: { estado: 'pendiente' },
      despues: {
        estado: aprobar ? 'aprobada' : 'rechazada',
        decidida_por: ctx.actor.id,
        decidida_at: ctx.ahora,
        motivo_decision: motivo ?? null,
        updated_at: ctx.ahora,
      },
      server_at: ctx.ahora,
      alerta_reloj: ctx.alertaReloj,
    }),
  ];
  if (aprobar) {
    const actuales = new Map((await leerRenglones(ctx.db, pourId)).map((r) => [r.id, r] as const));
    const pesos = await ctx.db
      .prepare(
        'SELECT id, peso_kg, clase FROM products WHERE id IN (SELECT value FROM json_each(?))',
      )
      .bind(JSON.stringify(c.despues.map((r) => r.product_id)))
      .all<{ id: string; peso_kg: number | null; clase: string | null }>();
    const prod = new Map(pesos.results.map((p) => [p.id, p]));
    for (const r of c.despues) {
      const a = actuales.get(r.id);
      if (a !== undefined) {
        if (a.buenas === r.buenas && a.malas === r.malas) {
          continue;
        }
        sentencias.push(
          ctx.db
            .prepare(
              'UPDATE pour_items SET buenas = ?, malas = ?, correccion_id = ?, updated_at = ? WHERE id = ?',
            )
            .bind(r.buenas, r.malas, c.id, ctx.ahora, r.id),
          sentenciaAuditoria(ctx.db, {
            entidad: 'pour_items',
            entidad_id: r.id,
            accion: 'colada3.correccion_aplicar',
            actor_id: ctx.actor.id,
            device_id: ctx.deviceId,
            antes: { buenas: a.buenas, malas: a.malas },
            despues: {
              buenas: r.buenas,
              malas: r.malas,
              correccion_id: c.id,
              updated_at: ctx.ahora,
            },
            server_at: ctx.ahora,
            alerta_reloj: ctx.alertaReloj,
          }),
        );
      } else {
        const pr = prod.get(r.product_id);
        if (pr === undefined || pr.peso_kg === null) {
          throw new ErrorApi('PESO_PRODUCTO_NO_DEFINIDO', { product_id: r.product_id });
        }
        sentencias.push(
          ctx.db
            .prepare(
              `INSERT INTO pour_items (id, pour_id, product_id, buenas, malas, peso_kg, clase_producto, correccion_id, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(
              r.id,
              pourId,
              r.product_id,
              r.buenas,
              r.malas,
              pr.peso_kg,
              pr.clase,
              c.id,
              ctx.ahora,
              ctx.ahora,
            ),
          sentenciaAuditoria(ctx.db, {
            entidad: 'pour_items',
            entidad_id: r.id,
            accion: 'colada3.correccion_renglon_nuevo',
            actor_id: ctx.actor.id,
            device_id: ctx.deviceId,
            despues: {
              id: r.id,
              pour_id: pourId,
              product_id: r.product_id,
              buenas: r.buenas,
              malas: r.malas,
              peso_kg: pr.peso_kg,
              correccion_id: c.id,
            },
            server_at: ctx.ahora,
            alerta_reloj: ctx.alertaReloj,
          }),
        );
      }
    }
  }
  sentencias.push(
    ctx.db
      .prepare(
        'UPDATE pours SET correccion_pendiente = 0, version = version + 1, updated_at = ? WHERE id = ?',
      )
      .bind(ctx.ahora, pourId),
    sentenciaAuditoria(ctx.db, {
      entidad: 'pours',
      entidad_id: pourId,
      accion: aprobar ? 'colada3.correccion_aplicada' : 'colada3.correccion_descartada',
      actor_id: ctx.actor.id,
      device_id: ctx.deviceId,
      antes: { correccion_pendiente: true, version: pour?.version ?? 0 },
      despues: {
        correccion_pendiente: false,
        version: (pour?.version ?? 0) + 1,
        updated_at: ctx.ahora,
      },
      server_at: ctx.ahora,
      alerta_reloj: ctx.alertaReloj,
    }),
  );
  return { sentencias, principal: { indice: 0, cambiosEsperados: 1 }, respuesta: null };
}
