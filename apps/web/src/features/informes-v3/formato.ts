// Formato de las cifras del informe: miles con punto y decimales con coma; kg o t según la
// magnitud; porcentajes con un decimal (D4).
import {
  formatearCantidad,
  formatearCOP,
  formatearMasa,
  formatearPorcentaje,
} from '@catmetal/shared';

export type Formato = 'texto' | 'entero' | 'kg' | 'pct' | 'cop' | 'si_no';

export function formatear(valor: unknown, formato: Formato): string {
  if (valor === null || valor === undefined || valor === '') {
    return '—';
  }
  switch (formato) {
    case 'entero':
      return formatearCantidad(Number(valor));
    case 'kg':
      return formatearMasa(Number(valor));
    case 'pct':
      return formatearPorcentaje(Number(valor));
    case 'cop':
      return formatearCOP(Number(valor));
    case 'si_no':
      return valor === true ? 'Sí' : 'No';
    default:
      return typeof valor === 'string' || typeof valor === 'number' ? String(valor) : '—';
  }
}
