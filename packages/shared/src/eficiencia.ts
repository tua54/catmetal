// Cálculos de eficiencia de material (v2.2, ADR 0045). Funciones puras compartidas por el Worker
// (informes y validación previa a los triggers) y la PWA (vista previa del formulario de la colada).
//
//   bruto = chatarra + retorno + aleaciones            (ejemplo: 200 + 50 + 5 = 255 kg)
//   neto de una orden en una colada = piezas × peso neto de la pieza
//   eficiencia = neto ÷ bruto; la diferencia es el retorno/alimentaciones
//   reparto: el bruto de cada colada se reparte entre sus órdenes en proporción a su neto
//
// Los acumulados por orden, producto, cliente o período se calculan sumando por separado el neto y el
// bruto repartido y dividiendo al final: nunca se promedian porcentajes.

import { EFICIENCIA_PLAUSIBLE_MAX_PCT, EFICIENCIA_PLAUSIBLE_MIN_PCT } from './dominio';

/** Redondea a `decimales` (solo para mostrar o exportar; los acumulados usan precisión completa). */
export function redondear(valor: number, decimales: number): number {
  const factor = 10 ** decimales;
  return (Math.sign(valor) * Math.round((Math.abs(valor) + Number.EPSILON) * factor)) / factor;
}

/** Tolerancia de redondeo del neto contra el bruto: 1 g (igual que los triggers). */
export const TOLERANCIA_NETO_KG = 0.001;

export function pesoBruto(chatarraKg: number, retornoKg: number, aleacionesKg: number): number {
  return chatarraKg + retornoKg + aleacionesKg;
}

/** Porcentaje `numerador ÷ denominador × 100`, o `null` si el denominador no es positivo. */
export function porcentaje(numerador: number, denominador: number): number | null {
  return denominador > 0 ? (numerador / denominador) * 100 : null;
}

export interface OrdenParaColada {
  order_id: string;
  piezas: number;
  /** Peso neto por pieza (copia del producto en la orden), en kg. */
  peso_kg: number;
}

export interface FilaColadaCalculada {
  order_id: string;
  piezas: number;
  neto_kg: number;
  /** Parte del bruto de la colada que le toca (proporcional al neto). */
  bruto_asignado_kg: number;
}

export interface ColadaCalculada {
  bruto_kg: number;
  neto_kg: number;
  /** `neto ÷ bruto × 100`; `null` si el bruto no es positivo. */
  eficiencia_pct: number | null;
  /** `bruto − neto` (retorno y alimentaciones que no se vuelven pieza). */
  diferencia_kg: number;
  /** El neto supera al bruto (error de pesaje): la API lo rechaza con `NETO_EXCEDE_BRUTO`. */
  excede: boolean;
  /** Aviso (no bloqueo): la eficiencia sale del rango plausible (30 %–95 %). */
  fuera_de_rango: boolean;
  filas: FilaColadaCalculada[];
}

export function calcularColada(
  chatarraKg: number,
  retornoKg: number,
  aleacionesKg: number,
  ordenes: readonly OrdenParaColada[],
): ColadaCalculada {
  const bruto = pesoBruto(chatarraKg, retornoKg, aleacionesKg);
  const netos = ordenes.map((o) => o.piezas * o.peso_kg);
  const neto = netos.reduce((suma, n) => suma + n, 0);
  const eficiencia = porcentaje(neto, bruto);
  return {
    bruto_kg: bruto,
    neto_kg: neto,
    eficiencia_pct: eficiencia,
    diferencia_kg: bruto - neto,
    excede: neto > bruto + TOLERANCIA_NETO_KG,
    fuera_de_rango:
      eficiencia !== null &&
      neto > 0 &&
      (eficiencia < EFICIENCIA_PLAUSIBLE_MIN_PCT || eficiencia > EFICIENCIA_PLAUSIBLE_MAX_PCT),
    filas: ordenes.map((o, i) => {
      const netoFila = netos[i] ?? 0;
      return {
        order_id: o.order_id,
        piezas: o.piezas,
        neto_kg: netoFila,
        bruto_asignado_kg: neto > 0 ? (bruto * netoFila) / neto : 0,
      };
    }),
  };
}

/** Acumulado de un grupo (orden, producto, cliente, familia o período). */
export interface AcumuladoEficiencia {
  piezas: number;
  neto_kg: number;
  bruto_kg: number;
}

export function acumuladoVacio(): AcumuladoEficiencia {
  return { piezas: 0, neto_kg: 0, bruto_kg: 0 };
}

export function sumarAcumulado(
  acumulado: AcumuladoEficiencia,
  fila: Pick<FilaColadaCalculada, 'piezas' | 'neto_kg' | 'bruto_asignado_kg'>,
): void {
  acumulado.piezas += fila.piezas;
  acumulado.neto_kg += fila.neto_kg;
  acumulado.bruto_kg += fila.bruto_asignado_kg;
}

/** Eficiencia de un acumulado (`null` sin bruto): suma de netos ÷ suma de brutos repartidos. */
export function eficienciaDe(acumulado: AcumuladoEficiencia): number | null {
  return porcentaje(acumulado.neto_kg, acumulado.bruto_kg);
}
