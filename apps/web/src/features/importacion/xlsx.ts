// Lector mínimo de XLSX para la importación de productos (ADR 0035). Usa `fflate` para abrir el ZIP
// y lee SOLO `xl/workbook.xml`, sus relaciones, `xl/sharedStrings.xml` y la primera hoja. Toma el
// valor guardado de cada celda y NUNCA evalúa fórmulas. Todo lo demás del ZIP se ignora.
//
// Defensas contra archivos hostiles (límites en `@catmetal/shared`): archivo ≤ 5 MiB; ≤ 64
// entradas; se rechaza antes de descomprimir una entrada cuyo tamaño declarado supere 20 MiB o cuya
// razón de compresión supere 100:1; se corta si el total descomprimido supera 40 MiB; rutas con
// `..` rechazadas; XML con `DOMParser` (no resuelve entidades externas; además se rechaza todo
// `<!ENTITY`).

import {
  MAX_ENTRADA_ZIP_DESCOMPRIMIDA_BYTES,
  MAX_ENTRADAS_ZIP_IMPORTACION,
  MAX_RAZON_COMPRESION_ZIP,
  MAX_TOTAL_ZIP_DESCOMPRIMIDO_BYTES,
} from '@catmetal/shared';
import { unzipSync } from 'fflate';
import { bytesDe, type EntradaArchivo } from './bytes';
import { ErrorLecturaArchivo, type ResultadoLectura } from './errores';
import { filasDeTabla, FORMULA_SIN_VALOR, type CeldaLeida, type FilaLeida } from './tabla';

export { ErrorLecturaArchivo };

const RUTA_LIBRO = 'xl/workbook.xml';
const RUTA_RELACIONES = 'xl/_rels/workbook.xml.rels';
const RUTA_CADENAS = 'xl/sharedStrings.xml';
const RUTA_HOJA_POR_DEFECTO = 'xl/worksheets/sheet1.xml';
const NS_RELACIONES = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** Por debajo de este tamaño no se mira la razón de compresión (XML pequeño muy repetitivo). */
const MIN_TAMANO_PARA_RAZON = 64 * 1024;

const MENSAJE_NO_ES_XLSX = 'El archivo no es un libro de Excel (.xlsx) válido.';

/** Descomprime solo las entradas aceptadas por `quiere`, con todos los límites aplicados. */
function extraer(
  datos: Uint8Array,
  quiere: (nombre: string) => boolean,
  presupuesto: { restante: number },
): Record<string, Uint8Array> {
  let entradas = 0;
  let problema: string | null = null;
  const declarados = new Map<string, number>();
  let resultado: Record<string, Uint8Array>;
  try {
    resultado = unzipSync(datos, {
      filter: (info) => {
        entradas += 1;
        if (problema !== null) {
          return false;
        }
        if (entradas > MAX_ENTRADAS_ZIP_IMPORTACION) {
          problema = 'El archivo tiene demasiadas entradas internas.';
          return false;
        }
        if (info.name.startsWith('/') || info.name.split(/[\\/]/).includes('..')) {
          problema = 'El archivo contiene una ruta no permitida.';
          return false;
        }
        // Se revisa TODA entrada (también las que se ignoran): una bomba puede venir en cualquiera.
        if (info.originalSize > MAX_ENTRADA_ZIP_DESCOMPRIMIDA_BYTES) {
          problema = 'El archivo comprimido es demasiado grande al descomprimirlo.';
          return false;
        }
        if (
          info.originalSize >= MIN_TAMANO_PARA_RAZON &&
          info.originalSize / Math.max(info.size, 1) > MAX_RAZON_COMPRESION_ZIP
        ) {
          problema = 'El archivo comprimido tiene una razón de compresión sospechosa.';
          return false;
        }
        if (!quiere(info.name)) {
          return false;
        }
        declarados.set(info.name, info.originalSize);
        return true;
      },
    });
  } catch (error) {
    throw new ErrorLecturaArchivo(MENSAJE_NO_ES_XLSX, { cause: error });
  }
  if (problema !== null) {
    throw new ErrorLecturaArchivo(problema);
  }
  for (const [nombre, bytes] of Object.entries(resultado)) {
    presupuesto.restante -= bytes.byteLength;
    if (presupuesto.restante < 0) {
      throw new ErrorLecturaArchivo('El archivo comprimido es demasiado grande al descomprimirlo.');
    }
    if (bytes.byteLength !== declarados.get(nombre)) {
      throw new ErrorLecturaArchivo('El archivo está dañado: los tamaños no coinciden.');
    }
  }
  return resultado;
}

function leerXml(bytes: Uint8Array | undefined, nombre: string): Document {
  if (bytes === undefined) {
    throw new ErrorLecturaArchivo(`${MENSAJE_NO_ES_XLSX} Falta ${nombre}.`);
  }
  const texto = new TextDecoder('utf-8').decode(bytes);
  if (/<!ENTITY/i.test(texto)) {
    throw new ErrorLecturaArchivo('El archivo contiene definiciones XML no permitidas.');
  }
  const documento = new DOMParser().parseFromString(texto, 'application/xml');
  if (
    documento.getElementsByTagName('parsererror').length > 0 ||
    documento.documentElement.localName === 'parsererror'
  ) {
    throw new ErrorLecturaArchivo(`${MENSAJE_NO_ES_XLSX} ${nombre} está dañado.`);
  }
  return documento;
}

