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
import { planSinCambios, type PlanDeEscritura } from './plan';
import { escaparLike } from './productos';

/**
 * Estado visible (v2.1, A5): `cerrada` si está guardada así; `parcial` si tiene asignaciones y aún no
 * se cierra; `abierta` si no tiene ninguna. Solo `abierta` y `cerrada` se guardan.
 */
const ESTADO_VISIBLE = `CASE WHEN po.estado = 'cerrada' THEN 'cerrada'
  WHEN EXISTS (SELECT 1 FROM po_line_entregado AS e WHERE e.purchase_order_id = po.id AND e.entregado > 0) THEN 'parcial'
  ELSE 'abierta' END`;

export const COLUMNAS_ORDEN_COMPRA = `po.id, po.numero, po.cliente, po.fecha, po.fecha_envio, po.observaciones, po.creada_por, po.pdf_tamano_bytes, po.pdf_sha256, po.pdf_subido, po.pdf_subido_at, po.cerrada_at, po.created_at, po.updated_at, ${ESTADO_VISIBLE} AS estado`;

type FilaOrdenCompra = Omit<OrdenCompra, 'pdf_subido' | 'falta_pdf'> & { pdf_subido: number };

export function ordenCompraDe(fila: FilaOrdenCompra): OrdenCompra {
  return { ...fila, pdf_subido: fila.pdf_subido === 1, falta_pdf: fila.pdf_subido !== 1 };
}

/** Condición SQL: todas las líneas de la orden de compra `?1` tienen asignada la cantidad pedida. */
const COMPLETA = `EXISTS (SELECT 1 FROM purchase_order_lines AS l WHERE l.purchase_order_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM po_line_entregado AS e WHERE e.purchase_order_id = ?1 AND e.entregado <> e.cantidad)`;

/**
 * Sentencias que cierran la orden de compra si quedó completa y la reabren si volvió a faltar
 * cantidad (v2.1, A5; ADR 0042), cada una con su auditoría condicionada a su propia marca. Se
 * agregan AL FINAL del batch del cambio que las provoca (asignación o corrección): así el estado
 * y el dato que lo causa se confirman o se revierten juntos. Los triggers de la 0014 repiten la
 * regla como red de seguridad.
 */
