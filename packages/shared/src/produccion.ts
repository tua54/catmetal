// Reglas puras de la producción por etapas (ADR 0030, 0032, 0033 y 0038), compartidas por la PWA
// (vista sin conexión del tablero, formularios) y el Worker (validación previa a los triggers).
// Los triggers y la vista `stage_balance` de la migración 0012 siguen siendo la autoridad: estas
// funciones replican sus reglas para responder con un código claro y para mostrar el saldo offline.

import {
  ETAPAS_PRODUCTIVAS,
  RUTAS,
  RUTAS_BASE,
  type EstadoNovedadEtapa,
  type Etapa,
  type EtapaProductiva,
  type Ruta,
  type RutaBase,
  type TipoReporteEtapa,
} from './dominio';

/** Indica si un texto es una de las 14 rutas válidas (7 base y 7 con Ingeniería, ADR 0048). */
export function esRuta(valor: unknown): valor is Ruta {
  return typeof valor === 'string' && (RUTAS as readonly string[]).includes(valor);
}

/** Etapas reportables de una ruta, en orden (sin `recepcion`; con `ingenieria` si la lleva). */
export function etapasProductivasDeRuta(ruta: Ruta): EtapaProductiva[] {
  return ruta.split(',') as EtapaProductiva[];
}

/** Pasos de una ruta en orden, con `recepcion` al final (igual que `route_steps`, ADR 0032). */
export function pasosDeRuta(ruta: Ruta): Etapa[] {
  return [...etapasProductivasDeRuta(ruta), 'recepcion'];
}

/** Indica si la etapa es un paso de la ruta (`recepcion` lo es siempre). */
export function etapaEnRuta(ruta: Ruta, etapa: Etapa): boolean {
  return pasosDeRuta(ruta).includes(etapa);
}

/**
 * Etapa anterior de `etapa` en la ruta (la que le entrega piezas). `null` si es el primer paso o si
 * la etapa no está en la ruta (compruébelo antes con `etapaEnRuta`).
 */
export function etapaAnterior(ruta: Ruta, etapa: Etapa): Etapa | null {
  const pasos = pasosDeRuta(ruta);
  const posicion = pasos.indexOf(etapa);
  return posicion > 0 ? (pasos[posicion - 1] ?? null) : null;
}

/** Etapa siguiente de `etapa` en la ruta. `null` después de `recepcion` o si no está en la ruta. */
export function etapaSiguiente(ruta: Ruta, etapa: Etapa): Etapa | null {
  const pasos = pasosDeRuta(ruta);
  const posicion = pasos.indexOf(etapa);
  return posicion >= 0 ? (pasos[posicion + 1] ?? null) : null;
}

/** `true` si la ruta incluye la etapa de Ingeniería (v2.2, ADR 0048). */
export function rutaConIngenieria(ruta: Ruta): boolean {
  return ruta.startsWith('ingenieria');
}

/** La ruta sin Ingeniería: las subórdenes nunca la incluyen (plano, modelo y molde ya existen). */
export function rutaSinIngenieria(ruta: Ruta): RutaBase {
  const base = (rutaConIngenieria(ruta) ? ruta.slice('ingenieria,'.length) : ruta) as RutaBase;
  if (!(RUTAS_BASE as readonly string[]).includes(base)) {
    throw new RangeError(`La ruta ${ruta} no es válida.`);
  }
  return base;
}

/** Ruta con Ingeniería al inicio (o sin ella). Una ruta que ya la lleva no se duplica. */
export function rutaConIngenieriaOpcional(ruta: Ruta, conIngenieria: boolean): Ruta {
  const base = rutaSinIngenieria(ruta);
  return conIngenieria ? `ingenieria,${base}` : base;
}

/**
 * Sufijo de la ruta que empieza en `etapa` (reproceso de una suborden, ADR 0033). Lanza `RangeError`
 * si la etapa no es una etapa productiva de la ruta: el llamador debe validarlo antes.
 */
export function sufijoDeRuta(ruta: Ruta, etapa: EtapaProductiva): RutaBase {
  const etapas = etapasProductivasDeRuta(ruta);
  const posicion = etapas.indexOf(etapa);
  if (posicion < 0 || etapa === 'ingenieria') {
    throw new RangeError(`La etapa ${etapa} no está en la ruta ${ruta} o no admite reproceso.`);
  }
  return etapas.slice(posicion).join(',') as RutaBase;
}

export interface EntradaRutaSuborden {
  /** Ruta de la orden de la novedad (el padre de la suborden). */
  rutaPadre: Ruta;
  /** Ruta de la orden raíz del árbol (`raiz_id`); para una orden raíz, su propia ruta. */
  rutaRaiz: Ruta;
  /** Etapa de la novedad aprobada. */
  etapa: Etapa;
  /** El administrador marcó "reponer desde el inicio" al aprobar. */
  reponerDesdeInicio: boolean;
}