const hijos = (padre: Element | Document, nombre: string): Element[] =>
  Array.from(padre.getElementsByTagNameNS('*', nombre));

/** Cadenas compartidas; el texto fonético (`rPh`) no cuenta. */
function leerCadenas(bytes: Uint8Array | undefined): string[] {
  if (bytes === undefined) {
    return [];
  }
  const documento = leerXml(bytes, RUTA_CADENAS);
  return hijos(documento, 'si').map((si) =>
    hijos(si, 't')
      .filter((t) => t.parentElement?.localName !== 'rPh')
      .map((t) => t.textContent)
      .join(''),
  );
}

/** Ruta de la primera hoja del libro, resuelta con las relaciones. */
function rutaDePrimeraHoja(libro: Document, relaciones: Document | null): string {
  const hoja = hijos(libro, 'sheet')[0];
  if (hoja === undefined) {
    throw new ErrorLecturaArchivo('El libro de Excel no tiene hojas.');
  }
  const id = hoja.getAttributeNS(NS_RELACIONES, 'id') ?? hoja.getAttribute('r:id');
  const relacion =
    relaciones === null
      ? undefined
      : hijos(relaciones, 'Relationship').find((r) => r.getAttribute('Id') === id);
  const destino = relacion?.getAttribute('Target');
  if (destino === null || destino === undefined || destino === '') {
    return RUTA_HOJA_POR_DEFECTO;
  }
  const ruta = destino.startsWith('/') ? destino.slice(1) : `xl/${destino}`;
  if (ruta.split('/').includes('..')) {
    throw new ErrorLecturaArchivo('El archivo contiene una ruta no permitida.');
  }
  return ruta;
}

/** Número de columna (base 0) de una referencia como `AB12`. */
function columnaDeReferencia(referencia: string | null): number | null {
  const letras = /^([A-Za-z]+)/.exec(referencia ?? '')?.[1];
  if (letras === undefined) {
    return null;
  }
  let columna = 0;
  for (const letra of letras.toUpperCase()) {
    columna = columna * 26 + (letra.charCodeAt(0) - 64);
  }
  return columna - 1;
}

function valorDeCelda(celda: Element, cadenas: readonly string[]): CeldaLeida {
  const tipo = celda.getAttribute('t');
  const tieneFormula = hijos(celda, 'f').length > 0;
  const v = hijos(celda, 'v')[0]?.textContent ?? null;
  if (tipo === 'inlineStr') {
    return hijos(celda, 't')
      .filter((t) => t.parentElement?.localName !== 'rPh')
      .map((t) => t.textContent)
      .join('');
  }
  if (tipo === 'e') {
    return FORMULA_SIN_VALOR;
  }
  if (v === null || v === '') {
    return tieneFormula ? FORMULA_SIN_VALOR : null;
  }
  if (tipo === 's') {
    return cadenas[Number(v)] ?? null;
  }
  if (tipo === 'str' || tipo === 'b' || tipo === 'd') {
    return v;
  }
  const numero = Number(v);
  return Number.isFinite(numero) ? numero : v;
}

function leerFilasDeHoja(hoja: Document, cadenas: readonly string[]): FilaLeida[] {
  const filas: FilaLeida[] = [];
  let ultimaFila = 0;
  for (const fila of hijos(hoja, 'row')) {
    const numero = Number(fila.getAttribute('r')) || ultimaFila + 1;
    ultimaFila = numero;
    const celdas = new Map<number, CeldaLeida>();
    let ultimaColumna = -1;
    for (const celda of hijos(fila, 'c')) {
      const columna = columnaDeReferencia(celda.getAttribute('r')) ?? ultimaColumna + 1;
      ultimaColumna = columna;
      celdas.set(columna, valorDeCelda(celda, cadenas));
    }
    filas.push({ numero, celdas });
  }
  return filas.sort((a, b) => a.numero - b.numero);
}

/** Lee la primera hoja de un XLSX como tabla genérica (con todos los límites de seguridad). */
export async function leerTablaXlsx(archivo: EntradaArchivo): Promise<FilaLeida[]> {
  const datos = await bytesDe(archivo);
  const presupuesto = { restante: MAX_TOTAL_ZIP_DESCOMPRIMIDO_BYTES };

  const base = extraer(
    datos,
    (nombre) => nombre === RUTA_LIBRO || nombre === RUTA_RELACIONES || nombre === RUTA_CADENAS,
    presupuesto,
  );
  const libro = leerXml(base[RUTA_LIBRO], RUTA_LIBRO);
  const relaciones =
    base[RUTA_RELACIONES] === undefined ? null : leerXml(base[RUTA_RELACIONES], RUTA_RELACIONES);
  const rutaHoja = rutaDePrimeraHoja(libro, relaciones);
  const cadenas = leerCadenas(base[RUTA_CADENAS]);

  const hojas = extraer(datos, (nombre) => nombre === rutaHoja, presupuesto);
  const hoja = leerXml(hojas[rutaHoja], rutaHoja);
  return leerFilasDeHoja(hoja, cadenas);
}

/**
 * Lee las filas de productos de un archivo XLSX: la primera hoja del libro, con el encabezado
 * (CODIGO, CLIENTE, DESCRIPCION, MATERIAL, PESO) en las primeras 10 filas.
 */
export async function leerFilasXlsx(archivo: EntradaArchivo): Promise<ResultadoLectura> {
  return filasDeTabla(await leerTablaXlsx(archivo));
}
