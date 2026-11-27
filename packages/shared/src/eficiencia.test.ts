import { describe, expect, it } from 'vitest';
import {
  acumuladoVacio,
  calcularColada,
  eficienciaDe,
  pesoBruto,
  porcentaje,
  redondear,
  sumarAcumulado,
} from './eficiencia';

describe('peso bruto y eficiencia de una colada (ADR 0045)', () => {
  it('el ejemplo del cliente: 200 + 50 + 5 = 255 kg', () => {
    expect(pesoBruto(200, 50, 5)).toBe(255);
  });

  it('neto = piezas × peso; eficiencia = neto ÷ bruto; diferencia = bruto − neto', () => {
    const c = calcularColada(200, 50, 5, [
      { order_id: 'a', piezas: 40, peso_kg: 3 },
      { order_id: 'b', piezas: 20, peso_kg: 3 },
    ]);
    expect(c.bruto_kg).toBe(255);
    expect(c.neto_kg).toBe(180);
    expect(redondear(c.eficiencia_pct ?? 0, 2)).toBe(70.59);
    expect(c.diferencia_kg).toBe(75);
    expect(c.excede).toBe(false);
    expect(c.fuera_de_rango).toBe(false);
  });

  it('reparte el bruto entre las órdenes en proporción a su neto (suma = bruto)', () => {
    const c = calcularColada(100, 0, 0, [
      { order_id: 'a', piezas: 10, peso_kg: 2 },
      { order_id: 'b', piezas: 10, peso_kg: 6 },
    ]);
    expect(c.filas[0]?.neto_kg).toBe(20);
    expect(c.filas[1]?.neto_kg).toBe(60);
    expect(c.filas[0]?.bruto_asignado_kg).toBeCloseTo(25, 10);
    expect(c.filas[1]?.bruto_asignado_kg).toBeCloseTo(75, 10);
    const suma = c.filas.reduce((s, f) => s + f.bruto_asignado_kg, 0);
    expect(suma).toBeCloseTo(c.bruto_kg, 10);
    // Todas las órdenes de una colada comparten su eficiencia (neto ÷ bruto repartido).
    expect(c.filas[0]!.neto_kg / c.filas[0]!.bruto_asignado_kg).toBeCloseTo(0.8, 10);
    expect(c.filas[1]!.neto_kg / c.filas[1]!.bruto_asignado_kg).toBeCloseTo(0.8, 10);
  });

  it('detecta un neto mayor que el bruto con tolerancia de 1 g', () => {
    expect(calcularColada(10, 0, 0, [{ order_id: 'a', piezas: 5, peso_kg: 2.0001 }]).excede).toBe(
      false,
    );
    expect(calcularColada(10, 0, 0, [{ order_id: 'a', piezas: 6, peso_kg: 2 }]).excede).toBe(true);
  });

  it('avisa fuera del rango plausible (30 % a 95 %), sin bloquear', () => {
    const baja = calcularColada(100, 0, 0, [{ order_id: 'a', piezas: 1, peso_kg: 20 }]);
    expect(baja.fuera_de_rango).toBe(true);
    const alta = calcularColada(100, 0, 0, [{ order_id: 'a', piezas: 1, peso_kg: 96 }]);
    expect(alta.fuera_de_rango).toBe(true);
    const normal = calcularColada(100, 0, 0, [{ order_id: 'a', piezas: 1, peso_kg: 60 }]);
    expect(normal.fuera_de_rango).toBe(false);
    // Sin órdenes no hay eficiencia que juzgar.
    expect(calcularColada(100, 0, 0, []).fuera_de_rango).toBe(false);
  });

  it('un bruto no positivo no tiene eficiencia', () => {
    const c = calcularColada(0, 0, 0, [{ order_id: 'a', piezas: 1, peso_kg: 1 }]);
    expect(c.eficiencia_pct).toBeNull();
    expect(c.filas[0]?.bruto_asignado_kg).toBe(0 * 1);
  });
});

describe('acumulados: se suma el numerador y el denominador, no los porcentajes', () => {
  it('dos coladas de una misma orden', () => {
    const a = calcularColada(100, 0, 0, [{ order_id: 'o', piezas: 10, peso_kg: 8 }]); // 80 %
    const b = calcularColada(1000, 0, 0, [{ order_id: 'o', piezas: 10, peso_kg: 40 }]); // 40 %
    const acumulado = acumuladoVacio();
    for (const f of [...a.filas, ...b.filas]) sumarAcumulado(acumulado, f);
    expect(acumulado.piezas).toBe(20);
    expect(acumulado.neto_kg).toBe(480);
    expect(acumulado.bruto_kg).toBeCloseTo(1100, 9);
    // 480 ÷ 1100 = 43,64 % (el promedio de 80 % y 40 % daría 60 %: incorrecto).
    expect(redondear(eficienciaDe(acumulado) ?? 0, 2)).toBe(43.64);
  });

  it('sin bruto no hay eficiencia', () => {
    expect(eficienciaDe(acumuladoVacio())).toBeNull();
    expect(porcentaje(5, 0)).toBeNull();
    expect(porcentaje(5, -1)).toBeNull();
  });
});

describe('redondear', () => {
  it('redondea half-up a los decimales pedidos', () => {
    expect(redondear(1.005, 2)).toBe(1.01);
    expect(redondear(2.5, 0)).toBe(3);
    expect(redondear(-0.4, 0)).toBe(-0);
    expect(redondear(12.3456, 3)).toBe(12.346);
  });
});