/**
 * Ruta de la suborden que crea una novedad aprobada con piezas (ADR 0033, enmendado por AR-08):
 * - "reponer desde el inicio" o una novedad de `recepcion` → la ruta completa de la **raíz** sin
 *   Ingeniería (v2.2, ADR 0048: la suborden nunca la incluye);
 * - si no → el sufijo de la ruta del padre desde la etapa de la novedad (reproceso).
 */
export function rutaDeSuborden({
  rutaPadre,
  rutaRaiz,
  etapa,
  reponerDesdeInicio,
}: EntradaRutaSuborden): RutaBase {
  if (reponerDesdeInicio || etapa === 'recepcion') {
    return rutaSinIngenieria(rutaRaiz);
  }
  return sufijoDeRuta(rutaPadre, etapa);
}

/** `<código del padre>-S<n>`: código de la n-ésima suborden de una orden (ADR 0033). */
export function codigoDeSuborden(codigoPadre: string, numero: number): string {
  return `${codigoPadre}-S${String(numero)}`;
}

/**
 * `true` si el código termina en `-S` (o `-s`) seguido de dígitos: patrón reservado a las
 * subórdenes (AR-08, CHECK `mfg_orders_codigo_reservado`). Una orden raíz no puede usarlo.
 */
export function esCodigoReservado(codigo: string): boolean {
  return /-[Ss]\d+$/.test(codigo);
}

// ---------------------------------------------------------------------------------------------
// Saldos derivados (misma regla que la vista `stage_balance` de la migración 0012)
// ---------------------------------------------------------------------------------------------

/** Evento de etapa con lo mínimo para el saldo. */
export interface EventoReporte {
  etapa: Etapa;
  tipo: TipoReporteEtapa;
  buenas: number;
  fin: boolean;
}

/** Novedad de etapa con lo mínimo para el saldo. */
export interface EventoNovedad {
  id: string;
  etapa: Etapa;
  cantidad: number;
  estado: EstadoNovedadEtapa;
  corrige_a: string | null;
}

export interface SaldoEtapa {
  etapa: Etapa;
  /** 1-based, igual que `route_steps.posicion`. */
  posicion: number;
  entradas: number;
  buenas: number;
  detenidas: number;
  /**
   * v2.1 (A1): parte de `detenidas` cuya novedad ya fue aprobada, es decir, piezas que pasaron a una
   * suborden. Las demás detenidas (pendientes o rechazadas) siguen esperando decisión o corrección.
   */
  en_suborden: number;
  en_proceso: number;
}

/**
 * `true` si la novedad detiene piezas: `pendiente`, `aprobada`, o `rechazada` sin una novedad que
 * la corrija (AR-02). Las `corregida` no cuentan: su reemplazo toma esas piezas.
 */
export function novedadDetienePiezas(
  novedad: EventoNovedad,
  novedades: readonly EventoNovedad[],
): boolean {
  if (novedad.estado === 'pendiente' || novedad.estado === 'aprobada') {
    return true;
  }
  return novedad.estado === 'rechazada' && !novedades.some((n) => n.corrige_a === novedad.id);
}

/**
 * Saldo de cada paso de la ruta de una orden (vista `stage_balance`):
 * - `entradas`: la cantidad de la orden en el primer paso; si no, las `buenas` del paso anterior;
 * - `buenas`: suma de `buenas` de los reportes del paso;
 * - `detenidas`: suma de `cantidad` de las novedades del paso que detienen piezas;
 * - `en_proceso` = `entradas − buenas − detenidas` (negativo = conservación rota).
 */
export function saldosDeOrden(
  ruta: Ruta,
  cantidad: number,
  reportes: readonly EventoReporte[],
  novedades: readonly EventoNovedad[],
): SaldoEtapa[] {
  // Ingeniería no cuenta piezas (ADR 0048): al terminar (algún reporte con `fin`) "entrega" la cantidad
  // completa de la orden; mientras no termine, no entrega nada.
  const ingenieriaTerminada = reportes.some((r) => r.etapa === 'ingenieria' && r.fin);
  const buenasDe = (etapa: Etapa): number =>
    etapa === 'ingenieria'
      ? ingenieriaTerminada
        ? cantidad
        : 0
      : reportes.filter((r) => r.etapa === etapa).reduce((suma, r) => suma + r.buenas, 0);
  return pasosDeRuta(ruta).map((etapa, indice, pasos) => {
    const anterior = indice === 0 ? null : (pasos[indice - 1] ?? null);
    const entradas = anterior === null ? cantidad : buenasDe(anterior);
    const buenas = buenasDe(etapa);
    const detenidas = novedades
      .filter((n) => n.etapa === etapa && novedadDetienePiezas(n, novedades))
      .reduce((suma, n) => suma + n.cantidad, 0);
    const enSuborden = novedades
      .filter((n) => n.etapa === etapa && n.estado === 'aprobada')
      .reduce((suma, n) => suma + n.cantidad, 0);
    return {
      etapa,
      posicion: indice + 1,
      entradas,
      buenas,
      detenidas,
      en_suborden: enSuborden,
      en_proceso: entradas - buenas - detenidas,
    };
  });
}

