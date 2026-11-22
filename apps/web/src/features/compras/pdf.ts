// Validación y huella del PDF de una orden de compra, en el cliente (el servidor revalida: tipo
// por firma `%PDF-`, tamaño y sha256, ADR 0037).

import { MAX_PDF_ORDEN_COMPRA_BYTES } from '@catmetal/shared';
import { ErrorApi } from '../../auth';
import { mensajeDeError } from '../admin/errores';

export const MENSAJE_PDF_GRANDE = 'El PDF es demasiado grande. El máximo es 10 MB.';
export const MENSAJE_NO_PDF = 'El archivo no parece un PDF. Elija el PDF de la orden de compra.';

/** Mensaje de error de un PDF no válido, o `null` si pasa la validación del cliente. */
export async function validarPdfCliente(archivo: File): Promise<string | null> {
  if (archivo.size === 0) {
    return 'El PDF está vacío.';
  }
  if (archivo.size > MAX_PDF_ORDEN_COMPRA_BYTES) {
    return MENSAJE_PDF_GRANDE;
  }
  const inicio = new Uint8Array(await archivo.slice(0, 5).arrayBuffer());
  const firma = String.fromCharCode(...inicio);
  return firma === '%PDF-' ? null : MENSAJE_NO_PDF;
}

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const huella = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(huella), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Error de la subida del PDF (los mensajes del contrato hablan de fotos). */
export function mensajeSubidaPdf(error: unknown): string {
  if (error instanceof ErrorApi) {
    if (error.code === 'EVIDENCIA_DEMASIADO_GRANDE') {
      return MENSAJE_PDF_GRANDE;
    }
    if (error.code === 'EVIDENCIA_TIPO_INVALIDO') {
      return 'El archivo no es un PDF válido.';
    }
    if (error.code === 'VALIDACION') {
      return 'El PDF no coincide con el declarado al crear la orden. Suba el mismo archivo.';
    }
  }
  return mensajeDeError(error, true);
}

/** 409 `EVIDENCIA_YA_SUBIDA`: el PDF ya estaba en el servidor (reintento tras un corte). */
export function esPdfYaSubido(error: unknown): boolean {
  return error instanceof ErrorApi && error.code === 'EVIDENCIA_YA_SUBIDA';
}
