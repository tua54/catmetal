// Requerimiento de producción v3 (ADR 0052, 0059): líneas con código automático, cumplimiento derivado
// por la cascada (prioridad, fecha, antigüedad), consolidado de lo pendiente y semáforo de entrega.
// Las piezas buenas de las coladas (aprobadas + por aprobar) cumplen las líneas solas; el sobrante es
// inventario del producto. Nada del cumplimiento se guarda: sale de las coladas.

import {
  cascada,
  diaBogota,
  netoKg,
  semaforoEntrega,
  tienePermiso,
  type Semaforo,
} from '@catmetal/shared';
import {
  auditoriaDeImpresionDeRequerimiento,
  type CondicionDeEscritura,
  MARCADOR_CONDICION,
  nuevaMarca,
  porMarca,
  sentenciaAuditoriaCondicional,
  sentenciaDependiente,
} from '../auditoria/auditar';
import { ErrorApi } from '../errores';
import type { Contexto } from './contexto';
import { planSinCambios, type PlanDeEscritura } from './plan';

export interface LineaRequerimiento {
  id: string;
  codigo: string;
  /** v3.5 (I1): la orden de producción (OP-0012) y el número de línea dentro de ella. */
  orden_codigo: string;
  linea: number;
  interno: string | null;
  prioridad: number;
  cliente: string;
  product_id: string;
  producto_codigo: string;
  producto_descripcion: string;
  /** Etapas del producto (su ruta habitual): «ingenieria,fundicion,…» o null. */
  ruta: string | null;
  familia: string | null;
  clase: string | null;
  peso_kg: number | null;
  unidades: number;
  peso_total_kg: number;
  fecha_entrega: string;
  observacion: string | null;
  estado: 'nueva' | 'activa' | 'anulada';
  tipo: 'normal' | 'devolucion';
  purchase_order_id: string | null;
  purchase_order_line_id: string | null;
  return_id: string | null;
  lote_id: string | null;
  anulada_motivo: string | null;
  version: number;
  created_at: string;
  /** Cumplimiento derivado (cascada). */
  cumplidas: number;
  cumplidas_aprobadas: number;
  por_aprobar: number;
  /** Malas del producto repartidas entre sus líneas (v3.5, I2). */
  malas: number;
  pendientes: number;
  semaforo: Semaforo;
}

type FilaLinea = Omit<
  LineaRequerimiento,
  'peso_total_kg' | 'cumplidas' | 'cumplidas_aprobadas' | 'por_aprobar' | 'pendientes' | 'semaforo'
>;

const SELECT_LINEAS = `SELECT l.id, l.codigo, COALESCE(l.orden_codigo, l.codigo) AS orden_codigo, COALESCE(l.linea, 1) AS linea, p.ruta_habitual AS ruta, l.interno, l.prioridad, l.cliente, l.product_id,
    p.codigo AS producto_codigo, p.descripcion AS producto_descripcion, p.familia3 AS familia, p.clase,
    p.peso_kg, l.unidades, l.fecha_entrega, l.observacion, l.estado, l.tipo, l.purchase_order_id,
    l.purchase_order_line_id, l.return_id, l.lote_id, l.anulada_motivo, l.version, l.created_at
  FROM req_lines AS l JOIN products AS p ON p.id = l.product_id`;

