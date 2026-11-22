import { MAX_ARCHIVO_IMPORTACION_BYTES } from '@catmetal/shared';
import { ErrorLecturaArchivo } from './errores';

export type EntradaArchivo = Blob | Uint8Array;

export const MENSAJE_ARCHIVO_GRANDE = `El archivo pesa más de ${String(MAX_ARCHIVO_IMPORTACION_BYTES / (1024 * 1024))} MB, que es el máximo permitido.`;

/** `Blob`/`File` (entre contextos de JS `instanceof` no sirve: se reconoce por `arrayBuffer`). */
function esBlob(archivo: EntradaArchivo): archivo is Blob {
  return typeof (archivo as Partial<Blob>).arrayBuffer === 'function';
}

/** Bytes del archivo, rechazando el exceso de tamaño ANTES de leerlo en memoria. */
export async function bytesDe(archivo: EntradaArchivo): Promise<Uint8Array> {
  const tamano = esBlob(archivo) ? archivo.size : archivo.byteLength;
  if (tamano > MAX_ARCHIVO_IMPORTACION_BYTES) {
    throw new ErrorLecturaArchivo(MENSAJE_ARCHIVO_GRANDE);
  }
  return esBlob(archivo) ? new Uint8Array(await archivo.arrayBuffer()) : archivo;
}
