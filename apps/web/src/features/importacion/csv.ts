// Lector de CSV de productos (ADR 0035): UTF-8 con o sin BOM, separador `;` o `,` detectado en el
// encabezado y comillas según RFC 4180. Los valores son siempre texto: lo que empieza por
// `=`, `+`, `-` o `@` queda como texto y nunca se interpreta.

import { FILAS_BUSQUEDA_ENCABEZADO_IMPORTACION, normalizarEncabezado } from '@catmetal/shared';
import { bytesDe, type EntradaArchivo } from './bytes';
import type { ResultadoLectura } from './errores';
import { filasDeTabla, type FilaLeida } from './tabla';

type Separador = ';' | ',';

function contar(texto: string, caracter: string): number {
  return texto.split(caracter).length - 1;
}

/** El separador se toma de la línea de encabezados (la que trae CODIGO y PESO). */
function detectarSeparador(texto: string): Separador {
  const lineas = texto.split(/\r\n|\n|\r/).slice(0, FILAS_BUSQUEDA_ENCABEZADO_IMPORTACION);
  for (const linea of lineas) {
    const normalizada = normalizarEncabezado(linea);
    if (normalizada.includes('CODIGO') && normalizada.includes('PESO')) {
      return contar(linea, ';') >= contar(linea, ',') ? ';' : ',';
    }
  }
  return ';';
}

/** Registros del CSV (RFC 4180): campos entre comillas con `""` y saltos de línea dentro. */
function registrosDe(texto: string, separador: Separador): string[][] {
  const registros: string[][] = [];
  let registro: string[] = [];
  let campo = '';
  let entreComillas = false;
  let hayContenido = false;

  const cerrarCampo = () => {
    registro.push(campo);
    campo = '';
  };
  const cerrarRegistro = () => {
    cerrarCampo();
    registros.push(registro);
    registro = [];
    hayContenido = false;
  };

  for (let i = 0; i < texto.length; i += 1) {
    const c = texto.charAt(i);
    if (entreComillas) {
      if (c === '"') {
        if (texto.charAt(i + 1) === '"') {
          campo += '"';
          i += 1;
        } else {
          entreComillas = false;
        }
      } else {
        campo += c;
      }
    } else if (c === '"' && campo === '') {
      entreComillas = true;
      hayContenido = true;
    } else if (c === separador) {
      cerrarCampo();
      hayContenido = true;
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && texto.charAt(i + 1) === '\n') {
        i += 1;
      }
      cerrarRegistro();
    } else {
      campo += c;
      hayContenido = true;
    }
  }
  if (hayContenido || campo !== '') {
    cerrarRegistro();
  }
  return registros;
}

/** Lee las filas de productos de un CSV (archivo, bytes o texto). */
export async function leerFilasCsv(archivo: EntradaArchivo | string): Promise<ResultadoLectura> {
  let texto: string;
  if (typeof archivo === 'string') {
    texto = archivo.startsWith(String.fromCharCode(0xfeff)) ? archivo.slice(1) : archivo;
  } else {
    // `TextDecoder` quita el BOM por defecto.
    texto = new TextDecoder('utf-8').decode(await bytesDe(archivo));
  }
  const separador = detectarSeparador(texto);
  const filas: FilaLeida[] = registrosDe(texto, separador).map((campos, i) => ({
    numero: i + 1,
    celdas: new Map(campos.map((valor, columna) => [columna, valor])),
  }));
  return filasDeTabla(filas);
}