/** Piezas contables por producto: aprobadas (disponibles) y por aprobar. */
export async function contablesPorProducto(
  db: D1Database,
  hasta?: string,
): Promise<Map<string, { aprobadas: number; por_aprobar: number }>> {
  const { results } = await db
    .prepare(
      `SELECT i.product_id,
         SUM(COALESCE(a.aprobar, 0) + COALESCE(a.recuperar, 0)) AS aprobadas,
         SUM(i.buenas - COALESCE(a.aprobar, 0) - COALESCE(a.reproceso, 0) - COALESCE(a.rechazo, 0)) AS por_aprobar
       FROM pour_items AS i
       JOIN pours AS po ON po.id = i.pour_id AND (? IS NULL OR po.fecha <= ?)
       LEFT JOIN (SELECT item_id,
           SUM(CASE WHEN tipo = 'aprobar' THEN piezas ELSE 0 END) AS aprobar,
           SUM(CASE WHEN tipo = 'recuperar' THEN piezas ELSE 0 END) AS recuperar,
           SUM(CASE WHEN tipo = 'reproceso' THEN piezas ELSE 0 END) AS reproceso,
           SUM(CASE WHEN tipo = 'rechazo' THEN piezas ELSE 0 END) AS rechazo
         FROM pour_decisions GROUP BY item_id) AS a ON a.item_id = i.id
       GROUP BY i.product_id`,
    )
    .bind(hasta ?? null, hasta ?? null)
    .all<{ product_id: string; aprobadas: number; por_aprobar: number }>();
  const mapa = new Map(
    results.map((r) => [r.product_id, { aprobadas: r.aprobadas, por_aprobar: r.por_aprobar }]),
  );
  // Etapas posteriores encendidas por el administrador (ADR 0053): la línea solo se cumple con la
  // salida de la última etapa activa; lo "por aprobar" ya no cuenta como cumplido.
  const ultima = await ultimaEtapaActiva(db);
  if (ultima !== 'fundicion') {
    const { results: salidas } = await db
      .prepare(
        'SELECT product_id, SUM(piezas) AS n FROM stage_outputs WHERE etapa = ? GROUP BY product_id',
      )
      .bind(ultima)
      .all<{ product_id: string; n: number }>();
    const porProducto = new Map(salidas.map((x) => [x.product_id, x.n]));
    for (const id of new Set([...mapa.keys(), ...porProducto.keys()])) {
      mapa.set(id, { aprobadas: porProducto.get(id) ?? 0, por_aprobar: 0 });
    }
  }
  return mapa;
}

/** Última etapa productiva encendida de la ruta fundición → mecanizado → alistamiento. */
export async function ultimaEtapaActiva(
  db: D1Database,
): Promise<'fundicion' | 'mecanizado' | 'alistamiento'> {
  const { results } = await db
    .prepare(
      "SELECT etapa FROM stage_switches WHERE activa = 1 AND etapa IN ('mecanizado', 'alistamiento')",
    )
    .all<{ etapa: string }>();
  const activas = new Set(results.map((r) => r.etapa));
  return activas.has('alistamiento')
    ? 'alistamiento'
    : activas.has('mecanizado')
      ? 'mecanizado'
      : 'fundicion';
}

/** Líneas con su cumplimiento derivado. `hoy` es el día de Bogotá del semáforo. */
export async function listarLineas(
  db: D1Database,
  ahora: string,
  filtros: { estado?: string; tipo?: string } = {},
): Promise<LineaRequerimiento[]> {
  const { results } = await db
    .prepare(`${SELECT_LINEAS} ORDER BY l.created_at, l.id`)
    .all<FilaLinea>();
  const contables = await contablesPorProducto(db);
  const { results: malasDe } = await db
    .prepare('SELECT product_id, SUM(malas) AS n FROM pour_items GROUP BY product_id')
    .all<{ product_id: string; n: number }>();
  const malasProducto = new Map(malasDe.map((m) => [m.product_id, m.n]));
  const hoy = diaBogota(ahora);
  const porProducto = new Map<string, FilaLinea[]>();
  for (const l of results) {
    if (l.estado !== 'anulada') {
      porProducto.set(l.product_id, [...(porProducto.get(l.product_id) ?? []), l]);
    }
  }
  const cumplidas = new Map<string, number>();
  const cumplidasAprobadas = new Map<string, number>();
  // v3.5 (I2, supuesto P62): las malas son del producto; se reparten entre sus líneas vigentes en
  // proporción a lo solicitado (el resto, a las de mayor fracción), para que la suma cuadre.
  const malasLinea = new Map<string, number>();
  for (const [productId, lineas] of porProducto) {
    const total = malasProducto.get(productId) ?? 0;
    const pedido = lineas.reduce((a, l) => a + l.unidades, 0);
    const partes = lineas.map((l) => ({
      id: l.id,
      base: Math.floor((total * l.unidades) / pedido),
      frac: (total * l.unidades) % pedido,
    }));
    let resto = total - partes.reduce((a, x) => a + x.base, 0);
    for (const x of [...partes].sort((a, b) => b.frac - a.frac)) {
      malasLinea.set(x.id, x.base + (resto > 0 ? 1 : 0));
      resto -= resto > 0 ? 1 : 0;
    }
  }
  for (const [productId, lineas] of porProducto) {
    const c = contables.get(productId) ?? { aprobadas: 0, por_aprobar: 0 };
    const paraCascada = lineas.map((l) => ({
      id: l.id,
      prioridad: l.prioridad,
      fecha_entrega: l.fecha_entrega,
      created_at: l.created_at,
      pedidas: l.unidades,
    }));
    for (const [id, n] of cascada(paraCascada, c.aprobadas + c.por_aprobar).cumplidas) {
      cumplidas.set(id, n);
    }
    for (const [id, n] of cascada(paraCascada, c.aprobadas).cumplidas) {
      cumplidasAprobadas.set(id, n);
    }
  }
  return results
    .filter(
      (l) =>
        (filtros.estado === undefined || l.estado === filtros.estado) &&
        (filtros.tipo === undefined || l.tipo === filtros.tipo),
    )
    .map((l) => {
      const hechas = cumplidas.get(l.id) ?? 0;
      const aprobadas = cumplidasAprobadas.get(l.id) ?? 0;
      return {
        ...l,
        peso_total_kg: netoKg(l.unidades, l.peso_kg ?? 0),
        cumplidas: hechas,
        cumplidas_aprobadas: aprobadas,
        por_aprobar: hechas - aprobadas,
        malas: malasLinea.get(l.id) ?? 0,
        pendientes: l.estado === 'anulada' ? 0 : Math.max(0, l.unidades - hechas),
        semaforo: semaforoEntrega(l.fecha_entrega, hoy),
      };
    });
}

