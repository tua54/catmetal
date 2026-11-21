// Ayudas de los formularios de planta: lectura de piezas enteras, valores de la novedad y errores
// por campo a partir de los esquemas de @catmetal/shared (la validación real es la de shared).

import type { TipoNovedadEtapa } from '@catmetal/shared';

export const MENSAJE_PIEZAS_ENTERAS = 'Escriba un número entero de piezas.';

export type LecturaPiezas = { ok: true; valor: number } | { ok: false; mensaje: string };

/** Piezas enteras escritas en un campo de texto. Vacío = 0 (el esquema decide si basta). */
export function leerPiezas(texto: string): LecturaPiezas {
  const limpio = texto.trim();
  if (limpio === '') {
    return { ok: true, valor: 0 };
  }
  // Solo dígitos: "2,5", "2.5", "-3" o "1e3" no son piezas enteras.
  if (!/^\d{1,10}$/.test(limpio)) {
    return { ok: false, mensaje: MENSAJE_PIEZAS_ENTERAS };
  }
  return { ok: true, valor: Number(limpio) };
}

/** Lo que el supervisor escribe de una novedad (texto tal cual, sin interpretar). */
export interface ValoresNovedad {
  tipo_id: string;
  cantidad: string;
  descripcion: string;
}

export const NOVEDAD_VACIA: ValoresNovedad = { tipo_id: '', cantidad: '', descripcion: '' };

export type ErroresNovedad = Partial<Record<keyof ValoresNovedad, string>>;

interface ProblemaZod {
  path: readonly PropertyKey[];
  message: string;
}

/** Primer mensaje por campo (la ruta del problema sin el prefijo de la novedad, si lo hay). */
export function erroresPorCampo(
  problemas: readonly ProblemaZod[],
  prefijo: readonly string[] = [],
): Record<string, string> {
  const errores: Record<string, string> = {};
  for (const problema of problemas) {
    const ruta = problema.path.map(String);
    if (prefijo.some((parte, i) => ruta[i] !== parte)) {
      continue;
    }
    const campo = ruta.slice(prefijo.length).join('.');
    if (errores[campo] === undefined) {
      errores[campo] = problema.message;
    }
  }
  return errores;
}

/** Tipos que el supervisor puede elegir: activos y que no son de sistema (recepción). */
export function tiposElegibles(tipos: readonly TipoNovedadEtapa[]): TipoNovedadEtapa[] {
  return tipos.filter((t) => t.activo && !t.sistema);
}
