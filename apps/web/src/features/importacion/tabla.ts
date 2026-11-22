// Interpretación común de la tabla leída de un XLSX o un CSV (ADR 0035): busca la fila de
// encabezados en las primeras filas, ubica las columnas por su nombre (no por la letra) y arma las
// filas que recibe el servidor. El servidor vuelve a validar todo: aquí solo se acota y se ordena.

import {
  ENCABEZADOS_IMPORTACION,
  FILAS_BUSQUEDA_ENCABEZADO_IMPORTACION,
  MAX_FILAS_IMPORTACION,
  normalizarEncabezado,
  type FilaImportacionEntrada,
} from '@catmetal/shared';
import { conMiles, ErrorLecturaArchivo, type ResultadoLectura } from './errores';

/** Celda con una fórmula cuyo valor no quedó guardado en el archivo. */
export const FORMULA_SIN_VALOR = Symbol('formula_sin_valor');

export type CeldaLeida = string | number | null | typeof FORMULA_SIN_VALOR;

/** Fila leída: `numero` es el de la hoja (base 1) y `celdas` está indexada por columna (base 0). */
export interface FilaLeida {
  numero: number;
  celdas: ReadonlyMap<number, CeldaLeida>;
}

/** Peso que el servidor rechaza con un error de campo cuando la celda era una fórmula sin valor. */
export const PESO_FORMULA_SIN_VALOR = '#FORMULA_SIN_VALOR';

type Campo = 'codigo' | 'cliente' | 'descripcion' | 'material' | 'peso';

const CAMPO_DE_ENCABEZADO: Readonly<Record<(typeof ENCABEZADOS_IMPORTACION)[number], Campo>> = {
  CODIGO: 'codigo',
  CLIENTE: 'cliente',
  DESCRIPCION: 'descripcion',
  MATERIAL: 'material',
  PESO: 'peso',
};

function textoDe(celda: CeldaLeida | undefined): string | null {
  if (celda === undefined || celda === null || celda === FORMULA_SIN_VALOR) {
    return null;
  }
  return typeof celda === 'number' ? String(celda) : celda;
}

/** Columnas de los cinco encabezados si la fila los trae todos; si no, `null`. */
function columnasDeEncabezado(fila: FilaLeida): Record<Campo, number> | null {
  const columnas: Partial<Record<Campo, number>> = {};
  for (const [columna, celda] of fila.celdas) {
    const texto = textoDe(celda);
    if (texto === null) {
      continue;
    }
    const normalizado = normalizarEncabezado(texto);
    const campo = (CAMPO_DE_ENCABEZADO as Record<string, Campo | undefined>)[normalizado];
    // Si un encabezado se repite, vale el de más a la izquierda.
    if (campo !== undefined && columnas[campo] === undefined) {
      columnas[campo] = columna;
    }
  }
  const completas = ENCABEZADOS_IMPORTACION.every(
    (h) => columnas[CAMPO_DE_ENCABEZADO[h]] !== undefined,
  );
  return completas ? (columnas as Record<Campo, number>) : null;
}

/** Cadena vacía (o solo espacios) = celda vacía. */
function vacioANulo(texto: string | null): string | null {
  return texto === null || texto.trim() === '' ? null : texto;
}

export function filasDeTabla(filas: readonly FilaLeida[]): ResultadoLectura {
  let columnas: Record<Campo, number> | null = null;
  let filaEncabezado = 0;
  for (const fila of filas) {
    if (fila.numero > FILAS_BUSQUEDA_ENCABEZADO_IMPORTACION) {
      break;
    }
    columnas = columnasDeEncabezado(fila);
    if (columnas !== null) {
      filaEncabezado = fila.numero;
      break;
    }
  }
  if (columnas === null) {
    throw new ErrorLecturaArchivo(
      `No se encontraron los encabezados ${ENCABEZADOS_IMPORTACION.join(', ')} en las primeras ${String(FILAS_BUSQUEDA_ENCABEZADO_IMPORTACION)} filas. Revise que la tabla los tenga, con esos nombres.`,
    );
  }
  const col = columnas;

  const resultado: FilaImportacionEntrada[] = [];
  let formulasSinValor = 0;
  const texto = (fila: FilaLeida, campo: Exclude<Campo, 'peso'>): string | null => {
    const celda = fila.celdas.get(col[campo]);
    if (celda === FORMULA_SIN_VALOR) {
      formulasSinValor += 1;
      return null;
    }
    return vacioANulo(textoDe(celda));
  };

  for (const fila of filas) {
    if (fila.numero <= filaEncabezado) {
      continue;
    }
    const celdaPeso = fila.celdas.get(col.peso);
    const codigo = texto(fila, 'codigo');
    const cliente = texto(fila, 'cliente');
    const descripcion = texto(fila, 'descripcion');
    const material = texto(fila, 'material');
    let peso: string | number | null;
    if (celdaPeso === FORMULA_SIN_VALOR) {
      formulasSinValor += 1;
      peso = PESO_FORMULA_SIN_VALOR;
    } else if (typeof celdaPeso === 'number') {
      peso = celdaPeso;
    } else {
      peso = vacioANulo(textoDe(celdaPeso));
    }
    const vacia =
      codigo === null &&
      cliente === null &&
      descripcion === null &&
      material === null &&
      peso === null;
    if (vacia) {
      continue;
    }
    if (resultado.length >= MAX_FILAS_IMPORTACION) {
      throw new ErrorLecturaArchivo(
        `El archivo tiene más de ${conMiles(MAX_FILAS_IMPORTACION)} filas de datos. Divídalo en varios archivos.`,
      );
    }
    resultado.push({ numero_fila: fila.numero, codigo, cliente, descripcion, material, peso });
  }
  if (resultado.length === 0) {
    throw new ErrorLecturaArchivo('El archivo no tiene filas de datos debajo de los encabezados.');
  }
  return { filas: resultado, formulasSinValor };
}
