// Etiquetas y ayudas puras de las pantallas del coordinador (v2): rutas, estados de novedad y
// resumen de saldos por etapa.

import {
  etapasProductivasDeRuta,
  ETIQUETAS_FAMILIA,
  FAMILIAS_MATERIAL,
  RUTAS_BASE,
  type EstadoNovedadEtapa,
  type FamiliaMaterial,
  type Ruta,
  type RutaBase,
  type SaldoEtapaApi,
} from '@catmetal/shared';
import { NOMBRE_ETAPA } from '../produccion/etiquetas';

/** `fundicion,mecanizado` → "Fundición → Mecanizado" (la recepción es siempre el último paso). */
export function etiquetaRuta(ruta: Ruta): string {
  return etapasProductivasDeRuta(ruta)
    .map((etapa) => NOMBRE_ETAPA[etapa])
    .join(' → ');
}

/**
 * Las 7 rutas base como opciones de un select (v2.2): la etapa de Ingeniería es opcional y se elige
 * aparte en cada orden (ADR 0048), así que no se duplican las opciones.
 */
export const OPCIONES_RUTA: readonly { valor: RutaBase; etiqueta: string }[] = RUTAS_BASE.map(
  (ruta) => ({
    valor: ruta,
    etiqueta: etiquetaRuta(ruta),
  }),
);

/** Las 6 familias de material (ADR 0046) como opciones de un select. */
export const OPCIONES_FAMILIA: readonly { valor: FamiliaMaterial; etiqueta: string }[] =
  FAMILIAS_MATERIAL.map((familia) => ({ valor: familia, etiqueta: ETIQUETAS_FAMILIA[familia] }));

export const NOMBRE_ESTADO_NOVEDAD: Readonly<Record<EstadoNovedadEtapa, string>> = {
  pendiente: 'Pendiente',
  aprobada: 'Aprobada',
  rechazada: 'Rechazada',
  corregida: 'Corregida',
};

/** "40 en proceso", "5 detenidas", "Terminada" o "Pendiente": lo esencial de una etapa. */
export function resumenSaldo(
  saldo: Pick<SaldoEtapaApi, 'estado' | 'en_proceso' | 'detenidas'>,
): string {
  if (saldo.estado === 'pendiente') {
    return 'Pendiente';
  }
  if (saldo.estado === 'terminada') {
    return saldo.detenidas > 0 ? `Terminada · ${saldo.detenidas} detenidas` : 'Terminada';
  }
  return saldo.detenidas > 0
    ? `${saldo.en_proceso} en proceso · ${saldo.detenidas} detenidas`
    : `${saldo.en_proceso} en proceso`;
}

/** Los últimos 6 caracteres del id: el contrato de la orden solo trae el id de quien reportó. */
export function usuarioCorto(id: string): string {
  return `Usuario …${id.slice(-6)}`;
}

/** "3 piezas detenidas"; con 0, la novedad es solo informativa. */
export function textoPiezasDetenidas(cantidad: number): string {
  if (cantidad === 0) {
    return 'Informativa (sin piezas detenidas)';
  }
  return `${cantidad} ${cantidad === 1 ? 'pieza detenida' : 'piezas detenidas'}`;
}