/** Saldo de una etapa de la orden, o `null` si la etapa no está en la ruta. */
export function saldoDeEtapa(
  ruta: Ruta,
  cantidad: number,
  etapa: Etapa,
  reportes: readonly EventoReporte[],
  novedades: readonly EventoNovedad[],
): SaldoEtapa | null {
  return saldosDeOrden(ruta, cantidad, reportes, novedades).find((s) => s.etapa === etapa) ?? null;
}

/** `true` si ningún paso tiene `en_proceso < 0` (invariante `CONSERVACION_ETAPA`). */
export function conservaPiezas(saldos: readonly SaldoEtapa[]): boolean {
  return saldos.every((s) => s.en_proceso >= 0);
}

/** Elementos que Ingeniería debe tener listos para terminar (v2.2, ADR 0048). */
export const ELEMENTOS_INGENIERIA = ['plano', 'modelo', 'molde'] as const;
export type ElementoIngenieria = (typeof ELEMENTOS_INGENIERIA)[number];

/** `true` si los tres elementos de Ingeniería están marcados. */
export function ingenieriaCompleta(
  elementos: Readonly<Record<ElementoIngenieria, boolean>>,
): boolean {
  return ELEMENTOS_INGENIERIA.every((e) => elementos[e]);
}

export const ESTADOS_ETAPA = ['pendiente', 'en_proceso', 'terminada'] as const;
export type EstadoEtapa = (typeof ESTADOS_ETAPA)[number];

/**
 * Estado derivado de una etapa (ADR 0032, enmendado por AR-03; no se guarda):
 * - `pendiente`: sin `inicio` (en `recepcion`, que no tiene `inicio`, sin ningún reporte);
 * - `terminada`: tiene algún `fin` y `en_proceso = 0`;
 * - `en_proceso`: el resto (incluida una etapa terminada a la que una corrección devolvió piezas).
 */
export function estadoDeEtapa(
  etapa: Etapa,
  reportesDeEtapa: readonly EventoReporte[],
  enProceso: number,
): EstadoEtapa {
  const propios = reportesDeEtapa.filter((r) => r.etapa === etapa);
  const iniciada =
    etapa === 'recepcion' ? propios.length > 0 : propios.some((r) => r.tipo === 'inicio');
  if (!iniciada) {
    return 'pendiente';
  }
  return propios.some((r) => r.fin) && enProceso === 0 ? 'terminada' : 'en_proceso';
}

export type SaldoEtapaConEstado = SaldoEtapa & { estado: EstadoEtapa };

/**
 * Saldos de una orden con su estado derivado (v2.1, A1). Además de `estadoDeEtapa`, una etapa
 * iniciada con `en_proceso = 0` cuya etapa siguiente ya está terminada también está terminada: no
 * le queda nada por entregar y no debe verse "En proceso" detrás de una etapa posterior terminada
 * (p. ej. las novedades ya pasaron a una suborden y la recepción cerró).
 */
export function saldosConEstado(
  ruta: Ruta,
  cantidad: number,
  reportes: readonly EventoReporte[],
  novedades: readonly EventoNovedad[],
): SaldoEtapaConEstado[] {
  const saldos = saldosDeOrden(ruta, cantidad, reportes, novedades);
  const estados = saldos.map((s) => estadoDeEtapa(s.etapa, reportes, s.en_proceso));
  // De atrás hacia adelante: la terminada de una etapa puede propagarse a la anterior.
  for (let i = saldos.length - 2; i >= 0; i -= 1) {
    const saldo = saldos[i];
    if (saldo !== undefined && estados[i] === 'en_proceso' && estados[i + 1] === 'terminada') {
      if (saldo.en_proceso === 0) {
        estados[i] = 'terminada';
      }
    }
  }
  return saldos.map((s, i) => ({ ...s, estado: estados[i] ?? 'pendiente' }));
}

/** Indica si la etapa la reporta el supervisor (`produccion.reportar`, AR-12). */
export function esEtapaProductiva(etapa: Etapa): etapa is EtapaProductiva {
  return (ETAPAS_PRODUCTIVAS as readonly string[]).includes(etapa);
}
