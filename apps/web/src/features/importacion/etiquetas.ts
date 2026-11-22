// Etiquetas de la importación: clases de fila y campos del producto.

import type { ClaseFilaImportacion } from '@catmetal/shared';
import type { TonoInsignia } from '../logistica/Insignia';

export const NOMBRE_CLASE: Readonly<Record<ClaseFilaImportacion, string>> = {
  nueva: 'Nueva',
  cambia: 'Cambia',
  sin_cambios: 'Sin cambios',
  error: 'Con error',
  conflicto: 'Conflicto',
};

export const TONO_CLASE: Readonly<Record<ClaseFilaImportacion, TonoInsignia>> = {
  nueva: 'exito',
  cambia: 'marca',
  sin_cambios: 'neutro',
  error: 'peligro',
  conflicto: 'advertencia',
};

export const NOMBRE_CAMPO: Readonly<Record<string, string>> = {
  codigo: 'Código',
  cliente: 'Cliente',
  descripcion: 'Descripción',
  material: 'Material',
  peso_kg: 'Peso (kg)',
  peso: 'Peso (kg)',
};

/** Valor de un cambio (`antes`/`después`) listo para mostrar. */
export function textoDeValor(valor: unknown): string {
  if (valor === null || valor === undefined || valor === '') {
    return '—';
  }
  if (typeof valor === 'number') {
    return new Intl.NumberFormat('es-CO', { maximumFractionDigits: 6 }).format(valor);
  }
  return typeof valor === 'string' ? valor : JSON.stringify(valor);
}
