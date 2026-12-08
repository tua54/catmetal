import { describe, expect, it } from 'vitest';
import {
  brutoEstimado,
  cascada,
  costoPorKg,
  diasEntre,
  eficienciasColada,
  repartoPorClase,
  semaforoEntrega,
  type LineaParaCascada,
} from './coladas-v3';
import { diaBogota } from './formato';

const L = (
  id: string,
  prioridad: number,
  fecha: string,
  creada: string,
  pedidas: number,
): LineaParaCascada => ({
  id,
  prioridad,
  fecha_entrega: fecha,
  created_at: creada,
  pedidas,
});

describe('cascada (ADR 0052)', () => {
  const lineas = [
    L('c', 2, '2026-12-10', '2026-12-01T00:00:00.000Z', 10),
    L('a', 1, '2026-12-20', '2026-12-02T00:00:00.000Z', 5),
    L('b', 1, '2026-12-15', '2026-12-03T00:00:00.000Z', 5),
    L('d', 1, '2026-12-15', '2026-12-01T00:00:00.000Z', 5),
  ];
  it('prioridad, luego fecha, luego antigüedad', () => {
    const r = cascada(lineas, 12);
    expect(r.cumplidas.get('d')).toBe(5);
    expect(r.cumplidas.get('b')).toBe(5);
    expect(r.cumplidas.get('a')).toBe(2);
    expect(r.cumplidas.get('c')).toBe(0);
    expect(r.sobrante).toBe(0);
  });
  it('nunca pasa de lo pedido y el sobrante es inventario', () => {
    const r = cascada(lineas, 100);
    expect([...r.cumplidas.values()].reduce((a, b) => a + b, 0)).toBe(25);
    expect(r.sobrante).toBe(75);
    expect(r.cumplidas.get('c')).toBe(10);
  });
  it('piezas negativas o sin líneas no rompen', () => {
    expect(cascada([], 5).sobrante).toBe(5);
    expect(cascada(lineas, -3).sobrante).toBe(0);
  });
});

describe('semáforo y fechas de Bogotá', () => {
  it('día de Bogotá (UTC-5)', () => {
    expect(diaBogota('2026-12-08T04:59:59.000Z')).toBe('2026-12-07');
    expect(diaBogota('2026-12-08T05:00:00.000Z')).toBe('2026-12-08');
    expect(() => diaBogota('x')).toThrow();
  });
  it('umbral de 5 días con fechas límite', () => {
    expect(diasEntre('2026-12-08', '2026-12-13')).toBe(5);
    expect(semaforoEntrega('2026-12-13', '2026-12-08')).toBe('rojo');
    expect(semaforoEntrega('2026-12-14', '2026-12-08')).toBe('verde');
    expect(semaforoEntrega('2026-12-01', '2026-12-08')).toBe('rojo');
  });
});

describe('eficiencias y reparto', () => {
  it('dos eficiencias', () => {
    const e = eficienciasColada(1000, 700, 50);
    expect(e.eficiencia_buenas_pct).toBe(70);
    expect(e.eficiencia_total_pct).toBe(75);
    expect(eficienciasColada(0, 0, 0).eficiencia_buenas_pct).toBeNull();
  });
  it('bruto estimado: 16 t con 76 % ≈ 21 t; defecto 75 %', () => {
    expect(brutoEstimado(16000, 76)).toBeCloseTo(21052.632, 2);
    expect(brutoEstimado(75, null)).toBe(100);
  });
  it('reparto del bruto por clase en proporción al neto', () => {
    const r = repartoPorClase(1000, 'CL20', [
      { clase: 'CL20', neto_kg: 300 },
      { clase: 'CL30', neto_kg: 100 },
    ]);
    expect(r.get('CL20')).toBe(750);
    expect(r.get('CL30')).toBe(250);
    expect(repartoPorClase(500, 'CL20', []).get('CL20')).toBe(500);
  });
  it('costo por kg', () => {
    expect(costoPorKg(12.5, 3.2)).toBe(40);
  });
});
