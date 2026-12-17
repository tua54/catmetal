// Catálogos configurables, costos de producción e interruptores de etapa (v3, ADR 0053, 0054, 0056).
// Los edita el administrador (`admin.gestionar`); todos los demás roles los leen. Nada se borra: un
// elemento se desactiva. Cada cambio lleva su auditoría en el mismo batch.

import { tienePermiso } from '@catmetal/shared';
import { sentenciaAuditoria } from '../auditoria/auditar';
import { ErrorApi } from '../errores';
import type { Contexto } from './contexto';
import type { PlanDeEscritura } from './plan';

export interface ItemCatalogo {
  id: string;
  tipo: string;
  clave: string;
  nombre: string;
  familia: string | null;
  unidad: string | null;
  valor: number | null;
  orden: number;
  activo: number;
  /** v3.5 (I7): clases a las que aplica (null = todas las de la familia). */
  clases: string[] | null;
}

type FilaCatalogo = Omit<ItemCatalogo, 'clases'> & { clases: string | null };

const deFila = (f: FilaCatalogo): ItemCatalogo => ({
  ...f,
  clases: f.clases === null ? null : (JSON.parse(f.clases) as string[]),
});

export async function listarCatalogos(db: D1Database): Promise<ItemCatalogo[]> {
  const { results } = await db
    .prepare(
      'SELECT id, tipo, clave, nombre, familia, unidad, valor, orden, activo, clases FROM catalog_items ORDER BY tipo, familia, orden, nombre',
    )
    .all<FilaCatalogo>();
  return results.map(deFila);
}

