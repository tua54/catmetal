import { describe, expect, it } from 'vitest';
import { RUTAS } from './dominio';
import {
  codigoDeSuborden,
  conservaPiezas,
  esCodigoReservado,
  esEtapaProductiva,
  esRuta,
  estadoDeEtapa,
  etapaAnterior,
  etapaEnRuta,
  etapaSiguiente,
  etapasProductivasDeRuta,
  novedadDetienePiezas,
  pasosDeRuta,
  rutaDeSuborden,
  saldoDeEtapa,
  saldosDeOrden,
  sufijoDeRuta,
  type EventoNovedad,
  type EventoReporte,
} from './produccion';

const COMPLETA = 'fundicion,mecanizado,alistamiento' as const;

describe('rutas y etapas (ADR 0032)', () => {
  it('pasos de cada ruta con recepción al final, igual que route_steps', () => {
    expect(pasosDeRuta(COMPLETA)).toEqual(['fundicion', 'mecanizado', 'alistamiento', 'recepcion']);
    expect(pasosDeRuta('fundicion,alistamiento')).toEqual([
      'fundicion',
      'alistamiento',
      'recepcion',
    ]);
    expect(pasosDeRuta('mecanizado')).toEqual(['mecanizado', 'recepcion']);
    for (const ruta of RUTAS) {
      expect(pasosDeRuta(ruta).at(-1)).toBe('recepcion');
      expect(etapasProductivasDeRuta(ruta).join(',')).toBe(ruta);
    }
  });

  it('esRuta solo acepta las 7 rutas', () => {
    expect(esRuta('fundicion,mecanizado')).toBe(true);
    expect(esRuta('mecanizado,fundicion')).toBe(false);
    expect(esRuta('recepcion')).toBe(false);
    expect(esRuta(3)).toBe(false);
  });

  it('etapa anterior y siguiente de una ruta', () => {
    expect(etapaAnterior(COMPLETA, 'fundicion')).toBeNull();
    expect(etapaAnterior(COMPLETA, 'mecanizado')).toBe('fundicion');
    expect(etapaAnterior(COMPLETA, 'recepcion')).toBe('alistamiento');
    expect(etapaAnterior('fundicion,alistamiento', 'alistamiento')).toBe('fundicion');
    expect(etapaAnterior('fundicion,alistamiento', 'mecanizado')).toBeNull();
    expect(etapaSiguiente(COMPLETA, 'fundicion')).toBe('mecanizado');
    expect(etapaSiguiente('fundicion,alistamiento', 'fundicion')).toBe('alistamiento');
    expect(etapaSiguiente(COMPLETA, 'alistamiento')).toBe('recepcion');
    expect(etapaSiguiente(COMPLETA, 'recepcion')).toBeNull();
    expect(etapaSiguiente('alistamiento', 'mecanizado')).toBeNull();
    expect(etapaEnRuta('alistamiento', 'mecanizado')).toBe(false);
    expect(etapaEnRuta('alistamiento', 'recepcion')).toBe(true);
    expect(esEtapaProductiva('recepcion')).toBe(false);
    expect(esEtapaProductiva('mecanizado')).toBe(true);
  });

  it('sufijo de ruta desde una etapa productiva', () => {
    expect(sufijoDeRuta(COMPLETA, 'fundicion')).toBe(COMPLETA);
    expect(sufijoDeRuta(COMPLETA, 'mecanizado')).toBe('mecanizado,alistamiento');
    expect(sufijoDeRuta(COMPLETA, 'alistamiento')).toBe('alistamiento');
    expect(sufijoDeRuta('fundicion,alistamiento', 'alistamiento')).toBe('alistamiento');
    expect(() => sufijoDeRuta('fundicion', 'mecanizado')).toThrow(RangeError);
    // Todo sufijo es una de las 7 rutas válidas.
    for (const ruta of RUTAS) {
      for (const etapa of etapasProductivasDeRuta(ruta)) {
        expect(esRuta(sufijoDeRuta(ruta, etapa))).toBe(true);
      }
    }
  });

  it('ruta de la suborden: reproceso desde la etapa o reponer desde la ruta de la raíz (AR-08)', () => {
    const base = { rutaPadre: 'mecanizado,alistamiento', rutaRaiz: COMPLETA } as const;
    expect(rutaDeSuborden({ ...base, etapa: 'alistamiento', reponerDesdeInicio: false })).toBe(
      'alistamiento',
    );
    expect(rutaDeSuborden({ ...base, etapa: 'mecanizado', reponerDesdeInicio: false })).toBe(
      'mecanizado,alistamiento',
    );
    // Reponer en una suborden de suborden usa la ruta de la RAÍZ, no la del padre.
    expect(rutaDeSuborden({ ...base, etapa: 'alistamiento', reponerDesdeInicio: true })).toBe(
      COMPLETA,
    );
    // Una novedad de recepción siempre repone desde el inicio.
    expect(rutaDeSuborden({ ...base, etapa: 'recepcion', reponerDesdeInicio: false })).toBe(
      COMPLETA,
    );
  });

  it('código de suborden y patrón reservado (AR-08, mismo criterio que el CHECK)', () => {
    expect(codigoDeSuborden('OP-100', 1)).toBe('OP-100-S1');
    expect(codigoDeSuborden('OP-100-S1', 12)).toBe('OP-100-S1-S12');
    expect(esCodigoReservado('OP-100-S1')).toBe(true);
    expect(esCodigoReservado('OP-100-s23')).toBe(true);
    expect(esCodigoReservado('OP-100-S')).toBe(false);
    expect(esCodigoReservado('OP-100')).toBe(false);
    expect(esCodigoReservado('OP-S1A')).toBe(false);
    expect(esCodigoReservado('LOTE-SS1')).toBe(false);
  });
});

