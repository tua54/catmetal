// Fábricas de datos para las pruebas de la capa local (no se usan en producción).

import {
  estadoDeEtapa,
  saldosDeOrden,
  uuidv7,
  type Consumo,
  type Evidencia,
  type EventoNovedad,
  type EventoReporte,
  type Novedad,
  type NovedadEtapa,
  type OrdenProduccion,
  type ResultadoMutacion,
  type TableroPlanta,
  type Validacion,
} from '@catmetal/shared';
import { db } from '../db';
import type { MutacionOutbox } from '../tipos';

/** Vacía todas las tablas (más rápido y fiable que borrar y reabrir la base). */
export async function limpiarDb(): Promise<void> {
  await Promise.all(db.tables.map((tabla) => tabla.clear()));
}

export async function guardarPerfil(userId: string, nombre: string): Promise<void> {
  await db.perfiles.put({
    user_id: userId,
    perfil: {
      id: userId,
      nombre,
      email: `${userId}@catmetal.test`,
      rol: 'supervisor',
      permisos: [],
    },
    device_id: null,
    verificador: null,
    actualizado_at: '2026-10-29T15:00:00.000Z',
    ultimo_acceso_at: null,
    cierre_pendiente: false,
  });
}

export function consumoServidor(base: Partial<Consumo> = {}): Consumo {
  return {
    id: uuidv7(),
    order_id: uuidv7(),
    material_id: uuidv7(),
    cantidad: 10,
    unidad: 'kg',
    cantidad_en_unidad_plan: 10,
    lote: 'L-1',
    costo_unitario_cop_snapshot: 1000,
    registrado_por: uuidv7(),
    device_id: uuidv7(),
    client_created_at: '2026-10-29T15:00:00.000Z',
    server_received_at: '2026-10-29T15:00:01.000Z',
    estado: 'pendiente',
    corrige_a: null,
    registro_tardio: false,
    requiere_novedad: false,
    version: 1,
    created_at: '2026-10-29T15:00:01.000Z',
    updated_at: '2026-10-29T15:00:01.000Z',
    ...base,
  };
}

export function novedadServidor(base: Partial<Novedad> = {}): Novedad {
  return {
    id: uuidv7(),
    consumption_id: uuidv7(),
    tipo: 'merma',
    descripcion: 'Arena húmeda',
    registrado_por: uuidv7(),
    client_created_at: '2026-10-29T15:00:00.000Z',
    server_received_at: '2026-10-29T15:00:01.000Z',
    created_at: '2026-10-29T15:00:01.000Z',
    updated_at: '2026-10-29T15:00:01.000Z',
    ...base,
  };
}

export function evidenciaServidor(base: Partial<Evidencia> = {}): Evidencia {
  return {
    id: uuidv7(),
    incident_id: uuidv7(),
    mime: 'image/jpeg',
    tamano_bytes: 3,
    sha256: 'a'.repeat(64),
    subido: false,
    subido_at: null,
    created_at: '2026-10-29T15:00:01.000Z',
    updated_at: '2026-10-29T15:00:01.000Z',
    ...base,
  };
}

export function validacionServidor(base: Partial<Validacion> = {}): Validacion {
  return {
    id: uuidv7(),
    consumption_id: uuidv7(),
    decision: 'aprobado',
    motivo: null,
    validado_por: uuidv7(),
    client_created_at: '2026-10-29T16:00:00.000Z',
    server_received_at: '2026-10-29T16:00:01.000Z',
    created_at: '2026-10-29T16:00:01.000Z',
    updated_at: '2026-10-29T16:00:01.000Z',
    ...base,
  };
}

/** Resultado del servidor para la mutación `indice` del lote. */
export function resultado(
  lote: readonly MutacionOutbox[],
  indice: number,
  datos: Omit<ResultadoMutacion, 'indice' | 'mutation_id'>,
): ResultadoMutacion {
  const m = lote[indice];
  if (m === undefined) {
    throw new Error(`No hay mutación en el índice ${indice}`);
  }
  return { indice, mutation_id: m.mutation_id, ...datos };
}

export function fotoDe(contenido: string, mime = 'image/jpeg'): Blob {
  return new Blob([new TextEncoder().encode(contenido)], { type: mime });
}

// ---------------------------------------------------------------------------------------------
// Producción por etapas (v2)
// ---------------------------------------------------------------------------------------------

/** Orden de producción del tablero con sus saldos calculados con las reglas de `shared`. */
export function ordenTablero(
  base: Partial<OrdenProduccion> = {},
  reportes: readonly EventoReporte[] = [],
  novedades: readonly EventoNovedad[] = [],
): TableroPlanta['ordenes'][number] {
  const ruta = base.ruta ?? 'fundicion,mecanizado,alistamiento';
  const cantidad = base.cantidad ?? 100;
  const saldos = saldosDeOrden(ruta, cantidad, reportes, novedades).map((s) => ({
    ...s,
    estado: estadoDeEtapa(
      s.etapa,
      reportes.filter((r) => r.etapa === s.etapa),
      s.en_proceso,
    ),
  }));
  return {
    id: uuidv7(),
    codigo: 'OP-001',
    product_id: uuidv7(),
    producto_codigo: 'P-1',
    producto_cliente: 'Cliente',
    producto_descripcion: 'Pieza',
    producto_material: 'Bronce',
    producto_peso_kg: 1.5,
    cantidad,
    fecha_entrega: '2026-12-01',
    ruta,
    parent_id: null,
    raiz_id: base.id ?? uuidv7(),
    origen_novedad_id: null,
    estado: 'abierta',
    cerrada_at: null,
    creada_por: uuidv7(),
    version: 1,
    created_at: '2026-11-01T10:00:00.000Z',
    updated_at: '2026-11-01T10:00:00.000Z',
    ...base,
    saldos,
  };
}

export function tableroServidor(base: Partial<TableroPlanta> = {}): TableroPlanta {
  return {
    generado_at: '2026-11-20T15:00:00.000Z',
    truncado: false,
    ordenes: [],
    tipos_novedad: [],
    novedades_por_corregir: [],
    ...base,
  };
}

export function novedadEtapaServidor(base: Partial<NovedadEtapa> = {}): NovedadEtapa {
  return {
    id: uuidv7(),
    order_id: uuidv7(),
    etapa: 'fundicion',
    tipo_id: uuidv7(),
    cantidad: 2,
    descripcion: 'Poro',
    estado: 'rechazada',
    corrige_a: null,
    reponer_desde_inicio: false,
    decidida_por: uuidv7(),
    decidida_at: '2026-11-20T14:00:00.000Z',
    motivo_decision: 'Falta detalle',
    reportado_por: uuidv7(),
    client_created_at: '2026-11-20T13:00:00.000Z',
    server_received_at: '2026-11-20T13:00:01.000Z',
    version: 1,
    created_at: '2026-11-20T13:00:01.000Z',
    updated_at: '2026-11-20T14:00:00.000Z',
    fotos: [],
    falta_foto: false,
    ...base,
  };
}
