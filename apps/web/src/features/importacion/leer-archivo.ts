// Lectura del archivo de productos elegido por el coordinador. Decisión (F5.1): se procesa en el
// hilo principal, no en un Web Worker. El archivo está acotado (≤ 5 MiB, ≤ 5000 filas, ADR 0035) y
// la lectura tarda una fracción de segundo; un Worker exigiría empaquetarlo aparte para el Service
// Worker y la CSP sin ganancia real. La pantalla avisa "Leyendo el archivo…" mientras tanto.

import { leerFilasCsv } from './csv';
import { ErrorLecturaArchivo, type ResultadoLectura } from './errores';
import { leerFilasXlsx } from './xlsx';

export const MENSAJE_FORMATO = 'Elija un archivo .xlsx o .csv.';

/** Lee las filas de un `.xlsx` o un `.csv` según su extensión. */
export async function leerArchivoProductos(archivo: File): Promise<ResultadoLectura> {
  const nombre = archivo.name.toLowerCase();
  if (nombre.endsWith('.xlsx')) {
    return leerFilasXlsx(archivo);
  }
  if (nombre.endsWith('.csv')) {
    return leerFilasCsv(archivo);
  }
  throw new ErrorLecturaArchivo(MENSAJE_FORMATO);
}