describe('saldos derivados (vista stage_balance)', () => {
  const reportes: EventoReporte[] = [
    { etapa: 'fundicion', tipo: 'inicio', buenas: 0, fin: false },
    { etapa: 'fundicion', tipo: 'avance', buenas: 600, fin: false },
    { etapa: 'fundicion', tipo: 'avance', buenas: 300, fin: true },
    { etapa: 'mecanizado', tipo: 'inicio', buenas: 0, fin: false },
    { etapa: 'mecanizado', tipo: 'avance', buenas: 700, fin: false },
  ];
  const novedades: EventoNovedad[] = [
    // Detienen: pendiente y aprobada.
    { id: 'n1', etapa: 'fundicion', cantidad: 60, estado: 'aprobada', corrige_a: null },
    { id: 'n2', etapa: 'fundicion', cantidad: 40, estado: 'pendiente', corrige_a: null },
    // Rechazada SIN corrección: sigue detenida.
    { id: 'n3', etapa: 'mecanizado', cantidad: 50, estado: 'rechazada', corrige_a: null },
    // Rechazada CON corrección pendiente (AR-02): no cuenta; cuenta su reemplazo (n5).
    { id: 'n4', etapa: 'mecanizado', cantidad: 30, estado: 'rechazada', corrige_a: null },
    { id: 'n5', etapa: 'mecanizado', cantidad: 20, estado: 'pendiente', corrige_a: 'n4' },
    // Corregida: no cuenta.
    { id: 'n6', etapa: 'mecanizado', cantidad: 99, estado: 'corregida', corrige_a: null },
  ];

  it('entradas, buenas, detenidas y en proceso de cada paso', () => {
    const saldos = saldosDeOrden(COMPLETA, 1000, reportes, novedades);
    expect(saldos).toEqual([
      {
        etapa: 'fundicion',
        posicion: 1,
        entradas: 1000,
        buenas: 900,
        detenidas: 100,
        en_proceso: 0,
      },
      {
        etapa: 'mecanizado',
        posicion: 2,
        entradas: 900,
        buenas: 700,
        detenidas: 70,
        en_proceso: 130,
      },
      {
        etapa: 'alistamiento',
        posicion: 3,
        entradas: 700,
        buenas: 0,
        detenidas: 0,
        en_proceso: 700,
      },
      { etapa: 'recepcion', posicion: 4, entradas: 0, buenas: 0, detenidas: 0, en_proceso: 0 },
    ]);
    expect(conservaPiezas(saldos)).toBe(true);
    expect(saldoDeEtapa(COMPLETA, 1000, 'mecanizado', reportes, novedades)?.en_proceso).toBe(130);
    expect(saldoDeEtapa('alistamiento', 1000, 'mecanizado', reportes, novedades)).toBeNull();
  });

  it('una ruta corta toma las entradas de la etapa anterior de SU ruta', () => {
    const saldos = saldosDeOrden(
      'fundicion,alistamiento',
      100,
      [
        { etapa: 'fundicion', tipo: 'avance', buenas: 80, fin: true },
        { etapa: 'alistamiento', tipo: 'avance', buenas: 50, fin: false },
        { etapa: 'recepcion', tipo: 'avance', buenas: 30, fin: false },
      ],
      [],
    );
    expect(saldos.map((s) => [s.etapa, s.entradas, s.en_proceso])).toEqual([
      ['fundicion', 100, 20],
      ['alistamiento', 80, 30],
      ['recepcion', 50, 20],
    ]);
  });

  it('detecta la conservación rota (en_proceso negativo)', () => {
    const saldos = saldosDeOrden(
      'mecanizado',
      10,
      [{ etapa: 'mecanizado', tipo: 'avance', buenas: 8, fin: false }],
      [{ id: 'x', etapa: 'mecanizado', cantidad: 3, estado: 'pendiente', corrige_a: null }],
    );
    expect(saldos[0]?.en_proceso).toBe(-1);
    expect(conservaPiezas(saldos)).toBe(false);
  });

  it('novedadDetienePiezas sigue la regla de la vista', () => {
    const n4 = novedades[3];
    const n3 = novedades[2];
    const n6 = novedades[5];
    expect(n4 && novedadDetienePiezas(n4, novedades)).toBe(false);
    expect(n3 && novedadDetienePiezas(n3, novedades)).toBe(true);
    expect(n6 && novedadDetienePiezas(n6, novedades)).toBe(false);
  });
});

