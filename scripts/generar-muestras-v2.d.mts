// Tipos de generar-muestras-v2.mjs, para que la prueba del Worker (TypeScript) lo importe.

export interface ProductoMuestra {
  codigo: string;
  cliente: string;
  descripcion: string;
  material: string;
  peso: number | null;
  ruta_habitual: string | null;
}

export const DIR_MUESTRAS: string;
export const PRODUCTOS_MUESTRA: ProductoMuestra[];
export const ORDEN_COMPRA_MUESTRA: {
  numero: string;
  cliente: string;
  fecha: string;
  fecha_envio: string;
  linea: { descripcion: string; cantidad: number; unidad: string; precio: number };
};
export function generarCsv(): Uint8Array;
export function generarXlsx(): Uint8Array;
export function generarPdf(): Uint8Array;
export function escribirMuestras(dir?: string): string[];
