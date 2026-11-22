// Llamadas REST de la importación de productos (v2, F5.1; ADR 0035). Solo en línea. El servidor
// vuelve a validar todo lo que envía el cliente. Contrato: apps/worker/src/rutas/
// importacion-productos.ts y los esquemas de @catmetal/shared.

import type { CrearImportacion, DetalleImportacion } from '@catmetal/shared';
import { clienteApi, type ClienteApi } from '../../auth';

export function crearApiImportacion(api: ClienteApi = clienteApi) {
  return {
    /** Crea la vista previa (201) o devuelve la del mismo archivo ya enviado (200). */
    crear(datos: CrearImportacion): Promise<DetalleImportacion> {
      return api.peticion<DetalleImportacion>('/product-imports', {
        metodo: 'POST',
        cuerpo: datos,
      });
    },

    detalle(id: string): Promise<DetalleImportacion> {
      return api.peticion<DetalleImportacion>(`/product-imports/${encodeURIComponent(id)}`);
    },

    /** Aplica el lote. Idempotente: repetirla devuelve el lote ya aplicado. */
    aplicar(id: string): Promise<DetalleImportacion> {
      return api.peticion<DetalleImportacion>(
        `/product-imports/${encodeURIComponent(id)}/aplicar`,
        {
          metodo: 'POST',
        },
      );
    },
  };
}

export type ApiImportacion = ReturnType<typeof crearApiImportacion>;

export const apiImportacion: ApiImportacion = crearApiImportacion();
