// Tablero de planta guardado en el dispositivo (v2; ADR 0034). Una fila por usuario con la última
// foto COMPLETA de `GET /api/v1/plant/board`: cada descarga la reemplaza entera (no hay fusión ni
// re-hidratación). La pantalla muestra esa foto con las mutaciones pendientes del outbox aplicadas
// encima (`aplicarPendientes`), solo para mostrar: lo guardado nunca se modifica.

import type { Mutacion, TableroPlanta } from '@catmetal/shared';
import { db, rangoDe } from './db';
import { mutacionesEnColaDeUsuario } from './derivar';
import { aMutacion } from './outbox';
import type { TableroLocal } from './tipos';
import { aplicarPendientes, type TableroVista } from './vista-planta';

/** A partir de esta edad la foto del tablero se avisa como vieja (10 minutos sin descargar). */
export const EDAD_TABLERO_VIEJO_MS = 10 * 60_000;

/** Reemplaza por completo la foto del tablero del usuario. */
export async function guardarTablero(
  userId: string,
  tablero: TableroPlanta,
  ahora: Date = new Date(),
): Promise<void> {
  await db.tablero_planta.put({
    user_id: userId,
    tablero,
    descargado_at: ahora.toISOString(),
  });
}

/** La foto guardada del usuario, o `undefined` si nunca se descargó. */
export function leerTablero(userId: string): Promise<TableroLocal | undefined> {
  return db.tablero_planta.get(userId);
}

const TIPOS_PLANTA: readonly Mutacion['tipo'][] = [
  'etapa.reportar',
  'novedad_etapa.crear',
  'novedad_etapa.corregir',
  'colada.registrar',
  'colada3.registrar',
  'colada3.cerrar',
  'colada3.piezas',
];

/**
 * Mutaciones de planta del usuario que la vista debe sumar a la foto, en orden de envío:
 * las que siguen en cola (`pendiente` o `enviando`) y las `aplicada` DESPUÉS de la descarga
 * (la foto aún no las incluye; la siguiente descarga ya sí y dejan de contarse).
 */
export async function mutacionesParaVista(
  userId: string,
  descargadoAt: string,
): Promise<Mutacion[]> {
  const enCola = await mutacionesEnColaDeUsuario(userId);
  const aplicadas = await db.outbox
    .where('[user_id+estado+seq_local]')
    .between(...rangoDe(userId, 'aplicada'))
    .filter((m) => m.aplicada_at !== null && m.aplicada_at > descargadoAt)
    .toArray();
  return [...enCola, ...aplicadas]
    .filter((m) => TIPOS_PLANTA.includes(m.tipo))
    .sort((a, b) => a.seq_local - b.seq_local)
    .map(aMutacion);
}

export interface VistaGuardada {
  tablero: TableroVista;
  descargado_at: string;
}

/** Foto del usuario con sus pendientes aplicados, o `null` si no hay foto. Apta para `liveQuery`. */
export async function leerVistaTablero(userId: string): Promise<VistaGuardada | null> {
  const fila = await leerTablero(userId);
  if (fila === undefined) {
    return null;
  }
  const pendientes = await mutacionesParaVista(userId, fila.descargado_at);
  return {
    tablero: aplicarPendientes(fila.tablero, pendientes),
    descargado_at: fila.descargado_at,
  };
}

/** `true` si la foto se descargó hace más de `umbralMs` (por defecto, `EDAD_TABLERO_VIEJO_MS`). */
export function tableroEsViejo(
  descargadoAt: string,
  ahoraMs: number = Date.now(),
  umbralMs: number = EDAD_TABLERO_VIEJO_MS,
): boolean {
  return ahoraMs - Date.parse(descargadoAt) > umbralMs;
}
