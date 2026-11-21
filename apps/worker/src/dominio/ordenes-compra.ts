// Órdenes de compra y asignaciones (v2, ADR 0037; R10, supuestos 5 y 6). Las gestiona el coordinador
// de logística. La orden y sus líneas se crean en un solo batch; el PDF (opcional) se declara al
// crearla y los bytes se suben después (`PUT /purchase-orders/:id/pdf`). Una asignación reparte
// piezas RECIBIDAS de una orden de producción a una línea; los límites (asignado ≤ recibido y ≤
// cantidad de la línea, mismo producto) los garantizan triggers y se traducen a su código.

import {
  type AsignacionOrdenCompra,
  type CrearAsignacion,
  type CrearOrdenCompra,
  type DetalleOrdenCompra,
  LIMITE_PAGINA_DEFECTO,
  type ListaOrdenesCompra,
  type ListarOrdenesCompraQuery,
  type OrdenCompra,
  uuidv7,
} from '@catmetal/shared';
import {
  MARCADOR_CONDICION,
  nuevaMarca,
  porMarca,
  sentenciaAuditoria,
  sentenciaAuditoriaCondicional,
  sentenciaDependiente,
} from '../auditoria/auditar';
import { ErrorApi } from '../errores';
import type { Contexto } from './contexto';
import type { PlanDeEscritura } from './plan';
import { escaparLike } from './productos';

export const COLUMNAS_ORDEN_COMPRA =
  'id, numero, cliente, fecha, fecha_envio, observaciones, creada_por, pdf_tamano_bytes, pdf_sha256, pdf_subido, pdf_subido_at, created_at, updated_at';

type FilaOrdenCompra = Omit<OrdenCompra, 'pdf_subido'> & { pdf_subido: number };

export function ordenCompraDe(fila: FilaOrdenCompra): OrdenCompra {
  return { ...fila, pdf_subido: fila.pdf_subido === 1 };
}

/** Clave del PDF en R2. Nunca se expone por la API. */
export function clavePdfOrdenCompra(id: string): string {
  return `ordenes-compra/${id}.pdf`;
}

/** `POST /purchase-orders`: orden, líneas y auditoría de cada una, en un solo batch. */
export async function crearOrdenCompra(
  ctx: Contexto,
  entrada: CrearOrdenCompra,
): Promise<PlanDeEscritura<DetalleOrdenCompra>> {
  const ids = [...new Set(entrada.lineas.map((l) => l.product_id))];
  const { results } = await ctx.db
    .prepare('SELECT id FROM products WHERE id IN (SELECT value FROM json_each(?)) AND activo = 1')
    .bind(JSON.stringify(ids))
    .all<{ id: string }>();
  if (results.length !== ids.length) {
    throw new ErrorApi('NO_ENCONTRADO', { campo: 'lineas.product_id' });
  }

  const id = uuidv7();
  const marca = nuevaMarca();
  const aplicada = porMarca('purchase_orders', { id }, marca);
  const orden: OrdenCompra = {
    id,
    numero: entrada.numero,
    cliente: entrada.cliente,
    fecha: entrada.fecha,
    fecha_envio: entrada.fecha_envio,
    observaciones: entrada.observaciones,
    creada_por: ctx.actor.id,
    pdf_tamano_bytes: entrada.pdf?.tamano_bytes ?? null,
    pdf_sha256: entrada.pdf?.sha256 ?? null,
    pdf_subido: false,
    pdf_subido_at: null,
    created_at: ctx.ahora,
    updated_at: ctx.ahora,
  };
  const lineas = entrada.lineas.map((l) => ({
    id: uuidv7(),
    purchase_order_id: id,
    product_id: l.product_id,
    descripcion: l.descripcion,
    cantidad: l.cantidad,
    unidad: l.unidad,
    precio_unitario: l.precio_unitario,
    asignado: 0,
    created_at: ctx.ahora,
    updated_at: ctx.ahora,
  }));
  const sentencias: D1PreparedStatement[] = [
    ctx.db
      .prepare(
        `INSERT INTO purchase_orders (id, numero, cliente, fecha, fecha_envio, observaciones,
           creada_por, pdf_storage_key, pdf_tamano_bytes, pdf_sha256, pdf_subido, pdf_subido_at,
           created_at, updated_at, escritura_id)
         VALUES (?,?,?,?,?,?,?,?,?,?,0,NULL,?,?,?)`,
      )
      .bind(
        id,
        orden.numero,
        orden.cliente,
        orden.fecha,
        orden.fecha_envio,
        orden.observaciones,
        orden.creada_por,
        entrada.pdf === null ? null : clavePdfOrdenCompra(id),
        orden.pdf_tamano_bytes,
        orden.pdf_sha256,
        ctx.ahora,
        ctx.ahora,
        marca,
      ),
    sentenciaAuditoriaCondicional(
      ctx.db,
      {
        entidad: 'purchase_orders',
        entidad_id: id,
        accion: 'orden_compra.crear',
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        despues: { ...orden },
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      },
      aplicada,
    ),
  ];
  for (const linea of lineas) {
    const { asignado: _derivado, ...fila } = linea;
    void _derivado;
    sentencias.push(
      sentenciaDependiente(
        ctx.db,
        `INSERT INTO purchase_order_lines (id, purchase_order_id, product_id, descripcion, cantidad,
           unidad, precio_unitario, created_at, updated_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${MARCADOR_CONDICION}`,
        [
          fila.id,
          fila.purchase_order_id,
          fila.product_id,
          fila.descripcion,
          fila.cantidad,
          fila.unidad,
          fila.precio_unitario,
          ctx.ahora,
          ctx.ahora,
        ],
        aplicada,
      ),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'purchase_order_lines',
          entidad_id: fila.id,
          accion: 'orden_compra.linea_crear',
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          despues: { ...fila },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        aplicada,
      ),
    );
  }
  return {
    sentencias,
    principal: { indice: 0, cambiosEsperados: 1 },
    aplicada,
    respuesta: { orden_compra: orden, lineas, asignaciones: [] },
  };
}

