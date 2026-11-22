// Órdenes de producción por etapas (v2, ADR 0030, 0032, 0038). Las crea el coordinador de
// logística con la ruta elegida (R1, R2); copian el producto tal como está (inmutable). Aquí
// también están las lecturas con saldos derivados (misma regla que la vista `stage_balance`).

import {
  type CrearOrdenProduccion,
  type DetalleOrdenProduccion,
  estadoDeEtapa,
  type EventoNovedad,
  type EventoReporte,
  LIMITE_PAGINA_DEFECTO,
  type ListarOrdenesProduccionQuery,
  type OrdenProduccion,
  type SaldoEtapaApi,
  saldosDeOrden,
  uuidv7,
} from '@catmetal/shared';
import { sentenciaAuditoria } from '../auditoria/auditar';
import { ErrorApi } from '../errores';
import type { Contexto } from './contexto';
import { escaparLike, type FilaProducto } from './productos';
import type { PlanDeEscritura } from './plan';

export const COLUMNAS_ORDEN_PRODUCCION =
  'id, codigo, product_id, producto_codigo, producto_cliente, producto_descripcion, producto_material, producto_peso_kg, cantidad, fecha_entrega, ruta, parent_id, raiz_id, origen_novedad_id, estado, cerrada_at, creada_por, version, created_at, updated_at';

export type FilaOrdenProduccion = OrdenProduccion;

export type OrdenConSaldos = OrdenProduccion & { saldos: SaldoEtapaApi[] };

