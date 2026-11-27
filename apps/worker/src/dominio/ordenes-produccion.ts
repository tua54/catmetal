// Órdenes de producción por etapas (v2, ADR 0030, 0032, 0038). Las crea el coordinador de
// logística con la ruta elegida (R1, R2); copian el producto tal como está (inmutable). Aquí
// también están las lecturas con saldos derivados (misma regla que la vista `stage_balance`).

import {
  type AsignarResponsable,
  type CrearOrdenProduccion,
  type DetalleOrdenProduccion,
  type EventoNovedad,
  type EventoReporte,
  LIMITE_PAGINA_DEFECTO,
  type ListarOrdenesProduccionQuery,
  type OrdenProduccion,
  type SaldoEtapaApi,
  type SupervisorResponsable,
  saldosConEstado,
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
import { escaparLike, type FilaProducto } from './productos';
import { planSinCambios, type PlanDeEscritura } from './plan';

export const COLUMNAS_ORDEN_PRODUCCION =
  'id, codigo, product_id, producto_codigo, producto_cliente, producto_descripcion, producto_material, producto_peso_kg, cantidad, fecha_entrega, ruta, parent_id, raiz_id, origen_novedad_id, estado, cerrada_at, creada_por, responsable_id, purchase_order_id, version, created_at, updated_at';

/**
 * Columnas de lectura: las de la tabla más tres datos derivados (v2.2): el número y el cliente de la
 * orden de compra vinculada (ADR 0047; el cliente de los informes sale de ella, no del producto) y la
 * familia de material del producto (ADR 0046). Solo para `FROM mfg_orders` sin alias.
 */
export const SELECT_ORDEN_PRODUCCION = `${COLUMNAS_ORDEN_PRODUCCION},
  (SELECT po.numero FROM purchase_orders AS po WHERE po.id = mfg_orders.purchase_order_id) AS orden_compra_numero,
  (SELECT po.cliente FROM purchase_orders AS po WHERE po.id = mfg_orders.purchase_order_id) AS cliente,
  (SELECT p.familia FROM products AS p WHERE p.id = mfg_orders.product_id) AS producto_familia`;

export type FilaOrdenProduccion = OrdenProduccion;

export type OrdenConSaldos = OrdenProduccion & { saldos: SaldoEtapaApi[] };

/** `POST /mfg-orders`: copia el producto, fija la ruta y audita en el mismo batch. */
export async function crearOrdenProduccion(
  ctx: Contexto,
  entrada: CrearOrdenProduccion,
): Promise<PlanDeEscritura<OrdenProduccion>> {
  const producto = await ctx.db
    .prepare(
      'SELECT id, codigo, cliente, descripcion, material, peso_kg, familia, activo FROM products WHERE id = ?',
    )
    .bind(entrada.product_id)
    .first<
      Pick<
        FilaProducto,
        'id' | 'codigo' | 'cliente' | 'descripcion' | 'material' | 'peso_kg' | 'familia' | 'activo'
      >
    >();
  if (producto === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  if (producto.activo !== 1) {
    throw new ErrorApi('VALIDACION', { campo: 'product_id', motivo: 'El producto está inactivo.' });
  }
  // v2.2 (ADR 0047): la orden de compra (cliente) para la que se fabrica; opcional.
  let ordenCompra: { numero: string; cliente: string } | null = null;
  if (entrada.purchase_order_id !== null) {
    ordenCompra = await ctx.db
      .prepare('SELECT numero, cliente FROM purchase_orders WHERE id = ?')
      .bind(entrada.purchase_order_id)
      .first<{ numero: string; cliente: string }>();
    if (ordenCompra === null) {
      throw new ErrorApi('NO_ENCONTRADO', { campo: 'purchase_order_id' });
    }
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
    responsable_id: entrada.responsable_id,
    purchase_order_id: entrada.purchase_order_id,
    orden_compra_numero: ordenCompra?.numero ?? null,
    cliente: ordenCompra?.cliente ?? null,
    producto_familia: producto.familia,
    version: 1,
    created_at: ctx.ahora,
    updated_at: ctx.ahora,
  };
  return {
    sentencias: [
      ctx.db
        .prepare(
          `INSERT INTO mfg_orders (${COLUMNAS_ORDEN_PRODUCCION})
           VALUES (?,?,?,?,?,?,?,?,?,?,?,NULL,?,NULL,'abierta',NULL,?,?,?,1,?,?)`,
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
          fila.responsable_id,
          fila.purchase_order_id,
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
    resultado.set(orden.id, saldosConEstado(orden.ruta, orden.cantidad, rep, nov));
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
      `SELECT ${SELECT_ORDEN_PRODUCCION} FROM mfg_orders
       WHERE id > ?1 AND (?2 IS NULL OR estado = ?2)
         AND (?3 IS NULL OR upper(codigo) LIKE ?3 ESCAPE '\\' OR upper(producto_codigo) LIKE ?3 ESCAPE '\\'
              OR upper(producto_cliente) LIKE ?3 ESCAPE '\\')
         AND (?4 IS NULL OR (?4 = 1 AND parent_id IS NULL) OR (?4 = 0 AND parent_id IS NOT NULL))
         AND (?6 IS NULL OR responsable_id = ?6)
       ORDER BY id LIMIT ?5`,
    )
    .bind(
      query.cursor ?? '',
      query.estado ?? null,
      patron,
      raiz,
      limite + 1,
      query.responsable ?? null,
    )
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
    .prepare(`SELECT ${SELECT_ORDEN_PRODUCCION} FROM mfg_orders WHERE id = ?`)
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
        `SELECT id, order_id, etapa, tipo, buenas, fin, plano, modelo, molde, reportado_por,
                client_created_at, server_received_at, created_at, updated_at
         FROM stage_reports WHERE order_id = ? ORDER BY server_received_at, id`,
      )
      .bind(id)
      .all<
        Record<string, unknown> & {
          fin: number;
          plano: number | null;
          modelo: number | null;
          molde: number | null;
        }
      >(),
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
      .prepare(`SELECT ${SELECT_ORDEN_PRODUCCION} FROM mfg_orders WHERE parent_id = ? ORDER BY id`)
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
      plano: r.plano === null ? null : r.plano === 1,
      modelo: r.modelo === null ? null : r.modelo === 1,
      molde: r.molde === null ? null : r.molde === 1,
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
    responsable: (await responsablesDe(db, [orden]))[0] ?? null,
  };
}

/** Supervisores activos que se pueden elegir como responsables (v2.1, A3). */
export async function listarSupervisoresResponsables(
  db: D1Database,
): Promise<SupervisorResponsable[]> {
  const { results } = await db
    .prepare(
      "SELECT id, nombre FROM users WHERE rol = 'supervisor' AND activo = 1 ORDER BY nombre, id",
    )
    .all<SupervisorResponsable>();
  return results;
}

/** Nombre de los responsables de las órdenes dadas (para el tablero y las listas). */
export async function responsablesDe(
  db: D1Database,
  ordenes: readonly Pick<OrdenProduccion, 'responsable_id'>[],
): Promise<SupervisorResponsable[]> {
  const ids = [
    ...new Set(ordenes.flatMap((o) => (o.responsable_id === null ? [] : [o.responsable_id]))),
  ];
  if (ids.length === 0) {
    return [];
  }
  const { results } = await db
    .prepare(
      'SELECT id, nombre FROM users WHERE id IN (SELECT value FROM json_each(?)) ORDER BY nombre, id',
    )
    .bind(JSON.stringify(ids))
    .all<SupervisorResponsable>();
  return results;
}

/**
 * `POST /mfg-orders/:id/responsible` (v2.1, A3, ADR 0041): asigna, cambia o quita el supervisor
 * responsable. Es solo informativo. Cada cambio lleva su auditoría en el mismo batch; un cambio que
 * no cambia nada no escribe.
 */
export async function asignarResponsable(
  ctx: Contexto,
  orderId: string,
  entrada: AsignarResponsable,
): Promise<PlanDeEscritura<OrdenProduccion>> {
  const orden = await buscarOrdenProduccion(ctx.db, orderId);
  if (orden === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  if (orden.estado !== 'abierta') {
    throw new ErrorApi('ORDEN_CERRADA');
  }
  if (orden.responsable_id === entrada.responsable_id) {
    return planSinCambios(orden);
  }
  if (orden.version !== entrada.version) {
    throw new ErrorApi('CONFLICTO');
  }
  if (entrada.responsable_id !== null) {
    const supervisor = await ctx.db
      .prepare("SELECT id FROM users WHERE id = ? AND rol = 'supervisor' AND activo = 1")
      .bind(entrada.responsable_id)
      .first();
    if (supervisor === null) {
      throw new ErrorApi('RESPONSABLE_INVALIDO');
    }
  }
  const marca = nuevaMarca();
  const aplicada = porMarca('mfg_orders', { id: orderId }, marca);
  const despues: OrdenProduccion = {
    ...orden,
    responsable_id: entrada.responsable_id,
    version: orden.version + 1,
    updated_at: ctx.ahora,
  };
  return {
    sentencias: [
      ctx.db
        .prepare(
          `UPDATE mfg_orders SET responsable_id = ?, version = version + 1, updated_at = ?,
             escritura_id = ?
           WHERE id = ? AND estado = 'abierta' AND version = ?`,
        )
        .bind(entrada.responsable_id, ctx.ahora, marca, orderId, entrada.version),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'mfg_orders',
          entidad_id: orderId,
          accion: 'orden_produccion.responsable',
          order_id: orderId,
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          antes: { responsable_id: orden.responsable_id },
          despues: { responsable_id: entrada.responsable_id },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        aplicada,
      ),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    aplicada,
    respuesta: despues,
  };
}
