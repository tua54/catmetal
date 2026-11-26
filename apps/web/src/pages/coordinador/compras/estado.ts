// Etiquetas del estado visible de una orden de compra (v2.1, A5). El significado nunca depende solo
// del color: cada estado lleva su texto.

import type { EstadoOrdenCompra } from '@catmetal/shared';

export const NOMBRE_ESTADO_ORDEN_COMPRA: Readonly<Record<EstadoOrdenCompra, string>> = {
  abierta: 'Abierta',
  parcial: 'Parcial',
  cerrada: 'Cerrada',
};

export const TONO_ESTADO_ORDEN_COMPRA: Readonly<
  Record<EstadoOrdenCompra, 'neutro' | 'marca' | 'exito'>
> = {
  abierta: 'neutro',
  parcial: 'marca',
  cerrada: 'exito',
};
