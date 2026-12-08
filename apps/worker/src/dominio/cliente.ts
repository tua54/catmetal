// Inventario del producto y entregas al cliente (v3, ADR 0056, 0058): asignación de piezas APROBADAS a
// las líneas de la orden de compra, devoluciones con su orden de reposición. Nada pendiente se asigna
// (trigger `po_assignments_insercion` y validación aquí). El cierre automático de la orden de compra
// reutiliza `sentenciasEstadoOrdenCompra` (v2.1) sobre la vista `po_line_entregado` (migración 0018).

import { tienePermiso } from '@catmetal/shared';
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
import { sentenciasEstadoOrdenCompra } from './ordenes-compra';
import { planSinCambios, type PlanDeEscritura } from './plan';
import { contablesPorProducto } from './requerimiento';

export interface FilaInventario {
  product_id: string;
  codigo: string;
  descripcion: string;
  familia: string | null;
  clase: string | null;
  peso_kg: number | null;
  aprobadas: number;
  por_aprobar: number;
  en_reproceso: number;
  asignadas: number;
  disponibles: number;
}

/** Inventario por producto: aprobadas, por aprobar, en reproceso, asignadas al cliente y disponibles. */
export async function inventario(db: D1Database): Promise<FilaInventario[]> {
  const contables = await contablesPorProducto(db);
  const { results: repro } = await db
    .prepare(
      `SELECT i.product_id,
         SUM(CASE d.tipo WHEN 'reproceso' THEN d.piezas WHEN 'recuperar' THEN -d.piezas
                         WHEN 'reproceso_a_rechazo' THEN -d.piezas ELSE 0 END) AS n
       FROM pour_decisions d JOIN pour_items i ON i.id = d.item_id GROUP BY i.product_id`,
    )
    .all<{ product_id: string; n: number }>();
  const { results: asig } = await db
    .prepare('SELECT product_id, SUM(cantidad) AS n FROM po_assignments GROUP BY product_id')
    .all<{ product_id: string; n: number }>();
  const { results: productos } = await db
    .prepare(
      `SELECT id, codigo, descripcion, familia3 AS familia, clase, peso_kg FROM products
       WHERE id IN (SELECT product_id FROM pour_items) ORDER BY codigo`,
    )
    .all<{
      id: string;
      codigo: string;
      descripcion: string;
      familia: string | null;
      clase: string | null;
      peso_kg: number | null;
    }>();
  const rep = new Map(repro.map((r) => [r.product_id, r.n]));
  const as = new Map(asig.map((r) => [r.product_id, r.n]));
  return productos.map((p) => {
    const c = contables.get(p.id) ?? { aprobadas: 0, por_aprobar: 0 };
    const asignadas = as.get(p.id) ?? 0;
    return {
      product_id: p.id,
      codigo: p.codigo,
      descripcion: p.descripcion,
      familia: p.familia,
      clase: p.clase,
      peso_kg: p.peso_kg,
      aprobadas: c.aprobadas,
      por_aprobar: c.por_aprobar,
      en_reproceso: rep.get(p.id) ?? 0,
      asignadas,
      disponibles: c.aprobadas - asignadas,
    };
  });
}

