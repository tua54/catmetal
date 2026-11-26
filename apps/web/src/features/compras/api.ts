// Llamadas REST de órdenes de compra y asignaciones (v2, F5.2; ADR 0037). Solo en línea.
// Contrato: apps/worker/src/rutas/ordenes-compra.ts y los esquemas de @catmetal/shared.

import {
  LIMITE_PAGINA_MAXIMO,
  type AsignacionOrdenCompra,
  type CrearAsignacion,
  type CrearOrdenCompra,
  type DetalleOrdenCompra,
  type EstadoOrdenCompra,
  type ListaOrdenesCompra,
  type OrdenCompra,
} from '@catmetal/shared';
import { clienteApi, type ClienteApi } from '../../auth';
import { descargarAutenticado, type ArchivoDescargado } from '../validacion/descarga';

export function crearApiCompras(api: ClienteApi = clienteApi) {
  return {
    listar(
      q: string,
      cursor?: string | null,
      estado: EstadoOrdenCompra | '' = '',
    ): Promise<ListaOrdenesCompra> {
      const busqueda = new URLSearchParams({ limite: String(LIMITE_PAGINA_MAXIMO) });
      if (q.trim() !== '') {
        busqueda.set('q', q.trim());
      }
      if (estado !== '') {
        busqueda.set('estado', estado);
      }
      if (cursor) {
        busqueda.set('cursor', cursor);
      }
      return api.peticion<ListaOrdenesCompra>(`/purchase-orders?${busqueda.toString()}`);
    },

    detalle(id: string): Promise<DetalleOrdenCompra> {
      return api.peticion<DetalleOrdenCompra>(`/purchase-orders/${encodeURIComponent(id)}`);
    },

    async crear(datos: CrearOrdenCompra): Promise<OrdenCompra> {
      // El servidor responde `{ orden_compra }`: se desenvuelve aquí para que la UI reciba la orden.
      const respuesta = await api.peticion<{ orden_compra: OrdenCompra }>('/purchase-orders', {
        metodo: 'POST',
        cuerpo: datos,
      });
      return respuesta.orden_compra;
    },

    /** Declara el PDF de una orden de compra que no lo tiene (v2.1, A6); los bytes se suben después. */
    adjuntarPdf(id: string, pdf: { tamano_bytes: number; sha256: string }): Promise<OrdenCompra> {
      return api.peticion<OrdenCompra>(`/purchase-orders/${encodeURIComponent(id)}/pdf`, {
        metodo: 'POST',
        cuerpo: pdf,
      });
    },

    /** Sube los bytes del PDF declarado al crear la orden. */
    async subirPdf(id: string, datos: ArrayBuffer): Promise<void> {
      await api.peticion<unknown>(`/purchase-orders/${encodeURIComponent(id)}/pdf`, {
        metodo: 'PUT',
        binario: { datos, tipo: 'application/pdf' },
      });
    },

    descargarPdf(id: string): Promise<ArchivoDescargado> {
      return descargarAutenticado(`/purchase-orders/${encodeURIComponent(id)}/pdf`);
    },

    asignar(datos: CrearAsignacion): Promise<AsignacionOrdenCompra> {
      return api.peticion<AsignacionOrdenCompra>('/allocations', {
        metodo: 'POST',
        cuerpo: datos,
      });
    },
  };
}

export type ApiCompras = ReturnType<typeof crearApiCompras>;
export const apiCompras: ApiCompras = crearApiCompras();

export const CLAVES_COMPRAS = {
  todas: ['compras'] as const,
  lista: (q: string, estado = '') => ['compras', 'lista', q, estado] as const,
  detalle: (id: string) => ['compras', 'detalle', id] as const,
};
