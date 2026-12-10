// Corrección de una colada cerrada con aprobación del administrador (V4, ADR 0057, 0067). La pide
// SOLO el supervisor, dentro del mismo mes (en hora de Bogotá) o cuando el administrador «reabrió» la
// colada; cubre toda la colada: piezas, carga, consumibles y observación (v3.4, H7). Los cambios quedan
// pendientes: el administrador ve el antes y el después y aprueba o rechaza. Solo al aprobar se
// actualizan los renglones y las cargas (con `correccion_id`) y, con ellos, el inventario; los
// informes usan datos aprobados y marcan las coladas con cambios pendientes.

import { diaBogota, tienePermiso, type CargaColada } from '@catmetal/shared';
import { sentenciaAuditoria } from '../auditoria/auditar';
import { ErrorApi } from '../errores';
import type { Contexto } from './contexto';
import { planSinCambios, type PlanDeEscritura } from './plan';
import { leerRenglones, validarCargas } from './pours';

export interface RenglonCorreccion {
  id: string;
  product_id: string;
  buenas: number;
  malas: number;
}

export interface CargaCorreccion {
  tipo: string;
  clave: string;
  nombre?: string | null | undefined;
  cantidad: number;
  unidad: string;
}

/** Contenido guardado en antes_json / despues_json (v3.4). Las filas anteriores eran solo renglones. */
interface ContenidoCorreccion {
  renglones: RenglonCorreccion[];
  cargas?: CargaCorreccion[] | undefined;
  observacion?: string | null | undefined;
}

function contenidoDe(json: string): ContenidoCorreccion {
  const v = JSON.parse(json) as RenglonCorreccion[] | ContenidoCorreccion;
  return Array.isArray(v) ? { renglones: v } : v;
}

