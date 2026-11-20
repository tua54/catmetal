import { describe, expect, it } from 'vitest';
import { TIPO_NOVEDAD_DIFERENCIA_RECEPCION } from './dominio';
import {
  normalizarCodigoProducto,
  normalizarEncabezado,
  normalizarFilaProducto,
  normalizarNombreTipoNovedad,
  normalizarPeso,
  normalizarTexto,
} from './importacion';

const FILA = {
  codigo: '  aaa-xxx-0001 ',
  cliente: 'CLI1',
  descripcion: 'Buje   de  bronce',
  material: 'NA',
  peso: '1,25',
};

describe('normalización de productos (ADR 0035)', () => {
  it('textos: recorta y deja un solo espacio', () => {
    expect(normalizarTexto('  Buje\t de \n bronce  ')).toBe('Buje de bronce');
    expect(normalizarCodigoProducto(' aaa  xxx-01 ')).toBe('AAA XXX-01');
  });

  it('nombre de tipo de novedad: sin tildes, minúsculas (igual a la fila de la 0011)', () => {
    expect(normalizarNombreTipoNovedad(TIPO_NOVEDAD_DIFERENCIA_RECEPCION)).toBe(
      'diferencia en recepcion',
    );
    expect(normalizarNombreTipoNovedad('  Pieza   DAÑADA ')).toBe('pieza danada');
  });

  it('encabezados sin tildes ni mayúsculas', () => {
    expect(normalizarEncabezado(' Descripción ')).toBe('DESCRIPCION');
    expect(normalizarEncabezado('código')).toBe('CODIGO');
  });

  it('peso con coma o punto decimal según P18, > 0 o vacío', () => {
    expect(normalizarPeso('1,25')).toBe(1.25);
    expect(normalizarPeso('1.25')).toBe(1.25);
    // Un único separador que aparece una vez es el decimal (P18).
    expect(normalizarPeso('1.234')).toBe(1.234);
    expect(normalizarPeso('1.234,5')).toBe(1234.5);
    expect(normalizarPeso('0,0125')).toBe(0.0125);
    expect(normalizarPeso(2.5)).toBe(2.5);
    expect(normalizarPeso('')).toBeNull();
    expect(normalizarPeso('   ')).toBeNull();
    expect(normalizarPeso(null)).toBeNull();
    expect(normalizarPeso(undefined)).toBeNull();
    expect(normalizarPeso('0')).toBeUndefined();
    expect(normalizarPeso(0)).toBeUndefined();
    expect(normalizarPeso(-1)).toBeUndefined();
    expect(normalizarPeso(Number.NaN)).toBeUndefined();
    expect(normalizarPeso('NA')).toBeUndefined();
    expect(normalizarPeso('-2')).toBeUndefined();
    expect(normalizarPeso('1,1234567')).toBeUndefined();
  });

  it('fila válida: código en mayúsculas, textos normalizados, material NA válido', () => {
    expect(normalizarFilaProducto(FILA)).toEqual({
      ok: true,
      producto: {
        codigo: 'AAA-XXX-0001',
        cliente: 'CLI1',
        descripcion: 'Buje de bronce',
        material: 'NA',
        peso_kg: 1.25,
      },
    });
    const sinPeso = normalizarFilaProducto({ ...FILA, peso: null, codigo: 123 });
    expect(sinPeso).toEqual({
      ok: true,
      producto: expect.objectContaining({ codigo: '123', peso_kg: null }) as unknown,
    });
  });

  it('fila inválida: errores por campo, nunca lanza', () => {
    const r = normalizarFilaProducto({
      codigo: '',
      cliente: undefined,
      descripcion: 'x'.repeat(301),
      material: 'Bronce\u0000',
      peso: 'abc',
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errores.map((e) => e.campo)).toEqual([
        'codigo',
        'cliente',
        'descripcion',
        'material',
        'peso_kg',
      ]);
      expect(r.errores[0]?.mensaje).toBe('El código es obligatorio.');
      expect(r.errores[2]?.mensaje).toContain('300');
      expect(r.errores[3]?.mensaje).toContain('no permitidos');
    }
    const soloPeso = normalizarFilaProducto({ ...FILA, peso: '0' });
    expect(soloPeso).toEqual({
      ok: false,
      errores: [expect.objectContaining({ campo: 'peso_kg' })],
    });
  });
});