/** `POST /mfg-orders`: copia el producto, fija la ruta y audita en el mismo batch. */
export async function crearOrdenProduccion(
  ctx: Contexto,
  entrada: CrearOrdenProduccion,
): Promise<PlanDeEscritura<OrdenProduccion>> {
  const producto = await ctx.db
    .prepare(
      'SELECT id, codigo, cliente, descripcion, material, peso_kg, activo FROM products WHERE id = ?',
    )
    .bind(entrada.product_id)
    .first<
      Pick<
        FilaProducto,
        'id' | 'codigo' | 'cliente' | 'descripcion' | 'material' | 'peso_kg' | 'activo'
      >
    >();
  if (producto === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  if (producto.activo !== 1) {
    throw new ErrorApi('VALIDACION', { campo: 'product_id', motivo: 'El producto está inactivo.' });
  }
  const id = uuidv7();
  const fila: OrdenProduccion = {
    id,
    codigo: entrada.codigo,
    product_id: producto.id,
    producto_codigo: producto.codigo,
    producto_cliente: producto.cliente,
    producto_descripcion: producto.descripcion,
    producto_material: producto.material,
    producto_peso_kg: producto.peso_kg,
    cantidad: entrada.cantidad,
    fecha_entrega: entrada.fecha_entrega,
    ruta: entrada.ruta,
    parent_id: null,
    raiz_id: id,
    origen_novedad_id: null,
    estado: 'abierta',
    cerrada_at: null,
    creada_por: ctx.actor.id,
    version: 1,
    created_at: ctx.ahora,
    updated_at: ctx.ahora,
  };
  return {
    sentencias: [
      ctx.db
        .prepare(
          `INSERT INTO mfg_orders (${COLUMNAS_ORDEN_PRODUCCION})
           VALUES (?,?,?,?,?,?,?,?,?,?,?,NULL,?,NULL,'abierta',NULL,?,1,?,?)`,
        )
        .bind(
          fila.id,
          fila.codigo,
          fila.product_id,
          fila.producto_codigo,
          fila.producto_cliente,
          fila.producto_descripcion,
          fila.producto_material,
          fila.producto_peso_kg,
          fila.cantidad,
          fila.fecha_entrega,
          fila.ruta,
          fila.raiz_id,
          fila.creada_por,
          ctx.ahora,
          ctx.ahora,
        ),
      sentenciaAuditoria(ctx.db, {
        entidad: 'mfg_orders',
        entidad_id: id,
        accion: 'orden_produccion.crear',
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        order_id: id,
        despues: { ...fila },
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      }),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    respuesta: fila,
  };
}

interface FilaReporteLectura extends EventoReporte {
  id: string;
  order_id: string;
}

interface FilaNovedadLectura extends EventoNovedad {
  order_id: string;
}

/** Saldos (con su estado derivado) de cada orden, a partir de sus reportes y novedades. */
async function saldosDe(
  db: D1Database,
  ordenes: readonly OrdenProduccion[],
): Promise<Map<string, SaldoEtapaApi[]>> {
  const resultado = new Map<string, SaldoEtapaApi[]>();
  if (ordenes.length === 0) {
    return resultado;
  }
  // Los ids van como UN parámetro JSON (`json_each`): D1 admite 100 parámetros por sentencia y el
  // tablero pide hasta `MAX_ORDENES_TABLERO` órdenes (S-v2-01).
  const lista = JSON.stringify(ordenes.map((o) => o.id));
  const [reportes, novedades] = await Promise.all([
    db
      .prepare(
        `SELECT order_id, etapa, tipo, buenas, fin FROM stage_reports
         WHERE order_id IN (SELECT value FROM json_each(?))`,
      )
      .bind(lista)
      .all<Omit<FilaReporteLectura, 'id' | 'fin'> & { fin: number }>(),
    db
      .prepare(
        `SELECT id, order_id, etapa, cantidad, estado, corrige_a FROM stage_incidents
         WHERE order_id IN (SELECT value FROM json_each(?))`,
      )
      .bind(lista)
      .all<FilaNovedadLectura>(),
  ]);
  for (const orden of ordenes) {
    const rep: EventoReporte[] = reportes.results
      .filter((r) => r.order_id === orden.id)
      .map((r) => ({ etapa: r.etapa, tipo: r.tipo, buenas: r.buenas, fin: r.fin === 1 }));
    const nov = novedades.results.filter((n) => n.order_id === orden.id);
    resultado.set(
      orden.id,
      saldosDeOrden(orden.ruta, orden.cantidad, rep, nov).map((s) => ({
        ...s,
        estado: estadoDeEtapa(s.etapa, rep, s.en_proceso),
      })),
    );
  }
  return resultado;
}

/** `GET /mfg-orders`: cursor sobre el id; filtros `estado`, `q` (código de orden o producto), `raiz`. */
export async function listarOrdenesProduccion(
  db: D1Database,
  query: ListarOrdenesProduccionQuery,
): Promise<{ ordenes: OrdenConSaldos[]; siguiente_cursor: string | null }> {
  const limite = query.limite ?? LIMITE_PAGINA_DEFECTO;
  const patron = query.q === undefined ? null : `%${escaparLike(query.q.toUpperCase())}%`;
  const raiz = query.raiz === undefined ? null : query.raiz ? 1 : 0;
  const { results } = await db
    .prepare(
      `SELECT ${COLUMNAS_ORDEN_PRODUCCION} FROM mfg_orders
       WHERE id > ?1 AND (?2 IS NULL OR estado = ?2)
         AND (?3 IS NULL OR upper(codigo) LIKE ?3 ESCAPE '\\' OR upper(producto_codigo) LIKE ?3 ESCAPE '\\'
              OR upper(producto_cliente) LIKE ?3 ESCAPE '\\')
         AND (?4 IS NULL OR (?4 = 1 AND parent_id IS NULL) OR (?4 = 0 AND parent_id IS NOT NULL))
       ORDER BY id LIMIT ?5`,
    )
    .bind(query.cursor ?? '', query.estado ?? null, patron, raiz, limite + 1)
    .all<OrdenProduccion>();
  const pagina = results.slice(0, limite);
  const saldos = await saldosDe(db, pagina);
  const ultimo = pagina.at(-1);
  return {
    ordenes: pagina.map((o) => ({ ...o, saldos: saldos.get(o.id) ?? [] })),
    siguiente_cursor: results.length > limite && ultimo !== undefined ? ultimo.id : null,
  };
}

export async function buscarOrdenProduccion(
  db: D1Database,
  id: string,
): Promise<OrdenProduccion | null> {
  return db
    .prepare(`SELECT ${COLUMNAS_ORDEN_PRODUCCION} FROM mfg_orders WHERE id = ?`)
    .bind(id)
    .first<OrdenProduccion>();
}

/** `GET /mfg-orders/:id`: saldos, eventos, novedades con fotos, subórdenes y correcciones. */
/**
 * `soloAutor`: un supervisor ve las novedades y fotos que reportó él, no las de otros (S-v2-02);
 * `null` = sin filtro (coordinador y administrador). Los saldos y reportes sí son de todos.
 */
export async function detalleOrdenProduccion(
  db: D1Database,
  id: string,
  soloAutor: string | null = null,
): Promise<DetalleOrdenProduccion> {
  const orden = await buscarOrdenProduccion(db, id);
  if (orden === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  const [reportes, novedades, fotos, subordenes, correcciones] = await Promise.all([
    db
      .prepare(
        `SELECT id, order_id, etapa, tipo, buenas, fin, reportado_por, client_created_at,
                server_received_at, created_at, updated_at
         FROM stage_reports WHERE order_id = ? ORDER BY server_received_at, id`,
      )
      .bind(id)
      .all<Record<string, unknown> & { fin: number }>(),
    db
      .prepare(
        `SELECT i.id, i.order_id, i.etapa, i.tipo_id, i.cantidad, i.descripcion, i.estado, i.corrige_a,
                i.reponer_desde_inicio, i.decidida_por, i.decidida_at, i.motivo_decision,
                i.reportado_por, i.client_created_at, i.server_received_at, i.version, i.created_at,
                i.updated_at, t.exige_foto AS tipo_exige_foto
         FROM stage_incidents AS i JOIN incident_types AS t ON t.id = i.tipo_id
         WHERE i.order_id = ?1 AND (?2 IS NULL OR i.reportado_por = ?2)
         ORDER BY i.server_received_at, i.id`,
      )
      .bind(id, soloAutor)
      .all<Record<string, unknown> & { reponer_desde_inicio: number; tipo_exige_foto: number }>(),
    db
      .prepare(
        `SELECT p.id, p.incident_id, p.mime, p.tamano_bytes, p.sha256, p.subido, p.subido_at,
                p.created_at, p.updated_at
         FROM incident_photos AS p JOIN stage_incidents AS i ON i.id = p.incident_id
         WHERE i.order_id = ?1 AND (?2 IS NULL OR i.reportado_por = ?2)
         ORDER BY p.created_at, p.id`,
      )
      .bind(id, soloAutor)
      .all<Record<string, unknown> & { subido: number; incident_id: string }>(),
    db
      .prepare(
        `SELECT ${COLUMNAS_ORDEN_PRODUCCION} FROM mfg_orders WHERE parent_id = ? ORDER BY id`,
      )
      .bind(id)
      .all<OrdenProduccion>(),
    db
      .prepare(
        `SELECT id, entidad, entidad_id, campo, valor_anterior, valor_nuevo, motivo, corregido_por,
                order_id, created_at, updated_at
         FROM corrections WHERE order_id = ? ORDER BY created_at, id`,
      )
      .bind(id)
      .all<DetalleOrdenProduccion['correcciones'][number]>(),
  ]);
  const saldos = (await saldosDe(db, [orden])).get(id) ?? [];
  return {
    orden,
    saldos,
    reportes: reportes.results.map((r) => ({
      ...r,
      fin: r.fin === 1,
    })) as DetalleOrdenProduccion['reportes'],
    novedades: novedades.results.map(({ tipo_exige_foto, ...n }) => {
      const suyas = fotos.results
        .filter((f) => f.incident_id === n.id)
        .map((f) => ({ ...f, subido: f.subido === 1 }));
      return {
        ...n,
        reponer_desde_inicio: n.reponer_desde_inicio === 1,
        fotos: suyas,
        falta_foto: tipo_exige_foto === 1 && suyas.length === 0,
      };
    }) as DetalleOrdenProduccion['novedades'],
    subordenes: subordenes.results,
    correcciones: correcciones.results,
  };
}
