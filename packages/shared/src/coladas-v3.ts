// Cálculos puros de la v3 (ADR 0051–0060): cascada de piezas a líneas del requerimiento, semáforo de
// entrega, eficiencias de la colada, reparto del bruto por clase y estimación del bruto. Sin E/S:
// los usa el Worker y la PWA con las mismas reglas.

import { redondear } from './eficiencia';

/** Umbral del semáforo (V1/V1b): rojo si la entrega está vencida o vence en 5 días o menos. */
export const UMBRAL_ROJO_DIAS = 5;
/** Eficiencia por defecto (%) cuando una clase no tiene historial ni valor configurado (V1). */
export const EFICIENCIA_DEFECTO_PCT = 75;

const MS_DIA = 86_400_000;
const DESFASE_BOGOTA_MS = 5 * 3_600_000; // UTC-5, sin horario de verano.

/** Día calendario (AAAA-MM-DD) en hora de Bogotá de un instante ISO en UTC. */
export function diaBogota(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) {
    throw new RangeError('instante inválido');
  }
  return new Date(t - DESFASE_BOGOTA_MS).toISOString().slice(0, 10);
}

/** Días enteros desde `desde` hasta `hasta` (AAAA-MM-DD). Negativo si `hasta` es anterior. */
export function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / MS_DIA);
}

export type Semaforo = 'rojo' | 'verde';

export function semaforoEntrega(fechaEntrega: string, hoy: string): Semaforo {
  return diasEntre(hoy, fechaEntrega) <= UMBRAL_ROJO_DIAS ? 'rojo' : 'verde';
}

export interface LineaParaCascada {
  id: string;
  prioridad: number;
  fecha_entrega: string;
  /** Orden de antigüedad: ISO de creación (menor = más antigua). */
  created_at: string;
  pedidas: number;
}

/** Orden de la cascada: prioridad, fecha de entrega, antigüedad (y el id como desempate estable). */
export function ordenCascada(a: LineaParaCascada, b: LineaParaCascada): number {
  return (
    a.prioridad - b.prioridad ||
    a.fecha_entrega.localeCompare(b.fecha_entrega) ||
    a.created_at.localeCompare(b.created_at) ||
    a.id.localeCompare(b.id)
  );
}

export interface ResultadoCascada {
  cumplidas: Map<string, number>;
  sobrante: number;
}

/**
 * Reparte `piezas` (contables del producto) sobre las líneas abiertas en el orden de la cascada
 * (ADR 0052). Pura y determinista: ninguna línea recibe más de lo pedido y la suma de lo cumplido
 * más el sobrante es igual a las piezas.
 */
export function cascada(lineas: readonly LineaParaCascada[], piezas: number): ResultadoCascada {
  let resto = Math.max(0, Math.trunc(piezas));
  const cumplidas = new Map<string, number>();
  for (const l of [...lineas].sort(ordenCascada)) {
    const toma = Math.min(resto, Math.max(0, l.pedidas));
    cumplidas.set(l.id, toma);
    resto -= toma;
  }
  return { cumplidas, sobrante: resto };
}

export interface EficienciasColada {
  bruto_kg: number;
  neto_bueno_kg: number;
  neto_malo_kg: number;
  /** neto bueno ÷ bruto (%), o null sin bruto. */
  eficiencia_buenas_pct: number | null;
  /** (neto bueno + neto malo) ÷ bruto (%), o null sin bruto. */
  eficiencia_total_pct: number | null;
}

export function eficienciasColada(
  brutoKg: number,
  netoBuenoKg: number,
  netoMaloKg: number,
): EficienciasColada {
  const pct = (n: number): number | null => (brutoKg > 0 ? redondear((n / brutoKg) * 100, 2) : null);
  return {
    bruto_kg: redondear(brutoKg, 3),
    neto_bueno_kg: redondear(netoBuenoKg, 3),
    neto_malo_kg: redondear(netoMaloKg, 3),
    eficiencia_buenas_pct: pct(netoBuenoKg),
    eficiencia_total_pct: pct(netoBuenoKg + netoMaloKg),
  };
}

/** Bruto estimado = neto ÷ eficiencia (V1). Sin eficiencia válida usa el 75 % por defecto. */
export function brutoEstimado(netoKg: number, eficienciaPct: number | null): number {
  const e = eficienciaPct !== null && eficienciaPct > 0 ? eficienciaPct : EFICIENCIA_DEFECTO_PCT;
  return redondear((netoKg * 100) / e, 3);
}

export interface PiezaDeColada {
  /** Clase de SU producto (de la base). */
  clase: string;
  neto_kg: number;
}

/**
 * Reparte el bruto (y el consumo de cada material) entre las clases de los productos en proporción
 * al neto (V5, ADR 0060). Si no hay neto, todo queda en la clase de la colada.
 */
export function repartoPorClase(
  brutoKg: number,
  claseColada: string,
  piezas: readonly PiezaDeColada[],
): Map<string, number> {
  const netoPorClase = new Map<string, number>();
  for (const p of piezas) {
    netoPorClase.set(p.clase, (netoPorClase.get(p.clase) ?? 0) + p.neto_kg);
  }
  const total = [...netoPorClase.values()].reduce((a, b) => a + b, 0);
  const reparto = new Map<string, number>();
  if (total <= 0) {
    reparto.set(claseColada, redondear(brutoKg, 3));
    return reparto;
  }
  for (const [clase, neto] of netoPorClase) {
    reparto.set(clase, redondear((brutoKg * neto) / total, 3));
  }
  return reparto;
}

/** Costo de reproceso o de reposición no cobrable = kg × costo vigente por kg. */
export function costoPorKg(kg: number, costoKg: number): number {
  return redondear(kg * costoKg, 2);
}

/** Peso neto de un renglón: piezas × peso unitario. */
export function netoKg(piezas: number, pesoKg: number): number {
  return redondear(piezas * pesoKg, 3);
}
