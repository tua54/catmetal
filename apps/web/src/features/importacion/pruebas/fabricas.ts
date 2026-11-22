// Datos de ejemplo del contrato de la importación de productos para las pruebas (v2, F5.1).

import {
  uuidv7,
  type DetalleImportacion,
  type FilaImportacion,
  type LoteImportacion,
} from '@catmetal/shared';

const AHORA = '2026-11-10T15:00:00.000Z';

export function fila(base: Partial<FilaImportacion> = {}): FilaImportacion {
  return {
    id: uuidv7(),
    batch_id: 'lote',
    numero_fila: 2,
    codigo: 'A-1',
    cliente: 'CLI1',
    descripcion: 'Buje',
    material: 'Hierro',
    peso_kg: 0.5,
    clase: 'nueva',
    product_id: null,
    version_vista: null,
    errores: null,
    cambios: null,
    ...base,
  };
}

/** Detalle cuyos contadores salen de las filas (como el servidor). */
export function detalle(
  filas: FilaImportacion[],
  lote: Partial<LoteImportacion> = {},
): DetalleImportacion {
  const cuenta = (clase: FilaImportacion['clase']) => filas.filter((f) => f.clase === clase).length;
  const id = lote.id ?? uuidv7();
  return {
    lote: {
      id,
      nombre_archivo: 'productos.csv',
      huella: 'h'.repeat(64),
      estado: 'validado',
      total_filas: filas.length,
      nuevas: cuenta('nueva'),
      cambian: cuenta('cambia'),
      sin_cambios: cuenta('sin_cambios'),
      errores: cuenta('error'),
      creado_por: uuidv7(),
      aplicado_por: null,
      aplicado_at: null,
      created_at: AHORA,
      updated_at: AHORA,
      ...lote,
    },
    filas: filas.map((f) => ({ ...f, batch_id: id })),
  };
}

export const CSV_VALIDO =
  'CODIGO;CLIENTE;DESCRIPCION;MATERIAL;PESO\nA-1;CLI1;Buje;Hierro;0,5\nA-2;CLI2;Tapa;NA;\n';
