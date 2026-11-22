// Lector de CSV del cliente (ADR 0035): UTF-8 con o sin BOM, `;` o `,`, comillas RFC 4180.

import { MAX_ARCHIVO_IMPORTACION_BYTES, MAX_FILAS_IMPORTACION } from '@catmetal/shared';
import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { leerFilasCsv } from './csv';
import { ErrorLecturaArchivo } from './errores';

describe('leerFilasCsv', () => {
  it('lee con separador `;`, coma decimal y BOM', async () => {
    const texto =
      '﻿CODIGO;CLIENTE;DESCRIPCION;MATERIAL;PESO\r\nA-1;C1;Buje;NA;0,5\r\nA-2;C2;Tapa;M;\r\n';
    const { filas } = await leerFilasCsv(strToU8(texto));
    expect(filas).toEqual([
      {
        numero_fila: 2,
        codigo: 'A-1',
        cliente: 'C1',
        descripcion: 'Buje',
        material: 'NA',
        peso: '0,5',
      },
      {
        numero_fila: 3,
        codigo: 'A-2',
        cliente: 'C2',
        descripcion: 'Tapa',
        material: 'M',
        peso: null,
      },
    ]);
  });

  it('detecta el separador `,` en el encabezado y respeta las comillas RFC 4180', async () => {
    const texto =
      'codigo,cliente,descripcion,material,peso\nA-1,"Acerías, S.A.","Brida ""grande""\nde 4 pulgadas",M,2.5\n';
    const { filas } = await leerFilasCsv(texto);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      codigo: 'A-1',
      cliente: 'Acerías, S.A.',
      descripcion: 'Brida "grande"\nde 4 pulgadas',
      peso: '2.5',
    });
  });

  it('busca el encabezado en las primeras 10 filas e ignora columnas extra y filas vacías', async () => {
    const texto =
      'Lista de productos\n\nCODIGO;CLIENTE;DESCRIPCION;MATERIAL;PESO;OBS\nA;C;D;M;1;x\n\n;;;;;\nB;C;D;M;2;y';
    const { filas } = await leerFilasCsv(texto);
    expect(filas.map((f) => [f.numero_fila, f.codigo])).toEqual([
      [4, 'A'],
      [7, 'B'],
    ]);
  });

  it('guarda como texto lo que empieza por = + - @ (nunca se interpreta)', async () => {
    const texto = 'CODIGO;CLIENTE;DESCRIPCION;MATERIAL;PESO\n"=SUMA(1;2)";+C;-D;@M;-3\n';
    const { filas } = await leerFilasCsv(texto);
    expect(filas[0]).toMatchObject({
      codigo: '=SUMA(1;2)',
      cliente: '+C',
      descripcion: '-D',
      material: '@M',
      peso: '-3',
    });
  });

  it('rechaza un archivo sin encabezados, sin datos o demasiado grande', async () => {
    await expect(leerFilasCsv('a;b;c\n1;2;3')).rejects.toThrow(/encabezados/i);
    await expect(leerFilasCsv('CODIGO;CLIENTE;DESCRIPCION;MATERIAL;PESO\n')).rejects.toThrow(
      /no tiene filas/i,
    );
    await expect(
      leerFilasCsv(new Uint8Array(MAX_ARCHIVO_IMPORTACION_BYTES + 1)),
    ).rejects.toBeInstanceOf(ErrorLecturaArchivo);
  });

  it('rechaza más filas de datos que el máximo', async () => {
    const filas = Array.from(
      { length: MAX_FILAS_IMPORTACION + 1 },
      (_, i) => `P${String(i)};C;D;M;1`,
    );
    await expect(
      leerFilasCsv(`CODIGO;CLIENTE;DESCRIPCION;MATERIAL;PESO\n${filas.join('\n')}`),
    ).rejects.toThrow(/5\.?000/);
  });
});
