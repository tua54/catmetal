// F4.1: ayudas puras de las pantallas de planta del supervisor (etiquetas, vencimiento, filtros).

import { describe, expect, it } from 'vitest';
import { ordenTablero } from '../../datos/pruebas/fabricas';
import { diaBogota, estaVencida, esSuborden, NOMBRE_ETAPA, NOMBRE_ESTADO_ETAPA } from './etiquetas';
import { filtrarOrdenes } from './filtros';

describe('etiquetas de planta', () => {
  it('nombra las etapas y los estados en español', () => {
    expect(NOMBRE_ETAPA).toEqual({
      ingenieria: 'Ingeniería',
      fundicion: 'Fundición',
      mecanizado: 'Mecanizado',
      alistamiento: 'Alistamiento',
      recepcion: 'Recepción',
    });
    expect(NOMBRE_ESTADO_ETAPA.en_proceso).toBe('En proceso');
  });

  it('calcula el día de Bogotá, no el UTC', () => {
    // 2026-11-21T03:00Z son las 22:00 del 20 en Bogotá (UTC-5).
    expect(diaBogota(new Date('2026-11-21T03:00:00.000Z'))).toBe('2026-11-20');
  });

  it('una orden abierta está vencida solo si su entrega es anterior a hoy', () => {
    const orden = ordenTablero({ fecha_entrega: '2026-11-20' });
    expect(estaVencida(orden, '2026-11-21')).toBe(true);
    expect(estaVencida(orden, '2026-11-20')).toBe(false);
    expect(estaVencida({ ...orden, estado: 'cerrada' }, '2026-11-21')).toBe(false);
  });

  it('reconoce las subórdenes por su padre', () => {
    expect(esSuborden(ordenTablero())).toBe(false);
    expect(esSuborden(ordenTablero({ parent_id: 'x' }))).toBe(true);
  });
});

describe('filtrarOrdenes', () => {
  const a = ordenTablero({ codigo: 'OP-100', producto_descripcion: 'Buje de bronce' });
  const b = ordenTablero({
    codigo: 'OP-200',
    ruta: 'mecanizado,alistamiento',
    producto_cliente: 'Cementos Árgos',
  });
  const todas = [a, b];

  it('busca sin distinguir mayúsculas ni tildes en código, producto y cliente', () => {
    expect(filtrarOrdenes(todas, { texto: 'op-1', etapa: '' })).toEqual([a]);
    expect(filtrarOrdenes(todas, { texto: 'argos', etapa: '' })).toEqual([b]);
    expect(filtrarOrdenes(todas, { texto: 'BUJE', etapa: '' })).toEqual([a]);
    expect(filtrarOrdenes(todas, { texto: '   ', etapa: '' })).toEqual(todas);
  });

  it('filtra por etapa: solo órdenes cuya ruta la incluye y aún no la terminó', () => {
    expect(filtrarOrdenes(todas, { texto: '', etapa: 'fundicion' })).toEqual([a]);
    expect(filtrarOrdenes(todas, { texto: '', etapa: 'mecanizado' })).toHaveLength(2);
  });
});