/** `GET /purchase-orders`: cursor sobre el id; filtros `cliente` y `q` (número o cliente). */
export async function listarOrdenesCompra(
  db: D1Database,
  query: ListarOrdenesCompraQuery,
): Promise<ListaOrdenesCompra> {
  const limite = query.limite ?? LIMITE_PAGINA_DEFECTO;
  const patron = query.q === undefined ? null : `%${escaparLike(query.q.toUpperCase())}%`;
  const { results } = await db
    .prepare(
      `SELECT ${COLUMNAS_ORDEN_COMPRA} FROM purchase_orders
       WHERE id > ?1 AND (?2 IS NULL OR cliente = ?2)
         AND (?3 IS NULL OR upper(numero) LIKE ?3 ESCAPE '\\' OR upper(cliente) LIKE ?3 ESCAPE '\\')
       ORDER BY id LIMIT ?4`,
    )
    .bind(query.cursor ?? '', query.cliente ?? null, patron, limite + 1)
    .all<FilaOrdenCompra>();
  const pagina = results.slice(0, limite);
  const ultimo = pagina.at(-1);
  return {
    ordenes_compra: pagina.map(ordenCompraDe),
    siguiente_cursor: results.length > limite && ultimo !== undefined ? ultimo.id : null,
  };
}

export async function buscarOrdenCompra(
  db: D1Database,
  id: string,
): Promise<(FilaOrdenCompra & { pdf_storage_key: string | null }) | null> {
  return db
    .prepare(`SELECT ${COLUMNAS_ORDEN_COMPRA}, pdf_storage_key FROM purchase_orders WHERE id = ?`)
    .bind(id)
    .first();
}

/** `GET /purchase-orders/:id`: líneas con lo asignado (avance por línea) y asignaciones. */
export async function detalleOrdenCompra(db: D1Database, id: string): Promise<DetalleOrdenCompra> {
  const fila = await buscarOrdenCompra(db, id);
  if (fila === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  const [lineas, asignaciones] = await Promise.all([
    db
      .prepare(
        `SELECT l.id, l.purchase_order_id, l.product_id, l.descripcion, l.cantidad, l.unidad,
                l.precio_unitario, l.created_at, l.updated_at,
                COALESCE((SELECT sum(a.cantidad) FROM po_allocations AS a WHERE a.line_id = l.id), 0)
                  AS asignado
         FROM purchase_order_lines AS l WHERE l.purchase_order_id = ? ORDER BY l.id`,
      )
      .bind(id)
      .all<DetalleOrdenCompra['lineas'][number]>(),
    db
      .prepare(
        `SELECT a.id, a.line_id, a.order_id, a.cantidad, a.asignada_por, a.created_at, a.updated_at
         FROM po_allocations AS a JOIN purchase_order_lines AS l ON l.id = a.line_id
         WHERE l.purchase_order_id = ? ORDER BY a.id`,
      )
      .bind(id)
      .all<AsignacionOrdenCompra>(),
  ]);
  const { pdf_storage_key: _clave, ...publica } = fila;
  void _clave;
  return {
    orden_compra: ordenCompraDe(publica),
    lineas: lineas.results,
    asignaciones: asignaciones.results,
  };
}

/**
 * `POST /allocations`: asigna piezas recibidas de una orden de producción a una línea. Los límites
 * y el producto los comprueban los triggers (`ASIGNACION_EXCEDE_RECIBIDO`, `ASIGNACION_EXCEDE_LINEA`,
 * `PRODUCTO_NO_COINCIDE`): dos asignaciones simultáneas no pueden pasarse (se evalúan en SQL, en
 * serie).
 */
export async function crearAsignacion(
  ctx: Contexto,
  entrada: CrearAsignacion,
): Promise<PlanDeEscritura<AsignacionOrdenCompra>> {
  const [linea, orden] = await Promise.all([
    ctx.db
      .prepare('SELECT id FROM purchase_order_lines WHERE id = ?')
      .bind(entrada.line_id)
      .first(),
    ctx.db.prepare('SELECT id FROM mfg_orders WHERE id = ?').bind(entrada.order_id).first(),
  ]);
  if (linea === null) {
    throw new ErrorApi('NO_ENCONTRADO', { campo: 'line_id' });
  }
  if (orden === null) {
    throw new ErrorApi('NO_ENCONTRADO', { campo: 'order_id' });
  }
  const asignacion: AsignacionOrdenCompra = {
    id: uuidv7(),
    line_id: entrada.line_id,
    order_id: entrada.order_id,
    cantidad: entrada.cantidad,
    asignada_por: ctx.actor.id,
    created_at: ctx.ahora,
    updated_at: ctx.ahora,
  };
  return {
    sentencias: [
      ctx.db
        .prepare(
          `INSERT INTO po_allocations (id, line_id, order_id, cantidad, asignada_por, created_at,
             updated_at) VALUES (?,?,?,?,?,?,?)`,
        )
        .bind(
          asignacion.id,
          asignacion.line_id,
          asignacion.order_id,
          asignacion.cantidad,
          asignacion.asignada_por,
          ctx.ahora,
          ctx.ahora,
        ),
      sentenciaAuditoria(ctx.db, {
        entidad: 'po_allocations',
        entidad_id: asignacion.id,
        accion: 'asignacion.crear',
        order_id: asignacion.order_id,
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        despues: { ...asignacion },
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      }),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    respuesta: asignacion,
  };
}