describe('estado derivado de una etapa (ADR 0032, AR-03)', () => {
  it('pendiente sin inicio, en proceso y terminada con fin y nada en proceso', () => {
    expect(estadoDeEtapa('fundicion', [], 100)).toBe('pendiente');
    const iniciada: EventoReporte[] = [
      { etapa: 'fundicion', tipo: 'inicio', buenas: 0, fin: false },
    ];
    expect(estadoDeEtapa('fundicion', iniciada, 100)).toBe('en_proceso');
    const conFin: EventoReporte[] = [
      ...iniciada,
      { etapa: 'fundicion', tipo: 'avance', buenas: 100, fin: true },
    ];
    expect(estadoDeEtapa('fundicion', conFin, 0)).toBe('terminada');
    // Una corrección devolvió piezas: vuelve a en proceso aunque tenga fin (sin UNIQUE sobre fin).
    expect(estadoDeEtapa('fundicion', conFin, 5)).toBe('en_proceso');
    // Los reportes de otras etapas no cuentan.
    expect(estadoDeEtapa('mecanizado', conFin, 0)).toBe('pendiente');
  });

  it('la recepción (sin inicio) está pendiente hasta su primer reporte', () => {
    expect(estadoDeEtapa('recepcion', [], 0)).toBe('pendiente');
    const recibido: EventoReporte[] = [
      { etapa: 'recepcion', tipo: 'avance', buenas: 10, fin: false },
    ];
    expect(estadoDeEtapa('recepcion', recibido, 5)).toBe('en_proceso');
    expect(
      estadoDeEtapa(
        'recepcion',
        [{ etapa: 'recepcion', tipo: 'avance', buenas: 10, fin: true }],
        0,
      ),
    ).toBe('terminada');
  });
});
