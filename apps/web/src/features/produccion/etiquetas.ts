// Etiquetas y ayudas puras de las pantallas de planta (v2): nombres en español de etapas y estados,
// día de calendario de Bogotá, vencimiento y reconocimiento de subórdenes.

import type { Etapa, EstadoEtapa, TableroPlanta } from '@catmetal/shared';

export type OrdenTablero = TableroPlanta['ordenes'][number];
export type SaldoTablero = OrdenTablero['saldos'][number];

export const NOMBRE_ETAPA: Readonly<Record<Etapa, string>> = {
  ingenieria: 'Ingeniería',
  fundicion: 'Fundición',
  mecanizado: 'Mecanizado',
  alistamiento: 'Alistamiento',
  recepcion: 'Recepción',
};

export const NOMBRE_ESTADO_ETAPA: Readonly<Record<EstadoEtapa, string>> = {
  pendiente: 'Pendiente',
  en_proceso: 'En proceso',
  terminada: 'Terminada',
};

const FORMATO_DIA_BOGOTA = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Bogota',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Día de calendario `AAAA-MM-DD` en Bogotá (la planta cuenta los días con esa zona horaria). */
export function diaBogota(fecha: Date = new Date()): string {
  return FORMATO_DIA_BOGOTA.format(fecha);
}

/** Una orden abierta está vencida si su fecha de entrega es anterior a hoy. */
export function estaVencida(
  orden: Pick<OrdenTablero, 'estado' | 'fecha_entrega'>,
  hoy: string = diaBogota(),
): boolean {
  return orden.estado === 'abierta' && orden.fecha_entrega < hoy;
}

/** Las subórdenes (rechazos aprobados) cuelgan de otra orden. */
export function esSuborden(orden: Pick<OrdenTablero, 'parent_id'>): boolean {
  return orden.parent_id !== null;
}

/** `AAAA-MM-DD` → `DD/MM/AAAA` (sin pasar por `Date`: evita corrimientos de zona horaria). */
export function formatearDia(dia: string): string {
  const [anio, mes, d] = dia.split('-');
  return anio && mes && d ? `${d}/${mes}/${anio}` : dia;
}
