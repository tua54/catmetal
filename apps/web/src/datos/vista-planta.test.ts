// F3.2: vista sin conexión del tablero. `aplicarPendientes` es pura: suma las mutaciones pendientes
// del outbox sobre la última foto del servidor, solo para mostrar.

import { uuidv7, type Mutacion } from '@catmetal/shared';
import { describe, expect, it } from 'vitest';
import { novedadEtapaServidor, ordenTablero, tableroServidor } from './pruebas/fabricas';
import { aplicarPendientes } from './vista-planta';

const AHORA = '2026-11-20T15:30:00.000Z';
const TIPO = uuidv7();

function reporte(
  orderId: string,
  etapa: 'fundicion' | 'mecanizado' | 'alistamiento',
  parcial: Record<string, unknown>,
): Mutacion {
  return {
    mutation_id: uuidv7(),
    tipo: 'etapa.reportar',
    client_created_at: AHORA,
    payload: {
      id: uuidv7(),
      order_id: orderId,
      etapa,
      tipo: 'avance',
      buenas: 0,
      fin: false,
      client_created_at: AHORA,
      ...parcial,
    },
  };
}

function saldo(vista: ReturnType<typeof aplicarPendientes>, orderId: string, etapa: string) {
  const orden = vista.ordenes.find((o) => o.id === orderId);
  const s = orden?.saldos.find((x) => x.etapa === etapa);
  if (s === undefined) {
    throw new Error('saldo no encontrado');
  }
  return s;
}

