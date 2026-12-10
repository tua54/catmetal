// v3.4 · G3 (H5-bis): qué productos ofrece «Qué se produjo» en una colada.
import type { FilaConsolidado } from '../v3/api';

export type PiezasPorProducto = Record<string, { buenas: string; malas: string }>;

/** Productos que se ofrecen: los de la clase elegida y, aparte, los de otras clases de la familia. */
export function productosDeLaColada(
  pendientes: readonly FilaConsolidado[],
  familia: string,
  clase: string,
): { deLaClase: FilaConsolidado[]; otras: FilaConsolidado[] } {
  return {
    deLaClase: pendientes.filter((p) => p.clase === clase),
    otras: pendientes.filter((p) => p.clase !== clase && p.familia === familia),
  };
}
