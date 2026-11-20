// Normalización de productos para la importación y el catálogo (ADR 0035). La usan el lector del
// cliente (vista previa) y el Worker (clasificación y huella del lote), así que ambos interpretan
// igual el mismo archivo.

import {
  MAX_CLIENTE,
  MAX_CODIGO_PRODUCTO,
  MAX_DESCRIPCION_PRODUCTO,
  MAX_MATERIAL_PRODUCTO,
} from './dominio';
import { parsearCantidad } from './formato';

/** Decimales admitidos en el peso (kg): suficientes para piezas de gramos. */
export const MAX_DECIMALES_PESO = 6;

/** `true` si el texto tiene caracteres de control (C0 o DEL), salvo el espacio. */
function tieneControl(texto: string): boolean {
  for (let i = 0; i < texto.length; i += 1) {
    const codigo = texto.charCodeAt(i);
    if (codigo <= 0x1f || codigo === 0x7f) {
      return true;
    }
  }
  return false;
}

/** Recorta y deja un solo espacio entre palabras (también convierte tabuladores y saltos). */
export function normalizarTexto(texto: string): string {
  return texto.replace(/\s+/g, ' ').trim();
}

/** Código de producto normalizado: espacios normalizados y mayúsculas (CHECK de `products`). */
export function normalizarCodigoProducto(codigo: string): string {
  return normalizarTexto(codigo).toUpperCase();
}

/** Quita tildes y diéresis (`recepción` → `recepcion`). */
export function sinTildes(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/**
 * Nombre normalizado de un tipo de novedad (`incident_types.nombre_normalizado`, UNIQUE): sin
 * tildes, en minúsculas y con espacios normalizados. "Diferencia en recepción" →
 * "diferencia en recepcion" (igual a la fila sembrada por la migración 0011).
 */
export function normalizarNombreTipoNovedad(nombre: string): string {
  return sinTildes(normalizarTexto(nombre)).toLowerCase();
}

/** Encabezado de una columna del archivo, para compararlo con `ENCABEZADOS_IMPORTACION`. */
export function normalizarEncabezado(texto: string): string {
  return sinTildes(normalizarTexto(texto)).toUpperCase();
}

/** Celda leída del archivo: texto, número (celda numérica de XLSX) o vacía. */
export type CeldaImportacion = string | number | null | undefined;

export interface FilaProductoCruda {
  codigo: CeldaImportacion;
  cliente: CeldaImportacion;
  descripcion: CeldaImportacion;
  material: CeldaImportacion;
  peso: CeldaImportacion;
}

export interface ProductoNormalizado {
  codigo: string;
  cliente: string;
  descripcion: string;
  material: string;
  peso_kg: number | null;
}

export type CampoProductoImportacion = keyof ProductoNormalizado;

export interface ErrorCampoImportacion {
  campo: CampoProductoImportacion;
  mensaje: string;
}

export type ResultadoNormalizacionProducto =
  { ok: true; producto: ProductoNormalizado } | { ok: false; errores: ErrorCampoImportacion[] };

function celdaATexto(celda: CeldaImportacion): string {
  if (celda === null || celda === undefined) {
    return '';
  }
  return typeof celda === 'number' ? String(celda) : celda;
}

/**
 * Peso en kg de una celda: vacío → `null`; número finito > 0; texto con coma o punto decimal según
 * la regla P18 (`parsearCantidad`): un único separador que aparece una vez es el decimal. Devuelve
 * `undefined` si el valor no es un peso válido.
 */
export function normalizarPeso(celda: CeldaImportacion): number | null | undefined {
  if (typeof celda === 'number') {
    return Number.isFinite(celda) && celda > 0 ? celda : undefined;
  }
  const texto = celdaATexto(celda).trim();
  if (texto === '') {
    return null;
  }
  const valor = parsearCantidad(texto, MAX_DECIMALES_PESO);
  return valor !== null && valor > 0 ? valor : undefined;
}

function textoObligatorio(
  celda: CeldaImportacion,
  campo: CampoProductoImportacion,
  nombre: string,
  maximo: number,
  errores: ErrorCampoImportacion[],
): string {
  const crudo = celdaATexto(celda);
  if (tieneControl(crudo.replace(/[\t\n\r]/g, ' '))) {
    errores.push({ campo, mensaje: `${nombre} tiene caracteres no permitidos.` });
    return '';
  }
  const texto = normalizarTexto(crudo);
  if (texto === '') {
    errores.push({ campo, mensaje: `${nombre} es obligatorio.` });
  } else if (texto.length > maximo) {
    errores.push({ campo, mensaje: `${nombre} admite máximo ${String(maximo)} caracteres.` });
  }
  return texto;
}

/**
 * Normaliza y valida una fila de la importación (ADR 0035):
 * - `codigo` en mayúsculas, sin espacios en los extremos ni repetidos;
 * - textos sin espacios repetidos; "NA" en material es válido;
 * - `peso_kg` acepta coma o punto decimal (P18) y debe ser > 0, o vacío.
 * Devuelve el producto normalizado o los errores por campo (nunca lanza).
 */
export function normalizarFilaProducto(fila: FilaProductoCruda): ResultadoNormalizacionProducto {
  const errores: ErrorCampoImportacion[] = [];
  const codigo = textoObligatorio(fila.codigo, 'codigo', 'El código', MAX_CODIGO_PRODUCTO, errores);
  const cliente = textoObligatorio(fila.cliente, 'cliente', 'El cliente', MAX_CLIENTE, errores);
  const descripcion = textoObligatorio(
    fila.descripcion,
    'descripcion',
    'La descripción',
    MAX_DESCRIPCION_PRODUCTO,
    errores,
  );
  const material = textoObligatorio(
    fila.material,
    'material',
    'El material',
    MAX_MATERIAL_PRODUCTO,
    errores,
  );
  const peso = normalizarPeso(fila.peso);
  if (peso === undefined) {
    errores.push({
      campo: 'peso_kg',
      mensaje:
        'El peso debe ser un número mayor que cero (con coma o punto decimal) o quedar vacío.',
    });
  }
  if (errores.length > 0 || peso === undefined) {
    return { ok: false, errores };
  }
  return {
    ok: true,
    producto: { codigo: codigo.toUpperCase(), cliente, descripcion, material, peso_kg: peso },
  };
}
