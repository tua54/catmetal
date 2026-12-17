import { numeroDeTexto, validarNumero } from '../../lib/numero';
import type { ItemCatalogo } from '../v3/api';

/** Lo escrito en la carga: texto por clave de material o consumible, y el renglón adicional. */
export interface ValoresCarga {
  material: Record<string, string>;
  consumible: Record<string, string>;
  adicional: { nombre: string; cantidad: string; unidad: string } | null;
}

export const CARGA_VACIA: ValoresCarga = { material: {}, consumible: {}, adicional: null };

export interface CargaEnviada {
  tipo: 'material' | 'consumible' | 'adicional';
  clave: string;
  nombre?: string;
  cantidad: number;
  unidad: 'kg' | 'und' | 'g' | 'l' | 'ml' | 'm';
}

/**
 * Elementos activos del catálogo de una familia, en el orden del catálogo y sin claves repetidas.
 * v3.5 (I7): si se indica la clase, solo los que aplican a ella (`clases` nulo = todas las clases).
 */
export function materialesDeFamilia(
  catalogo: ItemCatalogo[],
  tipo: 'material' | 'consumible',
  familia: string,
  clase = '',
): ItemCatalogo[] {
  if (familia === '') return [];
  const vistos = new Set<string>();
  return catalogo
    .filter((i) => i.tipo === tipo && i.familia === familia && i.activo === 1)
    .filter((i) => clase === '' || i.clases == null || i.clases.includes(clase))
    .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0))
    .filter((i) => (vistos.has(i.clave) ? false : (vistos.add(i.clave), true)));
}

/** Peso bruto: suma de los kg de la carga (los consumibles y el adicional no suman). */
export function pesoBruto(v: ValoresCarga): number {
  return Object.values(v.material).reduce((a, t) => a + numeroDeTexto(t, 'kg'), 0);
}

/** Carga a enviar: vacío o 0 no se guarda. Solo de la familia elegida. */
export function cargasDeValores(
  v: ValoresCarga,
  catalogo: ItemCatalogo[],
  familia: string,
  clase = '',
): CargaEnviada[] {
  const salida: CargaEnviada[] = [];
  for (const m of materialesDeFamilia(catalogo, 'material', familia, clase)) {
    const n = numeroDeTexto(v.material[m.clave] ?? '', 'kg');
    if (n > 0) salida.push({ tipo: 'material', clave: m.clave, cantidad: n, unidad: 'kg' });
  }
  for (const c of materialesDeFamilia(catalogo, 'consumible', familia, clase)) {
    const n = numeroDeTexto(v.consumible[c.clave] ?? '', 'entero');
    if (n > 0) salida.push({ tipo: 'consumible', clave: c.clave, cantidad: n, unidad: 'und' });
  }
  const a = v.adicional;
  if (a !== null && a.nombre.trim() !== '') {
    const n = numeroDeTexto(a.cantidad, a.unidad === 'und' ? 'entero' : 'kg');
    if (n > 0) {
      salida.push({
        tipo: 'adicional',
        clave: 'adicional',
        nombre: a.nombre.trim(),
        cantidad: n,
        unidad: a.unidad as CargaEnviada['unidad'],
      });
    }
  }
  return salida;
}

/** v3.4 (H7): la carga guardada de una colada, en filas fijas, para corregirla. */
export function valoresDeCargas(
  cargas: readonly {
    tipo: string;
    clave: string;
    nombre?: string | null;
    cantidad: number;
    unidad: string;
  }[],
): ValoresCarga {
  const v: ValoresCarga = { material: {}, consumible: {}, adicional: null };
  for (const c of cargas) {
    if (c.tipo === 'material') v.material[c.clave] = String(c.cantidad);
    else if (c.tipo === 'consumible') v.consumible[c.clave] = String(c.cantidad);
    else v.adicional = { nombre: c.nombre ?? '', cantidad: String(c.cantidad), unidad: c.unidad };
  }
  return v;
}

/** Misma carga (sin importar el orden): para no enviar una corrección de carga que no cambia nada. */
export function mismaCarga(
  a: readonly { tipo: string; clave: string; cantidad: number }[],
  b: readonly { tipo: string; clave: string; cantidad: number }[],
): boolean {
  const k = (x: { tipo: string; clave: string; cantidad: number }) =>
    `${x.tipo}|${x.clave}|${String(x.cantidad)}`;
  const sa = a.map(k).sort();
  const sb = b.map(k).sort();
  return sa.length === sb.length && sa.every((x, i) => x === sb[i]);
}

/** Hay algo escrito (para pedir confirmación antes de limpiar al cambiar de familia). */
export function hayCarga(v: ValoresCarga): boolean {
  const lleno = (r: Record<string, string>) => Object.values(r).some((t) => t.trim() !== '');
  return (
    lleno(v.material) ||
    lleno(v.consumible) ||
    (v.adicional !== null &&
      (v.adicional.nombre.trim() !== '' || v.adicional.cantidad.trim() !== ''))
  );
}

/** Errores de los campos escritos (letras o formato inválido): impiden guardar. */
export function erroresDeCarga(v: ValoresCarga): string[] {
  const malos: string[] = [];
  for (const t of Object.values(v.material)) if (!validarNumero(t, 'kg').ok) malos.push(t);
  for (const t of Object.values(v.consumible)) if (!validarNumero(t, 'entero').ok) malos.push(t);
  if (v.adicional !== null && !validarNumero(v.adicional.cantidad, 'kg').ok)
    malos.push(v.adicional.cantidad);
  return malos.length > 0 ? ['Corrija los valores que no son números válidos en la carga.'] : [];
}
