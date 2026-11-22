// Lector de XLSX del cliente (ADR 0035): archivos generados en la prueba con `fflate`.

import {
  MAX_ARCHIVO_IMPORTACION_BYTES,
  MAX_ENTRADAS_ZIP_IMPORTACION,
  MAX_FILAS_IMPORTACION,
} from '@catmetal/shared';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { ENCABEZADOS_FALSOS, xlsxFalso } from './pruebas/xlsx-falso';
import { ErrorLecturaArchivo, leerFilasXlsx } from './xlsx';

describe('leerFilasXlsx', () => {
  it('lee un archivo válido: columnas por encabezado y números como números', async () => {
    const archivo = xlsxFalso([
      ENCABEZADOS_FALSOS,
      ['BUJ-1', 'CLI1', 'Buje', 'Hierro', 2.5],
      ['ENG-2', 'CLI2', 'Engranaje', 'NA', null],
    ]);
    const { filas } = await leerFilasXlsx(archivo);
    expect(filas).toEqual([
      {
        numero_fila: 2,
        codigo: 'BUJ-1',
        cliente: 'CLI1',
        descripcion: 'Buje',
        material: 'Hierro',
        peso: 2.5,
      },
      {
        numero_fila: 3,
        codigo: 'ENG-2',
        cliente: 'CLI2',
        descripcion: 'Engranaje',
        material: 'NA',
        peso: null,
      },
    ]);
  });

  it('encuentra el encabezado desplazado (fila 3, columna B) sin tildes ni mayúsculas', async () => {
    const archivo = xlsxFalso(
      [
        ['código', 'Cliente', 'DESCRIPCIÓN', 'material', 'Peso', 'EXTRA', 'otro'],
        ['A-1', 'C', 'D', 'M', '0,5', 'x', 'y'],
      ],
      { filaInicial: 3, columnaInicial: 1 },
    );
    const { filas } = await leerFilasXlsx(archivo);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ numero_fila: 4, codigo: 'A-1', peso: '0,5' });
    // Las columnas de más a la derecha se ignoran.
    expect(Object.keys(filas[0] ?? {})).toEqual([
      'numero_fila',
      'codigo',
      'cliente',
      'descripcion',
      'material',
      'peso',
    ]);
  });

  it('ubica las columnas por el encabezado, no por la letra', async () => {
    const archivo = xlsxFalso([
      ['PESO', 'MATERIAL', 'DESCRIPCION', 'CLIENTE', 'CODIGO'],
      [1, 'M', 'D', 'C', 'Z-9'],
    ]);
    const { filas } = await leerFilasXlsx(archivo);
    expect(filas[0]).toMatchObject({ codigo: 'Z-9', cliente: 'C', material: 'M', peso: 1 });
  });

  it('lee cadenas en línea y convierte números de las columnas de texto en texto', async () => {
    const archivo = xlsxFalso([
      ENCABEZADOS_FALSOS,
      [{ enLinea: 'EN-LINEA' }, 'C', { enLinea: 'Con & ampersand' }, 'M', 3],
      [1234, 'C', 'D', 'M', null],
    ]);
    const { filas } = await leerFilasXlsx(archivo);
    expect(filas[0]).toMatchObject({ codigo: 'EN-LINEA', descripcion: 'Con & ampersand' });
    expect(filas[1]?.codigo).toBe('1234');
  });

  it('descarta las filas vacías pero conserva el número de fila real', async () => {
    const archivo = xlsxFalso([
      ENCABEZADOS_FALSOS,
      ['A', 'C', 'D', 'M', 1],
      [null, null, null, null, null],
      ['B', 'C', 'D', 'M', 2],
    ]);
    const { filas } = await leerFilasXlsx(archivo);
    expect(filas.map((f) => f.numero_fila)).toEqual([2, 4]);
  });

  it('usa el valor guardado de una fórmula y NUNCA la evalúa', async () => {
    const archivo = xlsxFalso([
      ENCABEZADOS_FALSOS,
      ['A', 'C', 'D', 'M', { formula: '1+1', valor: 7 }],
    ]);
    const { filas, formulasSinValor } = await leerFilasXlsx(archivo);
    expect(filas[0]?.peso).toBe(7);
    expect(formulasSinValor).toBe(0);
  });

  it('una fórmula sin valor guardado deja la fila con error (texto nulo, peso inválido)', async () => {
    const archivo = xlsxFalso([
      ENCABEZADOS_FALSOS,
      [{ formula: 'A1&"x"' }, 'C', 'D', 'M', { formula: 'SUM(1,2)' }],
    ]);
    const { filas, formulasSinValor } = await leerFilasXlsx(archivo);
    expect(formulasSinValor).toBe(2);
    expect(filas[0]?.codigo).toBeNull();
    expect(typeof filas[0]?.peso).toBe('string');
    expect(filas[0]?.peso).not.toBe('');
  });

  it('acepta coma decimal guardada como texto', async () => {
    const archivo = xlsxFalso([ENCABEZADOS_FALSOS, ['A', 'C', 'D', 'M', '12,75']]);
    const { filas } = await leerFilasXlsx(archivo);
    expect(filas[0]?.peso).toBe('12,75');
  });

  it('rechaza un archivo sin los cinco encabezados en las primeras 10 filas', async () => {
    const archivo = xlsxFalso([
      ['A', 'B'],
      ['x', 'y'],
    ]);
    await expect(leerFilasXlsx(archivo)).rejects.toThrow(/encabezados/i);
    const lejos = xlsxFalso([ENCABEZADOS_FALSOS, ['a', 'b', 'c', 'd', 1]], { filaInicial: 11 });
    await expect(leerFilasXlsx(lejos)).rejects.toBeInstanceOf(ErrorLecturaArchivo);
  });

  it('rechaza un archivo que no es un ZIP', async () => {
    await expect(leerFilasXlsx(strToU8('esto no es un xlsx'))).rejects.toThrow(/Excel/);
  });

  it('rechaza un archivo sin datos', async () => {
    await expect(leerFilasXlsx(xlsxFalso([ENCABEZADOS_FALSOS]))).rejects.toThrow(/no tiene filas/i);
  });

  it('rechaza una bomba ZIP por razón de compresión antes de descomprimir', async () => {
    // 3 MiB de ceros caben en unos pocos KiB: razón de compresión muy superior a 100:1.
    const mala = zipSync({
      'xl/workbook.xml': strToU8('<workbook/>'),
      'xl/relleno.xml': new Uint8Array(3 * 1024 * 1024),
    });
    expect(mala.length).toBeLessThan(MAX_ARCHIVO_IMPORTACION_BYTES);
    await expect(leerFilasXlsx(mala)).rejects.toThrow(/comprim/i);
  });

  it('rechaza un ZIP con demasiadas entradas', async () => {
    const entradas: Record<string, Uint8Array> = {};
    for (let i = 0; i <= MAX_ENTRADAS_ZIP_IMPORTACION; i += 1) {
      entradas[`xl/extra/e${String(i)}.xml`] = strToU8(`<a>${String(i)}</a>`);
    }
    await expect(leerFilasXlsx(zipSync(entradas))).rejects.toThrow(/entradas/i);
  });

  it('rechaza rutas con `..`', async () => {
    const archivo = xlsxFalso([ENCABEZADOS_FALSOS, ['A', 'C', 'D', 'M', 1]], {
      extra: { 'xl/../../evil.xml': strToU8('<a/>') },
    });
    await expect(leerFilasXlsx(archivo)).rejects.toThrow(/ruta/i);
  });

  it('rechaza un archivo mayor al tope antes de abrirlo', async () => {
    const grande = new Uint8Array(MAX_ARCHIVO_IMPORTACION_BYTES + 1);
    await expect(leerFilasXlsx(grande)).rejects.toThrow(/5 MB/);
  });

  it('rechaza más filas de datos que el máximo', async () => {
    const datos: (readonly (string | number)[])[] = [];
    for (let i = 0; i <= MAX_FILAS_IMPORTACION; i += 1) {
      datos.push([`P-${String(i)}`, 'C', 'D', 'M', 1]);
    }
    await expect(leerFilasXlsx(xlsxFalso([ENCABEZADOS_FALSOS, ...datos]))).rejects.toThrow(
      /5\.?000/,
    );
  });

  it('ignora entradas que no son las necesarias (por ejemplo, macros o imágenes)', async () => {
    const archivo = xlsxFalso([ENCABEZADOS_FALSOS, ['A', 'C', 'D', 'M', 1]], {
      extra: {
        'xl/vbaProject.bin': new Uint8Array([1, 2, 3]),
        'xl/media/i.png': new Uint8Array(4),
      },
    });
    const { filas } = await leerFilasXlsx(archivo);
    expect(filas).toHaveLength(1);
  });

  it('lee desde un File/Blob', async () => {
    const bytes = xlsxFalso([ENCABEZADOS_FALSOS, ['A', 'C', 'D', 'M', 1]]);
    const archivo = new File([bytes as Uint8Array<ArrayBuffer>], 'productos.xlsx');
    const { filas } = await leerFilasXlsx(archivo);
    expect(filas).toHaveLength(1);
  });
});
