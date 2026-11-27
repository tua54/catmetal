import { describe, expect, it } from 'vitest';
import { RUTAS, RUTAS_BASE } from './dominio';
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
  ingenieriaCompleta,
  novedadDetienePiezas,
  pasosDeRuta,
  rutaConIngenieria,
  rutaConIngenieriaOpcional,
  rutaDeSuborden,
  rutaSinIngenieria,
  saldoDeEtapa,
  saldosConEstado,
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
    // Todo sufijo desde una etapa de piezas es una de las 7 rutas base (nunca lleva Ingeniería).
    for (const ruta of RUTAS) {
      for (const etapa of etapasProductivasDeRuta(ruta)) {
        if (etapa === 'ingenieria') {
          expect(() => sufijoDeRuta(ruta, etapa)).toThrow(RangeError);
        } else {
          expect(RUTAS_BASE).toContain(sufijoDeRuta(ruta, etapa));
        }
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
        en_suborden: 60,
        en_proceso: 0,
      },
      {
        etapa: 'mecanizado',
        posicion: 2,
        entradas: 900,
        buenas: 700,
        detenidas: 70,
        en_suborden: 0,
        en_proceso: 130,
      },
      {
        etapa: 'alistamiento',
        posicion: 3,
        entradas: 700,
        buenas: 0,
        detenidas: 0,
        en_suborden: 0,
        en_proceso: 700,
      },
      {
        etapa: 'recepcion',
        posicion: 4,
        entradas: 0,
        buenas: 0,
        detenidas: 0,
        en_suborden: 0,
        en_proceso: 0,
      },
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

describe('v2.1 · A1: en_suborden y estado derivado (saldosConEstado)', () => {
  const ruta = 'fundicion,mecanizado,alistamiento' as const;
  const fin = (etapa: 'fundicion' | 'mecanizado'): EventoReporte[] => [
    { etapa, tipo: 'inicio', buenas: 0, fin: false },
    { etapa, tipo: 'avance', buenas: 1000, fin: true },
  ];
  const base: EventoReporte[] = [
    ...fin('fundicion'),
    ...fin('mecanizado'),
    { etapa: 'alistamiento', tipo: 'inicio', buenas: 0, fin: false },
    { etapa: 'alistamiento', tipo: 'avance', buenas: 900, fin: false },
  ];
  const aprobada = (estado: 'aprobada' | 'pendiente'): EventoNovedad[] => [
    { id: 'n1', etapa: 'alistamiento', cantidad: 100, estado, corrige_a: null },
  ];

  it('separa las detenidas aprobadas (en suborden) de las demás', () => {
    const [, , a] = saldosConEstado(ruta, 1000, base, aprobada('aprobada'));
    expect([a?.detenidas, a?.en_suborden, a?.en_proceso]).toEqual([100, 100, 0]);
    const [, , p] = saldosConEstado(ruta, 1000, base, aprobada('pendiente'));
    expect([p?.detenidas, p?.en_suborden]).toEqual([100, 0]);
  });

  it('sin fin, la etapa con en proceso 0 sigue en proceso; con fin queda terminada', () => {
    const [, , a] = saldosConEstado(ruta, 1000, base, aprobada('aprobada'));
    expect(a?.estado).toBe('en_proceso');
    const conFin = [
      ...base,
      { etapa: 'alistamiento', tipo: 'avance', buenas: 0, fin: true },
    ] as EventoReporte[];
    const [, , b] = saldosConEstado(ruta, 1000, conFin, aprobada('aprobada'));
    expect(b?.estado).toBe('terminada');
  });

  it('una etapa con en proceso 0 no queda "en proceso" detrás de una etapa siguiente terminada', () => {
    const conRecepcion = [
      ...base,
      { etapa: 'recepcion', tipo: 'avance', buenas: 900, fin: true },
    ] as EventoReporte[];
    const saldos = saldosConEstado(ruta, 1000, conRecepcion, aprobada('aprobada'));
    expect(saldos.map((s) => s.estado)).toEqual([
      'terminada',
      'terminada',
      'terminada',
      'terminada',
    ]);
  });

  it('no propaga si la etapa todavía tiene piezas en proceso', () => {
    const parcial: EventoReporte[] = [
      ...fin('fundicion'),
      { etapa: 'mecanizado', tipo: 'inicio', buenas: 0, fin: false },
      { etapa: 'mecanizado', tipo: 'avance', buenas: 500, fin: false },
      { etapa: 'alistamiento', tipo: 'inicio', buenas: 0, fin: false },
      { etapa: 'alistamiento', tipo: 'avance', buenas: 500, fin: true },
    ];
    const saldos = saldosConEstado(ruta, 1000, parcial, []);
    expect(saldos[1]?.estado).toBe('en_proceso');
  });
});

describe('etapa de Ingeniería (v2.2, ADR 0048)', () => {
  const CON_ING = 'ingenieria,fundicion,mecanizado' as const;
  const reporte = (
    etapa: EventoReporte['etapa'],
    tipo: EventoReporte['tipo'],
    buenas = 0,
    fin = false,
  ) => ({ etapa, tipo, buenas, fin }) satisfies EventoReporte;

  it('es la primera etapa de la ruta y la recepción sigue al final', () => {
    expect(pasosDeRuta(CON_ING)).toEqual(['ingenieria', 'fundicion', 'mecanizado', 'recepcion']);
    expect(etapaAnterior(CON_ING, 'ingenieria')).toBeNull();
    expect(etapaAnterior(CON_ING, 'fundicion')).toBe('ingenieria');
    expect(etapaSiguiente(CON_ING, 'ingenieria')).toBe('fundicion');
    expect(esEtapaProductiva('ingenieria')).toBe(true);
    for (const ruta of RUTAS) {
      expect(esRuta(ruta)).toBe(true);
      expect(rutaConIngenieria(ruta)).toBe(ruta.startsWith('ingenieria'));
    }
    expect(esRuta('ingenieria')).toBe(false);
  });

  it('rutaSinIngenieria y rutaConIngenieriaOpcional convierten entre las 7 rutas base y las 7 con Ingeniería', () => {
    for (const base of RUTAS_BASE) {
      expect(rutaSinIngenieria(base)).toBe(base);
      expect(rutaSinIngenieria(rutaConIngenieriaOpcional(base, true))).toBe(base);
      expect(rutaConIngenieriaOpcional(base, true)).toBe(`ingenieria,${base}`);
      expect(rutaConIngenieriaOpcional(rutaConIngenieriaOpcional(base, true), true)).toBe(
        `ingenieria,${base}`,
      );
      expect(rutaConIngenieriaOpcional(rutaConIngenieriaOpcional(base, true), false)).toBe(base);
    }
    // Una ruta que no existe no se normaliza en silencio.
    expect(() => rutaSinIngenieria('ingenieria' as never)).toThrow(RangeError);
  });

  it('no cuenta piezas: sin terminar entrega 0 y la siguiente etapa no tiene entradas', () => {
    const saldos = saldosDeOrden(CON_ING, 100, [reporte('ingenieria', 'inicio')], []);
    expect(saldos.map((s) => [s.etapa, s.entradas, s.buenas, s.en_proceso])).toEqual([
      ['ingenieria', 100, 0, 100],
      ['fundicion', 0, 0, 0],
      ['mecanizado', 0, 0, 0],
      ['recepcion', 0, 0, 0],
    ]);
  });

  it('al terminar pasa la cantidad completa de la orden a la siguiente etapa', () => {
    const reportes = [reporte('ingenieria', 'inicio'), reporte('ingenieria', 'avance', 0, true)];
    const saldos = saldosDeOrden(CON_ING, 100, reportes, []);
    expect(saldos.map((s) => [s.etapa, s.entradas, s.buenas, s.en_proceso])).toEqual([
      ['ingenieria', 100, 100, 0],
      ['fundicion', 100, 0, 100],
      ['mecanizado', 0, 0, 0],
      ['recepcion', 0, 0, 0],
    ]);
    expect(conservaPiezas(saldos)).toBe(true);
    // El estado derivado: Ingeniería terminada y la siguiente aún sin iniciar.
    const conEstado = saldosConEstado(CON_ING, 100, reportes, []);
    expect(conEstado.map((s) => s.estado)).toEqual([
      'terminada',
      'pendiente',
      'pendiente',
      'pendiente',
    ]);
  });

  it('un avance sin fin no entrega nada aunque marque elementos', () => {
    const reportes = [reporte('ingenieria', 'inicio'), reporte('ingenieria', 'avance', 0, false)];
    const saldos = saldosDeOrden(CON_ING, 100, reportes, []);
    expect(saldos[1]?.entradas).toBe(0);
    expect(saldosConEstado(CON_ING, 100, reportes, [])[0]?.estado).toBe('en_proceso');
  });

  it('una novedad informativa de Ingeniería no cambia el saldo', () => {
    const novedad: EventoNovedad = {
      id: 'n1',
      etapa: 'ingenieria',
      cantidad: 0,
      estado: 'pendiente',
      corrige_a: null,
    };
    const saldos = saldosDeOrden(CON_ING, 100, [reporte('ingenieria', 'inicio')], [novedad]);
    expect(saldos[0]).toMatchObject({ entradas: 100, buenas: 0, detenidas: 0, en_proceso: 100 });
  });

  it('las subórdenes nunca incluyen Ingeniería, ni al reponer desde el inicio ni desde la recepción', () => {
    const base = { rutaPadre: 'fundicion,mecanizado', rutaRaiz: CON_ING } as const;
    expect(rutaDeSuborden({ ...base, etapa: 'fundicion', reponerDesdeInicio: true })).toBe(
      'fundicion,mecanizado',
    );
    expect(rutaDeSuborden({ ...base, etapa: 'recepcion', reponerDesdeInicio: false })).toBe(
      'fundicion,mecanizado',
    );
    expect(rutaDeSuborden({ ...base, etapa: 'mecanizado', reponerDesdeInicio: false })).toBe(
      'mecanizado',
    );
    // Reproceso desde una etapa de una orden que sí tenía Ingeniería: el sufijo empieza en esa etapa.
    expect(
      rutaDeSuborden({
        rutaPadre: CON_ING,
        rutaRaiz: CON_ING,
        etapa: 'fundicion',
        reponerDesdeInicio: false,
      }),
    ).toBe('fundicion,mecanizado');
  });

  it('se termina solo con el plano, el modelo y el molde marcados', () => {
    expect(ingenieriaCompleta({ plano: true, modelo: true, molde: true })).toBe(true);
    expect(ingenieriaCompleta({ plano: true, modelo: true, molde: false })).toBe(false);
    expect(ingenieriaCompleta({ plano: false, modelo: false, molde: false })).toBe(false);
  });
});