export interface FilaConsolidado {
  product_id: string;
  codigo: string;
  descripcion: string;
  familia: string | null;
  clase: string | null;
  peso_kg: number | null;
  pendientes: number;
  pendientes_devolucion: number;
  kg_pendientes: number;
  por_aprobar: number;
  fecha_mas_cercana: string;
  semaforo: Semaforo;
  /** Solo para el coordinador y el administrador (el supervisor no ve órdenes ni clientes). */
  lineas?: {
    codigo: string;
    cliente: string;
    pendientes: number;
    fecha_entrega: string;
    tipo: string;
    purchase_order_id: string | null;
  }[];
}

/** Consolidado de lo que falta producir por producto, con rojo para la entrega vencida o ≤ 5 días. */
export async function consolidado(
  db: D1Database,
  ahora: string,
  conLineas: boolean,
  filtros: { familia?: string | undefined; clase?: string | undefined } = {},
): Promise<FilaConsolidado[]> {
  const lineas = (await listarLineas(db, ahora)).filter(
    (l) => l.estado !== 'anulada' && l.pendientes > 0,
  );
  const grupos = new Map<string, LineaRequerimiento[]>();
  for (const l of lineas) {
    grupos.set(l.product_id, [...(grupos.get(l.product_id) ?? []), l]);
  }
  const hoy = diaBogota(ahora);
  const filas: FilaConsolidado[] = [];
  for (const [productId, ls] of grupos) {
    const primera = ls[0];
    if (primera === undefined) {
      continue;
    }
    if (
      (filtros.familia !== undefined && primera.familia !== filtros.familia) ||
      (filtros.clase !== undefined && primera.clase !== filtros.clase)
    ) {
      continue;
    }
    const pendientes = ls.reduce((a, l) => a + l.pendientes, 0);
    const cercana = ls.map((l) => l.fecha_entrega).sort()[0] ?? primera.fecha_entrega;
    const fila: FilaConsolidado = {
      product_id: productId,
      codigo: primera.producto_codigo,
      descripcion: primera.producto_descripcion,
      familia: primera.familia,
      clase: primera.clase,
      peso_kg: primera.peso_kg,
      pendientes,
      pendientes_devolucion: ls
        .filter((l) => l.tipo === 'devolucion')
        .reduce((a, l) => a + l.pendientes, 0),
      kg_pendientes: netoKg(pendientes, primera.peso_kg ?? 0),
      por_aprobar: ls.reduce((a, l) => a + l.por_aprobar, 0),
      fecha_mas_cercana: cercana,
      semaforo: semaforoEntrega(cercana, hoy),
    };
    if (conLineas) {
      fila.lineas = ls.map((l) => ({
        codigo: l.codigo,
        cliente: l.cliente,
        pendientes: l.pendientes,
        fecha_entrega: l.fecha_entrega,
        tipo: l.tipo,
        purchase_order_id: l.purchase_order_id,
      }));
    }
    filas.push(fila);
  }
  return filas.sort(
    (a, b) =>
      a.fecha_mas_cercana.localeCompare(b.fecha_mas_cercana) || a.codigo.localeCompare(b.codigo),
  );
}

