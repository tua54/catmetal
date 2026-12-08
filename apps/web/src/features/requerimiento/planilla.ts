// Lectura de la planilla del requerimiento (V1): las columnas se ubican por su encabezado (sin tildes
// ni mayúsculas). El servidor revalida todo; aquí solo se acota y se normalizan las fechas.

import {
  MAX_FILAS_REQUERIMIENTO,
  normalizarEncabezado,
  type FilaImportRequerimiento,
} from '@catmetal/shared';
import { ErrorLecturaArchivo } from '../importacion/errores';
import { FORMULA_SIN_VALOR, type CeldaLeida, type FilaLeida } from '../importacion/tabla';

type Campo =
  | 'interno'
  | 'prioridad'
  | 'cliente'
  | 'codigo_producto'
  | 'unidades'
  | 'fecha_entrega'
  | 'observacion';

const ALIAS: Readonly<Record<string, Campo>> = {
  'N INTERNO': 'interno',
  'N° INTERNO': 'interno',
  'NO INTERNO': 'interno',
  INTERNO: 'interno',
  PRIORIDAD: 'prioridad',
  CLIENTE: 'cliente',
  CODIGO: 'codigo_producto',
  'CODIGO PRODUCTO': 'codigo_producto',
  'CODIGO DE PRODUCTO': 'codigo_producto',
  UNIDADES: 'unidades',
  CANTIDAD: 'unidades',
  'FECHA MAXIMA DE ENTREGA': 'fecha_entrega',
  'FECHA DE ENTREGA': 'fecha_entrega',
  'FECHA ENTREGA': 'fecha_entrega',
  FECHA: 'fecha_entrega',
  OBSERVACION: 'observacion',
  OBSERVACIONES: 'observacion',
};
const OBLIGATORIOS: readonly Campo[] = [
  'prioridad',
  'cliente',
  'codigo_producto',
  'unidades',
  'fecha_entrega',
];

const texto = (c: CeldaLeida | undefined): string | null =>
  c === undefined || c === null || c === FORMULA_SIN_VALOR
    ? null
    : String(c).trim() === ''
      ? null
      : String(c).trim();

/** Fecha de Excel (serie, d/m/aaaa o aaaa-mm-dd) → AAAA-MM-DD; si no se entiende, el texto tal cual. */
export function fechaIso(c: CeldaLeida | undefined): string | null {
  if (typeof c === 'number' && c > 20000 && c < 80000) {
    return new Date(Math.round((c - 25569) * 86400000)).toISOString().slice(0, 10);
  }
  const t = texto(c);
  if (t === null) {
    return null;
  }
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (dmy !== null) {
    return `${dmy[3] ?? ''}-${(dmy[2] ?? '').padStart(2, '0')}-${(dmy[1] ?? '').padStart(2, '0')}`;
  }
  return t.slice(0, 10) === t || /^\d{4}-\d{2}-\d{2}T/.test(t) ? t.slice(0, 10) : t;
}

export function filasDePlanilla(filas: readonly FilaLeida[]): FilaImportRequerimiento[] {
  let col: Partial<Record<Campo, number>> | null = null;
  let encabezado = 0;
  for (const fila of filas) {
    if (fila.numero > 10) {
      break;
    }
    const cols: Partial<Record<Campo, number>> = {};
    for (const [i, c] of fila.celdas) {
      const t = texto(c);
      const campo = t === null ? undefined : ALIAS[normalizarEncabezado(t)];
      if (campo !== undefined && cols[campo] === undefined) {
        cols[campo] = i;
      }
    }
    if (OBLIGATORIOS.every((k) => cols[k] !== undefined)) {
      col = cols;
      encabezado = fila.numero;
      break;
    }
  }
  if (col === null) {
    throw new ErrorLecturaArchivo(
      'No se encontraron los encabezados N° interno, Prioridad, Cliente, Código, Unidades y Fecha de entrega en las primeras 10 filas.',
    );
  }
  const c = col;
  const resultado: FilaImportRequerimiento[] = [];
  for (const fila of filas) {
    if (fila.numero <= encabezado) {
      continue;
    }
    const v = (k: Campo) => (c[k] === undefined ? undefined : fila.celdas.get(c[k]));
    const f: FilaImportRequerimiento = {
      numero_fila: fila.numero,
      interno: texto(v('interno')),
      prioridad: texto(v('prioridad')),
      cliente: texto(v('cliente')),
      codigo_producto: texto(v('codigo_producto')),
      unidades: texto(v('unidades')),
      fecha_entrega: fechaIso(v('fecha_entrega')),
      observacion: texto(v('observacion')),
    };
    if (
      f.cliente === null &&
      f.codigo_producto === null &&
      f.unidades === null &&
      f.interno === null
    ) {
      continue;
    }
    if (resultado.length >= MAX_FILAS_REQUERIMIENTO) {
      throw new ErrorLecturaArchivo(
        `El archivo tiene más de ${String(MAX_FILAS_REQUERIMIENTO)} filas; divídalo.`,
      );
    }
    resultado.push(f);
  }
  if (resultado.length === 0) {
    throw new ErrorLecturaArchivo('El archivo no tiene filas de datos debajo de los encabezados.');
  }
  return resultado;
}
