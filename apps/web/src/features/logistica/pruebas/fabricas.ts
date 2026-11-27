// Datos de ejemplo del contrato de producción para las pruebas de las pantallas del coordinador
// (v2, F4.2). Solo se usan en pruebas.

import {
  pasosDeRuta,
  uuidv7,
  type DetalleOrdenProduccion,
  type NovedadEtapa,
  type OrdenProduccion,
  type Producto,
  type ReporteEtapa,
  type Ruta,
  type SaldoEtapaApi,
  type TipoNovedadEtapa,
} from '@catmetal/shared';

export const AHORA = '2026-11-10T15:00:00.000Z';

export function producto(base: Partial<Producto> = {}): Producto {
  return {
    id: uuidv7(),
    codigo: 'PR-100',
    cliente: 'Acerías del Norte',
    descripcion: 'Brida de acero 4 pulgadas',
    material: 'Acero 1045',
    peso_kg: 2.5,
    ruta_habitual: 'fundicion,mecanizado,alistamiento',
    familia: 'acero',
    activo: true,
    version: 1,
    creado_por: uuidv7(),
    created_at: AHORA,
    updated_at: AHORA,
    ...base,
  };
}

export function saldosDe(
  ruta: Ruta,
  valores: Partial<Record<string, Partial<SaldoEtapaApi>>> = {},
): SaldoEtapaApi[] {
  return pasosDeRuta(ruta).map((etapa, i) => ({
    etapa,
    posicion: i + 1,
    entradas: 0,
    buenas: 0,
    detenidas: 0,
    en_suborden: 0,
    en_proceso: 0,
    estado: 'pendiente' as const,
    ...valores[etapa],
  }));
}

export function ordenProduccion(base: Partial<OrdenProduccion> = {}): OrdenProduccion {
  const id = base.id ?? uuidv7();
  return {
    id,
    codigo: 'LOTE-001',
    product_id: uuidv7(),
    producto_codigo: 'PR-100',
    producto_cliente: 'Acerías del Norte',
    producto_descripcion: 'Brida de acero 4 pulgadas',
    producto_material: 'Acero 1045',
    producto_peso_kg: 2.5,
    cantidad: 100,
    fecha_entrega: '2099-12-31',
    ruta: 'fundicion,mecanizado,alistamiento',
    parent_id: null,
    raiz_id: id,
    origen_novedad_id: null,
    estado: 'abierta',
    cerrada_at: null,
    creada_por: uuidv7(),
    responsable_id: null,
    purchase_order_id: null,
    orden_compra_numero: null,
    cliente: null,
    producto_familia: 'acero',
    version: 1,
    created_at: AHORA,
    updated_at: AHORA,
    ...base,
  };
}

export function novedad(base: Partial<NovedadEtapa> = {}): NovedadEtapa {
  return {
    id: uuidv7(),
    order_id: uuidv7(),
    etapa: 'fundicion',
    tipo_id: uuidv7(),
    cantidad: 3,
    descripcion: 'Poros en la pieza',
    estado: 'pendiente',
    corrige_a: null,
    reponer_desde_inicio: false,
    decidida_por: null,
    decidida_at: null,
    motivo_decision: null,
    reportado_por: uuidv7(),
    client_created_at: AHORA,
    server_received_at: AHORA,
    version: 1,
    created_at: AHORA,
    updated_at: AHORA,
    fotos: [],
    falta_foto: false,
    ...base,
  };
}

export function reporte(base: Partial<ReporteEtapa> = {}): ReporteEtapa {
  return {
    id: uuidv7(),
    order_id: uuidv7(),
    etapa: 'fundicion',
    tipo: 'avance',
    buenas: 20,
    fin: false,
    plano: null,
    modelo: null,
    molde: null,
    reportado_por: uuidv7(),
    client_created_at: AHORA,
    server_received_at: AHORA,
    created_at: AHORA,
    updated_at: AHORA,
    ...base,
  };
}

export function detalleDe(
  orden: OrdenProduccion,
  extra: Partial<Omit<DetalleOrdenProduccion, 'orden'>> = {},
): DetalleOrdenProduccion {
  return {
    orden,
    saldos: saldosDe(orden.ruta),
    reportes: [],
    novedades: [],
    subordenes: [],
    correcciones: [],
    ...extra,
  };
}

export function tipoNovedad(
  nombre: string,
  base: Partial<TipoNovedadEtapa> = {},
): TipoNovedadEtapa {
  return {
    id: uuidv7(),
    nombre,
    exige_foto: false,
    activo: true,
    sistema: false,
    version: 1,
    creado_por: null,
    created_at: AHORA,
    updated_at: AHORA,
    ...base,
  };
}
