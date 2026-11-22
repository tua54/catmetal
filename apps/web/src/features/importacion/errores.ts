// Error de lectura de un archivo de productos: el mensaje está pensado para mostrarse tal cual al
// coordinador (en español, sin detalles técnicos).

import type { FilaImportacionEntrada } from '@catmetal/shared';

export class ErrorLecturaArchivo extends Error {
  constructor(mensaje: string, opciones?: ErrorOptions) {
    super(mensaje, opciones);
    this.name = 'ErrorLecturaArchivo';
  }
}

/** Lo que devuelve un lector: las filas para enviar al servidor y avisos de la lectura. */
export interface ResultadoLectura {
  filas: FilaImportacionEntrada[];
  /** Celdas de las columnas de datos con una fórmula sin valor guardado (la fila sale con error). */
  formulasSinValor: number;
}

/** Entero con punto de miles para los mensajes (5000 → "5.000"). */
export function conMiles(valor: number): string {
  return String(valor).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
