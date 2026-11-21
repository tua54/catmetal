// Búsqueda y filtro por etapa del tablero de planta.

import type { Etapa } from '@catmetal/shared';
import { normalizarBusqueda as normalizar } from '../../components/ui/clases';
import type { OrdenTablero } from './etiquetas';

export interface FiltroTablero {
  texto: string;
  /** `''` = todas las etapas. */
  etapa: Etapa | '';
}

/**
 * Órdenes que coinciden con el texto (código, producto, descripción, material o cliente) y, si hay
 * etapa, cuya ruta la incluye y todavía no la terminó.
 */
export function filtrarOrdenes(
  ordenes: readonly OrdenTablero[],
  { texto, etapa }: FiltroTablero,
): OrdenTablero[] {
  const buscado = normalizar(texto);
  return ordenes.filter((orden) => {
    if (etapa !== '') {
      const saldo = orden.saldos.find((s) => s.etapa === etapa);
      if (saldo === undefined || saldo.estado === 'terminada') {
        return false;
      }
    }
    if (buscado === '') {
      return true;
    }
    return [
      orden.codigo,
      orden.producto_codigo,
      orden.producto_descripcion,
      orden.producto_material,
      orden.producto_cliente,
    ].some((campo) => normalizar(campo).includes(buscado));
  });
}
