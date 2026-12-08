import { describe, expect, it } from 'vitest';
import { leerTablaXlsx } from '../importacion/xlsx';
import { hojaConsolidadoDiario, hojaOrdenes } from './exportar';
import { fechaIso, filasDePlanilla } from './planilla';
import { crearXlsx, neutralizar } from './xlsx-escribir';

const ENCABEZADO = [
  'N° interno',
  'Prioridad',
  'Cliente',
  'Código',
  'Unidades',
  'Fecha máxima de entrega',
  'Observación',
];

describe('escritor y lector de XLSX', () => {
  it('lo escrito se vuelve a leer (ida y vuelta) y las fórmulas se neutralizan', async () => {
    const bytes = crearXlsx([
      {
        nombre: 'Hoja',
        filas: [ENCABEZADO, ['OC-77677', 1, 'ACME', 'P-1', 10, '2099-03-01', '=HYPERLINK("x")']],
      },
    ]);
    const filas = await leerTablaXlsx(bytes);
    expect(filas).toHaveLength(2);
    const planilla = filasDePlanilla(filas);
    expect(planilla).toEqual([
      {
        numero_fila: 2,
        interno: 'OC-77677',
        prioridad: '1',
        cliente: 'ACME',
        codigo_producto: 'P-1',
        unidades: '10',
        fecha_entrega: '2099-03-01',
        observacion: '\'=HYPERLINK("x")',
      },
    ]);
  });

  it('neutraliza = + - @ y quita caracteres de control', () => {
    expect(neutralizar('=1+1')).toBe("'=1+1");
    expect(neutralizar('-5')).toBe("'-5");
    expect(neutralizar('a\u0001b')).toBe('ab');
  });
});

describe('planilla del requerimiento', () => {
  it('convierte fechas de Excel y de d/m/aaaa a AAAA-MM-DD', () => {
    expect(fechaIso(46082)).toBe('2026-03-01');
    expect(fechaIso('1/3/2026')).toBe('2026-03-01');
    expect(fechaIso('2026-03-01')).toBe('2026-03-01');
    expect(fechaIso(null)).toBeNull();
  });

  it('exige los encabezados y omite filas vacías', async () => {
    const sin = await leerTablaXlsx(
      crearXlsx([
        {
          nombre: 'H',
          filas: [
            ['A', 'B'],
            [1, 2],
          ],
        },
      ]),
    );
    expect(() => filasDePlanilla(sin)).toThrow(/encabezados/);
    const con = await leerTablaXlsx(
      crearXlsx([
        {
          nombre: 'H',
          filas: [
            ENCABEZADO,
            [null, null, null, null, null, null, null],
            ['', 2, 'X', 'P', 3, '2099-01-01', null],
          ],
        },
      ]),
    );
    expect(filasDePlanilla(con)).toHaveLength(1);
  });
});

describe('contenido de los Excel', () => {
  it('la lista de órdenes lleva el semáforo y los pendientes', () => {
    const h = hojaOrdenes([
      {
        codigo: 'OP-00001',
        prioridad: 1,
        cliente: 'A',
        producto_codigo: 'P',
        unidades: 10,
        cumplidas: 4,
        fecha_entrega: '2099-01-01',
        estado: 'nueva',
        semaforo: 'rojo',
      },
    ]);
    expect(h.filas[0]).toContain('Semáforo');
    expect(h.filas[1]).toContain('Rojo (vencida o ≤ 5 días)');
    expect(h.filas[1]).toContain(6);
  });

  it('el consolidado diario trae la planilla más lo producido del día', () => {
    const h = hojaConsolidadoDiario(
      [
        {
          codigo: 'OP-00002',
          interno: 'X',
          prioridad: 1,
          cliente: 'A',
          codigo_producto: 'P',
          descripcion: 'd',
          material: 'm',
          familia: 'gris',
          clase: 'cl20',
          peso_kg: 2,
          unidades: 10,
          peso_total_kg: 20,
          fecha_entrega: '2099-01-01',
          observacion: null,
          buenas_dia: 4,
          kg_dia: 8,
          malas_dia: 1,
          coladas_dia: 1,
        },
      ],
      '2026-12-08',
    );
    expect(h.nombre).toBe('Consolidado 2026-12-08');
    expect(h.filas[0]).toEqual(
      expect.arrayContaining([
        'Código OP',
        'Buenas del día',
        'Kg buenos del día',
        'Coladas del día (producto)',
      ]),
    );
  });
});
