// Datos de ejemplo del contrato de órdenes de compra para las pruebas (v2, F5.2). Solo pruebas.

import {
  uuidv7,
  type AsignacionOrdenCompra,
  type DetalleOrdenCompra,
  type LineaOrdenCompra,
  type OrdenCompra,
} from '@catmetal/shared';

const AHORA = '2026-11-10T15:00:00.000Z';

export function ordenCompra(base: Partial<OrdenCompra> = {}): OrdenCompra {
  return {
    id: uuidv7(),
    numero: 'OC-1001',
    cliente: 'Acerías del Norte',
    fecha: '2026-11-01',
    fecha_envio: '2026-12-01',
    observaciones: null,
    creada_por: uuidv7(),
    // v2.1 (A6): por defecto la orden de compra tiene su PDF (obligatorio al crearla).
    pdf_tamano_bytes: 1000,
    pdf_sha256: 'a'.repeat(64),
    pdf_subido: true,
    pdf_subido_at: AHORA,
    estado: 'abierta',
    cerrada_at: null,
    falta_pdf: false,
    created_at: AHORA,
    updated_at: AHORA,
    ...base,
  };
}

export function lineaCompra(base: Partial<LineaOrdenCompra> = {}): LineaOrdenCompra {
  return {
    id: uuidv7(),
    purchase_order_id: 'oc',
    product_id: uuidv7(),
    descripcion: 'Brida de acero 4 pulgadas',
    cantidad: 100,
    unidad: 'und',
    precio_unitario: 12500,
    asignado: 0,
    created_at: AHORA,
    updated_at: AHORA,
    ...base,
  };
}

export function asignacion(base: Partial<AsignacionOrdenCompra> = {}): AsignacionOrdenCompra {
  return {
    id: uuidv7(),
    line_id: 'linea',
    order_id: 'orden',
    cantidad: 10,
    asignada_por: uuidv7(),
    created_at: AHORA,
    updated_at: AHORA,
    ...base,
  };
}

export function detalleCompra(
  orden: OrdenCompra,
  lineas: LineaOrdenCompra[],
  asignaciones: AsignacionOrdenCompra[] = [],
): DetalleOrdenCompra {
  return {
    orden_compra: orden,
    lineas: lineas.map((l) => ({ ...l, purchase_order_id: orden.id })),
    asignaciones,
  };
}

/** PDF mínimo con la firma `%PDF-` (suficiente para la validación del cliente). */
export function archivoPdf(nombre = 'oc-1001.pdf', relleno = 'contenido'): File {
  return new File([`%PDF-1.4\n${relleno}\n%%EOF`], nombre, { type: 'application/pdf' });
}