describe('aplicarPendientes', () => {
  it('sin pendientes devuelve el mismo contenido y no modifica lo guardado', () => {
    const orden = ordenTablero({ cantidad: 100 });
    const tablero = tableroServidor({ ordenes: [orden] });
    const copia = structuredClone(tablero);
    const vista = aplicarPendientes(tablero, []);
    expect(vista.ordenes).toEqual(tablero.ordenes);
    expect(vista.novedades_pendientes).toEqual([]);
    expect(tablero).toEqual(copia);
  });

  it('un inicio marca la etapa en proceso sin tocar las cantidades', () => {
    const orden = ordenTablero({ cantidad: 100 });
    const vista = aplicarPendientes(tableroServidor({ ordenes: [orden] }), [
      reporte(orden.id, 'fundicion', { tipo: 'inicio' }),
    ]);
    expect(saldo(vista, orden.id, 'fundicion')).toMatchObject({
      estado: 'en_proceso',
      entradas: 100,
      buenas: 0,
      en_proceso: 100,
    });
    expect(saldo(vista, orden.id, 'mecanizado').estado).toBe('pendiente');
  });

  it('un avance parcial suma buenas, resta en proceso y entrega a la etapa siguiente', () => {
    const orden = ordenTablero({ cantidad: 100 });
    const vista = aplicarPendientes(tableroServidor({ ordenes: [orden] }), [
      reporte(orden.id, 'fundicion', { tipo: 'inicio' }),
      reporte(orden.id, 'fundicion', { buenas: 40 }),
    ]);
    expect(saldo(vista, orden.id, 'fundicion')).toMatchObject({
      buenas: 40,
      en_proceso: 60,
      estado: 'en_proceso',
    });
    expect(saldo(vista, orden.id, 'mecanizado')).toMatchObject({
      entradas: 40,
      en_proceso: 40,
      estado: 'pendiente',
    });
  });

  it('un avance con fin que deja la etapa en cero la marca terminada', () => {
    const orden = ordenTablero({ cantidad: 10, ruta: 'fundicion,mecanizado' });
    const vista = aplicarPendientes(tableroServidor({ ordenes: [orden] }), [
      reporte(orden.id, 'fundicion', { tipo: 'inicio' }),
      reporte(orden.id, 'fundicion', { buenas: 10, fin: true }),
    ]);
    expect(saldo(vista, orden.id, 'fundicion')).toMatchObject({
      estado: 'terminada',
      en_proceso: 0,
    });
    // La última etapa productiva entrega a la recepción.
    const orden2 = ordenTablero({ cantidad: 10, ruta: 'fundicion' });
    const vista2 = aplicarPendientes(tableroServidor({ ordenes: [orden2] }), [
      reporte(orden2.id, 'fundicion', { tipo: 'inicio' }),
      reporte(orden2.id, 'fundicion', { buenas: 7 }),
    ]);
    expect(saldo(vista2, orden2.id, 'recepcion')).toMatchObject({ entradas: 7, en_proceso: 7 });
  });

  it('un fin con piezas pendientes sigue en proceso', () => {
    const orden = ordenTablero({ cantidad: 10, ruta: 'fundicion' });
    const vista = aplicarPendientes(tableroServidor({ ordenes: [orden] }), [
      reporte(orden.id, 'fundicion', { tipo: 'inicio' }),
      reporte(orden.id, 'fundicion', { buenas: 4, fin: true }),
    ]);
    expect(saldo(vista, orden.id, 'fundicion')).toMatchObject({
      estado: 'en_proceso',
      en_proceso: 6,
    });
  });

  it('la novedad de un avance resta de en proceso, suma detenidas y aparece como pendiente', () => {
    const orden = ordenTablero({ cantidad: 100 });
    const novedadId = uuidv7();
    const vista = aplicarPendientes(tableroServidor({ ordenes: [orden] }), [
      reporte(orden.id, 'fundicion', { tipo: 'inicio' }),
      reporte(orden.id, 'fundicion', {
        buenas: 40,
        novedad: { id: novedadId, tipo_id: TIPO, cantidad: 5, descripcion: 'Poros', fotos: [] },
      }),
    ]);
    expect(saldo(vista, orden.id, 'fundicion')).toMatchObject({
      buenas: 40,
      detenidas: 5,
      en_proceso: 55,
    });
    expect(vista.novedades_pendientes).toEqual([
      expect.objectContaining({
        id: novedadId,
        order_id: orden.id,
        etapa: 'fundicion',
        cantidad: 5,
        estado: 'pendiente_sync',
      }),
    ]);
  });

  it('una novedad suelta informativa (cantidad 0) no mueve piezas pero se lista', () => {
    const orden = ordenTablero({ cantidad: 100 });
    const vista = aplicarPendientes(tableroServidor({ ordenes: [orden] }), [
      {
        mutation_id: uuidv7(),
        tipo: 'novedad_etapa.crear',
        client_created_at: AHORA,
        payload: {
          id: uuidv7(),
          order_id: orden.id,
          etapa: 'fundicion',
          tipo_id: TIPO,
          cantidad: 0,
          descripcion: 'Ruido',
          fotos: [],
          client_created_at: AHORA,
        },
      },
    ]);
    expect(saldo(vista, orden.id, 'fundicion').en_proceso).toBe(100);
    expect(vista.novedades_pendientes).toHaveLength(1);
  });

  it('corregir una novedad rechazada la saca de por corregir y ajusta lo detenido', () => {
    const orden = ordenTablero(
      { cantidad: 100 },
      [{ etapa: 'fundicion', tipo: 'inicio', buenas: 0, fin: false }],
      [{ id: 'n1', etapa: 'fundicion', cantidad: 4, estado: 'rechazada', corrige_a: null }],
    );
    const original = novedadEtapaServidor({ id: 'n1', order_id: orden.id, cantidad: 4 });
    const tablero = tableroServidor({ ordenes: [orden], novedades_por_corregir: [original] });
    expect(saldo(aplicarPendientes(tablero, []), orden.id, 'fundicion').detenidas).toBe(4);
    const nuevaId = uuidv7();
    const vista = aplicarPendientes(tablero, [
      {
        mutation_id: uuidv7(),
        tipo: 'novedad_etapa.corregir',
        client_created_at: AHORA,
        payload: {
          id: nuevaId,
          corrige_a: 'n1',
          tipo_id: TIPO,
          cantidad: 6,
          descripcion: 'Corregida',
          fotos: [],
          client_created_at: AHORA,
        },
      },
    ]);
    expect(vista.novedades_por_corregir).toEqual([]);
    expect(saldo(vista, orden.id, 'fundicion')).toMatchObject({ detenidas: 6, en_proceso: 94 });
    expect(vista.novedades_pendientes[0]).toMatchObject({ id: nuevaId, corrige_a: 'n1' });
  });

  it('ignora mutaciones de órdenes que no están en el tablero o etapas fuera de la ruta', () => {
    const orden = ordenTablero({ cantidad: 100, ruta: 'fundicion' });
    const tablero = tableroServidor({ ordenes: [orden] });
    const vista = aplicarPendientes(tablero, [
      reporte(uuidv7(), 'fundicion', { buenas: 5 }),
      reporte(orden.id, 'alistamiento', { buenas: 5 }),
    ]);
    expect(vista.ordenes).toEqual(tablero.ordenes);
  });

  it('cuenta los pendientes por orden y conserva truncado y generado_at', () => {
    const orden = ordenTablero({ cantidad: 100 });
    const vista = aplicarPendientes(
      tableroServidor({
        ordenes: [orden],
        truncado: true,
        generado_at: '2026-11-20T10:00:00.000Z',
      }),
      [
        reporte(orden.id, 'fundicion', { tipo: 'inicio' }),
        reporte(orden.id, 'fundicion', { buenas: 1 }),
      ],
    );
    expect(vista.pendientes_por_orden[orden.id]).toBe(2);
    expect(vista.truncado).toBe(true);
    expect(vista.generado_at).toBe('2026-11-20T10:00:00.000Z');
  });
});
