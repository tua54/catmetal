// Indicadores y reportes de producción (v2, ADR 0039, supuesto 10). Solo lectura: consultas
// agregadas sobre las filas de negocio (reportes, novedades, órdenes). Fechas en America/Bogota
// (UTC−5, sin horario de verano) sobre `client_created_at`, la hora real del evento en planta.

import { BOM_CSV, filaCsv } from '@catmetal/shared';
import { ErrorApi } from '../errores';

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
  /** v2.1 (A5): `abierta`, `parcial` o `cerrada`. */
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

const TOPE_FILAS = 500;

/** Día en Bogotá de una columna ISO (UTC): `date(col, '-5 hours')`. */
const diaBogota = (columna: string) => `date(${columna}, '-5 hours')`;

/** Condición de período sobre una columna ISO; los dos extremos son opcionales (`?N IS NULL`). */
const enPeriodo = (columna: string, desde: string, hasta: string) =>
  `(${desde} IS NULL OR ${diaBogota(columna)} >= ${desde}) AND (${hasta} IS NULL OR ${diaBogota(columna)} <= ${hasta})`;

function pct(parte: number, total: number): number | null {
  return total === 0 ? null : Math.round((parte / total) * 1000) / 10;
}

type Suma = { clave: string; nombre: string; n: number };

/** Une las sumas de buenas y de rechazadas de un mismo agrupamiento. */
function unir(buenas: Suma[], rechazadas: Suma[]): FilaEficiencia[] {
  const filas = new Map<string, FilaEficiencia>();
  const fila = (clave: string, nombre: string): FilaEficiencia => {
    let actual = filas.get(clave);
    if (actual === undefined) {
      actual = { clave, nombre, buenas: 0, rechazadas: 0, pct_buenas: null };
      filas.set(clave, actual);
    }
    return actual;
  };
  for (const b of buenas) {
    fila(b.clave, b.nombre).buenas = b.n;
  }
  for (const r of rechazadas) {
    fila(r.clave, r.nombre).rechazadas = r.n;
  }
  return [...filas.values()]
    .map((f) => ({ ...f, pct_buenas: pct(f.buenas, f.buenas + f.rechazadas) }))
    .sort((a, b) => a.clave.localeCompare(b.clave));
}

