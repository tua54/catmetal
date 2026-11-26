// Datos de ejemplo de los indicadores para las pruebas (v2, F6.1). Solo pruebas.

import type { Indicadores } from '../tipos';

export function indicadores(base: Partial<Indicadores> = {}): Indicadores {
  return {
    periodo: { desde: '2026-11-01', hasta: '2026-11-30' },
    generado_at: '2026-11-30T15:00:00.000Z',
    eficiencia: {
      por_etapa: [
        { clave: 'fundicion', nombre: 'fundicion', buenas: 95, rechazadas: 5, pct_buenas: 95 },
        { clave: 'mecanizado', nombre: 'mecanizado', buenas: 80, rechazadas: 0, pct_buenas: 100 },
        {
          clave: 'alistamiento',
          nombre: 'alistamiento',
          buenas: 0,
          rechazadas: 0,
          pct_buenas: null,
        },
      ],
      por_producto: [
        { clave: 'PR-100', nombre: 'PR-100', buenas: 90, rechazadas: 10, pct_buenas: 90 },
      ],
      por_supervisor: [
        { clave: 'u1', nombre: 'Ana Gómez', buenas: 170, rechazadas: 5, pct_buenas: 97.1 },
      ],
    },
    rechazos_por_tipo: [
      {
        tipo_id: 't1',
        tipo: 'Poro',
        novedades: 3,
        piezas_aprobadas: 4,
        piezas_pendientes: 1,
        rechazadas_por_admin: 2,
      },
    ],
    tiempos_por_etapa: [
      { etapa: 'fundicion', ordenes: 4, horas_promedio: 12.5, horas_minimo: 8, horas_maximo: 20 },
    ],
    cumplimiento: { cerradas: 10, a_tiempo: 7, tarde: 3, pct_a_tiempo: 70, abiertas_vencidas: 2 },
    avance_ordenes: [
      {
        orden_id: 'o1',
        codigo: 'LOTE-001',
        producto_codigo: 'PR-100',
        cliente: 'Acerías del Norte',
        cantidad: 100,
        recibidas: 60,
        pct_recibido: 60,
        fecha_entrega: '2026-11-20',
        vencida: true,
        responsable_id: null,
        responsable: null,
      },
    ],
    avance_ordenes_compra: [
      {
        orden_compra_id: 'c1',
        numero: 'OC-1001',
        cliente: 'Acerías del Norte',
        pedido: 200,
        asignado: 50,
        pct_asignado: 25,
        estado: 'parcial',
        falta_pdf: false,
      },
    ],
    ...base,
  };
}
