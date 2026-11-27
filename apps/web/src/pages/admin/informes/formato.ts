import {
  etiquetaDeFamilia,
  formatearCantidad,
  redondear,
  type FamiliaMaterial,
} from '@catmetal/shared';
import { useOutletContext } from 'react-router';
import type { PeriodoInforme } from '../../../features/informes/api';

export interface ContextoInformes {
  periodo: PeriodoInforme;
  enLinea: boolean;
}

export function useContextoInformes(): ContextoInformes {
  return useOutletContext<ContextoInformes>();
}

/** Kilogramos con coma decimal y miles; `—` si no hay valor. */
export const kg = (valor: number | null) =>
  valor === null ? '—' : `${formatearCantidad(redondear(valor, 1))} kg`;
/** Toneladas (kg ÷ 1000) con dos decimales. */
export const toneladas = (valor: number) => `${formatearCantidad(redondear(valor / 1000, 2))} t`;
/** Porcentaje con una decimal; `—` si no hay datos ("sin datos", no 0 %). */
export const pct = (valor: number | null) =>
  valor === null ? '—' : `${formatearCantidad(redondear(valor, 1))} %`;
export const familia = (valor: FamiliaMaterial | null) => etiquetaDeFamilia(valor);
export const cliente = (valor: string | null) => valor ?? 'Sin cliente';