export function sentenciasEstadoOrdenCompra(
  ctx: Contexto,
  purchaseOrderId: string,
): D1PreparedStatement[] {
  const cerrar = nuevaMarca();
  const reabrir = nuevaMarca();
  const auditoria = (
    accion: string,
    marca: string,
    antes: string,
    despues: Record<string, unknown>,
  ) =>
    sentenciaAuditoriaCondicional(
      ctx.db,
      {
        entidad: 'purchase_orders',
        entidad_id: purchaseOrderId,
        accion,
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        antes: { estado: antes },
        despues,
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      },
      porMarca('purchase_orders', { id: purchaseOrderId }, marca),
    );
  return [
    ctx.db
      .prepare(
        `UPDATE purchase_orders
         SET estado = 'cerrada', cerrada_at = ?2, updated_at = ?2, escritura_id = ?3
         WHERE id = ?1 AND estado = 'abierta' AND ${COMPLETA}`,
      )
      .bind(purchaseOrderId, ctx.ahora, cerrar),
    auditoria('orden_compra.cerrar', cerrar, 'abierta', {
      estado: 'cerrada',
      cerrada_at: ctx.ahora,
    }),
    ctx.db
      .prepare(
        `UPDATE purchase_orders
         SET estado = 'abierta', cerrada_at = NULL, updated_at = ?2, escritura_id = ?3
         WHERE id = ?1 AND estado = 'cerrada' AND NOT (${COMPLETA})`,
      )
      .bind(purchaseOrderId, ctx.ahora, reabrir),
    auditoria('orden_compra.reabrir', reabrir, 'cerrada', { estado: 'abierta' }),
  ];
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
    pdf_tamano_bytes: entrada.pdf.tamano_bytes,
    pdf_sha256: entrada.pdf.sha256,
    pdf_subido: false,
    pdf_subido_at: null,
    estado: 'abierta',
    cerrada_at: null,
    // v2.2 (B5): el PDF cuenta cuando está efectivamente subido, no solo declarado.
    falta_pdf: true,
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
        clavePdfOrdenCompra(id),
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
  // v3 (V1, ADR 0052): cada línea de la orden de compra genera su línea del requerimiento, ligada a ella,
  // con código automático. Sin fecha de entrega en la línea se usa la de envío o fecha + 30 días
  // (docs/preguntas-abiertas.md); sin prioridad, 2.
  const porDefecto = new Date(Date.parse(`${entrada.fecha}T00:00:00Z`) + 30 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  lineas.forEach((linea, i) => {
    const extra = entrada.lineas[i];
    const reqId = uuidv7();
    const entrega = extra?.fecha_entrega ?? entrada.fecha_envio ?? porDefecto;
    const prioridad = extra?.prioridad ?? 2;
    sentencias.push(
      sentenciaDependiente(
        ctx.db,
        `INSERT INTO req_lines (id, codigo, prioridad, cliente, product_id, unidades, fecha_entrega, estado, tipo,
           purchase_order_id, purchase_order_line_id, creada_por, version, created_at, updated_at)
         SELECT ?, 'OP-' || printf('%05d', (SELECT COALESCE(MAX(CAST(substr(codigo, 4) AS INTEGER)), 0) + 1
           FROM req_lines WHERE codigo GLOB 'OP-[0-9]*')), ?, ?, ?, ?, ?, 'nueva', 'normal', ?, ?, ?, 1, ?, ?
         WHERE ${MARCADOR_CONDICION}`,
        [
          reqId,
          prioridad,
          entrada.cliente,
          linea.product_id,
          linea.cantidad,
          entrega,
          id,
          linea.id,
          ctx.actor.id,
          ctx.ahora,
          ctx.ahora,
        ],
        aplicada,
      ),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'req_lines',
          entidad_id: reqId,
          accion: 'requerimiento.crear_desde_oc',
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          despues: {
            id: reqId,
            prioridad,
            cliente: entrada.cliente,
            product_id: linea.product_id,
            unidades: linea.cantidad,
            fecha_entrega: entrega,
            estado: 'nueva',
            tipo: 'normal',
            purchase_order_id: id,
            purchase_order_line_id: linea.id,
            creada_por: ctx.actor.id,
            version: 1,
            created_at: ctx.ahora,
          },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        aplicada,
      ),
    );
  });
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
      `SELECT ${COLUMNAS_ORDEN_COMPRA} FROM purchase_orders AS po
       WHERE po.id > ?1 AND (?2 IS NULL OR po.cliente = ?2)
         AND (?3 IS NULL OR upper(po.numero) LIKE ?3 ESCAPE '\\' OR upper(po.cliente) LIKE ?3 ESCAPE '\\')
         AND (?5 IS NULL OR (${ESTADO_VISIBLE}) = ?5)
         AND (?6 IS NULL OR (?6 = 1 AND po.pdf_subido = 0)
              OR (?6 = 0 AND po.pdf_subido = 1))
       ORDER BY po.id LIMIT ?4`,
    )
    .bind(
      query.cursor ?? '',
      query.cliente ?? null,
      patron,
      limite + 1,
      query.estado ?? null,
      query.falta_pdf === undefined ? null : query.falta_pdf ? 1 : 0,
    )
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
    .prepare(
      `SELECT ${COLUMNAS_ORDEN_COMPRA}, po.pdf_storage_key FROM purchase_orders AS po WHERE po.id = ?`,
    )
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
      .prepare(
        `SELECT l.id, l.purchase_order_id, po.estado, po.pdf_subido
         FROM purchase_order_lines AS l JOIN purchase_orders AS po ON po.id = l.purchase_order_id
         WHERE l.id = ?`,
      )
      .bind(entrada.line_id)
      .first<{
        id: string;
        purchase_order_id: string;
        estado: 'abierta' | 'cerrada';
        pdf_subido: number;
      }>(),
    ctx.db.prepare('SELECT id FROM mfg_orders WHERE id = ?').bind(entrada.order_id).first(),
  ]);
  if (linea === null) {
    throw new ErrorApi('NO_ENCONTRADO', { campo: 'line_id' });
  }
  if (orden === null) {
    throw new ErrorApi('NO_ENCONTRADO', { campo: 'order_id' });
  }
  // v2.1 (A6, A5) y v2.2 (B5, ADR 0050): sin el PDF subido o cerrada no admite asignaciones (también lo
  // exige el trigger de la 0015).
  if (linea.pdf_subido !== 1) {
    throw new ErrorApi('ORDEN_COMPRA_SIN_PDF');
  }
  if (linea.estado === 'cerrada') {
    throw new ErrorApi('ORDEN_COMPRA_CERRADA');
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
      // Si esta asignación completa la orden de compra, se cierra en el mismo batch (A5).
      ...sentenciasEstadoOrdenCompra(ctx, linea.purchase_order_id),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    respuesta: asignacion,
  };
}

/**
 * `POST /purchase-orders/:id/pdf` (v2.1, A6): declara el PDF de una orden de compra que aún no lo
 * tiene (las creadas antes de que fuera obligatorio). Los bytes se suben después con `PUT …/pdf`,
 * igual que al crearla. Con los mismos datos que ya tiene, responde sin escribir.
 */
export async function adjuntarPdfOrdenCompra(
  ctx: Contexto,
  id: string,
  pdf: { tamano_bytes: number; sha256: string },
): Promise<PlanDeEscritura<OrdenCompra>> {
  const fila = await buscarOrdenCompra(ctx.db, id);
  if (fila === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  const { pdf_storage_key: clave, ...publica } = fila;
  if (clave !== null) {
    if (fila.pdf_tamano_bytes === pdf.tamano_bytes && fila.pdf_sha256 === pdf.sha256) {
      return planSinCambios(ordenCompraDe(publica));
    }
    throw new ErrorApi('CONFLICTO', { motivo: 'La orden de compra ya tiene un PDF.' });
  }
  const marca = nuevaMarca();
  const aplicada = porMarca('purchase_orders', { id }, marca);
  return {
    sentencias: [
      ctx.db
        .prepare(
          `UPDATE purchase_orders SET pdf_storage_key = ?, pdf_tamano_bytes = ?, pdf_sha256 = ?,
             updated_at = ?, escritura_id = ?
           WHERE id = ? AND pdf_storage_key IS NULL`,
        )
        .bind(clavePdfOrdenCompra(id), pdf.tamano_bytes, pdf.sha256, ctx.ahora, marca, id),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'purchase_orders',
          entidad_id: id,
          accion: 'orden_compra.adjuntar_pdf',
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          antes: { pdf_tamano_bytes: null, pdf_sha256: null },
          despues: { pdf_tamano_bytes: pdf.tamano_bytes, pdf_sha256: pdf.sha256 },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        aplicada,
      ),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    aplicada,
    respuesta: ordenCompraDe({
      ...publica,
      pdf_tamano_bytes: pdf.tamano_bytes,
      pdf_sha256: pdf.sha256,
      updated_at: ctx.ahora,
    }),
  };
}
