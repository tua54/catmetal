// Escritor mínimo de XLSX (una o varias hojas, texto y números) con `fflate`, sin dependencias
// nuevas (ADR 0062). Las celdas de texto que empiezan por = + - @ se neutralizan con un apóstrofo
// para que Excel no las evalúe como fórmulas (como en la exportación CSV de la v1).

import { strToU8, zipSync } from 'fflate';
import { registrarUso } from '../../lib/uso-pantalla';

export type CeldaEscribible = string | number | null;
export interface HojaXlsx {
  nombre: string;
  filas: readonly (readonly CeldaEscribible[])[];
}

const esc = (t: string): string =>
  t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

function columna(i: number): string {
  let n = i;
  let s = '';
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

/** Texto seguro: sin caracteres de control y sin inicio de fórmula. */
export function neutralizar(texto: string): string {
  // eslint-disable-next-line no-control-regex -- se eliminan los caracteres de control no válidos en XML
  const limpio = texto.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  return /^[=+\-@]/.test(limpio) ? `'${limpio}` : limpio;
}

function xmlHoja(filas: HojaXlsx['filas']): string {
  const cuerpo = filas
    .map((fila, r) => {
      const celdas = fila
        .map((v, c) => {
          const ref = `${columna(c)}${String(r + 1)}`;
          if (v === null || v === '') {
            return '';
          }
          return typeof v === 'number' && Number.isFinite(v)
            ? `<c r="${ref}"><v>${String(v)}</v></c>`
            : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(neutralizar(String(v)))}</t></is></c>`;
        })
        .join('');
      return `<row r="${String(r + 1)}">${celdas}</row>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${cuerpo}</sheetData></worksheet>`;
}

/** Libro XLSX (bytes) con las hojas dadas. */
export function crearXlsx(hojas: readonly HojaXlsx[]): Uint8Array {
  const nombres = hojas.map((h, i) =>
    esc(h.nombre.replace(/[[\]*?:/\\]/g, ' ').slice(0, 31) || `Hoja${String(i + 1)}`),
  );
  const archivos: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${hojas
        .map(
          (_, i) =>
            `<Override PartName="/xl/worksheets/sheet${String(i + 1)}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
        )
        .join('')}</Types>`,
    ),
    '_rels/.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    ),
    'xl/workbook.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${nombres
        .map((n, i) => `<sheet name="${n}" sheetId="${String(i + 1)}" r:id="rId${String(i + 1)}"/>`)
        .join('')}</sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${hojas
        .map(
          (_, i) =>
            `<Relationship Id="rId${String(i + 1)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${String(i + 1)}.xml"/>`,
        )
        .join('')}</Relationships>`,
    ),
  };
  hojas.forEach((h, i) => {
    archivos[`xl/worksheets/sheet${String(i + 1)}.xml`] = strToU8(xmlHoja(h.filas));
  });
  return zipSync(archivos);
}

/** Descarga un libro en el navegador. */
export function descargarXlsx(nombre: string, hojas: readonly HojaXlsx[]): void {
  registrarUso('descarga', nombre);
  const bytes = crearXlsx(hojas);
  const copia = new Uint8Array(bytes);
  const url = URL.createObjectURL(
    new Blob([copia], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