export interface CorreccionPour {
  id: string;
  pour_id: string;
  motivo: string;
  estado: string;
  solicitada_por: string;
  antes: RenglonCorreccion[];
  despues: RenglonCorreccion[];
  /** v3.4 (H7): carga y consumibles antes y después (null si la corrección no los toca). */
  antes_cargas: CargaCorreccion[] | null;
  despues_cargas: CargaCorreccion[] | null;
  antes_observacion: string | null;
  /** undefined si la corrección no cambia la observación. */
  despues_observacion: string | null | undefined;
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
  const antes = contenidoDe(f.antes_json);
  const despues = contenidoDe(f.despues_json);
  return {
    id: f.id,
    pour_id: f.pour_id,
    motivo: f.motivo,
    estado: f.estado,
    solicitada_por: f.solicitada_por,
    antes: antes.renglones,
    despues: despues.renglones,
    antes_cargas: despues.cargas === undefined ? null : (antes.cargas ?? null),
    despues_cargas: despues.cargas ?? null,
    antes_observacion: antes.observacion ?? null,
    despues_observacion: despues.observacion,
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

/** Cargas vigentes (no anuladas) de una colada, en el formato de la corrección. */
async function cargasVigentes(db: D1Database, pourId: string): Promise<CargaCorreccion[]> {
  const { results } = await db
    .prepare(
      'SELECT tipo, clave, nombre, cantidad, unidad FROM pour_charges WHERE pour_id = ? AND anulada = 0 ORDER BY created_at, id',
    )
    .bind(pourId)
    .all<CargaCorreccion>();
  return results;
}

/**
 * Solicitud de corrección: SOLO el supervisor (v3.4, H7), dentro del mes o con la colada reabierta
 * por el administrador. Cubre piezas, carga, consumibles y observación.
 */
export async function solicitarCorreccion(
  ctx: Contexto,
  pourId: string,
  e: {
    id: string;
    motivo: string;
    renglones: readonly RenglonCorreccion[];
    cargas?: readonly CargaColada[] | undefined;
    observacion?: string | undefined;
  },
): Promise<PlanDeEscritura<null>> {
  if (!tienePermiso(ctx.actor.rol, 'produccion.reportar')) {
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
    .prepare(
      'SELECT estado, fecha, familia, observacion, version, correccion_pendiente, reabierta_at FROM pours WHERE id = ?',
    )
    .bind(pourId)
    .first<{
      estado: string;
      fecha: string;
      familia: string;
      observacion: string | null;
      version: number;
      correccion_pendiente: number;
      reabierta_at: string | null;
    }>();
  if (p === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  if (p.estado !== 'cerrada') {
    throw new ErrorApi('COLADA_NO_CERRADA');
  }
  if (p.correccion_pendiente === 1) {
    throw new ErrorApi('CORRECCION_PENDIENTE');
  }
  if (p.reabierta_at === null && diaBogota(ctx.ahora).slice(0, 7) !== p.fecha.slice(0, 7)) {
    throw new ErrorApi('FUERA_DE_MES');
  }
  if (e.cargas !== undefined) {
    await validarCargas(ctx.db, p.familia, e.cargas);
    // Una carga existente solo cambia su cantidad (trigger 0020): ni unidad ni nombre del adicional.
    const { results: existentes } = await ctx.db
      .prepare('SELECT tipo, clave, nombre, unidad FROM pour_charges WHERE pour_id = ?')
      .bind(pourId)
      .all<{ tipo: string; clave: string; nombre: string | null; unidad: string }>();
    for (const c of e.cargas) {
      const x = existentes.find((y) => y.tipo === c.tipo && y.clave === c.clave);
      if (
        x !== undefined &&
        (x.unidad !== c.unidad || (c.tipo === 'adicional' && x.nombre !== (c.nombre ?? null)))
      ) {
        throw new ErrorApi('VALIDACION', { campo: 'cargas', clave: c.clave });
      }
    }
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
  // Sin renglones en la solicitud, las piezas no cambian.
  const renglonesDespues = e.renglones.length === 0 ? antes : [...e.renglones];
  const antesJson: ContenidoCorreccion = {
    renglones: antes,
    cargas: await cargasVigentes(ctx.db, pourId),
    observacion: p.observacion,
  };
  const despuesJson: ContenidoCorreccion = {
    renglones: renglonesDespues,
    ...(e.cargas === undefined
      ? {}
      : {
          cargas: e.cargas.map((c) => ({
            tipo: c.tipo,
            clave: c.clave,
            nombre: c.nombre ?? null,
            cantidad: c.cantidad,
            unidad: c.unidad,
          })),
        }),
    ...(e.observacion === undefined ? {} : { observacion: e.observacion }),
  };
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
          JSON.stringify(antesJson),
          JSON.stringify(despuesJson),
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
          antes_json: JSON.stringify(antesJson),
          despues_json: JSON.stringify(despuesJson),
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
    if (c.despues_cargas !== null) {
      sentencias.push(...(await sentenciasDeCargas(ctx, pourId, c.id, c.despues_cargas)));
    }
  }
  // v3.4 (H7): la observación cambia solo si la corrección la trae; la reapertura termina al decidir.
  const nuevaObservacion = aprobar && c.despues_observacion !== undefined;
  sentencias.push(
    ctx.db
      .prepare(
        `UPDATE pours SET correccion_pendiente = 0, reabierta_at = NULL,
           observacion = CASE WHEN ? = 1 THEN ? ELSE observacion END,
           version = version + 1, updated_at = ? WHERE id = ?`,
      )
      .bind(
        nuevaObservacion ? 1 : 0,
        nuevaObservacion ? (c.despues_observacion ?? null) : null,
        ctx.ahora,
        pourId,
      ),
    sentenciaAuditoria(ctx.db, {
      entidad: 'pours',
      entidad_id: pourId,
      accion: aprobar ? 'colada3.correccion_aplicada' : 'colada3.correccion_descartada',
      actor_id: ctx.actor.id,
      device_id: ctx.deviceId,
      antes: { correccion_pendiente: true, version: pour?.version ?? 0 },
      despues: {
        correccion_pendiente: false,
        reabierta_at: null,
        ...(nuevaObservacion ? { observacion: c.despues_observacion ?? null } : {}),
        version: (pour?.version ?? 0) + 1,
        updated_at: ctx.ahora,
      },
      server_at: ctx.ahora,
      alerta_reloj: ctx.alertaReloj,
    }),
  );
  return { sentencias, principal: { indice: 0, cambiosEsperados: 1 }, respuesta: null };
}

/**
 * v3.4 (H7): aplica la carga corregida al aprobar. Cambia la cantidad, anula lo que sobra y agrega lo
 * nuevo (nada se borra); cada cambio lleva la corrección y su auditoría en el mismo batch. El trigger
 * `pour_charges_inmutable` (0020) solo lo permite con la corrección aprobada en ese instante.
 */
async function sentenciasDeCargas(
  ctx: Contexto,
  pourId: string,
  correccionId: string,
  nuevas: readonly CargaCorreccion[],
): Promise<D1PreparedStatement[]> {
  const { results: filas } = await ctx.db
    .prepare(
      'SELECT id, tipo, clave, cantidad, unidad, anulada FROM pour_charges WHERE pour_id = ?',
    )
    .bind(pourId)
    .all<{
      id: string;
      tipo: string;
      clave: string;
      cantidad: number;
      unidad: string;
      anulada: number;
    }>();
  const k = (x: { tipo: string; clave: string }) => `${x.tipo}|${x.clave}`;
  const porClave = new Map(filas.map((f) => [k(f), f] as const));
  const despues = new Map(nuevas.map((n) => [k(n), n] as const));
  const salida: D1PreparedStatement[] = [];
  const auditar = (
    id: string,
    accion: string,
    antes: Record<string, unknown> | undefined,
    desp: Record<string, unknown>,
  ) =>
    sentenciaAuditoria(ctx.db, {
      entidad: 'pour_charges',
      entidad_id: id,
      accion,
      actor_id: ctx.actor.id,
      device_id: ctx.deviceId,
      ...(antes === undefined ? {} : { antes }),
      despues: { ...desp, correccion_id: correccionId, updated_at: ctx.ahora },
      server_at: ctx.ahora,
      alerta_reloj: ctx.alertaReloj,
    });
  for (const f of filas) {
    const n = despues.get(k(f));
    if (n === undefined) {
      if (f.anulada === 0) {
        salida.push(
          ctx.db
            .prepare(
              'UPDATE pour_charges SET anulada = 1, correccion_id = ?, updated_at = ? WHERE id = ?',
            )
            .bind(correccionId, ctx.ahora, f.id),
          auditar(
            f.id,
            'colada3.correccion_carga',
            { cantidad: f.cantidad, anulada: 0 },
            { anulada: 1 },
          ),
        );
      }
    } else if (f.anulada === 1 || f.cantidad !== n.cantidad) {
      salida.push(
        ctx.db
          .prepare(
            'UPDATE pour_charges SET cantidad = ?, anulada = 0, correccion_id = ?, updated_at = ? WHERE id = ?',
          )
          .bind(n.cantidad, correccionId, ctx.ahora, f.id),
        auditar(
          f.id,
          'colada3.correccion_carga',
          { cantidad: f.cantidad, anulada: f.anulada },
          { cantidad: n.cantidad, anulada: 0 },
        ),
      );
    }
  }
  for (const [clave, n] of despues) {
    if (porClave.has(clave)) {
      continue;
    }
    const id = crypto.randomUUID();
    salida.push(
      ctx.db
        .prepare(
          `INSERT INTO pour_charges (id, pour_id, tipo, clave, nombre, cantidad, unidad, correccion_id, updated_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          id,
          pourId,
          n.tipo,
          n.clave,
          n.nombre ?? null,
          n.cantidad,
          n.unidad,
          correccionId,
          ctx.ahora,
          ctx.ahora,
        ),
      auditar(id, 'colada3.correccion_carga_nueva', undefined, {
        id,
        pour_id: pourId,
        tipo: n.tipo,
        clave: n.clave,
        nombre: n.nombre ?? null,
        cantidad: n.cantidad,
        unidad: n.unidad,
        created_at: ctx.ahora,
      }),
    );
  }
  return salida;
}

/**
 * v3.4 (H7): «Reabrir» del administrador. Fuera del mes, deja que el supervisor pida la corrección de
 * una colada cerrada; la reapertura termina cuando el administrador decide esa corrección.
 */
export async function reabrirPour(ctx: Contexto, pourId: string): Promise<PlanDeEscritura<null>> {
  if (!tienePermiso(ctx.actor.rol, 'correcciones.registrar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  const p = await ctx.db
    .prepare(
      'SELECT estado, fecha, version, correccion_pendiente, reabierta_at FROM pours WHERE id = ?',
    )
    .bind(pourId)
    .first<{
      estado: string;
      fecha: string;
      version: number;
      correccion_pendiente: number;
      reabierta_at: string | null;
    }>();
  if (p === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  if (p.estado !== 'cerrada') {
    throw new ErrorApi('COLADA_NO_CERRADA');
  }
  if (p.correccion_pendiente === 1) {
    throw new ErrorApi('CORRECCION_PENDIENTE');
  }
  // Dentro del mes el supervisor ya puede pedirla; ya reabierta, no hay nada que hacer.
  if (p.reabierta_at !== null || diaBogota(ctx.ahora).slice(0, 7) === p.fecha.slice(0, 7)) {
    return planSinCambios(null);
  }
  return {
    sentencias: [
      ctx.db
        .prepare(
          'UPDATE pours SET reabierta_at = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?',
        )
        .bind(ctx.ahora, ctx.ahora, pourId, p.version),
      sentenciaAuditoria(ctx.db, {
        entidad: 'pours',
        entidad_id: pourId,
        accion: 'colada3.reabrir',
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        antes: { reabierta_at: null, version: p.version },
        despues: { reabierta_at: ctx.ahora, version: p.version + 1, updated_at: ctx.ahora },
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      }),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    respuesta: null,
  };
}