/** Crea o actualiza un elemento de catálogo (clave única por tipo y familia). */
export async function guardarItemCatalogo(
  ctx: Contexto,
  e: {
    tipo: string;
    clave: string;
    nombre: string;
    familia?: string | undefined;
    unidad?: string | undefined;
    valor?: number | undefined;
    activo: boolean;
    clases?: string[] | null | undefined;
    orden?: number | undefined;
  },
): Promise<PlanDeEscritura<ItemCatalogo>> {
  if (!tienePermiso(ctx.actor.rol, 'admin.gestionar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  if (e.clases != null) {
    // Las clases solo tienen sentido en materiales y consumibles, y deben ser de la familia.
    if ((e.tipo !== 'material' && e.tipo !== 'consumible') || e.familia === undefined) {
      throw new ErrorApi('VALIDACION', {
        campo: 'clases',
        mensaje: 'Las clases aplican a materiales y consumibles de una familia.',
      });
    }
    for (const clase of e.clases) {
      const ok = await ctx.db
        .prepare(
          "SELECT 1 AS x FROM catalog_items WHERE tipo = 'clase' AND clave = ? AND familia = ?",
        )
        .bind(clase, e.familia)
        .first();
      if (ok === null) {
        throw new ErrorApi('CLASE_NO_ES_DE_FAMILIA');
      }
    }
  }
  const filaPrevia = await ctx.db
    .prepare(
      "SELECT id, tipo, clave, nombre, familia, unidad, valor, orden, activo, clases FROM catalog_items WHERE tipo = ? AND clave = ? AND ifnull(familia, '') = ?",
    )
    .bind(e.tipo, e.clave, e.familia ?? '')
    .first<FilaCatalogo>();
  const previo = filaPrevia === null ? null : deFila(filaPrevia);
  const id = previo?.id ?? crypto.randomUUID();
  const nuevo: ItemCatalogo = {
    id,
    tipo: e.tipo,
    clave: e.clave,
    nombre: e.nombre,
    familia: e.familia ?? null,
    unidad: e.unidad ?? null,
    valor: e.valor ?? null,
    orden: e.orden ?? previo?.orden ?? 100,
    activo: e.activo ? 1 : 0,
    clases: e.clases === undefined ? (previo?.clases ?? null) : e.clases,
  };
  const clasesJson = nuevo.clases === null ? null : JSON.stringify(nuevo.clases);
  const sentencia =
    previo === null
      ? ctx.db
          .prepare(
            `INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, clases, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            id,
            nuevo.tipo,
            nuevo.clave,
            nuevo.nombre,
            nuevo.familia,
            nuevo.unidad,
            nuevo.valor,
            nuevo.orden,
            nuevo.activo,
            clasesJson,
            ctx.ahora,
            ctx.ahora,
          )
      : ctx.db
          .prepare(
            'UPDATE catalog_items SET nombre = ?, unidad = ?, valor = ?, activo = ?, orden = ?, clases = ?, updated_at = ? WHERE id = ?',
          )
          .bind(
            nuevo.nombre,
            nuevo.unidad,
            nuevo.valor,
            nuevo.activo,
            nuevo.orden,
            clasesJson,
            ctx.ahora,
            id,
          );
  return {
    sentencias: [
      sentencia,
      sentenciaAuditoria(ctx.db, {
        entidad: 'catalog_items',
        entidad_id: id,
        accion: previo === null ? 'catalogo.crear' : 'catalogo.editar',
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        // La auditoría guarda valores simples: las clases van separadas por coma («todas» = null).
        antes: previo === null ? null : { ...previo, clases: previo.clases?.join(',') ?? null },
        despues: {
          ...nuevo,
          clases: nuevo.clases?.join(',') ?? null,
          created_at: ctx.ahora,
          updated_at: ctx.ahora,
        },
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      }),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    respuesta: nuevo,
  };
}

export async function listarCostos(db: D1Database) {
  const { results } = await db
    .prepare(
      'SELECT id, familia, clase, costo_kg, vigente_desde FROM cost_catalog ORDER BY familia, clase, vigente_desde DESC',
    )
    .all<{ id: string; familia: string; clase: string; costo_kg: number; vigente_desde: string }>();
  return results;
}

/** Costo de producción por kg con fecha de vigencia: cambiarlo no altera meses pasados. */
export async function crearCosto(
  ctx: Contexto,
  e: { id: string; familia: string; clase: string; costo_kg: number; vigente_desde: string },
): Promise<PlanDeEscritura<null>> {
  if (!tienePermiso(ctx.actor.rol, 'admin.gestionar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  const clase = await ctx.db
    .prepare("SELECT 1 AS x FROM catalog_items WHERE tipo = 'clase' AND clave = ? AND familia = ?")
    .bind(e.clase, e.familia)
    .first();
  if (clase === null) {
    throw new ErrorApi('CLASE_NO_ES_DE_FAMILIA');
  }
  return {
    sentencias: [
      ctx.db
        .prepare(
          `INSERT INTO cost_catalog (id, familia, clase, costo_kg, vigente_desde, creado_por, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(e.id, e.familia, e.clase, e.costo_kg, e.vigente_desde, ctx.actor.id, ctx.ahora),
      sentenciaAuditoria(ctx.db, {
        entidad: 'cost_catalog',
        entidad_id: e.id,
        accion: 'costo.crear',
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        despues: { ...e, creado_por: ctx.actor.id, created_at: ctx.ahora },
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      }),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    respuesta: null,
  };
}

export async function listarInterruptores(db: D1Database) {
  const { results } = await db
    .prepare(
      "SELECT etapa, activa, updated_at FROM stage_switches ORDER BY CASE etapa WHEN 'ingenieria' THEN 0 WHEN 'fundicion' THEN 1 WHEN 'mecanizado' THEN 2 ELSE 3 END",
    )
    .all<{ etapa: string; activa: number; updated_at: string }>();
  return results.map((r) => ({ etapa: r.etapa, activa: r.activa === 1, updated_at: r.updated_at }));
}

/** Enciende o apaga una etapa (solo el administrador; el trigger lo repite). */
export async function cambiarInterruptor(
  ctx: Contexto,
  etapa: string,
  activa: boolean,
): Promise<PlanDeEscritura<null>> {
  if (!tienePermiso(ctx.actor.rol, 'admin.gestionar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  const antes = await ctx.db
    .prepare('SELECT activa FROM stage_switches WHERE etapa = ?')
    .bind(etapa)
    .first<{ activa: number }>();
  if (antes === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  if (etapa === 'fundicion' && !activa) {
    throw new ErrorApi('VALIDACION', {
      campo: 'activa',
      mensaje: 'La fundición no se puede apagar: es el centro de la v3.',
    });
  }
  return {
    sentencias: [
      ctx.db
        .prepare(
          'UPDATE stage_switches SET activa = ?, updated_by = ?, updated_at = ? WHERE etapa = ?',
        )
        .bind(activa ? 1 : 0, ctx.actor.id, ctx.ahora, etapa),
      sentenciaAuditoria(ctx.db, {
        entidad: 'stage_switches',
        entidad_id: etapa,
        accion: activa ? 'etapa.encender' : 'etapa.apagar',
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        antes: { etapa, activa: antes.activa === 1 },
        despues: { etapa, activa, updated_by: ctx.actor.id, updated_at: ctx.ahora },
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      }),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    respuesta: null,
  };
}

/**
 * Datos de productos (v3): familia y clase de un producto. La clase debe ser de la familia en el
 * catálogo (el mismo vocabulario de la colada). Requiere `productos.gestionar`; una sola escritura con
 * su auditoría en el mismo batch. Repetir lo mismo no escribe nada.
 */
export async function clasificarProducto(
  ctx: Contexto,
  id: string,
  e: { familia: string; clase: string },
): Promise<PlanDeEscritura<{ id: string; familia: string; clase: string }>> {
  if (!tienePermiso(ctx.actor.rol, 'productos.gestionar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  const p = await ctx.db
    .prepare(
      `SELECT id, codigo, cliente, descripcion, material, peso_kg, ruta_habitual, familia,
              familia3, clase, activo, version, creado_por, created_at, updated_at
       FROM products WHERE id = ?`,
    )
    .bind(id)
    .first<
      Record<string, unknown> & { version: number; familia3: string | null; clase: string | null }
    >();
  if (p === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  const valida = await ctx.db
    .prepare(
      "SELECT 1 AS ok FROM catalog_items WHERE tipo = 'clase' AND clave = ? AND familia = ? AND activo = 1",
    )
    .bind(e.clase, e.familia)
    .first();
  if (valida === null) {
    throw new ErrorApi('CLASE_NO_ES_DE_FAMILIA');
  }
  const respuesta = { id, familia: e.familia, clase: e.clase };
  if (p.familia3 === e.familia && p.clase === e.clase) {
    return { sentencias: [], principal: null, respuesta };
  }
  const nuevo = {
    ...p,
    activo: p.activo === 1,
    familia3: e.familia,
    clase: e.clase,
    version: p.version + 1,
    updated_at: ctx.ahora,
  };
  return {
    sentencias: [
      ctx.db
        .prepare(
          'UPDATE products SET familia3 = ?, clase = ?, version = ?, updated_at = ? WHERE id = ? AND version = ?',
        )
        .bind(e.familia, e.clase, nuevo.version, ctx.ahora, id, p.version),
      sentenciaAuditoria(ctx.db, {
        entidad: 'products',
        entidad_id: id,
        accion: 'producto.clasificar_clase',
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        antes: { ...p, activo: p.activo === 1 },
        despues: nuevo,
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      }),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    respuesta,
  };
}