async function eficiencia(db: D1Database, p: Periodo): Promise<Indicadores['eficiencia']> {
  const sumas = async (
    grupo: string,
    juntas: string,
    tabla: 'stage_reports' | 'stage_incidents',
  ) => {
    const valor = tabla === 'stage_reports' ? 'x.buenas' : 'x.cantidad';
    const estado = tabla === 'stage_incidents' ? "AND x.estado = 'aprobada'" : '';
    const { results } = await db
      .prepare(
        `SELECT ${grupo} AS clave, MIN(${grupo}) AS nombre, COALESCE(SUM(${valor}), 0) AS n
         FROM ${tabla} AS x ${juntas}
         WHERE x.etapa <> 'recepcion' ${estado} AND ${enPeriodo('x.client_created_at', '?1', '?2')}
         GROUP BY clave`,
      )
      .bind(p.desde, p.hasta)
      .all<Suma>();
    return results;
  };
  const porOrden = 'JOIN mfg_orders AS o ON o.id = x.order_id';
  const porUsuario = 'JOIN users AS u ON u.id = x.reportado_por';
  const nombresDeUsuario = async (filas: Suma[]): Promise<Suma[]> => {
    if (filas.length === 0) {
      return filas;
    }
    const { results } = await db
      .prepare('SELECT id, nombre FROM users WHERE id IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify(filas.map((f) => f.clave)))
      .all<{ id: string; nombre: string }>();
    const nombres = new Map(results.map((u) => [u.id, u.nombre]));
    return filas.map((f) => ({ ...f, nombre: nombres.get(f.clave) ?? f.clave }));
  };
  const [bEtapa, rEtapa, bProd, rProd, bSup, rSup] = await Promise.all([
    sumas('x.etapa', '', 'stage_reports'),
    sumas('x.etapa', '', 'stage_incidents'),
    sumas('o.producto_codigo', porOrden, 'stage_reports'),
    sumas('o.producto_codigo', porOrden, 'stage_incidents'),
    sumas('x.reportado_por', porUsuario, 'stage_reports'),
    sumas('x.reportado_por', porUsuario, 'stage_incidents'),
  ]);
  const [nbSup, nrSup] = await Promise.all([nombresDeUsuario(bSup), nombresDeUsuario(rSup)]);
  return {
    por_etapa: unir(bEtapa, rEtapa),
    por_producto: unir(bProd, rProd),
    por_supervisor: unir(nbSup, nrSup),
  };
}

async function rechazosPorTipo(db: D1Database, p: Periodo): Promise<FilaRechazoPorTipo[]> {
  const { results } = await db
    .prepare(
      `SELECT t.id AS tipo_id, t.nombre AS tipo, count(*) AS novedades,
              COALESCE(SUM(CASE WHEN i.estado = 'aprobada' THEN i.cantidad END), 0) AS piezas_aprobadas,
              COALESCE(SUM(CASE WHEN i.estado = 'pendiente' THEN i.cantidad END), 0) AS piezas_pendientes,
              COALESCE(SUM(CASE WHEN i.estado = 'rechazada' OR (i.estado = 'corregida'
                AND i.motivo_decision IS NOT NULL) THEN 1 END), 0) AS rechazadas_por_admin
       FROM stage_incidents AS i JOIN incident_types AS t ON t.id = i.tipo_id
       WHERE ${enPeriodo('i.client_created_at', '?1', '?2')}
       GROUP BY t.id ORDER BY t.nombre_normalizado`,
    )
    .bind(p.desde, p.hasta)
    .all<FilaRechazoPorTipo>();
  return results;
}

async function tiempos(db: D1Database, p: Periodo): Promise<FilaTiempoEtapa[]> {
  const { results } = await db
    .prepare(
      `WITH por_etapa AS (
         SELECT r.order_id, r.etapa,
                min(CASE WHEN r.tipo = 'inicio' THEN r.client_created_at END) AS inicio,
                max(CASE WHEN r.fin = 1 THEN r.client_created_at END) AS fin
         FROM stage_reports AS r WHERE r.etapa <> 'recepcion' GROUP BY r.order_id, r.etapa
       ), horas AS (
         SELECT etapa, (julianday(fin) - julianday(inicio)) * 24 AS h
         FROM por_etapa
         WHERE inicio IS NOT NULL AND fin IS NOT NULL AND fin >= inicio
           AND ${enPeriodo('fin', '?1', '?2')}
       )
       SELECT etapa, count(*) AS ordenes, round(avg(h), 2) AS horas_promedio,
              round(min(h), 2) AS horas_minimo, round(max(h), 2) AS horas_maximo
       FROM horas GROUP BY etapa ORDER BY etapa`,
    )
    .bind(p.desde, p.hasta)
    .all<FilaTiempoEtapa>();
  return results;
}

async function cumplimiento(db: D1Database, p: Periodo, ahora: string): Promise<Cumplimiento> {
  const cerradas = await db
    .prepare(
      `SELECT count(*) AS cerradas,
              COALESCE(SUM(CASE WHEN ${diaBogota('cerrada_at')} <= fecha_entrega THEN 1 END), 0)
                AS a_tiempo
       FROM mfg_orders
       WHERE parent_id IS NULL AND estado = 'cerrada' AND ${enPeriodo('cerrada_at', '?1', '?2')}`,
    )
    .bind(p.desde, p.hasta)
    .first<{ cerradas: number; a_tiempo: number }>();
  const vencidas = await db
    .prepare(
      `SELECT count(*) AS n FROM mfg_orders
       WHERE parent_id IS NULL AND estado = 'abierta' AND fecha_entrega < ${diaBogota('?1')}`,
    )
    .bind(ahora)
    .first<{ n: number }>();
  const total = cerradas?.cerradas ?? 0;
  const aTiempo = cerradas?.a_tiempo ?? 0;
  return {
    cerradas: total,
    a_tiempo: aTiempo,
    tarde: total - aTiempo,
    pct_a_tiempo: pct(aTiempo, total),
    abiertas_vencidas: vencidas?.n ?? 0,
  };
}

async function avanceOrdenes(
  db: D1Database,
  ahora: string,
  orden: string | null,
  responsable: string | null,
): Promise<FilaAvanceOrden[]> {
  const { results } = await db
    .prepare(
      `SELECT o.id AS orden_id, o.codigo, o.producto_codigo, o.producto_cliente AS cliente,
              o.cantidad, o.fecha_entrega,
              COALESCE((SELECT sum(r.buenas) FROM stage_reports AS r
                        JOIN mfg_orders AS h ON h.id = r.order_id
                        WHERE h.raiz_id = o.id AND r.etapa = 'recepcion'), 0) AS recibidas,
              o.fecha_entrega < ${diaBogota('?1')} AS vencida,
              o.responsable_id, u.nombre AS responsable
       FROM mfg_orders AS o LEFT JOIN users AS u ON u.id = o.responsable_id
       WHERE o.parent_id IS NULL AND o.estado = 'abierta' AND (?2 IS NULL OR o.id = ?2)
         AND (?3 IS NULL OR o.responsable_id = ?3)
       ORDER BY o.fecha_entrega, o.id LIMIT ${String(TOPE_FILAS)}`,
    )
    .bind(ahora, orden, responsable)
    .all<Omit<FilaAvanceOrden, 'pct_recibido' | 'vencida'> & { vencida: number }>();
  return results.map((o) => ({
    ...o,
    vencida: o.vencida === 1,
    pct_recibido: pct(o.recibidas, o.cantidad) ?? 0,
  }));
}

async function avanceOrdenesCompra(db: D1Database): Promise<FilaAvanceOrdenCompra[]> {
  const { results } = await db
    .prepare(
      `SELECT po.id AS orden_compra_id, po.numero, po.cliente,
              COALESCE((SELECT sum(l.cantidad) FROM purchase_order_lines AS l
                        WHERE l.purchase_order_id = po.id), 0) AS pedido,
              COALESCE((SELECT sum(a.cantidad) FROM po_allocations AS a
                        JOIN purchase_order_lines AS l ON l.id = a.line_id
                        WHERE l.purchase_order_id = po.id), 0) AS asignado,
              po.estado AS estado_guardado, po.pdf_storage_key IS NULL AS falta_pdf
       FROM purchase_orders AS po ORDER BY po.fecha DESC, po.id LIMIT ${String(TOPE_FILAS)}`,
    )
    .all<
      Omit<FilaAvanceOrdenCompra, 'pct_asignado' | 'estado' | 'falta_pdf'> & {
        estado_guardado: 'abierta' | 'cerrada';
        falta_pdf: number;
      }
    >();
  return results.map(({ estado_guardado: guardado, ...o }) => ({
    ...o,
    falta_pdf: o.falta_pdf === 1,
    pct_asignado: pct(o.asignado, o.pedido) ?? 0,
    estado: guardado === 'cerrada' ? 'cerrada' : o.asignado > 0 ? 'parcial' : 'abierta',
  }));
}

/** `GET /indicators`: todos los indicadores del período. */
export async function calcularIndicadores(
  db: D1Database,
  periodo: Periodo,
  ahora: string,
  orden: string | null = null,
  responsable: string | null = null,
): Promise<Indicadores> {
  const [ef, rechazos, tiempo, cumple, ordenes, compras] = await Promise.all([
    eficiencia(db, periodo),
    rechazosPorTipo(db, periodo),
    tiempos(db, periodo),
    cumplimiento(db, periodo, ahora),
    avanceOrdenes(db, ahora, orden, responsable),
    avanceOrdenesCompra(db),
  ]);
  return {
    periodo,
    generado_at: ahora,
    eficiencia: ef,
    rechazos_por_tipo: rechazos,
    tiempos_por_etapa: tiempo,
    cumplimiento: cumple,
    avance_ordenes: ordenes,
    avance_ordenes_compra: compras,
  };
}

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

/** CSV seguro de una sección (UTF-8 con BOM, `;`, CRLF, fórmulas neutralizadas). */
export function csvDeSeccion(
  indicadores: Indicadores,
  seccion: SeccionCsv,
): { nombreArchivo: string; cuerpo: string } {
  let encabezados: string[];
  let filas: (string | number | boolean | null)[][];
  switch (seccion) {
    case 'eficiencia_etapa':
    case 'eficiencia_producto':
    case 'eficiencia_supervisor': {
      const origen =
        seccion === 'eficiencia_etapa'
          ? indicadores.eficiencia.por_etapa
          : seccion === 'eficiencia_producto'
            ? indicadores.eficiencia.por_producto
            : indicadores.eficiencia.por_supervisor;
      encabezados = ['Grupo', 'Piezas buenas', 'Piezas rechazadas', '% buenas'];
      filas = origen.map((f) => [f.nombre, f.buenas, f.rechazadas, f.pct_buenas]);
      break;
    }
    case 'rechazos_tipo':
      encabezados = ['Tipo', 'Novedades', 'Piezas aprobadas', 'Piezas pendientes', 'Rechazadas'];
      filas = indicadores.rechazos_por_tipo.map((f) => [
        f.tipo,
        f.novedades,
        f.piezas_aprobadas,
        f.piezas_pendientes,
        f.rechazadas_por_admin,
      ]);
      break;
    case 'tiempos_etapa':
      encabezados = ['Etapa', 'Órdenes', 'Horas promedio', 'Horas mínimo', 'Horas máximo'];
      filas = indicadores.tiempos_por_etapa.map((f) => [
        f.etapa,
        f.ordenes,
        f.horas_promedio,
        f.horas_minimo,
        f.horas_maximo,
      ]);
      break;
    case 'avance_ordenes':
      encabezados = [
        'Orden',
        'Producto',
        'Cliente',
        'Cantidad',
        'Recibidas',
        '% recibido',
        'Entrega',
        'Responsable',
      ];
      filas = indicadores.avance_ordenes.map((f) => [
        f.codigo,
        f.producto_codigo,
        f.cliente,
        f.cantidad,
        f.recibidas,
        f.pct_recibido,
        f.fecha_entrega,
        f.responsable ?? '',
      ]);
      break;
    case 'avance_ordenes_compra':
      encabezados = ['Orden de compra', 'Cliente', 'Pedido', 'Asignado', '% asignado', 'Estado'];
      filas = indicadores.avance_ordenes_compra.map((f) => [
        f.numero,
        f.cliente,
        f.pedido,
        f.asignado,
        f.pct_asignado,
        f.falta_pdf ? `${f.estado} (falta PDF)` : f.estado,
      ]);
      break;
  }
  // `filaCsv` ya termina cada fila en CRLF. El nombre sale de la lista cerrada de secciones.
  return {
    nombreArchivo: `indicadores-${seccion}.csv`,
    cuerpo: BOM_CSV + filaCsv(encabezados) + filas.map((fila) => filaCsv(fila)).join(''),
  };
}

export function exigirSeccion(valor: string | undefined): SeccionCsv {
  if (valor === undefined || !(SECCIONES_CSV as readonly string[]).includes(valor)) {
    throw new ErrorApi('VALIDACION', [{ campo: 'seccion', mensaje: 'La sección no es válida.' }]);
  }
  return valor as SeccionCsv;
}
