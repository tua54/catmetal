// Muestras anonimizadas de la v2 (F1.4): catálogo de productos en CSV y XLSX, y una orden de compra
// en PDF. TODO es inventado: códigos tipo "BUJ-AXA-0001", clientes "CLI1"… Nada sale de los archivos
// reales de docs/referencia/v2 (que no se versionan).
//
// Node puro, sin dependencias, determinista (mismos bytes en cada corrida): el XLSX es un ZIP sin
// compresión escrito a mano, y el PDF es el mínimo válido de una página.
//
// Uso: node scripts/generar-muestras-v2.mjs   (escribe en docs/referencia/v2/muestras/)

import { crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
export const DIR_MUESTRAS = join(raiz, 'docs', 'referencia', 'v2', 'muestras');

const PREFIJOS = [
  ['BUJ', 'Buje'],
  ['ENG', 'Engranaje'],
  ['POL', 'Polea'],
  ['TAP', 'Tapa'],
  ['BRI', 'Brida'],
  ['CAR', 'Carcasa'],
];
const MATERIALES = ['Hierro nodular GGG50', 'Hierro gris GG25', 'Acero fundido 1045', 'NA'];
const RUTAS = [
  'fundicion,mecanizado,alistamiento',
  'fundicion,alistamiento',
  'fundicion,mecanizado',
  'mecanizado,alistamiento',
  null,
];

/** 30 productos inventados, deterministas. `ruta_habitual` solo la usa el seed. */
export const PRODUCTOS_MUESTRA = Array.from({ length: 30 }, (_, i) => {
  const [prefijo, nombre] = PREFIJOS[i % PREFIJOS.length];
  const sufijo = `${'ABCDE'[i % 5]}${'XYZ'[i % 3]}${'ABCDE'[(i * 2) % 5]}`;
  return {
    codigo: `${prefijo}-${sufijo}-${String(i + 1).padStart(4, '0')}`,
    cliente: `CLI${(i % 5) + 1}`,
    descripcion: `${nombre} modelo ${i + 1}`,
    material: MATERIALES[i % MATERIALES.length],
    // Un caso sin peso (vacío es válido) y el resto entre 0,5 y 40 kg con hasta 2 decimales.
    peso: i === 7 ? null : Math.round((0.5 + ((i * 37) % 395) / 10) * 100) / 100,
    ruta_habitual: RUTAS[i % RUTAS.length],
  };
});

const ENCABEZADOS = ['CODIGO', 'CLIENTE', 'DESCRIPCION', 'MATERIAL', 'PESO'];

function textoPeso(peso) {
  return peso === null ? '' : String(peso);
}

/** CSV UTF-8 con BOM y separador `;` (como lo exporta Excel en español). */
export function generarCsv() {
  const lineas = [ENCABEZADOS.join(';')];
  for (const p of PRODUCTOS_MUESTRA) {
    lineas.push(
      [p.codigo, p.cliente, p.descripcion, p.material, textoPeso(p.peso).replace('.', ',')].join(
        ';',
      ),
    );
  }
  const BOM = String.fromCharCode(0xfeff);
  return Buffer.from(
    BOM + lineas.join(String.fromCharCode(13, 10)) + String.fromCharCode(13, 10),
    'utf8',
  );
}

// ---------------------------------------------------------------------------------------------
// ZIP sin compresión (método 0) y XLSX
// ---------------------------------------------------------------------------------------------
function zipSinCompresion(entradas) {
  const locales = [];
  const centrales = [];
  let desplazamiento = 0;
  for (const { nombre, datos } of entradas) {
    const nombreBuf = Buffer.from(nombre, 'utf8');
    const crc = crc32(datos);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // versión mínima
    local.writeUInt16LE(0x0800, 6); // nombres en UTF-8
    local.writeUInt16LE(0, 8); // método: almacenado
    local.writeUInt16LE(0, 10); // hora DOS fija (determinismo)
    local.writeUInt16LE(0x0021, 12); // fecha DOS fija: 1980-01-01
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(datos.length, 18);
    local.writeUInt32LE(datos.length, 22);
    local.writeUInt16LE(nombreBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locales.push(local, nombreBuf, datos);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x0021, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(datos.length, 20);
    central.writeUInt32LE(datos.length, 24);
    central.writeUInt16LE(nombreBuf.length, 28);
    central.writeUInt32LE(desplazamiento, 42);
    centrales.push(central, nombreBuf);
    desplazamiento += 30 + nombreBuf.length + datos.length;
  }
  const dirCentral = Buffer.concat(centrales);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(entradas.length, 8);
  fin.writeUInt16LE(entradas.length, 10);
  fin.writeUInt32LE(dirCentral.length, 12);
  fin.writeUInt32LE(desplazamiento, 16);
  return Buffer.concat([...locales, dirCentral, fin]);
}

function escaparXml(texto) {
  return texto
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * XLSX con la misma forma que el archivo del cliente: título en la fila 1, encabezados en la fila 3
 * y datos desde la 4, en las columnas B a F; en la columna I una nota que el lector debe ignorar.
 */
export function generarXlsx() {
  const textos = [];
  const indice = new Map();
  const cadena = (texto) => {
    if (!indice.has(texto)) {
      indice.set(texto, textos.length);
      textos.push(texto);
    }
    return indice.get(texto);
  };
  const celdaTexto = (ref, texto) => `<c r="${ref}" t="s"><v>${cadena(texto)}</v></c>`;
  const filas = [];
  filas.push(`<row r="1">${celdaTexto('B1', 'CATALOGO DE MUESTRA (datos inventados)')}</row>`);
  filas.push(
    `<row r="3">${ENCABEZADOS.map((h, i) => celdaTexto(`${'BCDEF'[i]}3`, h)).join('')}${celdaTexto('I3', 'NOTAS')}</row>`,
  );
  PRODUCTOS_MUESTRA.forEach((p, i) => {
    const r = i + 4;
    const peso = p.peso === null ? '' : `<c r="F${r}"><v>${p.peso}</v></c>`;
    filas.push(
      `<row r="${r}">${celdaTexto(`B${r}`, p.codigo)}${celdaTexto(`C${r}`, p.cliente)}` +
        `${celdaTexto(`D${r}`, p.descripcion)}${celdaTexto(`E${r}`, p.material)}${peso}` +
        `${i === 0 ? celdaTexto(`I${r}`, 'columna ignorada') : ''}</row>`,
    );
  });
  const cab = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const hoja =
    `${cab}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetData>${filas.join('')}</sheetData></worksheet>`;
  const compartidas =
    `${cab}<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${textos.length}" uniqueCount="${textos.length}">` +
    textos.map((t) => `<si><t>${escaparXml(t)}</t></si>`).join('') +
    '</sst>';
  const e = (nombre, texto) => ({ nombre, datos: Buffer.from(texto, 'utf8') });
  return zipSinCompresion([
    e(
      '[Content_Types].xml',
      `${cab}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
        '</Types>',
    ),
    e(
      '_rels/.rels',
      `${cab}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>',
    ),
    e(
      'xl/workbook.xml',
      `${cab}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
        '<sheets><sheet name="Productos" sheetId="1" r:id="rId1"/></sheets></workbook>',
    ),
    e(
      'xl/_rels/workbook.xml.rels',
      `${cab}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>' +
        '</Relationships>',
    ),
    e('xl/worksheets/sheet1.xml', hoja),
    e('xl/sharedStrings.xml', compartidas),
  ]);
}

// ---------------------------------------------------------------------------------------------
// PDF mínimo válido (una página, una fuente estándar)
// ---------------------------------------------------------------------------------------------
export const ORDEN_COMPRA_MUESTRA = {
  numero: 'OC-0001',
  cliente: 'CLI2',
  fecha: '2026-11-02',
  fecha_envio: '2026-12-10',
  linea: { descripcion: 'Engranaje modelo 2', cantidad: 250, unidad: 'und', precio: 18500 },
};

/** PDF ASCII (sin acentos) con los datos de la orden de compra de muestra. */
export function generarPdf() {
  const oc = ORDEN_COMPRA_MUESTRA;
  const lineas = [
    'ORDEN DE COMPRA (MUESTRA, DATOS INVENTADOS)',
    `Numero: ${oc.numero}`,
    `Cliente: ${oc.cliente}`,
    `Fecha: ${oc.fecha}    Fecha de envio: ${oc.fecha_envio}`,
    `Descripcion: ${oc.linea.descripcion}`,
    `Cantidad: ${oc.linea.cantidad} ${oc.linea.unidad}    Precio unitario: ${oc.linea.precio}`,
  ];
  const flujo =
    'BT /F1 12 Tf 14 TL 56 780 Td\n' +
    lineas.map((l) => `(${l.replace(/[\\()]/g, '\\$&')}) Tj T*`).join('\n') +
    '\nET';
  const objetos = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(flujo, 'latin1')} >>\nstream\n${flujo}\nendstream`,
  ];
  let salida = '%PDF-1.4\n';
  const posiciones = [];
  objetos.forEach((cuerpo, i) => {
    posiciones.push(Buffer.byteLength(salida, 'latin1'));
    salida += `${i + 1} 0 obj\n${cuerpo}\nendobj\n`;
  });
  const inicioXref = Buffer.byteLength(salida, 'latin1');
  salida += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  for (const pos of posiciones) {
    salida += `${String(pos).padStart(10, '0')} 00000 n \n`;
  }
  salida += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${inicioXref}\n%%EOF\n`;
  return Buffer.from(salida, 'latin1');
}

export function escribirMuestras(dir = DIR_MUESTRAS) {
  mkdirSync(dir, { recursive: true });
  const archivos = {
    'productos-muestra.csv': generarCsv(),
    'productos-muestra.xlsx': generarXlsx(),
    'orden-compra-muestra.pdf': generarPdf(),
  };
  for (const [nombre, datos] of Object.entries(archivos)) {
    writeFileSync(join(dir, nombre), datos);
  }
  return Object.keys(archivos);
}

if (
  process.argv[1] !== undefined &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  for (const nombre of escribirMuestras()) {
    console.log(`[muestras] ${nombre}`);
  }
}