export interface EntradaLinea {
  id: string;
  interno?: string | undefined;
  prioridad: number;
  cliente: string;
  product_id: string;
  unidades: number;
  fecha_entrega: string;
  observacion?: string | undefined;
  codigo?: string | undefined;
  purchase_order_id?: string | undefined;
  purchase_order_line_id?: string | undefined;
}

/** Código de una orden de producción nueva: OP-0012 (el siguiente al mayor que ya existe). */
export const ORDEN_CODIGO_NUEVA = `'OP-' || printf('%04d', (SELECT COALESCE(MAX(CAST(substr(orden_codigo, 4) AS INTEGER)), 0) + 1
  FROM req_lines WHERE orden_codigo GLOB 'OP-[0-9]*'))`;

/** Dónde cae una línea nueva: la orden (código) y su número de línea, como SQL con sus parámetros. */
export interface UbicacionLinea {
  orden: { sql: string; parametros: (string | number)[] };
  linea: { sql: string; parametros: (string | number)[] };
  /** Código propio de la línea (manual); si no, `<orden>-<línea>`. */
  codigo?: string | undefined;
}

/**
 * INSERT de una línea en su orden. El código de la orden y el número de línea se calculan en SQL,
 * dentro del mismo batch (dos órdenes simultáneas no repiten código: lo impide el UNIQUE).
 */
export function insertarLineaSql(
  ctx: Contexto,
  u: UbicacionLinea,
  datos: {
    id: string;
    interno?: string | null | undefined;
    prioridad: number;
    cliente: string;
    product_id: string;
    unidades: number;
    fecha_entrega: string;
    observacion?: string | null | undefined;
    tipo: 'normal' | 'devolucion';
    purchase_order_id?: string | null | undefined;
    purchase_order_line_id?: string | null | undefined;
    return_id?: string | null | undefined;
  },
  marca: string | null,
  /** Si se da, la línea solo se escribe cuando la principal del batch aplicó (ADR 0028). */
  condicion?: CondicionDeEscritura,
): D1PreparedStatement {
  const codigoSql = u.codigo === undefined ? "x.o || '-' || x.n" : '?';
  const sql = `INSERT INTO req_lines (id, codigo, orden_codigo, linea, interno, prioridad, cliente, product_id, unidades,
         fecha_entrega, observacion, estado, tipo, purchase_order_id, purchase_order_line_id, return_id, creada_por,
         version, created_at, updated_at, escritura_id)
       SELECT ?, ${codigoSql}, x.o, x.n, ?, ?, ?, ?, ?, ?, ?, 'nueva', ?, ?, ?, ?, ?, 1, ?, ?, ?
       FROM (SELECT ${u.orden.sql} AS o, ${u.linea.sql} AS n) AS x`;
  const parametros = [
    datos.id,
    ...(u.codigo === undefined ? [] : [u.codigo]),
    datos.interno ?? null,
    datos.prioridad,
    datos.cliente,
    datos.product_id,
    datos.unidades,
    datos.fecha_entrega,
    datos.observacion ?? null,
    datos.tipo,
    datos.purchase_order_id ?? null,
    datos.purchase_order_line_id ?? null,
    datos.return_id ?? null,
    ctx.actor.id,
    ctx.ahora,
    ctx.ahora,
    marca,
    ...u.orden.parametros,
    ...u.linea.parametros,
  ];
  return condicion === undefined
    ? ctx.db.prepare(sql).bind(...parametros)
    : sentenciaDependiente(ctx.db, `${sql} WHERE ${MARCADOR_CONDICION}`, parametros, condicion);
}

