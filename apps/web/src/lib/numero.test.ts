import { describe, expect, it } from 'vitest';
import { limpiarNumero, validarNumero } from './numero';

describe('limpiarNumero', () => {
  it('quita letras y símbolos de un campo en kg', () => {
    expect(limpiarNumero('ed', 'kg')).toEqual({ texto: '', descartado: true });
    expect(limpiarNumero('12a,5x', 'kg')).toEqual({ texto: '12,5', descartado: true });
  });
  it('acepta coma o punto decimal y deja un solo separador, hasta 3 decimales', () => {
    expect(limpiarNumero('12,5', 'kg')).toEqual({ texto: '12,5', descartado: false });
    expect(limpiarNumero('12.5', 'kg')).toEqual({ texto: '12.5', descartado: false });
    expect(limpiarNumero('1,2,3', 'kg').texto).toBe('1,23');
    expect(limpiarNumero('1,23456', 'kg')).toEqual({ texto: '1,234', descartado: true });
  });
  it('en unidades y piezas solo deja enteros', () => {
    expect(limpiarNumero('12,5', 'entero')).toEqual({ texto: '125', descartado: true });
    expect(limpiarNumero('7', 'entero')).toEqual({ texto: '7', descartado: false });
    expect(limpiarNumero('-3', 'entero').texto).toBe('3');
  });
});

describe('validarNumero', () => {
  it('vacío es válido y no tiene valor (no se guarda)', () => {
    expect(validarNumero('', 'kg')).toEqual({ ok: true, valor: null });
    expect(validarNumero('  ', 'entero')).toEqual({ ok: true, valor: null });
  });
  it('convierte coma y punto a número', () => {
    expect(validarNumero('12,5', 'kg')).toEqual({ ok: true, valor: 12.5 });
    expect(validarNumero('0.125', 'kg')).toEqual({ ok: true, valor: 0.125 });
    expect(validarNumero('8', 'entero')).toEqual({ ok: true, valor: 8 });
  });
  it('rechaza letras, varios separadores, más de 3 decimales y decimales en enteros', () => {
    for (const malo of ['ed', '1,2,3', '1.2345', '1e3', '-5', '5kg']) {
      const r = validarNumero(malo, 'kg');
      expect(r.ok, malo).toBe(false);
    }
    const e = validarNumero('2,5', 'entero');
    expect(e.ok).toBe(false);
    if (!e.ok) expect(e.mensaje).toMatch(/entero/i);
  });
});
