// Tipo de la respuesta de `GET /api/v1/indicators` (ADR 0039). Réplica de
// `apps/worker/src/dominio/indicadores.ts`: el cliente no importa del Worker. Si el contrato cambia
// allí, hay que actualizarlo aquí (el servidor es la fuente de verdad).

export interface Periodo {
  desde: string | null;
  hasta: string | null;
}

export interface FilaEficiencia {
  clave: string;
  nombre: string;
  buenas: number;
  rechazadas: number;
  /** `buenas ÷ (buenas + rechazadas)` × 100 con una decimal; `null` si no hay piezas. */
  pct_buenas: number | null;
}

export interface FilaRechazoPorTipo {
  tipo_id: string;
  tipo: string;
  novedades: number;
  piezas_aprobadas: number;
  piezas_pendientes: number;
  rechazadas_por_admin: number;
}

export interface FilaTiempoEtapa {
  etapa: string;
  ordenes: number;
  horas_promedio: number;
  horas_minimo: number;
  horas_maximo: number;
}

export interface Cumplimiento {
  cerradas: number;
  a_tiempo: number;
  tarde: number;
  pct_a_tiempo: number | null;
  abiertas_vencidas: number;
}

export interface FilaAvanceOrden {
  orden_id: string;
  codigo: string;
  producto_codigo: string;
  cliente: string;
  cantidad: number;
  recibidas: number;
  pct_recibido: number;
  fecha_entrega: string;
  vencida: boolean;
  /** v2.1 (A3): supervisor responsable (solo informativo). */
  responsable_id: string | null;
  responsable: string | null;
}

export interface FilaAvanceOrdenCompra {
  orden_compra_id: string;
  numero: string;
  cliente: string;
  pedido: number;
  asignado: number;
  pct_asignado: number;
  /** v2.1 (A5). */
  estado: 'abierta' | 'parcial' | 'cerrada';
  /** v2.1 (A6). */
  falta_pdf: boolean;
}

export interface Indicadores {
  periodo: Periodo;
  generado_at: string;
  eficiencia: {
    por_etapa: FilaEficiencia[];
    por_producto: FilaEficiencia[];
    por_supervisor: FilaEficiencia[];
  };
  rechazos_por_tipo: FilaRechazoPorTipo[];
  tiempos_por_etapa: FilaTiempoEtapa[];
  cumplimiento: Cumplimiento;
  avance_ordenes: FilaAvanceOrden[];
  avance_ordenes_compra: FilaAvanceOrdenCompra[];
}

/** Secciones exportables a CSV (`seccion` de `GET /indicators/export.csv`). */
export const SECCIONES_CSV = [
  'eficiencia_etapa',
  'eficiencia_producto',
  'eficiencia_supervisor',
  'rechazos_tipo',
  'tiempos_etapa',
  'avance_ordenes',
  'avance_ordenes_compra',
] as const;
export type SeccionCsv = (typeof SECCIONES_CSV)[number];