/** `POST /po-assignments`: asigna piezas aprobadas a una línea de orden de compra (o su reposición). */
export async function asignarCliente(
  ctx: Contexto,
  entrada: { id: string; purchase_order_line_id: string; cantidad: number; reposicion: boolean },
): Promise<PlanDeEscritura<{ id: string; ya_registrada: boolean }>> {
  if (!tienePermiso(ctx.actor.rol, 'ordenes_compra.gestionar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  const previa = await ctx.db
    .prepare('SELECT purchase_order_line_id, cantidad FROM po_assignments WHERE id = ?')
    .bind(entrada.id)
    .first<{ purchase_order_line_id: string; cantidad: number }>();
  if (previa !== null) {
    if (
      previa.purchase_order_line_id !== entrada.purchase_order_line_id ||
      previa.cantidad !== entrada.cantidad
    ) {
      throw new ErrorApi('ID_DUPLICADO', { entidad: 'po_assignments', campos: ['id'] });
    }
    return planSinCambios({ id: entrada.id, ya_registrada: true });
  }
  const linea = await ctx.db
    .prepare('SELECT product_id, purchase_order_id FROM purchase_order_lines WHERE id = ?')
    .bind(entrada.purchase_order_line_id)
    .first<{ product_id: string; purchase_order_id: string }>();
  if (linea === null) {
    throw new ErrorApi('NO_ENCONTRADO', { campo: 'purchase_order_line_id' });
  }
  return {
    sentencias: [
      ctx.db
        .prepare(
          `INSERT INTO po_assignments (id, purchase_order_line_id, product_id, cantidad, reposicion, asignada_por, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          entrada.id,
          entrada.purchase_order_line_id,
          linea.product_id,
          entrada.cantidad,
          entrada.reposicion ? 1 : 0,
          ctx.actor.id,
          ctx.ahora,
        ),
      sentenciaAuditoria(ctx.db, {
        entidad: 'po_assignments',
        entidad_id: entrada.id,
        accion: entrada.reposicion ? 'entrega.reposicion' : 'entrega.asignar',
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        despues: {
          id: entrada.id,
          purchase_order_line_id: entrada.purchase_order_line_id,
          product_id: linea.product_id,
          cantidad: entrada.cantidad,
          reposicion: entrada.reposicion,
          asignada_por: ctx.actor.id,
          created_at: ctx.ahora,
        },
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      }),
      ...sentenciasEstadoOrdenCompra(ctx, linea.purchase_order_id),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    respuesta: { id: entrada.id, ya_registrada: false },
  };
}

export interface EntradaDevolucion {
  id: string;
  purchase_order_id: string;
  product_id: string;
  cantidad: number;
  motivo: string;
  fecha: string;
  prioridad: number;
  fecha_entrega: string;
  req_line_id: string;
}

/**
 * `POST /returns` (V3c): registra la devolución con orden de compra obligatoria y genera, en el mismo
 * batch, la orden de producción de reposición (tipo devolución) ligada a ella. El tope de lo entregado
 * lo exige el trigger `customer_returns_insercion` (dos devoluciones simultáneas no pueden pasarse).
 */
export async function crearDevolucion(
  ctx: Contexto,
  e: EntradaDevolucion,
): Promise<PlanDeEscritura<{ id: string; req_line_id: string; ya_registrada: boolean }>> {
  if (!tienePermiso(ctx.actor.rol, 'ordenes_compra.gestionar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  const previa = await ctx.db
    .prepare('SELECT cantidad, purchase_order_id FROM customer_returns WHERE id = ?')
    .bind(e.id)
    .first<{ cantidad: number; purchase_order_id: string }>();
  if (previa !== null) {
    if (previa.cantidad !== e.cantidad || previa.purchase_order_id !== e.purchase_order_id) {
      throw new ErrorApi('ID_DUPLICADO', { entidad: 'customer_returns', campos: ['id'] });
    }
    return planSinCambios({ id: e.id, req_line_id: e.req_line_id, ya_registrada: true });
  }
  const oc = await ctx.db
    .prepare('SELECT cliente FROM purchase_orders WHERE id = ?')
    .bind(e.purchase_order_id)
    .first<{ cliente: string }>();
  const linea = await ctx.db
    .prepare(
      'SELECT id FROM purchase_order_lines WHERE purchase_order_id = ? AND product_id = ? ORDER BY created_at, id LIMIT 1',
    )
    .bind(e.purchase_order_id, e.product_id)
    .first<{ id: string }>();
  if (oc === null || linea === null) {
    throw new ErrorApi('DEVOLUCION_PRODUCTO_NO_ES_DE_LA_ORDEN');
  }
  const marca = nuevaMarca();
  const aplicada = porMarca('customer_returns', { id: e.id }, marca);
  const marcaLinea = nuevaMarca();
  return {
    sentencias: [
      ctx.db
        .prepare(
          `INSERT INTO customer_returns (id, purchase_order_id, product_id, cantidad, motivo, fecha, estado,
             creada_por, version, created_at, updated_at, escritura_id)
           VALUES (?, ?, ?, ?, ?, ?, 'registrada', ?, 1, ?, ?, ?)`,
        )
        .bind(
          e.id,
          e.purchase_order_id,
          e.product_id,
          e.cantidad,
          e.motivo,
          e.fecha,
          ctx.actor.id,
          ctx.ahora,
          ctx.ahora,
          marca,
        ),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'customer_returns',
          entidad_id: e.id,
          accion: 'devolucion.crear',
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          despues: {
            id: e.id,
            purchase_order_id: e.purchase_order_id,
            product_id: e.product_id,
            cantidad: e.cantidad,
            motivo: e.motivo,
            fecha: e.fecha,
            estado: 'registrada',
            creada_por: ctx.actor.id,
            version: 1,
            created_at: ctx.ahora,
            updated_at: ctx.ahora,
          },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        aplicada,
      ),
      sentenciaDependiente(
        ctx.db,
        `INSERT INTO req_lines (id, codigo, prioridad, cliente, product_id, unidades, fecha_entrega, estado, tipo,
           purchase_order_id, purchase_order_line_id, return_id, creada_por, version, created_at, updated_at, escritura_id)
         SELECT ?, 'OP-' || printf('%05d', (SELECT COALESCE(MAX(CAST(substr(codigo, 4) AS INTEGER)), 0) + 1
           FROM req_lines WHERE codigo GLOB 'OP-[0-9]*')), ?, ?, ?, ?, ?, 'nueva', 'devolucion', ?, ?, ?, ?, 1, ?, ?, ?
         WHERE ${MARCADOR_CONDICION}`,
        [
          e.req_line_id,
          e.prioridad,
          oc.cliente,
          e.product_id,
          e.cantidad,
          e.fecha_entrega,
          e.purchase_order_id,
          linea.id,
          e.id,
          ctx.actor.id,
          ctx.ahora,
          ctx.ahora,
          marcaLinea,
        ],
        aplicada,
      ),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'req_lines',
          entidad_id: e.req_line_id,
          accion: 'requerimiento.crear_reposicion',
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          despues: {
            id: e.req_line_id,
            prioridad: e.prioridad,
            cliente: oc.cliente,
            product_id: e.product_id,
            unidades: e.cantidad,
            fecha_entrega: e.fecha_entrega,
            estado: 'nueva',
            tipo: 'devolucion',
            purchase_order_id: e.purchase_order_id,
            purchase_order_line_id: linea.id,
            return_id: e.id,
            creada_por: ctx.actor.id,
            version: 1,
            created_at: ctx.ahora,
          },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        porMarca('req_lines', { id: e.req_line_id }, marcaLinea),
      ),
      // La devolución baja lo entregado: una orden de compra cerrada pasa a "en reposición" (abierta).
      ...sentenciasEstadoOrdenCompra(ctx, e.purchase_order_id),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    aplicada,
    respuesta: { id: e.id, req_line_id: e.req_line_id, ya_registrada: false },
  };
}

/** Anula una devolución mal registrada, con motivo (y su línea de reposición si nada se repuso). */
export async function anularDevolucion(
  ctx: Contexto,
  id: string,
  motivo: string,
): Promise<PlanDeEscritura<null>> {
  if (!tienePermiso(ctx.actor.rol, 'ordenes_compra.gestionar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  const d = await ctx.db
    .prepare(
      'SELECT purchase_order_id, product_id, estado, version FROM customer_returns WHERE id = ?',
    )
    .bind(id)
    .first<{ purchase_order_id: string; product_id: string; estado: string; version: number }>();
  if (d === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  if (d.estado === 'anulada') {
    return planSinCambios(null);
  }
  const repuestas = await ctx.db
    .prepare(
      `SELECT COALESCE(SUM(a.cantidad), 0) AS n FROM po_assignments a
       JOIN purchase_order_lines l ON l.id = a.purchase_order_line_id
       WHERE a.reposicion = 1 AND l.purchase_order_id = ? AND l.product_id = ?`,
    )
    .bind(d.purchase_order_id, d.product_id)
    .first<{ n: number }>();
  if ((repuestas?.n ?? 0) > 0) {
    throw new ErrorApi('CONFLICTO', { motivo: 'ya hay piezas asignadas como reposición' });
  }
  const marca = nuevaMarca();
  return {
    sentencias: [
      ctx.db
        .prepare(
          `UPDATE customer_returns SET estado = 'anulada', anulada_motivo = ?, version = version + 1, updated_at = ?, escritura_id = ?
           WHERE id = ? AND version = ? AND estado = 'registrada'`,
        )
        .bind(motivo, ctx.ahora, marca, id, d.version),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'customer_returns',
          entidad_id: id,
          accion: 'devolucion.anular',
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          antes: { estado: 'registrada', version: d.version },
          despues: {
            estado: 'anulada',
            anulada_motivo: motivo,
            version: d.version + 1,
            updated_at: ctx.ahora,
          },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        porMarca('customer_returns', { id }, marca),
      ),
      ...sentenciasEstadoOrdenCompra(ctx, d.purchase_order_id),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    respuesta: null,
  };
}

export interface FilaDevolucion {
  id: string;
  purchase_order_id: string;
  numero_oc: string;
  cliente: string;
  product_id: string;
  codigo: string;
  cantidad: number;
  motivo: string;
  fecha: string;
  estado: string;
  anulada_motivo: string | null;
  req_line_id: string | null;
  req_codigo: string | null;
  /** Piezas ya repuestas al cliente (asignaciones de reposición de esa orden y producto). */
  repuestas: number;
  /** pendiente | parcial | repuesta | anulada */
  reposicion: 'pendiente' | 'parcial' | 'repuesta' | 'anulada';
  tiene_evidencia: number;
}

export async function listarDevoluciones(db: D1Database): Promise<FilaDevolucion[]> {
  const { results } = await db
    .prepare(
      `SELECT r.id, r.purchase_order_id, po.numero AS numero_oc, po.cliente, r.product_id, p.codigo, r.cantidad,
         r.motivo, r.fecha, r.estado, r.anulada_motivo,
         (SELECT l.id FROM req_lines l WHERE l.return_id = r.id) AS req_line_id,
         (SELECT l.codigo FROM req_lines l WHERE l.return_id = r.id) AS req_codigo,
         (SELECT COALESCE(SUM(a.cantidad), 0) FROM po_assignments a JOIN purchase_order_lines pl ON pl.id = a.purchase_order_line_id
           WHERE a.reposicion = 1 AND pl.purchase_order_id = r.purchase_order_id AND pl.product_id = r.product_id) AS repuestas,
         CASE WHEN r.evidencia_key IS NULL THEN 0 ELSE 1 END AS tiene_evidencia
       FROM customer_returns r JOIN purchase_orders po ON po.id = r.purchase_order_id
       JOIN products p ON p.id = r.product_id ORDER BY r.created_at DESC, r.id LIMIT 500`,
    )
    .all<Omit<FilaDevolucion, 'reposicion'>>();
  return results.map((r) => ({
    ...r,
    reposicion:
      r.estado === 'anulada'
        ? 'anulada'
        : r.repuestas <= 0
          ? 'pendiente'
          : r.repuestas >= r.cantidad
            ? 'repuesta'
            : 'parcial',
  }));
}

export interface DisponibleDevolucion {
  product_id: string;
  codigo: string;
  descripcion: string;
  entregado: number;
  devuelto: number;
  disponible: number;
}

/** Por producto de una orden de compra: lo entregado, lo ya devuelto y lo que aún se puede devolver. */
export async function disponiblesParaDevolver(
  db: D1Database,
  purchaseOrderId: string,
): Promise<DisponibleDevolucion[]> {
  const { results } = await db
    .prepare(
      `SELECT p.id AS product_id, p.codigo, p.descripcion,
         COALESCE((SELECT SUM(a.cantidad) FROM po_assignments a JOIN purchase_order_lines l ON l.id = a.purchase_order_line_id
           WHERE l.purchase_order_id = ?1 AND l.product_id = p.id AND a.reposicion = 0), 0) AS entregado,
         COALESCE((SELECT SUM(r.cantidad) FROM customer_returns r
           WHERE r.purchase_order_id = ?1 AND r.product_id = p.id AND r.estado = 'registrada'), 0) AS devuelto
       FROM products p WHERE p.id IN (SELECT product_id FROM purchase_order_lines WHERE purchase_order_id = ?1)
       ORDER BY p.codigo`,
    )
    .bind(purchaseOrderId)
    .all<{
      product_id: string;
      codigo: string;
      descripcion: string;
      entregado: number;
      devuelto: number;
    }>();
  return results.map((r) => ({ ...r, disponible: Math.max(0, r.entregado - r.devuelto) }));
}

const FIRMAS: readonly { mime: string; firma: readonly number[] }[] = [
  { mime: 'image/jpeg', firma: [0xff, 0xd8, 0xff] },
  { mime: 'image/png', firma: [0x89, 0x50, 0x4e, 0x47] },
  { mime: 'application/pdf', firma: [0x25, 0x50, 0x44, 0x46, 0x2d] },
];

/** Tipo permitido de la evidencia de una devolución (foto o PDF), verificado por sus primeros bytes. */
export function tipoEvidenciaDevolucion(bytes: Uint8Array, declarado: string | null): string {
  const f = FIRMAS.find((x) => x.mime === declarado);
  if (f === undefined || !f.firma.every((b, i) => bytes[i] === b)) {
    throw new ErrorApi('EVIDENCIA_TIPO_INVALIDO', { mime_declarado: declarado ?? '' });
  }
  return f.mime;
}

/** Guarda la clave de la evidencia (una sola vez) con su auditoría. */
export async function planEvidenciaDevolucion(
  ctx: Contexto,
  id: string,
  clave: string,
): Promise<PlanDeEscritura<null>> {
  if (!tienePermiso(ctx.actor.rol, 'ordenes_compra.gestionar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  const d = await ctx.db
    .prepare('SELECT estado, evidencia_key, version FROM customer_returns WHERE id = ?')
    .bind(id)
    .first<{ estado: string; evidencia_key: string | null; version: number }>();
  if (d === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  if (d.evidencia_key !== null) {
    throw new ErrorApi('EVIDENCIA_YA_SUBIDA');
  }
  const marca = nuevaMarca();
  return {
    sentencias: [
      ctx.db
        .prepare(
          `UPDATE customer_returns SET evidencia_key = ?, version = version + 1, updated_at = ?, escritura_id = ?
           WHERE id = ? AND evidencia_key IS NULL AND version = ?`,
        )
        .bind(clave, ctx.ahora, marca, id, d.version),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'customer_returns',
          entidad_id: id,
          accion: 'devolucion.evidencia',
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          antes: { evidencia_key: null, version: d.version },
          despues: { evidencia_key: clave, version: d.version + 1, updated_at: ctx.ahora },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        porMarca('customer_returns', { id }, marca),
      ),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    respuesta: null,
  };
}
