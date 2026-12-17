// Llamadas REST de la v3 (la colada como centro). Contrato: apps/worker/src/rutas/{pours,v3}.ts.
import { uuidv7 } from '@catmetal/shared';
import { clienteApi, type ClienteApi } from '../../auth';

export interface ItemCatalogo {
  id: string;
  tipo: string;
  clave: string;
  nombre: string;
  familia: string | null;
  unidad: string | null;
  /** Clase: eficiencia por defecto (%). */
  valor?: number | null;
  activo: number;
  orden?: number;
  /** v3.5 (I7): clases de la familia a las que aplica un material o consumible (null = todas). */
  clases?: string[] | null;
}
export interface CostoKg {
  id: string;
  familia: string;
  clase: string;
  costo_kg: number;
  vigente_desde: string;
}
export interface ProductoFamilia {
  product_id: string;
  codigo: string;
  descripcion: string;
  familia: string | null;
  clase: string | null;
  peso_kg: number;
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
  lineas?: {
    codigo: string;
    cliente: string;
    pendientes: number;
    fecha_entrega: string;
    tipo?: string;
  }[];
}
export interface LineaReq {
  id: string;
  codigo: string;
  /** v3.5 (I1): la orden (OP-0012) y el número de línea dentro de ella. */
  orden_codigo: string;
  linea: number;
  /** Etapas del producto (ruta habitual), separadas por coma. */
  ruta?: string | null;
  interno?: string | null;
  producto_descripcion?: string;
  familia?: string | null;
  clase?: string | null;
  peso_kg?: number | null;
  peso_total_kg?: number;
  pendientes?: number;
  /** v3.5 (I2): malas del producto repartidas entre sus líneas; lo aprobado aparte de lo por aprobar. */
  malas?: number;
  por_aprobar?: number;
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
export interface ResultadoImpresion {
  lote: { id: string; numero: number; formato: string } | null;
  copia: boolean;
  lineas: LineaReq[];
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
export interface Devolucion {
  id: string;
  purchase_order_id: string;
  numero_oc: string;
  cliente: string;
  product_id: string;
  codigo: string;
  cantidad: number;
  motivo: string;
  fecha: string;
  estado: string;
  anulada_motivo: string | null;
  req_line_id: string | null;
  req_codigo: string | null;
  repuestas: number;
  reposicion: 'pendiente' | 'parcial' | 'repuesta' | 'anulada';
  tiene_evidencia: number;
  /** v3.5 (I5): misma devolución con varios productos (null = una sola línea). */
  group_id?: string | null;
  observacion?: string | null;
}
export interface DisponibleDevolucion {
  purchase_order_id?: string;
  numero_oc?: string;
  product_id: string;
  codigo: string;
  descripcion: string;
  entregado: number;
  devuelto: number;
  disponible: number;
}
export interface InformeV3 {
  desde: string;
  hasta: string;
  por_mes: {
    mes: string;
    coladas: number;
    bruto_kg: number;
    neto_bueno_kg: number;
    eficiencia_buenas_pct: number | null;
  }[];
  por_colada: {
    id: string;
    fecha: string;
    numero: number;
    cuba: string;
    familia: string;
    clase: string;
    sinterizacion: boolean;
    campana: number;
    cambios_pendientes: boolean;
    bruto_kg: number;
    neto_bueno_kg: number;
    neto_malo_kg: number;
    eficiencia_buenas_pct: number | null;
    eficiencia_total_pct: number | null;
  }[];
  por_clase: {
    familia: string;
    clase: string;
    coladas: number;
    buenas: number;
    malas: number;
    rechazadas: number;
    kg_buenos: number;
    kg_malos: number;
    kg_bruto: number;
    eficiencia_buenas_pct: number | null;
  }[];
  total: {
    coladas: number;
    buenas: number;
    malas: number;
    rechazadas: number;
    kg_buenos: number;
    kg_malos: number;
    kg_bruto: number;
    eficiencia_buenas_pct: number | null;
  };
  consumo: {
    clave: string;
    nombre: string | null;
    unidad: string;
    cantidad: number;
    coladas: number;
    piezas: number;
    kg_netos: number;
  }[];
  por_cuba: { cuba: string; coladas: number; bruto_kg: number }[];
  por_producto: {
    codigo: string;
    buenas: number;
    malas: number;
    kg_buenos: number;
    kg_malos: number;
    pct_buenas: number | null;
    pct_malas: number | null;
  }[];
  coladas_de_sinterizacion: number;
  campanas: { cuba: string; campana: number; coladas: number }[];
  reproceso: {
    piezas_en_reproceso: number;
    kg_en_reproceso: number;
    piezas_recuperadas: number;
    kg_recuperados: number;
    piezas_a_rechazo: number;
    kg_a_rechazo: number;
    costo_total: number;
  };
  rechazos: { codigo: string; piezas: number; kg: number; pct_sobre_producido: number | null }[];
}
export interface IndicadorDevoluciones {
  por_cliente?: { clave: string; piezas: number; kg: number }[];
  por_motivo?: { clave: string; piezas: number; kg: number }[];
  piezas_devueltas: number;
  kg_devueltos: number;
  pct_sobre_entregado: number | null;
  reposiciones_pendientes: number;
  reposiciones_cumplidas: number;
  costo_reposicion_no_cobrable: number;
}
export interface RenglonCorreccion {
  id: string;
  product_id: string;
  buenas: number;
  malas: number;
}
/** Indicador del día (GET /day-indicator); v3.4 (H9): coladas sin piezas de días anteriores. */
export interface IndicadorDia {
  fecha: string;
  producido: {
    total: { coladas: number; buenas: number; malas: number; kg_buenos: number; kg_bruto: number };
    coladas_en_curso: number;
  };
  pendiente: {
    piezas: number;
    kg_netos: number;
    lineas_en_rojo: number;
    piezas_devolucion: number;
  };
  coladas_sin_piezas?: {
    id: string;
    fecha: string;
    numero: number;
    cuba: string;
    familia: string;
    clase: string;
  }[];
}
export interface CargaCorreccion {
  tipo: string;
  clave: string;
  nombre?: string | null;
  cantidad: number;
  unidad: string;
}
export interface CorreccionPour {
  id: string;
  pour_id: string;
  motivo: string;
  estado: string;
  solicitada_por: string;
  antes: RenglonCorreccion[];
  despues: RenglonCorreccion[];
  /** v3.4 (H7): carga y observación (null/undefined si la corrección no las cambia). */
  antes_cargas?: CargaCorreccion[] | null;
  despues_cargas?: CargaCorreccion[] | null;
  antes_observacion?: string | null;
  despues_observacion?: string | null;
  created_at: string;
}
export interface RenglonPour {
  id: string;
  product_id: string;
  codigo?: string;
  producto_codigo?: string;
  descripcion?: string;
  peso_kg?: number;
  buenas: number;
  malas: number;
  pendientes?: number;
  /** Decisiones del coordinador (I4): ya aprobadas, en reproceso y rechazadas. */
  aprobadas?: number;
  en_reproceso?: number;
  rechazadas?: number;
}
export interface RenglonColadaEdicion {
  id: string;
  product_id: string;
  buenas: number;
  malas: number;
}
export interface PourDetalle {
  id: string;
  identificador?: string;
  correccion_pendiente?: number;
  fecha: string;
  numero: number;
  cuba: string;
  familia: string;
  clase: string;
  estado: string;
  aprobacion: string;
  observacion?: string | null;
  reabierta_at?: string | null;
  cargas?: CargaCorreccion[];
  bruto_kg?: number;
  renglones: RenglonPour[];
}
export type TipoDecision =
  'aprobar' | 'reproceso' | 'rechazo' | 'recuperar' | 'reproceso_a_rechazo';

export function crearApiV3(api: ClienteApi = clienteApi) {
  const get = <T>(ruta: string) => api.peticion<T>(ruta);
  const enviar = <T>(ruta: string, cuerpo: unknown, metodo: 'POST' | 'PUT' | 'PATCH' = 'POST') =>
    api.peticion<T>(ruta, { metodo, cuerpo });
  return {
    productosSinClase: () =>
      get<{ id: string; codigo: string; descripcion: string }[]>('/product-classes/missing'),
    clasificar: (id: string, familia: string, clase: string) =>
      enviar(`/product-classes/${id}`, { familia, clase }, 'PUT'),
    /** v3.5 (J10, I9): Imprimir Pantalla, impresión o descarga (idempotente por id). */
    registrarUso: (evento: unknown) => enviar('/usage-events', evento),
    catalogos: () => get<ItemCatalogo[]>('/catalogs'),
    /** v3.4 (H6): Configuración del administrador. */
    guardarCatalogo: (item: {
      tipo: string;
      clave: string;
      nombre: string;
      familia?: string;
      unidad?: string;
      valor?: number;
      activo: boolean;
      clases?: string[] | null;
      orden?: number;
    }) => enviar<ItemCatalogo>('/catalogs', item),
    costos: () => get<CostoKg[]>('/costs'),
    crearCosto: (c: Omit<CostoKg, 'id'>) => enviar('/costs', { id: uuidv7(), ...c }),
    /** v3.4 (H6): consulta de coladas del administrador (las últimas 200, o las de un día). */
    poursTodas: (fecha?: string) =>
      get<PourDetalle[]>(fecha === undefined || fecha === '' ? '/pours' : `/pours?fecha=${fecha}`),
    consolidado: () => get<FilaConsolidado[]>('/consolidated'),
    /** v3.5 (I3): productos activos de la familia (cualquier clase) para «Agregar producto». */
    productosFamilia: (familia: string) =>
      get<ProductoFamilia[]>(`/pour-products?familia=${encodeURIComponent(familia)}`),
    lineas: () => get<LineaReq[]>('/req-lines'),
    crearLinea: (cuerpo: unknown) => enviar('/req-lines', cuerpo),
    importarRequerimiento: (filas: unknown[], confirmar: boolean) =>
      enviar<ResultadoImportacion>('/req-lines/import', { filas, confirmar }),
    consolidadoDiario: (fecha: string) =>
      get<import('../requerimiento/exportar').FilaDiaria[]>(`/daily-consolidated?fecha=${fecha}`),
    devoluciones: () => get<Devolucion[]>('/returns'),
    disponibles: (ordenCompraId: string) =>
      get<DisponibleDevolucion[]>(`/returns/available?purchase_order_id=${ordenCompraId}`),
    /** v3.5 (I5): clientes con órdenes de compra y lo entregado a uno de ellos. */
    clientesDevolucion: () => get<string[]>('/returns/customers'),
    disponiblesCliente: (cliente: string) =>
      get<DisponibleDevolucion[]>(`/returns/available?cliente=${encodeURIComponent(cliente)}`),
    crearDevolucionGrupo: (cuerpo: unknown) =>
      enviar<{ id: string; lineas: { id: string; req_line_id: string }[]; ya_registrada: boolean }>(
        '/returns/group',
        cuerpo,
      ),
    crearDevolucion: (cuerpo: unknown) =>
      enviar<{ id: string; req_line_id: string; ya_registrada: boolean }>('/returns', cuerpo),
    anularDevolucion: (id: string, motivo: string, completa = false) =>
      enviar(`/returns/${id}/cancel`, { motivo, ...(completa ? { completa: true } : {}) }),
    subirEvidencia: (id: string, datos: ArrayBuffer, tipo: string) =>
      api.peticion(`/returns/${id}/evidence`, { metodo: 'PUT', binario: { datos, tipo } }),
    indicadorDevoluciones: (desde: string, hasta: string, cliente = '') =>
      get<IndicadorDevoluciones>(
        `/reports/returns?${new URLSearchParams({ desde, hasta, ...(cliente === '' ? {} : { cliente }) }).toString()}`,
      ),
    poursCerradas: () => get<PourDetalle[]>('/pours?estado=cerrada'),
    /** Sin fecha: todas las abiertas (v3.4, H9: también las de días anteriores sin piezas). */
    poursAbiertas: (fecha?: string) =>
      get<PourDetalle[]>(
        fecha === undefined ? '/pours?estado=abierta' : `/pours?estado=abierta&fecha=${fecha}`,
      ),
    editarRenglones: (pourId: string, renglones: RenglonColadaEdicion[]) =>
      enviar<PourDetalle>(`/pours/${pourId}/items`, { renglones }, 'PUT'),
    correccionesPendientes: () => get<CorreccionPour[]>('/pours/corrections/list'),
    /** v3.4 (H7): toda la colada; `cargas` y `observacion` solo si cambian. */
    solicitarCorreccion: (
      pourId: string,
      motivo: string,
      renglones: RenglonCorreccion[],
      extra: { cargas?: CargaCorreccion[]; observacion?: string } = {},
    ) => enviar(`/pours/${pourId}/corrections`, { id: uuidv7(), motivo, renglones, ...extra }),
    /** v3.4 (H7): el administrador reabre una colada fuera del mes. */
    reabrir: (pourId: string) => enviar<PourDetalle>(`/pours/${pourId}/reopen`, {}),
    decidirCorreccion: (pourId: string, aprobar: boolean, motivo?: string) =>
      enviar(`/pours/${pourId}/corrections/decide`, {
        aprobar,
        ...(motivo ? { motivo } : {}),
      }),
    imprimir: (formato: 'pdf' | 'excel', copiaDeLote?: number) =>
      enviar<ResultadoImpresion>('/req-lines/print', {
        formato,
        ...(copiaDeLote === undefined ? {} : { copia_de_lote: copiaDeLote }),
      }),
    pours: (aprobacion: string) => get<PourDetalle[]>(`/pours?aprobacion=${aprobacion}`),
    decidir: (id: string, decisiones: unknown[]) =>
      enviar(`/pours/${id}/decisions`, { decisiones }),
    devolver: (id: string, motivo: string) => enviar(`/pours/${id}/return`, { motivo }),
    interruptores: () => get<{ etapa: string; activa: number }[]>('/stage-switches'),
    fijarInterruptor: (etapa: string, activa: boolean) =>
      enviar(`/stage-switches/${etapa}`, { activa }, 'PUT'),
    informe: (desde: string, hasta: string, filtros: Record<string, string> = {}) =>
      get<InformeV3>(
        `/reports/v3?${new URLSearchParams({ desde, hasta, ...Object.fromEntries(Object.entries(filtros).filter(([, v]) => v !== '')) }).toString()}`,
      ),
    indicadorDia: () => get<IndicadorDia>('/day-indicator'),
  };
}
export const apiV3 = crearApiV3();
