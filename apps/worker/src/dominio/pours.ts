// Colada v3 (ADR 0051, 0054–0057): el supervisor registra la carga y lo producido por producto, la
// cierra (o el sistema al terminar el día en hora de Bogotá) y el coordinador decide el inventario:
// aprobar, reproceso, rechazo o devolverla por error de datos. Cifras derivadas, nada se borra.
//
// Cada escritura lleva su auditoría en el mismo `db.batch()`. La principal de cada plan es un UPDATE
// (o INSERT) con guarda de versión: dos peticiones simultáneas sobre el mismo estado no pueden
// aplicar las dos. Los triggers de la migración 0017 son la defensa en profundidad.

import {
  diaBogota,
  eficienciasColada,
  netoKg,
  type RegistrarPour,
  tienePermiso,
} from '@catmetal/shared';
import {
  MARCADOR_CONDICION,
  nuevaMarca,
  porMarca,
  sentenciaAuditoriaCondicional,
  sentenciaDependiente,
} from '../auditoria/auditar';
import { ErrorApi } from '../errores';
import type { Contexto } from './contexto';
import { planSinCambios, type PlanDeEscritura } from './plan';

export interface FilaPour {
  id: string;
  fecha: string;
  numero: number;
  cuba: string;
  familia: string;
  clase: string;
  sinterizacion: number;
  campana: number;
  estado: 'abierta' | 'cerrada';
  aprobacion: 'pendiente' | 'aprobada' | 'devuelta';
  observacion: string | null;
  motivo_devolucion: string | null;
  registrada_por: string;
  cerrada_at: string | null;
  aprobada_at: string | null;
  correccion_pendiente: number;
  /** v3.4 (H7): el administrador la reabrió para que el supervisor pida la corrección fuera del mes. */
  reabierta_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface RenglonPour {
  id: string;
  product_id: string;
  codigo: string;
  descripcion: string;
  clase_producto: string | null;
  peso_kg: number;
  buenas: number;
  malas: number;
  aprobadas: number;
  en_reproceso: number;
  rechazadas: number;
  pendientes: number;
  kg_buenos: number;
  kg_malos: number;
}

export interface DetallePour extends FilaPour {
  identificador: string;
  bruto_kg: number;
  cargas: {
    id: string;
    tipo: string;
    clave: string;
    nombre: string | null;
    cantidad: number;
    unidad: string;
  }[];
  renglones: RenglonPour[];
  neto_bueno_kg: number;
  neto_malo_kg: number;
  eficiencia_buenas_pct: number | null;
  eficiencia_total_pct: number | null;
}

export interface ResultadoPour {
  pour: DetallePour;
  ya_registrada: boolean;
}

const COLUMNAS_POUR =
  'id, fecha, numero, cuba, familia, clase, sinterizacion, campana, estado, aprobacion, observacion, motivo_devolucion, registrada_por, cerrada_at, aprobada_at, correccion_pendiente, reabierta_at, version, created_at, updated_at';

/** Identificador legible: fecha + número del día (07/12/2026 · C3). */
export function identificadorPour(fecha: string, numero: number): string {
  const [a, m, d] = fecha.split('-');
  return `${d ?? ''}/${m ?? ''}/${a ?? ''} · C${String(numero)}`;
}

interface FilaRenglon {
  id: string;
  product_id: string;
  codigo: string;
  descripcion: string;
  clase_producto: string | null;
  peso_kg: number;
  buenas: number;
  malas: number;
  aprobar: number;
  reproceso: number;
  rechazo: number;
  recuperar: number;
  r2r: number;
}

const SELECT_RENGLONES = `SELECT i.id, i.product_id, p.codigo, p.descripcion, i.clase_producto, i.peso_kg, i.buenas, i.malas,
    COALESCE(SUM(CASE WHEN d.tipo = 'aprobar' THEN d.piezas END), 0) AS aprobar,
    COALESCE(SUM(CASE WHEN d.tipo = 'reproceso' THEN d.piezas END), 0) AS reproceso,
    COALESCE(SUM(CASE WHEN d.tipo = 'rechazo' THEN d.piezas END), 0) AS rechazo,
    COALESCE(SUM(CASE WHEN d.tipo = 'recuperar' THEN d.piezas END), 0) AS recuperar,
    COALESCE(SUM(CASE WHEN d.tipo = 'reproceso_a_rechazo' THEN d.piezas END), 0) AS r2r
  FROM pour_items AS i JOIN products AS p ON p.id = i.product_id
  LEFT JOIN pour_decisions AS d ON d.item_id = i.id`;

export function renglonDe(f: FilaRenglon): RenglonPour {
  return {
    id: f.id,
    product_id: f.product_id,
    codigo: f.codigo,
    descripcion: f.descripcion,
    clase_producto: f.clase_producto,
    peso_kg: f.peso_kg,
    buenas: f.buenas,
    malas: f.malas,
    aprobadas: f.aprobar + f.recuperar,
    en_reproceso: f.reproceso - f.recuperar - f.r2r,
    rechazadas: f.rechazo + f.r2r,
    pendientes: f.buenas - f.aprobar - f.reproceso - f.rechazo,
    kg_buenos: netoKg(f.buenas, f.peso_kg),
    kg_malos: netoKg(f.malas, f.peso_kg),
  };
}

export async function leerRenglones(db: D1Database, pourId: string): Promise<RenglonPour[]> {
  const { results } = await db
    .prepare(`${SELECT_RENGLONES} WHERE i.pour_id = ? GROUP BY i.id ORDER BY i.created_at, i.id`)
    .bind(pourId)
    .all<FilaRenglon>();
  return results.map(renglonDe);
}

export async function leerPour(db: D1Database, id: string): Promise<DetallePour | null> {
  const fila = await db
    .prepare(`SELECT ${COLUMNAS_POUR} FROM pours WHERE id = ?`)
    .bind(id)
    .first<FilaPour>();
  if (fila === null) {
    return null;
  }
  const { results: cargas } = await db
    .prepare(
      // v3.4 (H7): una carga anulada por una corrección aprobada ya no cuenta.
      'SELECT id, tipo, clave, nombre, cantidad, unidad FROM pour_charges WHERE pour_id = ? AND anulada = 0 ORDER BY created_at, id',
    )
    .bind(id)
    .all<DetallePour['cargas'][number]>();
  const renglones = await leerRenglones(db, id);
  const bruto = cargas.filter((c) => c.tipo === 'material').reduce((a, c) => a + c.cantidad, 0);
  // Las piezas rechazadas (definitivo) restan del neto bueno; las malas del supervisor son aparte.
  const netoBueno = renglones.reduce(
    (a, r) => a + netoKg(Math.max(0, r.buenas - r.rechazadas), r.peso_kg),
    0,
  );
  const netoMalo = renglones.reduce((a, r) => a + r.kg_malos, 0);
  const ef = eficienciasColada(bruto, netoBueno, netoMalo);
  return {
    ...fila,
    identificador: identificadorPour(fila.fecha, fila.numero),
    bruto_kg: ef.bruto_kg,
    cargas,
    renglones,
    neto_bueno_kg: ef.neto_bueno_kg,
    neto_malo_kg: ef.neto_malo_kg,
    eficiencia_buenas_pct: ef.eficiencia_buenas_pct,
    eficiencia_total_pct: ef.eficiencia_total_pct,
  };
}

export async function listarPours(
  db: D1Database,
  filtros: { fecha?: string; aprobacion?: string; estado?: string },
): Promise<DetallePour[]> {
  const condiciones: string[] = [];
  const params: string[] = [];
  for (const [col, v] of [
    ['fecha', filtros.fecha],
    ['aprobacion', filtros.aprobacion],
    ['estado', filtros.estado],
  ] as const) {
    if (v !== undefined) {
      condiciones.push(`${col} = ?`);
      params.push(v);
    }
  }
  const { results } = await db
    .prepare(
      `SELECT id FROM pours ${condiciones.length > 0 ? `WHERE ${condiciones.join(' AND ')}` : ''}
       ORDER BY fecha DESC, numero DESC LIMIT 200`,
    )
    .bind(...params)
    .all<{ id: string }>();
  const salida: DetallePour[] = [];
  for (const { id } of results) {
    const p = await leerPour(db, id);
    if (p !== null) {
      salida.push(p);
    }
  }
  return salida;
}

/** ¿La etapa está encendida por el administrador? */
export async function etapaActiva(db: D1Database, etapa: string): Promise<boolean> {
  const f = await db
    .prepare('SELECT activa FROM stage_switches WHERE etapa = ?')
    .bind(etapa)
    .first<{ activa: number }>();
  return f?.activa === 1;
}

interface ProductoColada {
  id: string;
  peso_kg: number | null;
  clase: string | null;
  activo: number;
}

async function productosDe(
  db: D1Database,
  ids: readonly string[],
): Promise<Map<string, ProductoColada>> {
  const { results } = await db
    .prepare(
      'SELECT id, peso_kg, clase, activo FROM products WHERE id IN (SELECT value FROM json_each(?))',
    )
    .bind(JSON.stringify(ids))
    .all<ProductoColada>();
  return new Map(results.map((p) => [p.id, p]));
}

function datosPour(p: {
  id: string;
  fecha: string;
  numero?: number;
  cuba: string;
  familia: string;
  clase: string;
}) {
  return p;
}

/** Las cargas (salvo «adicional») son del catálogo de la familia, con su unidad (V2). */
export async function validarCargas(
  db: D1Database,
  familia: string,
  cargas: readonly { tipo: string; clave: string; unidad: string }[],
): Promise<void> {
  for (const c of cargas) {
    if (c.tipo === 'adicional') {
      continue;
    }
    const ok = await db
      .prepare(
        'SELECT unidad FROM catalog_items WHERE tipo = ? AND clave = ? AND familia = ? AND activo = 1',
      )
      .bind(c.tipo, c.clave, familia)
      .first<{ unidad: string }>();
    if (ok === null || ok.unidad !== c.unidad) {
      throw new ErrorApi('CARGA_NO_VALIDA', { tipo: c.tipo, clave: c.clave });
    }
  }
}

/** `POST /pours` y mutación `colada3.registrar` (idempotente por `id`). */
export async function registrarPour(
  ctx: Contexto,
  entrada: RegistrarPour,
): Promise<PlanDeEscritura<ResultadoPour>> {
  if (!tienePermiso(ctx.actor.rol, 'produccion.reportar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  const previa = await leerPour(ctx.db, entrada.id);
  if (previa !== null) {
    if (previa.registrada_por !== ctx.actor.id) {
      throw new ErrorApi('ID_DUPLICADO', { entidad: 'pours', campos: ['id'] });
    }
    return planSinCambios({ pour: previa, ya_registrada: true });
  }
  if (!(await etapaActiva(ctx.db, 'fundicion'))) {
    throw new ErrorApi('ETAPA_APAGADA', { etapa: 'fundicion' });
  }

  // Catálogos: la clase es de la familia y las cargas, de la familia de la colada (V2).
  const clase = await ctx.db
    .prepare(
      "SELECT 1 AS x FROM catalog_items WHERE tipo='clase' AND clave=? AND familia=? AND activo=1",
    )
    .bind(entrada.clase, entrada.familia)
    .first();
  if (clase === null) {
    throw new ErrorApi('CLASE_NO_ES_DE_FAMILIA', {
      clase: entrada.clase,
      familia: entrada.familia,
    });
  }
  const cuba = await ctx.db
    .prepare("SELECT 1 AS x FROM catalog_items WHERE tipo='cuba' AND clave=? AND activo=1")
    .bind(entrada.cuba)
    .first();
  if (cuba === null) {
    throw new ErrorApi('CUBA_NO_VALIDA', { cuba: entrada.cuba });
  }
  await validarCargas(ctx.db, entrada.familia, entrada.cargas);
  const productos = await productosDe(
    ctx.db,
    entrada.renglones.map((r) => r.product_id),
  );
  for (const r of entrada.renglones) {
    const p = productos.get(r.product_id);
    if (p === undefined) {
      throw new ErrorApi('NO_ENCONTRADO', { campo: 'product_id', product_id: r.product_id });
    }
    if (p.peso_kg === null) {
      throw new ErrorApi('PESO_PRODUCTO_NO_DEFINIDO', { product_id: r.product_id });
    }
  }

  const fecha = diaBogota(ctx.ahora);
  const marca = nuevaMarca();
  const aplicada = porMarca('pours', { id: entrada.id }, marca);
  const sentencias: D1PreparedStatement[] = [
    ctx.db
      .prepare(
        `INSERT INTO pours (id, fecha, numero, cuba, familia, clase, sinterizacion, campana, estado, aprobacion,
           observacion, registrada_por, client_created_at, server_received_at, version, created_at, updated_at, escritura_id)
         VALUES (?, ?, (SELECT COALESCE(MAX(numero), 0) + 1 FROM pours WHERE fecha = ?), ?, ?, ?, ?,
           CASE WHEN ? = 1 THEN (SELECT COALESCE(MAX(campana), 0) + 1 FROM pours WHERE cuba = ?)
                ELSE COALESCE((SELECT MAX(campana) FROM pours WHERE cuba = ?), 1) END,
           'abierta', 'pendiente', ?, ?, ?, ?, 1, ?, ?, ?)`,
      )
      .bind(
        entrada.id,
        fecha,
        fecha,
        entrada.cuba,
        entrada.familia,
        entrada.clase,
        entrada.sinterizacion ? 1 : 0,
        entrada.sinterizacion ? 1 : 0,
        entrada.cuba,
        entrada.cuba,
        entrada.observacion ?? null,
        ctx.actor.id,
        entrada.client_created_at,
        ctx.ahora,
        ctx.ahora,
        ctx.ahora,
        marca,
      ),
    sentenciaAuditoriaCondicional(
      ctx.db,
      {
        entidad: 'pours',
        entidad_id: entrada.id,
        accion: 'colada3.registrar',
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        despues: datosPour({
          id: entrada.id,
          fecha,
          cuba: entrada.cuba,
          familia: entrada.familia,
          clase: entrada.clase,
        }),
        client_at: entrada.client_created_at,
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      },
      aplicada,
    ),
  ];
  for (const c of entrada.cargas) {
    const id = crypto.randomUUID();
    sentencias.push(
      sentenciaDependiente(
        ctx.db,
        `INSERT INTO pour_charges (id, pour_id, tipo, clave, nombre, cantidad, unidad, created_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE ${MARCADOR_CONDICION}`,
        [id, entrada.id, c.tipo, c.clave, c.nombre ?? null, c.cantidad, c.unidad, ctx.ahora],
        aplicada,
      ),
    );
  }
  for (const r of entrada.renglones) {
    const p = productos.get(r.product_id);
    sentencias.push(
      sentenciaDependiente(
        ctx.db,
        `INSERT INTO pour_items (id, pour_id, product_id, buenas, malas, peso_kg, clase_producto, created_at, updated_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${MARCADOR_CONDICION}`,
        [
          r.id,
          entrada.id,
          r.product_id,
          r.buenas,
          r.malas,
          p?.peso_kg ?? 0,
          p?.clase ?? null,
          ctx.ahora,
          ctx.ahora,
        ],
        aplicada,
      ),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'pour_items',
          entidad_id: r.id,
          accion: 'colada3.renglon',
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          despues: {
            id: r.id,
            pour_id: entrada.id,
            product_id: r.product_id,
            buenas: r.buenas,
            malas: r.malas,
            peso_kg: p?.peso_kg ?? 0,
          },
          client_at: entrada.client_created_at,
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        aplicada,
      ),
    );
  }
  const respuestaCargas = entrada.cargas.map((c) => ({
    id: '',
    tipo: c.tipo,
    clave: c.clave,
    nombre: c.nombre ?? null,
    cantidad: c.cantidad,
    unidad: c.unidad,
  }));
  return {
    sentencias,
    principal: { indice: 0, cambiosEsperados: 1 },
    aplicada,
    // La respuesta real se relee tras ejecutar (la ruta usa `leerPour`); aquí solo el esqueleto.
    respuesta: {
      pour: {
        id: entrada.id,
        fecha,
        numero: 0,
        cuba: entrada.cuba,
        familia: entrada.familia,
        clase: entrada.clase,
        sinterizacion: entrada.sinterizacion ? 1 : 0,
        campana: 0,
        estado: 'abierta',
        aprobacion: 'pendiente',
        observacion: entrada.observacion ?? null,
        motivo_devolucion: null,
        registrada_por: ctx.actor.id,
        cerrada_at: null,
        aprobada_at: null,
        correccion_pendiente: 0,
        reabierta_at: null,
        version: 1,
        created_at: ctx.ahora,
        updated_at: ctx.ahora,
        identificador: '',
        bruto_kg: 0,
        cargas: respuestaCargas,
        renglones: [],
        neto_bueno_kg: 0,
        neto_malo_kg: 0,
        eficiencia_buenas_pct: null,
        eficiencia_total_pct: null,
      },
      ya_registrada: false,
    },
  };
}

async function exigirPour(db: D1Database, id: string): Promise<FilaPour> {
  const f = await db
    .prepare(`SELECT ${COLUMNAS_POUR} FROM pours WHERE id = ?`)
    .bind(id)
    .first<FilaPour>();
  if (f === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  return f;
}

/** Cambia de estado una colada con guarda de versión y deja su auditoría (batch único). */
function planEstado(
  ctx: Contexto,
  antes: FilaPour,
  sets: string,
  valores: (string | number | null)[],
  accion: string,
  despues: Record<string, string | number | null>,
  extra: D1PreparedStatement[] = [],
  porSistema = false,
  marcaDada?: string,
): PlanDeEscritura<null> {
  const marca = marcaDada ?? nuevaMarca();
  const aplicada = porMarca('pours', { id: antes.id }, marca);
  return {
    sentencias: [
      ctx.db
        .prepare(
          `UPDATE pours SET ${sets}, version = version + 1, updated_at = ?, escritura_id = ?
           WHERE id = ? AND version = ?`,
        )
        .bind(...valores, ctx.ahora, marca, antes.id, antes.version),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'pours',
          entidad_id: antes.id,
          accion,
          actor_id: porSistema ? null : ctx.actor.id,
          device_id: porSistema ? null : ctx.deviceId,
          antes: { estado: antes.estado, aprobacion: antes.aprobacion, version: antes.version },
          despues: { ...despues, version: antes.version + 1, updated_at: ctx.ahora },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        aplicada,
      ),
      ...extra,
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    aplicada,
    respuesta: null,
  };
}

/**
 * `POST /pours/:id/close`: el supervisor cierra la colada (solo lectura desde ahí). v3.4 (H9): sin
 * piezas solo se cierra marcando «Colada sin piezas buenas» con observación (todo queda como pérdida).
 */
export async function cerrarPour(
  ctx: Contexto,
  id: string,
  cierre: { sin_piezas?: boolean | undefined; observacion?: string | undefined } = {},
): Promise<PlanDeEscritura<null>> {
  if (!tienePermiso(ctx.actor.rol, 'produccion.reportar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  const p = await exigirPour(ctx.db, id);
  if (p.estado === 'cerrada') {
    return planSinCambios(null);
  }
  const n = await ctx.db
    .prepare('SELECT count(*) AS n FROM pour_items WHERE pour_id = ?')
    .bind(id)
    .first<{ n: number }>();
  const sinPiezas = (n?.n ?? 0) === 0;
  const observacion = cierre.observacion ?? '';
  if (sinPiezas && (cierre.sin_piezas !== true || observacion === '')) {
    throw new ErrorApi('COLADA_SIN_PIEZAS');
  }
  // Sin piezas no hay nada que aprobar: queda aprobada al cerrar.
  const aprobacion = sinPiezas ? 'aprobada' : 'pendiente';
  return planEstado(
    ctx,
    p,
    "estado = 'cerrada', aprobacion = ?, cerrada_at = ?, cerrada_por = ?, aprobada_at = CASE WHEN ? = 'aprobada' THEN ? ELSE NULL END, motivo_devolucion = NULL, observacion = CASE WHEN ? = '' THEN observacion ELSE ? END",
    [aprobacion, ctx.ahora, ctx.actor.id, aprobacion, ctx.ahora, observacion, observacion],
    'colada3.cerrar',
    {
      estado: 'cerrada',
      aprobacion,
      cerrada_at: ctx.ahora,
      cerrada_por: ctx.actor.id,
      ...(sinPiezas ? { sin_piezas: 1, observacion } : {}),
    },
  );
}

/**
 * Cierre automático al terminar el día de Bogotá (V4): coladas abiertas de días anteriores. v3.4
 * (H9): una colada sin piezas NO se cierra; queda abierta y marcada («colada sin piezas de ayer»).
 */
export async function cerrarVencidas(db: D1Database, ahora: string): Promise<number> {
  const hoy = diaBogota(ahora);
  const { results } = await db
    .prepare("SELECT id FROM pours WHERE estado = 'abierta' AND fecha < ?")
    .bind(hoy)
    .all<{ id: string }>();
  let cerradas = 0;
  for (const { id } of results) {
    const p = await exigirPour(db, id);
    const n = await db
      .prepare('SELECT count(*) AS n FROM pour_items WHERE pour_id = ?')
      .bind(id)
      .first<{ n: number }>();
    if ((n?.n ?? 0) === 0) {
      continue;
    }
    const aprobacion = 'pendiente';
    const ctx = {
      db,
      actor: { id: p.registrada_por, rol: 'supervisor' as const },
      deviceId: '',
      ahora,
      alertaReloj: false,
    } satisfies Contexto;
    const plan = planEstado(
      ctx,
      p,
      "estado = 'cerrada', aprobacion = ?, cerrada_at = ?, aprobada_at = CASE WHEN ? = 'aprobada' THEN ? ELSE NULL END",
      [aprobacion, ahora, aprobacion, ahora],
      'colada3.cerrar_auto',
      { estado: 'cerrada', aprobacion, cerrada_at: ahora },
      [],
      true,
    );
    const r = await db.batch(plan.sentencias);
    if (r[0] !== undefined && r[0].meta.changes === 1) {
      cerradas += 1;
    }
  }
  return cerradas;
}

/** Edita buenas/malas de los renglones de una colada abierta o devuelta (solo su autor). */
export async function editarRenglones(
  ctx: Contexto,
  id: string,
  renglones: readonly { id: string; product_id: string; buenas: number; malas: number }[],
  observacion: string | undefined,
): Promise<PlanDeEscritura<null>> {
  if (!tienePermiso(ctx.actor.rol, 'produccion.reportar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  const p = await exigirPour(ctx.db, id);
  if (p.estado !== 'abierta') {
    throw new ErrorApi('COLADA_CERRADA');
  }
  if (p.registrada_por !== ctx.actor.id) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  const existentes = new Map((await leerRenglones(ctx.db, id)).map((r) => [r.id, r] as const));
  const productos = await productosDe(
    ctx.db,
    renglones.map((r) => r.product_id),
  );
  const extra: D1PreparedStatement[] = [];
  const marca = nuevaMarca();
  const aplicada = porMarca('pours', { id }, marca);
  for (const r of renglones) {
    const actual = existentes.get(r.id);
    if (actual !== undefined) {
      if (actual.product_id !== r.product_id) {
        throw new ErrorApi('VALIDACION', { campo: 'product_id' });
      }
      extra.push(
        sentenciaDependiente(
          ctx.db,
          `UPDATE pour_items SET buenas = ?, malas = ?, updated_at = ? WHERE id = ? AND ${MARCADOR_CONDICION}`,
          [r.buenas, r.malas, ctx.ahora, r.id],
          aplicada,
        ),
        sentenciaAuditoriaCondicional(
          ctx.db,
          {
            entidad: 'pour_items',
            entidad_id: r.id,
            accion: 'colada3.renglon_editar',
            actor_id: ctx.actor.id,
            device_id: ctx.deviceId,
            antes: { buenas: actual.buenas, malas: actual.malas },
            despues: { buenas: r.buenas, malas: r.malas, updated_at: ctx.ahora },
            server_at: ctx.ahora,
            alerta_reloj: ctx.alertaReloj,
          },
          aplicada,
        ),
      );
    } else {
      const prod = productos.get(r.product_id);
      if (prod === undefined || prod.peso_kg === null) {
        throw new ErrorApi('PESO_PRODUCTO_NO_DEFINIDO', { product_id: r.product_id });
      }
      extra.push(
        sentenciaDependiente(
          ctx.db,
          `INSERT INTO pour_items (id, pour_id, product_id, buenas, malas, peso_kg, clase_producto, created_at, updated_at)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${MARCADOR_CONDICION}`,
          [
            r.id,
            id,
            r.product_id,
            r.buenas,
            r.malas,
            prod.peso_kg,
            prod.clase,
            ctx.ahora,
            ctx.ahora,
          ],
          aplicada,
        ),
        sentenciaAuditoriaCondicional(
          ctx.db,
          {
            entidad: 'pour_items',
            entidad_id: r.id,
            accion: 'colada3.renglon',
            actor_id: ctx.actor.id,
            device_id: ctx.deviceId,
            despues: {
              id: r.id,
              pour_id: id,
              product_id: r.product_id,
              buenas: r.buenas,
              malas: r.malas,
            },
            server_at: ctx.ahora,
            alerta_reloj: ctx.alertaReloj,
          },
          aplicada,
        ),
      );
    }
  }
  return {
    sentencias: [
      ctx.db
        .prepare(
          `UPDATE pours SET observacion = COALESCE(?, observacion), version = version + 1, updated_at = ?, escritura_id = ?
           WHERE id = ? AND version = ? AND estado = 'abierta'`,
        )
        .bind(observacion ?? null, ctx.ahora, marca, id, p.version),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'pours',
          entidad_id: id,
          accion: 'colada3.editar',
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          despues: { version: p.version + 1, updated_at: ctx.ahora },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        aplicada,
      ),
      ...extra,
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    aplicada,
    respuesta: null,
  };
}

/** El coordinador devuelve una colada por error de datos (solo si aún no decidió nada). */
export async function devolverPour(
  ctx: Contexto,
  id: string,
  motivo: string,
): Promise<PlanDeEscritura<null>> {
  if (!tienePermiso(ctx.actor.rol, 'ordenes_produccion.gestionar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  const p = await exigirPour(ctx.db, id);
  if (p.estado !== 'cerrada') {
    throw new ErrorApi('COLADA_NO_CERRADA');
  }
  if (p.aprobacion === 'aprobada') {
    throw new ErrorApi('COLADA_YA_APROBADA');
  }
  const d = await ctx.db
    .prepare(
      'SELECT count(*) AS n FROM pour_decisions d JOIN pour_items i ON i.id = d.item_id WHERE i.pour_id = ?',
    )
    .bind(id)
    .first<{ n: number }>();
  if ((d?.n ?? 0) > 0) {
    throw new ErrorApi('COLADA_YA_APROBADA', { motivo: 'ya tiene decisiones' });
  }
  return planEstado(
    ctx,
    p,
    "estado = 'abierta', aprobacion = 'devuelta', motivo_devolucion = ?, cerrada_at = NULL",
    [motivo],
    'colada3.devolver',
    { estado: 'abierta', aprobacion: 'devuelta', motivo_devolucion: motivo },
  );
}

export interface EntradaDecision {
  id: string;
  item_id: string;
  tipo: 'aprobar' | 'reproceso' | 'rechazo' | 'recuperar' | 'reproceso_a_rechazo';
  piezas: number;
  motivo?: string | undefined;
}

/** Costo de producción por kg vigente en la fecha de la colada (cost_catalog). */
async function costoVigente(
  db: D1Database,
  familia: string,
  clase: string,
  fecha: string,
): Promise<number | null> {
  const f = await db
    .prepare(
      `SELECT costo_kg FROM cost_catalog WHERE familia = ? AND clase = ? AND vigente_desde <= ?
       ORDER BY vigente_desde DESC LIMIT 1`,
    )
    .bind(familia, clase, fecha)
    .first<{ costo_kg: number }>();
  return f?.costo_kg ?? null;
}

/** El coordinador decide el inventario de una colada cerrada (V3b). */
export async function decidirPour(
  ctx: Contexto,
  id: string,
  decisiones: readonly EntradaDecision[],
): Promise<PlanDeEscritura<null>> {
  if (!tienePermiso(ctx.actor.rol, 'ordenes_produccion.gestionar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  const p = await exigirPour(ctx.db, id);
  if (p.estado !== 'cerrada') {
    throw new ErrorApi('COLADA_NO_CERRADA');
  }
  const renglones = new Map((await leerRenglones(ctx.db, id)).map((r) => [r.id, r] as const));
  // Simula las decisiones en orden con las mismas reglas de los triggers (mensajes claros).
  const pend = new Map<string, number>();
  const repro = new Map<string, number>();
  for (const r of renglones.values()) {
    pend.set(r.id, r.pendientes);
    repro.set(r.id, r.en_reproceso);
  }
  const marca = nuevaMarca();
  const aplicada = porMarca('pours', { id }, marca);
  const extra: D1PreparedStatement[] = [];
  for (const d of decisiones) {
    const r = renglones.get(d.item_id);
    if (r === undefined) {
      throw new ErrorApi('NO_ENCONTRADO', { campo: 'item_id' });
    }
    if (d.tipo === 'aprobar' || d.tipo === 'reproceso' || d.tipo === 'rechazo') {
      if (d.piezas > (pend.get(d.item_id) ?? 0)) {
        throw new ErrorApi('PIEZAS_PENDIENTES_INSUFICIENTES', { producto: r.codigo });
      }
      pend.set(d.item_id, (pend.get(d.item_id) ?? 0) - d.piezas);
      if (d.tipo === 'reproceso') {
        repro.set(d.item_id, (repro.get(d.item_id) ?? 0) + d.piezas);
      }
    } else {
      if (d.piezas > (repro.get(d.item_id) ?? 0)) {
        throw new ErrorApi('PIEZAS_EN_REPROCESO_INSUFICIENTES', { producto: r.codigo });
      }
      repro.set(d.item_id, (repro.get(d.item_id) ?? 0) - d.piezas);
    }
    if (d.tipo !== 'aprobar' && d.tipo !== 'recuperar' && (d.motivo ?? '') === '') {
      throw new ErrorApi('VALIDACION', { campo: 'motivo', mensaje: 'El motivo es obligatorio.' });
    }
    const costo =
      d.tipo === 'reproceso'
        ? await costoVigente(ctx.db, p.familia, r.clase_producto ?? p.clase, p.fecha)
        : null;
    extra.push(
      sentenciaDependiente(
        ctx.db,
        `INSERT INTO pour_decisions (id, item_id, tipo, piezas, motivo, costo_kg, decidida_por, created_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE ${MARCADOR_CONDICION}`,
        [d.id, d.item_id, d.tipo, d.piezas, d.motivo ?? null, costo, ctx.actor.id, ctx.ahora],
        aplicada,
      ),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'pour_decisions',
          entidad_id: d.id,
          accion: `inventario.${d.tipo}`,
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          despues: {
            id: d.id,
            item_id: d.item_id,
            tipo: d.tipo,
            piezas: d.piezas,
            motivo: d.motivo ?? null,
            costo_kg: costo,
            decidida_por: ctx.actor.id,
            created_at: ctx.ahora,
          },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        aplicada,
      ),
    );
  }
  const quedaPendiente = [...pend.values()].some((n) => n > 0);
  const aprobada = !quedaPendiente && p.aprobacion === 'pendiente';
  // La colada queda aprobada cuando ya no queda ninguna pieza buena pendiente de decidir.
  const plan = planEstado(
    ctx,
    p,
    aprobada
      ? "aprobacion = 'aprobada', aprobada_por = ?, aprobada_at = ?"
      : 'aprobada_por = aprobada_por',
    aprobada ? [ctx.actor.id, ctx.ahora] : [],
    aprobada ? 'colada3.aprobar' : 'colada3.decidir',
    aprobada
      ? { aprobacion: 'aprobada', aprobada_por: ctx.actor.id, aprobada_at: ctx.ahora }
      : { estado: p.estado },
    extra,
    false,
    marca,
  );
  return plan;
}
