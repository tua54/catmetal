// Generador de archivos XLSX mínimos para las pruebas del lector (ZIP creado con `fflate`). Solo se
// usa en pruebas.

import { strToU8, zipSync } from 'fflate';

/** Celda de la hoja de prueba. */
export type CeldaFalsa =
  string | number | null | { enLinea: string } | { formula: string; valor?: string | number };

const ESPACIO = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';

function escapar(texto: string): string {
  return texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function letraDeColumna(indice: number): string {
  let resto = indice;
  let letras = '';
  do {
    letras = String.fromCharCode(65 + (resto % 26)) + letras;
    resto = Math.floor(resto / 26) - 1;
  } while (resto >= 0);
  return letras;
}

export interface OpcionesXlsxFalso {
  /** Fila (base 1) de la primera fila de `filas`. Por defecto 1. */
  filaInicial?: number;
  /** Columna (base 0) de la primera celda de cada fila. Por defecto 0. */
  columnaInicial?: number;
  /** Entradas extra del ZIP (nombre → bytes). */
  extra?: Record<string, Uint8Array>;
  /** Ruta de la hoja dentro del ZIP. */
  rutaHoja?: string;
}

/** Arma un XLSX con cadenas compartidas, cadenas en línea, números y fórmulas. */
export function xlsxFalso(
  filas: readonly (readonly CeldaFalsa[])[],
  opciones: OpcionesXlsxFalso = {},
): Uint8Array {
  const {
    filaInicial = 1,
    columnaInicial = 0,
    extra = {},
    rutaHoja = 'xl/worksheets/sheet1.xml',
  } = opciones;
  const compartidas: string[] = [];
  const indiceDe = (texto: string): number => {
    const existente = compartidas.indexOf(texto);
    if (existente >= 0) {
      return existente;
    }
    compartidas.push(texto);
    return compartidas.length - 1;
  };

  const xmlFilas = filas
    .map((fila, i) => {
      const numero = filaInicial + i;
      const celdas = fila
        .map((celda, j) => {
          const ref = `${letraDeColumna(columnaInicial + j)}${String(numero)}`;
          if (celda === null) {
            return '';
          }
          if (typeof celda === 'number') {
            return `<c r="${ref}"><v>${String(celda)}</v></c>`;
          }
          if (typeof celda === 'string') {
            return `<c r="${ref}" t="s"><v>${String(indiceDe(celda))}</v></c>`;
          }
          if ('enLinea' in celda) {
            return `<c r="${ref}" t="inlineStr"><is><t>${escapar(celda.enLinea)}</t></is></c>`;
          }
          const valor =
            celda.valor === undefined
              ? ''
              : typeof celda.valor === 'number'
                ? `<v>${String(celda.valor)}</v>`
                : `<v>${escapar(celda.valor)}</v>`;
          const tipo = typeof celda.valor === 'string' ? ' t="str"' : '';
          return `<c r="${ref}"${tipo}><f>${escapar(celda.formula)}</f>${valor}</c>`;
        })
        .join('');
      return `<row r="${String(numero)}">${celdas}</row>`;
    })
    .join('');

  const hoja = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet ${ESPACIO}><sheetData>${xmlFilas}</sheetData></worksheet>`;
  const cadenas = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst ${ESPACIO} count="${String(compartidas.length)}" uniqueCount="${String(compartidas.length)}">${compartidas
    .map((t) => `<si><t xml:space="preserve">${escapar(t)}</t></si>`)
    .join('')}</sst>`;
  const libro = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook ${ESPACIO} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Hoja1" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const destino = rutaHoja.replace(/^xl\//, '');
  const relaciones = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${destino}"/></Relationships>`;

  return zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'xl/workbook.xml': strToU8(libro),
    'xl/_rels/workbook.xml.rels': strToU8(relaciones),
    'xl/sharedStrings.xml': strToU8(cadenas),
    [rutaHoja]: strToU8(hoja),
    ...extra,
  });
}

export const ENCABEZADOS_FALSOS = ['CODIGO', 'CLIENTE', 'DESCRIPCION', 'MATERIAL', 'PESO'] as const;
