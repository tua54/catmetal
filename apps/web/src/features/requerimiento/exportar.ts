// Contenido de los Excel del requerimiento: lista de órdenes (con filtros y semáforo) y consolidado
// diario (mismo formato de la planilla + código de orden + lo producido ese día).

import { etiqueta } from '../../lib/etiquetas';
import type { HojaXlsx } from './xlsx-escribir';

/** H8: convierte claves internas (familia, clase, estado) en nombres; sin catálogo, las humaniza. */
export type Nombrar = (clave: string | null | undefined) => string;
const nulo = (et: Nombrar, v: string | null | undefined) =>
  v === null || v === undefined ? null : et(v);

export interface LineaExportable {
  codigo: string;
  /** v3.5 (I1): orden de producción (OP-0012) a la que pertenece la línea (OP-0012-1). */
  orden_codigo?: string;
  /** Etapas del producto, separadas por coma. */
  ruta?: string | null;
  interno?: string | null;
  prioridad: number;
  cliente: string;
  producto_codigo: string;
  producto_descripcion?: string;
  familia?: string | null;
  clase?: string | null;
  peso_kg?: number | null;
  unidades: number;
  peso_total_kg?: number;
  cumplidas: number;
  pendientes?: number;
  malas?: number;
  por_aprobar?: number;
  fecha_entrega: string;
  observacion?: string | null;
  estado: string;
  tipo?: string;
  semaforo?: string;
}

/** Producido bueno (aprobado) sobre lo solicitado, en %, sin pasar de 100. */
export function porcentajeCumplido(l: {
  unidades: number;
  cumplidas: number;
  por_aprobar?: number;
}): number {
  if (l.unidades <= 0) {
    return 0;
  }
  const buenas = l.cumplidas - (l.por_aprobar ?? 0);
  return Math.min(100, Math.round((buenas / l.unidades) * 1000) / 10);
}

export const SEMAFORO_TEXTO: Readonly<Record<string, string>> = {
  rojo: 'Rojo (vencida o ≤ 5 días)',
  amarillo: 'Amarillo',
  verde: 'Verde (a tiempo)',
};

export function hojaOrdenes(
  lineas: readonly LineaExportable[],
  marca?: string,
  et: Nombrar = etiqueta,
): HojaXlsx {
  return {
    nombre: 'Órdenes de producción',
    filas: [
      ...(marca === undefined ? [] : [[marca]]),
      [
        'Orden',
        'Código OP',
        'Etapas',
        'N° interno',
        'Prioridad',
        'Cliente',
        'Código',
        'Descripción',
        'Familia',
        'Clase',
        'Peso unitario (kg)',
        'Unidades',
        'Peso total (kg)',
        'Producido bueno',
        'Malas',
        'Por aprobar',
        'Pendientes',
        '% cumplido',
        'Fecha máxima de entrega',
        'Semáforo',
        'Estado',
        'Observación',
      ],
      ...lineas.map((l) => [
        l.orden_codigo ?? l.codigo,
        l.codigo,
        l.ruta === undefined || l.ruta === null
          ? null
          : l.ruta
              .split(',')
              .map((e) => et(e))
              .join(' → '),
        l.interno ?? null,
        l.prioridad,
        l.cliente,
        l.producto_codigo,
        l.producto_descripcion ?? null,
        nulo(et, l.familia),
        nulo(et, l.clase),
        l.peso_kg ?? null,
        l.unidades,
        l.peso_total_kg ?? null,
        l.cumplidas - (l.por_aprobar ?? 0),
        l.malas ?? 0,
        l.por_aprobar ?? 0,
        l.pendientes ?? Math.max(0, l.unidades - l.cumplidas),
        porcentajeCumplido(l),
        l.fecha_entrega,
        l.semaforo === undefined ? null : (SEMAFORO_TEXTO[l.semaforo] ?? l.semaforo),
        et(l.estado),
        l.observacion ?? null,
      ]),
    ],
  };
}

export interface FilaDiaria {
  codigo: string;
  interno: string | null;
  prioridad: number;
  cliente: string;
  codigo_producto: string;
  descripcion: string;
  material: string | null;
  familia: string | null;
  clase: string | null;
  peso_kg: number | null;
  unidades: number;
  peso_total_kg: number;
  fecha_entrega: string;
  observacion: string | null;
  buenas_dia: number;
  kg_dia: number;
  malas_dia: number;
  coladas_dia: number;
}

export function hojaConsolidadoDiario(
  filas: readonly FilaDiaria[],
  fecha: string,
  et: Nombrar = etiqueta,
): HojaXlsx {
  return {
    nombre: `Consolidado ${fecha}`,
    filas: [
      [
        'N° interno',
        'Prioridad',
        'Cliente',
        'Código',
        'Descripción',
        'Material',
        'Familia',
        'Clase',
        'Peso unitario (kg)',
        'Unidades',
        'Peso total (kg)',
        'Fecha máxima de entrega',
        'Observación',
        'Código OP',
        'Buenas del día',
        'Malas del día (producto)',
        'Kg buenos del día',
        'Coladas del día (producto)',
      ],
      ...filas.map((f) => [
        f.interno,
        f.prioridad,
        f.cliente,
        f.codigo_producto,
        f.descripcion,
        f.material,
        nulo(et, f.familia),
        nulo(et, f.clase),
        f.peso_kg,
        f.unidades,
        f.peso_total_kg,
        f.fecha_entrega,
        f.observacion,
        f.codigo,
        f.buenas_dia,
        f.malas_dia,
        f.kg_dia,
        f.coladas_dia,
      ]),
    ],
  };
}