/** Ubicación de la línea `indice` (0 = primera) de una orden NUEVA cuya primera línea es `primeraId`. */
export function ubicacionEnOrdenNueva(primeraId: string, indice: number): UbicacionLinea {
  return indice === 0
    ? { orden: { sql: ORDEN_CODIGO_NUEVA, parametros: [] }, linea: { sql: '1', parametros: [] } }
    : {
        orden: {
          sql: '(SELECT orden_codigo FROM req_lines WHERE id = ?)',
          parametros: [primeraId],
        },
        linea: { sql: String(indice + 1), parametros: [] },
      };
}

/**
 * Crea líneas del requerimiento (manual o desde Excel), cada una con su auditoría. v3.5 (I1): las
 * líneas se agrupan en órdenes de producción — una orden por cliente y orden de compra — con código
 * `OP-0012` y líneas `OP-0012-1`, `OP-0012-2`…; con `ordenExistente` se agregan a esa orden
 * (mismo cliente). Una línea con código manual forma su propia orden.
 */
export async function crearLineas(
  ctx: Contexto,
  lineas: readonly EntradaLinea[],
  tipo: 'normal' | 'devolucion' = 'normal',
  returnId: string | null = null,
  ordenExistente?: string,
): Promise<PlanDeEscritura<{ ids: string[]; ya_registradas: boolean }>> {
  if (!tienePermiso(ctx.actor.rol, 'ordenes_produccion.gestionar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  const ids = lineas.map((l) => l.id);
  const { results: previas } = await ctx.db
    .prepare('SELECT id FROM req_lines WHERE id IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify(ids))
    .all<{ id: string }>();
  if (previas.length === lineas.length) {
    return planSinCambios({ ids, ya_registradas: true });
  }
  if (previas.length > 0) {
    throw new ErrorApi('ID_DUPLICADO', { entidad: 'req_lines', campos: ['id'] });
  }
  const { results: productos } = await ctx.db
    .prepare('SELECT id, activo FROM products WHERE id IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify(lineas.map((l) => l.product_id)))
    .all<{ id: string; activo: number }>();
  const activos = new Map(productos.map((p) => [p.id, p.activo]));
  for (const l of lineas) {
    if (activos.get(l.product_id) !== 1) {
      throw new ErrorApi('NO_ENCONTRADO', { campo: 'product_id', product_id: l.product_id });
    }
  }
  if (ordenExistente !== undefined) {
    const o = await ctx.db
      .prepare('SELECT cliente, tipo FROM req_lines WHERE orden_codigo = ? LIMIT 1')
      .bind(ordenExistente)
      .first<{ cliente: string; tipo: string }>();
    if (o === null) {
      throw new ErrorApi('NO_ENCONTRADO', { campo: 'orden_codigo' });
    }
    if (o.tipo !== tipo || lineas.some((l) => l.cliente !== o.cliente)) {
      throw new ErrorApi('LINEA_DE_OTRO_CLIENTE');
    }
  }
  // Una orden nueva por cliente y orden de compra (en el orden en que llegan).
  const primeraDelGrupo = new Map<string, string>();
  const cuenta = new Map<string, number>();
  const sentencias: D1PreparedStatement[] = [];
  for (const l of lineas) {
    const marca = nuevaMarca();
    const aplicada = porMarca('req_lines', { id: l.id }, marca);
    let u: UbicacionLinea;
    if (ordenExistente !== undefined) {
      u = {
        orden: { sql: '?', parametros: [ordenExistente] },
        linea: {
          sql: '(SELECT COALESCE(MAX(linea), 0) + 1 FROM req_lines WHERE orden_codigo = ?)',
          parametros: [ordenExistente],
        },
      };
    } else if (l.codigo !== undefined) {
      u = {
        orden: { sql: '?', parametros: [l.codigo] },
        linea: { sql: '1', parametros: [] },
        codigo: l.codigo,
      };
    } else {
      const grupo = `${l.cliente.toLowerCase()}|${l.purchase_order_id ?? ''}`;
      const primera = primeraDelGrupo.get(grupo) ?? l.id;
      primeraDelGrupo.set(grupo, primera);
      const n = cuenta.get(grupo) ?? 0;
      cuenta.set(grupo, n + 1);
      u = ubicacionEnOrdenNueva(primera, n);
    }
    sentencias.push(
      insertarLineaSql(
        ctx,
        u,
        {
          ...l,
          interno: l.interno ?? null,
          observacion: l.observacion ?? null,
          tipo,
          return_id: returnId,
        },
        marca,
      ),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'req_lines',
          entidad_id: l.id,
          accion: 'requerimiento.crear',
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          despues: {
            id: l.id,
            prioridad: l.prioridad,
            cliente: l.cliente,
            product_id: l.product_id,
            unidades: l.unidades,
            fecha_entrega: l.fecha_entrega,
            estado: 'nueva',
            tipo,
            purchase_order_id: l.purchase_order_id ?? null,
            purchase_order_line_id: l.purchase_order_line_id ?? null,
            return_id: returnId,
            creada_por: ctx.actor.id,
            version: 1,
            created_at: ctx.ahora,
          },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        aplicada,
      ),
    );
  }
  return {
    sentencias,
    principal: { indice: 0, cambiosEsperados: 1 },
    respuesta: { ids, ya_registradas: false },
  };
}

interface FilaBasica {
  id: string;
  codigo: string;
  prioridad: number;
  fecha_entrega: string;
  unidades: number;
  observacion: string | null;
  estado: string;
  version: number;
}

async function leerBasica(db: D1Database, id: string): Promise<FilaBasica> {
  const f = await db
    .prepare(
      'SELECT id, codigo, prioridad, fecha_entrega, unidades, observacion, estado, version FROM req_lines WHERE id = ?',
    )
    .bind(id)
    .first<FilaBasica>();
  if (f === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  return f;
}

/** Ajusta código (único, auditado), prioridad, fecha, unidades u observación de una línea no anulada. */
export async function ajustarLinea(
  ctx: Contexto,
  id: string,
  cambios: {
    codigo?: string | undefined;
    prioridad?: number | undefined;
    fecha_entrega?: string | undefined;
    unidades?: number | undefined;
    observacion?: string | undefined;
  },
): Promise<PlanDeEscritura<null>> {
  if (!tienePermiso(ctx.actor.rol, 'ordenes_produccion.gestionar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  const antes = await leerBasica(ctx.db, id);
  if (antes.estado === 'anulada') {
    throw new ErrorApi('ESTADO_ORDEN_INVALIDO', { estado: antes.estado });
  }
  const nuevo = {
    codigo: cambios.codigo ?? antes.codigo,
    prioridad: cambios.prioridad ?? antes.prioridad,
    fecha_entrega: cambios.fecha_entrega ?? antes.fecha_entrega,
    unidades: cambios.unidades ?? antes.unidades,
    observacion: cambios.observacion ?? antes.observacion,
  };
  const marca = nuevaMarca();
  return {
    sentencias: [
      ctx.db
        .prepare(
          `UPDATE req_lines SET codigo = ?, prioridad = ?, fecha_entrega = ?, unidades = ?, observacion = ?,
             version = version + 1, updated_at = ?, escritura_id = ?
           WHERE id = ? AND version = ? AND estado <> 'anulada'`,
        )
        .bind(
          nuevo.codigo,
          nuevo.prioridad,
          nuevo.fecha_entrega,
          nuevo.unidades,
          nuevo.observacion,
          ctx.ahora,
          marca,
          id,
          antes.version,
        ),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'req_lines',
          entidad_id: id,
          accion: 'requerimiento.ajustar',
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          antes: {
            codigo: antes.codigo,
            prioridad: antes.prioridad,
            fecha_entrega: antes.fecha_entrega,
            unidades: antes.unidades,
            observacion: antes.observacion,
            version: antes.version,
          },
          despues: { ...nuevo, version: antes.version + 1, updated_at: ctx.ahora },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        porMarca('req_lines', { id }, marca),
      ),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    respuesta: null,
  };
}

/** Anula una línea con motivo (nada se borra). */
export async function anularLinea(
  ctx: Contexto,
  id: string,
  motivo: string,
): Promise<PlanDeEscritura<null>> {
  if (!tienePermiso(ctx.actor.rol, 'ordenes_produccion.gestionar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  const antes = await leerBasica(ctx.db, id);
  if (antes.estado === 'anulada') {
    return planSinCambios(null);
  }
  const marca = nuevaMarca();
  return {
    sentencias: [
      ctx.db
        .prepare(
          `UPDATE req_lines SET estado = 'anulada', anulada_motivo = ?, version = version + 1, updated_at = ?, escritura_id = ?
           WHERE id = ? AND version = ? AND estado <> 'anulada'`,
        )
        .bind(motivo, ctx.ahora, marca, id, antes.version),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'req_lines',
          entidad_id: id,
          accion: 'requerimiento.anular',
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          antes: { estado: antes.estado, version: antes.version },
          despues: {
            estado: 'anulada',
            anulada_motivo: motivo,
            version: antes.version + 1,
            updated_at: ctx.ahora,
          },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        porMarca('req_lines', { id }, marca),
      ),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    respuesta: null,
  };
}

export interface ResultadoImpresion {
  lote: { id: string; numero: number; formato: string } | null;
  copia: boolean;
  lineas: LineaRequerimiento[];
}

/**
 * Impresión o descarga (V1, ADR 0059). Por defecto trae solo las líneas "nueva" y las pasa a "activa"
 * con su lote, en un único `db.batch()` con su auditoría: la guarda `estado = 'nueva'` del UPDATE
 * hace que dos descargas simultáneas no puedan sacar la misma línea. Con `copiaDeLote` solo relee
 * las del lote (marcadas COPIA) sin cambiar nada.
 */
export async function imprimirLineas(
  ctx: Contexto,
  formato: 'pdf' | 'excel',
  copiaDeLote?: number,
): Promise<ResultadoImpresion> {
  if (!tienePermiso(ctx.actor.rol, 'ordenes_produccion.gestionar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  if (copiaDeLote !== undefined) {
    const lote = await ctx.db
      .prepare('SELECT id, numero, formato FROM print_batches WHERE numero = ?')
      .bind(copiaDeLote)
      .first<{ id: string; numero: number; formato: string }>();
    if (lote === null) {
      throw new ErrorApi('NO_ENCONTRADO');
    }
    const todas = await listarLineas(ctx.db, ctx.ahora);
    const ids = await ctx.db
      .prepare('SELECT id FROM req_lines WHERE lote_id = ?')
      .bind(lote.id)
      .all<{ id: string }>();
    const set = new Set(ids.results.map((r) => r.id));
    return { lote, copia: true, lineas: todas.filter((l) => set.has(l.id)) };
  }
  const nuevas = await ctx.db
    .prepare("SELECT id FROM req_lines WHERE estado = 'nueva' ORDER BY created_at, id")
    .all<{ id: string }>();
  if (nuevas.results.length === 0) {
    return { lote: null, copia: false, lineas: [] };
  }
  const loteId = crypto.randomUUID();
  const marca = nuevaMarca();
  const ids = JSON.stringify(nuevas.results.map((r) => r.id));
  await ctx.db.batch([
    ctx.db
      .prepare(
        `INSERT INTO print_batches (id, numero, formato, creado_por, cantidad, created_at)
         VALUES (?, (SELECT COALESCE(MAX(numero), 0) + 1 FROM print_batches), ?, ?, 0, ?)`,
      )
      .bind(loteId, formato, ctx.actor.id, ctx.ahora),
    ctx.db
      .prepare(
        `UPDATE req_lines SET estado = 'activa', lote_id = ?, lote_at = ?, lote_por = ?,
           version = version + 1, updated_at = ?, escritura_id = ?
         WHERE estado = 'nueva' AND id IN (SELECT value FROM json_each(?))`,
      )
      .bind(loteId, ctx.ahora, ctx.actor.id, ctx.ahora, marca, ids),
    ctx.db
      .prepare(
        'UPDATE print_batches SET cantidad = (SELECT count(*) FROM req_lines WHERE lote_id = ?) WHERE id = ?',
      )
      .bind(loteId, loteId),
    auditoriaDeImpresionDeRequerimiento(ctx, { loteId, marca }),
  ]);
  const lote = await ctx.db
    .prepare('SELECT id, numero, formato FROM print_batches WHERE id = ?')
    .bind(loteId)
    .first<{ id: string; numero: number; formato: string }>();
  const ids2 = await ctx.db
    .prepare('SELECT id FROM req_lines WHERE lote_id = ?')
    .bind(loteId)
    .all<{ id: string }>();
  const set = new Set(ids2.results.map((r) => r.id));
  return {
    lote,
    copia: false,
    lineas: (await listarLineas(ctx.db, ctx.ahora)).filter((l) => set.has(l.id)),
  };
}
