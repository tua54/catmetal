// Mensajes y etiquetas de las pantallas del administrador sobre producción (v2, F4.3).

import type { CampoCorregible, CodigoError } from '@catmetal/shared';
import { ErrorApi } from '../../auth';
import { mensajeDeError } from '../admin/errores';

/**
 * Los mensajes genéricos de `MENSAJES_ERROR` de estos códigos hablan de consumos (v1) o son
 * demasiado secos para decidir una novedad: aquí se explican con el contexto de la pantalla.
 */
const DECISION: Partial<Record<CodigoError, string>> = {
  NOVEDAD_NO_PENDIENTE:
    'La novedad ya fue aprobada o rechazada. Otra persona decidió antes: se recargó la cola con lo vigente.',
  CONFLICTO:
    'Otra persona cambió esta novedad mientras usted la revisaba. Se recargó la cola: revísela y decida de nuevo.',
  AUTOAPROBACION: 'No puede decidir novedades propias. Debe decidirlas otro administrador.',
};

const CORRECCION: Partial<Record<CodigoError, string>> = {
  CORRECCION_INVALIDA: 'Esta corrección no es válida para el dato elegido. Revise el valor nuevo.',
};

export function mensajeDecision(error: unknown): string {
  if (error instanceof ErrorApi && DECISION[error.code] !== undefined) {
    return DECISION[error.code] ?? mensajeDeError(error, true);
  }
  return mensajeDeError(error, true);
}

export function mensajeCorreccion(error: unknown): string {
  if (error instanceof ErrorApi && CORRECCION[error.code] !== undefined) {
    return CORRECCION[error.code] ?? mensajeDeError(error, true);
  }
  return mensajeDeError(error, true);
}

/** Errores tras los cuales el dato mostrado quedó viejo: hay que recargar. */
export function esDatoViejo(error: unknown): boolean {
  return (
    error instanceof ErrorApi &&
    (error.code === 'NOVEDAD_NO_PENDIENTE' ||
      error.code === 'CONFLICTO' ||
      error.code === 'CORRECCION_DESACTUALIZADA')
  );
}

/** Nombre legible del dato corregido (`entidad.campo`) en la lista de correcciones. */
export const NOMBRE_CAMPO_CORREGIBLE: Readonly<Record<CampoCorregible, string>> = {
  'mfg_orders.cantidad': 'Cantidad de la orden',
  'mfg_orders.fecha_entrega': 'Fecha de entrega de la orden',
  'stage_reports.buenas': 'Piezas buenas de un reporte',
  'stage_incidents.cantidad': 'Piezas detenidas de una novedad',
  'stage_incidents.estado': 'Estado de una novedad',
  'purchase_order_lines.cantidad': 'Cantidad de una línea de compra',
  'po_allocations.cantidad': 'Cantidad de una asignación',
  'mfg_orders.purchase_order_id': 'Orden de compra (cliente) de la orden',
  'heats.chatarra_kg': 'Chatarra de una colada (kg)',
  'heats.retorno_kg': 'Retorno de una colada (kg)',
  'heats.aleaciones_kg': 'Aleaciones de una colada (kg)',
  'heat_orders.piezas': 'Piezas de una orden en una colada',
};

export function nombreCampo(entidad: string, campo: string): string {
  const clave = `${entidad}.${campo}`;
  return Object.hasOwn(NOMBRE_CAMPO_CORREGIBLE, clave)
    ? NOMBRE_CAMPO_CORREGIBLE[clave as CampoCorregible]
    : clave;
}

/** Acciones de auditoría (`audit_log.accion`) con su texto legible. v1 y v2. */
export const ETIQUETA_ACCION: Readonly<Record<string, string>> = {
  'orden_produccion.crear': 'Orden de producción creada',
  'orden_produccion.crear_suborden': 'Suborden creada',
  'orden_produccion.cerrar': 'Orden de producción cerrada',
  'etapa.iniciar': 'Etapa iniciada',
  'etapa.reportar': 'Avance de etapa reportado',
  'etapa.registrar': 'Etapa registrada',
  'recepcion.registrar': 'Recepción registrada',
  'novedad_etapa.crear': 'Novedad reportada',
  'novedad_etapa.aprobar': 'Novedad aprobada',
  'novedad_etapa.rechazar': 'Novedad rechazada',
  'novedad_etapa.corregida': 'Novedad corregida',
  'foto_novedad_etapa.subida': 'Foto de novedad subida',
  'tipo_novedad.crear': 'Tipo de novedad creado',
  'tipo_novedad.editar': 'Tipo de novedad editado',
  'correccion.crear': 'Corrección registrada',
  'correccion.aplicada': 'Corrección aplicada',
  'asignacion.crear': 'Asignación creada',
  'orden_compra.crear': 'Orden de compra creada',
  'orden_compra.linea_crear': 'Línea de compra creada',
  'orden_compra.pdf_subido': 'PDF de orden de compra subido',
  'producto.crear': 'Producto creado',
  'producto.editar': 'Producto editado',
  'producto.clasificar_familia': 'Familia de material clasificada',
  'colada.registrar': 'Colada registrada',
  'colada3.registrar': 'Colada registrada',
  'colada3.cerrar': 'Colada cerrada',
  'colada.orden': 'Orden vaciada en una colada',
  'importacion.validar': 'Importación validada',
  'importacion.aplicar': 'Importación aplicada',
  'consumo.crear': 'Consumo registrado',
  'consumo.editar': 'Consumo editado',
  'material.crear': 'Material creado',
  'material.editar': 'Material editado',
  'orden.planear_material': 'Orden de materia prima planeada',
  'usuario.crear': 'Usuario creado',
  'usuario.editar': 'Usuario editado',
  'usuario.desbloqueado': 'Usuario desbloqueado',
  'settings.tolerancia': 'Tolerancia cambiada',
  'sesion.inicio': 'Inicio de sesión',
  'sesion.cierre': 'Cierre de sesión',
  'dispositivo.registro': 'Dispositivo registrado',
  'evidencia.subida': 'Evidencia subida',
  'login_cupos.bloqueado': 'Inicio de sesión bloqueado',
  'login_cupos.desbloqueado': 'Inicio de sesión desbloqueado',
};

/** Etiqueta de una acción; las desconocidas se muestran tal cual (no rompen la pantalla). */
export function etiquetaAccion(accion: string): string {
  return Object.hasOwn(ETIQUETA_ACCION, accion) ? (ETIQUETA_ACCION[accion] ?? accion) : accion;
}
