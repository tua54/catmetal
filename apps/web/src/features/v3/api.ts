// Llamadas REST de la v3 (la colada como centro). Contrato: apps/worker/src/rutas/{pours,v3}.ts.
import { clienteApi, type ClienteApi } from '../../auth';

export interface ItemCatalogo {
  id: string;
  tipo: string;
  clave: string;
  nombre: string;
  familia: string | null;
  unidad: string | null;
  activo: number;
}
export interface FilaConsolidado {
  product_id: string;
  codigo: string;
  descripcion: string;
  familia: string | null;
  clase: string | null;
  peso_kg: number | null;
  pendientes: number;
  pendientes_devolucion: number;
  kg_pendientes: number;
  por_aprobar: number;
  fecha_mas_cercana: string;
  semaforo: 'verde' | 'amarillo' | 'rojo';
  lineas?: { codigo: string; cliente: string; pendientes: number; fecha_entrega: string }[];
}
export interface LineaReq {
  id: string;
  codigo: string;
  interno?: string | null;
  producto_descripcion?: string;
  familia?: string | null;
  clase?: string | null;
  peso_kg?: number | null;
  peso_total_kg?: number;
  pendientes?: number;
  observacion?: string | null;
  prioridad: number;
  cliente: string;
  producto_codigo: string;
  unidades: number;
  cumplidas: number;
  fecha_entrega: string;
  estado: string;
  tipo: string;
  semaforo?: string;
}
export interface FilaVistaPrevia {
  numero_fila: number;
  estado: 'nueva' | 'duplicada' | 'error';
  errores: string[];
  codigo_producto: string | null;
  cliente: string | null;
  unidades: number | null;
  fecha_entrega: string | null;
}
export interface ResultadoImportacion {
  filas: FilaVistaPrevia[];
  resumen: { nuevas: number; duplicadas: number; errores: number };
  confirmada: boolean;
  creadas: number;
}
export interface RenglonPour {
  id: string;
  product_id: string;
  producto_codigo?: string;
  buenas: number;
  malas: number;
  pendientes?: number;
}
export interface PourDetalle {
  id: string;
  fecha: string;
  numero: number;
  cuba: string;
  familia: string;
  clase: string;
  estado: string;
  aprobacion: string;
  renglones: RenglonPour[];
}
export type TipoDecision = 'aprobar' | 'reproceso' | 'rechazo';

export function crearApiV3(api: ClienteApi = clienteApi) {
  const get = <T>(ruta: string) => api.peticion<T>(ruta);
  const enviar = <T>(ruta: string, cuerpo: unknown, metodo: 'POST' | 'PUT' | 'PATCH' = 'POST') =>
    api.peticion<T>(ruta, { metodo, cuerpo });
  return {
    productosSinClase: () =>
      get<{ id: string; codigo: string; descripcion: string }[]>('/product-classes/missing'),
    clasificar: (id: string, familia: string, clase: string) =>
      enviar(`/product-classes/${id}`, { familia, clase }, 'PUT'),
    catalogos: () => get<ItemCatalogo[]>('/catalogs'),
    consolidado: () => get<FilaConsolidado[]>('/consolidated'),
    lineas: () => get<LineaReq[]>('/req-lines'),
    crearLinea: (cuerpo: unknown) => enviar('/req-lines', cuerpo),
    importarRequerimiento: (filas: unknown[], confirmar: boolean) =>
      enviar<ResultadoImportacion>('/req-lines/import', { filas, confirmar }),
    consolidadoDiario: (fecha: string) =>
      get<import('../requerimiento/exportar').FilaDiaria[]>(`/daily-consolidated?fecha=${fecha}`),
    imprimir: (ids: string[]) => enviar('/req-lines/print', { ids }),
    pours: (aprobacion: string) => get<PourDetalle[]>(`/pours?aprobacion=${aprobacion}`),
    decidir: (id: string, decisiones: unknown[]) =>
      enviar(`/pours/${id}/decisions`, { decisiones }),
    devolver: (id: string, motivo: string) => enviar(`/pours/${id}/return`, { motivo }),
    interruptores: () => get<{ etapa: string; activa: number }[]>('/stage-switches'),
    fijarInterruptor: (etapa: string, activa: boolean) =>
      enviar(`/stage-switches/${etapa}`, { activa }, 'PUT'),
    informe: (desde: string, hasta: string) =>
      get<Record<string, unknown>>(`/reports/v3?desde=${desde}&hasta=${hasta}`),
    indicadorDia: () => get<Record<string, unknown>>('/day-indicator'),
  };
}
export const apiV3 = crearApiV3();
