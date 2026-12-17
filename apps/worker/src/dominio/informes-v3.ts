// Indicadores del día e informes v3 (V1b, V3b, V3c, V5; ADR 0056, 0058, 0060). Todo derivado de las
// coladas: nada se guarda. Cada pieza cuenta en la clase de SU producto; el bruto (y el consumo de
// cada material) se reparte en proporción al neto. Los informes del administrador usan solo coladas
// aprobadas y marcan las que tienen una corrección pendiente.

import { costoPorKg, diaBogota, netoKg, redondear, repartoPorClase } from '@catmetal/shared';
import { listarLineas } from './requerimiento';

interface FilaPourInf {
  id: string;
  fecha: string;
  numero: number;
  cuba: string;
  familia: string;
  clase: string;
  sinterizacion: number;
  campana: number;
  estado: string;
  aprobacion: string;
  correccion_pendiente: number;
}
interface FilaItemInf {
  id: string;
  pour_id: string;
  product_id: string;
  codigo: string;
  clase_producto: string | null;
  peso_kg: number;
  buenas: number;
  malas: number;
  aprobar: number;
  reproceso: number;
  rechazo: number;
  recuperar: number;
  r2r: number;
  costo: number;
}
interface FilaCarga {
  pour_id: string;
  tipo: string;
  clave: string;
  nombre: string | null;
  cantidad: number;
  unidad: string;
}

export interface FiltrosInforme {
  familia?: string | undefined;
  clase?: string | undefined;
  cuba?: string | undefined;
  /** Código de producto: se conservan las coladas que lo incluyen y la tabla de productos muestra solo ese. */
  producto?: string | undefined;
}

async function cargar(
  db: D1Database,
  desde: string,
  hasta: string,
  soloAprobadas: boolean,
  filtros: FiltrosInforme = {},
) {
  const { results: poursTodas } = await db
    .prepare(
      `SELECT id, fecha, numero, cuba, familia, clase, sinterizacion, campana, estado, aprobacion, correccion_pendiente
       FROM pours WHERE fecha BETWEEN ? AND ? ${soloAprobadas ? "AND aprobacion = 'aprobada'" : ''} ORDER BY fecha, numero`,
    )
    .bind(desde, hasta)
    .all<FilaPourInf>();
  const pours = poursTodas.filter(
    (o) =>
      (filtros.familia === undefined || o.familia === filtros.familia) &&
      (filtros.clase === undefined || o.clase === filtros.clase) &&
      (filtros.cuba === undefined || o.cuba === filtros.cuba),
  );
  const { results: itemsTodos } = await db
    .prepare(
      `SELECT i.id, i.pour_id, i.product_id, p.codigo, i.clase_producto, i.peso_kg, i.buenas, i.malas,
         COALESCE(SUM(CASE WHEN d.tipo = 'aprobar' THEN d.piezas END), 0) AS aprobar,
         COALESCE(SUM(CASE WHEN d.tipo = 'reproceso' THEN d.piezas END), 0) AS reproceso,
         COALESCE(SUM(CASE WHEN d.tipo = 'rechazo' THEN d.piezas END), 0) AS rechazo,
         COALESCE(SUM(CASE WHEN d.tipo = 'recuperar' THEN d.piezas END), 0) AS recuperar,
         COALESCE(SUM(CASE WHEN d.tipo = 'reproceso_a_rechazo' THEN d.piezas END), 0) AS r2r,
         COALESCE(SUM(CASE WHEN d.tipo = 'reproceso' THEN d.piezas * i.peso_kg * COALESCE(d.costo_kg, 0) END), 0) AS costo
       FROM pour_items i JOIN products p ON p.id = i.product_id JOIN pours o ON o.id = i.pour_id
       LEFT JOIN pour_decisions d ON d.item_id = i.id
       WHERE o.fecha BETWEEN ? AND ? ${soloAprobadas ? "AND o.aprobacion = 'aprobada'" : ''}
       GROUP BY i.id`,
    )
    .bind(desde, hasta)
    .all<FilaItemInf>();
  const conProducto =
    filtros.producto === undefined
      ? null
      : new Set(
          itemsTodos
            .filter((i) => i.codigo.toLowerCase() === (filtros.producto ?? '').toLowerCase())
            .map((i) => i.pour_id),
        );
  const idsPours = new Set(
    pours.filter((o) => conProducto === null || conProducto.has(o.id)).map((o) => o.id),
  );
  const items = itemsTodos.filter((i) => idsPours.has(i.pour_id));
  const { results: cargasTodas } = await db
    .prepare(
      `SELECT c.pour_id, c.tipo, c.clave, c.nombre, c.cantidad, c.unidad FROM pour_charges c JOIN pours o ON o.id = c.pour_id
       WHERE c.anulada = 0 AND o.fecha BETWEEN ? AND ? ${soloAprobadas ? "AND o.aprobacion = 'aprobada'" : ''}`,
    )
    .bind(desde, hasta)
    .all<FilaCarga>();
  const cargas = cargasTodas.filter((c) => idsPours.has(c.pour_id));
  const { results: clases } = await db
    .prepare("SELECT clave, familia FROM catalog_items WHERE tipo = 'clase'")
    .all<{ clave: string; familia: string }>();
  return {
    pours: pours.filter((o) => idsPours.has(o.id)),
    items,
    cargas,
    familiaDe: new Map(clases.map((c) => [c.clave, c.familia])),
  };
}

interface Acum {
  familia: string;
  clase: string;
  coladas: Set<string>;
  buenas: number;
  malas: number;
  rechazadas: number;
  kg_buenos: number;
  kg_malos: number;
  kg_bruto: number;
  kg_aprobado: number;
  kg_por_aprobar: number;
  piezas_aprobadas: number;
  piezas_por_aprobar: number;
}

function netosDeItem(i: FilaItemInf) {
  const rechazadas = i.rechazo + i.r2r;
  const aprobadas = i.aprobar + i.recuperar;
  const pendientes = i.buenas - i.aprobar - i.reproceso - i.rechazo;
  return { rechazadas, aprobadas, pendientes };
}

/** Producción por familia y clase del PRODUCTO, con el bruto repartido en proporción al neto. */
export async function producidoPorClase(
  db: D1Database,
  desde: string,
  hasta: string,
  soloAprobadas = false,
  filtros: FiltrosInforme = {},
) {
  const { pours, items, cargas, familiaDe } = await cargar(
    db,
    desde,
    hasta,
    soloAprobadas,
    filtros,
  );
  const acum = new Map<string, Acum>();
  const tomar = (clase: string, fallback: string): Acum => {
    let a = acum.get(clase);
    if (a === undefined) {
      a = {
        familia: familiaDe.get(clase) ?? fallback,
        clase,
        coladas: new Set(),
        buenas: 0,
        malas: 0,
        rechazadas: 0,
        kg_buenos: 0,
        kg_malos: 0,
        kg_bruto: 0,
        kg_aprobado: 0,
        kg_por_aprobar: 0,
        piezas_aprobadas: 0,
        piezas_por_aprobar: 0,
      };
      acum.set(clase, a);
    }
    return a;
  };
  for (const p of pours) {
    const its = items.filter((i) => i.pour_id === p.id);
    const bruto = cargas
      .filter((c) => c.pour_id === p.id && c.tipo === 'material')
      .reduce((s, c) => s + c.cantidad, 0);
    const reparto = repartoPorClase(
      bruto,
      p.clase,
      its.map((i) => ({
        clase: i.clase_producto ?? p.clase,
        neto_kg: netoKg(i.buenas + i.malas, i.peso_kg),
      })),
    );
    for (const [clase, kg] of reparto) {
      const a = tomar(clase, p.familia);
      a.kg_bruto += kg;
      a.coladas.add(p.id);
    }
    for (const i of its) {
      const a = tomar(i.clase_producto ?? p.clase, p.familia);
      const n = netosDeItem(i);
      a.buenas += i.buenas;
      a.malas += i.malas;
      a.rechazadas += n.rechazadas;
      a.kg_buenos += netoKg(Math.max(0, i.buenas - n.rechazadas), i.peso_kg);
      a.kg_malos += netoKg(i.malas, i.peso_kg);
      a.piezas_aprobadas += n.aprobadas;
      a.piezas_por_aprobar += n.pendientes;
      a.kg_aprobado += netoKg(n.aprobadas, i.peso_kg);
      a.kg_por_aprobar += netoKg(n.pendientes, i.peso_kg);
    }
  }
  return [...acum.values()]
    .map((a) => ({
      familia: a.familia,
      clase: a.clase,
      coladas: a.coladas.size,
      buenas: a.buenas,
      malas: a.malas,
      rechazadas: a.rechazadas,
      kg_buenos: redondear(a.kg_buenos, 3),
      kg_malos: redondear(a.kg_malos, 3),
      kg_bruto: redondear(a.kg_bruto, 3),
      eficiencia_buenas_pct: a.kg_bruto > 0 ? redondear((a.kg_buenos / a.kg_bruto) * 100, 2) : null,
      piezas_aprobadas: a.piezas_aprobadas,
      piezas_por_aprobar: a.piezas_por_aprobar,
      kg_aprobado: redondear(a.kg_aprobado, 3),
      kg_por_aprobar: redondear(a.kg_por_aprobar, 3),
    }))
    .sort((x, y) => x.familia.localeCompare(y.familia) || x.clase.localeCompare(y.clase));
}

function totalizar(filas: Awaited<ReturnType<typeof producidoPorClase>>) {
  const t = {
    coladas: 0,
    buenas: 0,
    malas: 0,
    rechazadas: 0,
    kg_buenos: 0,
    kg_malos: 0,
    kg_bruto: 0,
    piezas_aprobadas: 0,
    piezas_por_aprobar: 0,
    kg_aprobado: 0,
    kg_por_aprobar: 0,
  };
  for (const f of filas) {
    t.coladas += f.coladas;
    t.buenas += f.buenas;
    t.malas += f.malas;
    t.rechazadas += f.rechazadas;
    t.kg_buenos += f.kg_buenos;
    t.kg_malos += f.kg_malos;
    t.kg_bruto += f.kg_bruto;
    t.piezas_aprobadas += f.piezas_aprobadas;
    t.piezas_por_aprobar += f.piezas_por_aprobar;
    t.kg_aprobado += f.kg_aprobado;
    t.kg_por_aprobar += f.kg_por_aprobar;
  }
  return {
    ...t,
    kg_buenos: redondear(t.kg_buenos, 3),
    kg_malos: redondear(t.kg_malos, 3),
    kg_bruto: redondear(t.kg_bruto, 3),
    eficiencia_buenas_pct: t.kg_bruto > 0 ? redondear((t.kg_buenos / t.kg_bruto) * 100, 2) : null,
  };
}

/** Indicador del día (coordinador y administrador): PRODUCIDO HOY frente a PENDIENTE POR PRODUCIR. */
export async function indicadorDelDia(db: D1Database, ahora: string, fecha?: string) {
  const dia = fecha ?? diaBogota(ahora);
  const filas = await producidoPorClase(db, dia, dia);
  const { results: enCurso } = await db
    .prepare("SELECT count(*) AS n FROM pours WHERE fecha = ? AND estado = 'abierta'")
    .bind(dia)
    .all<{ n: number }>();
  const lineas = (await listarLineas(db, ahora)).filter(
    (l) => l.estado !== 'anulada' && l.pendientes > 0,
  );
  const pendiente = {
    piezas: lineas.reduce((a, l) => a + l.pendientes, 0),
    kg_netos: redondear(
      lineas.reduce((a, l) => a + netoKg(l.pendientes, l.peso_kg ?? 0), 0),
      3,
    ),
    lineas_en_rojo: lineas.filter((l) => l.semaforo === 'rojo').length,
    piezas_devolucion: lineas
      .filter((l) => l.tipo === 'devolucion')
      .reduce((a, l) => a + l.pendientes, 0),
    por_clase: [] as {
      familia: string | null;
      clase: string | null;
      piezas: number;
      kg_netos: number;
    }[],
  };
  const grupos = new Map<string, (typeof pendiente.por_clase)[number]>();
  for (const l of lineas) {
    const k = `${l.familia ?? ''}|${l.clase ?? ''}`;
    const g = grupos.get(k) ?? { familia: l.familia, clase: l.clase, piezas: 0, kg_netos: 0 };
    g.piezas += l.pendientes;
    g.kg_netos = redondear(g.kg_netos + netoKg(l.pendientes, l.peso_kg ?? 0), 3);
    grupos.set(k, g);
  }
  pendiente.por_clase = [...grupos.values()];
  // v3.4 (H9): coladas abiertas de días anteriores sin piezas (el cierre automático no las cierra).
  const { results: sinPiezas } = await db
    .prepare(
      `SELECT p.id, p.fecha, p.numero, p.cuba, p.familia, p.clase FROM pours AS p
       WHERE p.estado = 'abierta' AND p.fecha < ?
         AND NOT EXISTS (SELECT 1 FROM pour_items AS i WHERE i.pour_id = p.id)
       ORDER BY p.fecha, p.numero LIMIT 100`,
    )
    .bind(diaBogota(ahora))
    .all<{
      id: string;
      fecha: string;
      numero: number;
      cuba: string;
      familia: string;
      clase: string;
    }>();
  return {
    fecha: dia,
    producido: { total: totalizar(filas), por_clase: filas, coladas_en_curso: enCurso[0]?.n ?? 0 },
    pendiente,
    coladas_sin_piezas: sinPiezas,
  };
}

/** Informe del administrador (V5): coladas aprobadas del período y todos sus indicadores. */
export async function informeV3(
  db: D1Database,
  desde: string,
  hasta: string,
  filtros: FiltrosInforme = {},
) {
  const { pours, items, cargas } = await cargar(db, desde, hasta, true, filtros);
  const porClase = await producidoPorClase(db, desde, hasta, true, filtros);
  const productos = new Map<string, string>();
  const porColada = pours.map((p) => {
    const its = items.filter((i) => i.pour_id === p.id);
    const bruto = cargas
      .filter((c) => c.pour_id === p.id && c.tipo === 'material')
      .reduce((s, c) => s + c.cantidad, 0);
    const bueno = its.reduce(
      (s, i) => s + netoKg(Math.max(0, i.buenas - netosDeItem(i).rechazadas), i.peso_kg),
      0,
    );
    const malo = its.reduce((s, i) => s + netoKg(i.malas, i.peso_kg), 0);
    return {
      id: p.id,
      fecha: p.fecha,
      numero: p.numero,
      cuba: p.cuba,
      familia: p.familia,
      clase: p.clase,
      sinterizacion: p.sinterizacion === 1,
      campana: p.campana,
      cambios_pendientes: p.correccion_pendiente === 1,
      bruto_kg: redondear(bruto, 3),
      neto_bueno_kg: redondear(bueno, 3),
      neto_malo_kg: redondear(malo, 3),
      eficiencia_buenas_pct: bruto > 0 ? redondear((bueno / bruto) * 100, 2) : null,
      eficiencia_total_pct: bruto > 0 ? redondear(((bueno + malo) / bruto) * 100, 2) : null,
    };
  });
  // Consumo de materiales y consumibles por período, con lo que salió de esas coladas.
  const mat = new Map<
    string,
    { clave: string; nombre: string | null; unidad: string; cantidad: number; coladas: Set<string> }
  >();
  for (const c of cargas) {
    const k = `${c.tipo}|${c.clave}|${c.unidad}`;
    const m = mat.get(k) ?? {
      clave: c.clave,
      nombre: c.nombre,
      unidad: c.unidad,
      cantidad: 0,
      coladas: new Set(),
    };
    m.cantidad += c.cantidad;
    m.coladas.add(c.pour_id);
    mat.set(k, m);
  }
  const consumo = [...mat.values()].map((m) => {
    const its = items.filter((i) => m.coladas.has(i.pour_id));
    return {
      clave: m.clave,
      nombre: m.nombre,
      unidad: m.unidad,
      cantidad: redondear(m.cantidad, 3),
      coladas: m.coladas.size,
      piezas: its.reduce((s, i) => s + i.buenas, 0),
      kg_netos: redondear(
        its.reduce((s, i) => s + netoKg(i.buenas, i.peso_kg), 0),
        3,
      ),
    };
  });
  // Totales por cuba, producto y sinterización.
  const porCuba = new Map<string, { cuba: string; coladas: number; bruto_kg: number }>();
  for (const c of porColada) {
    const x = porCuba.get(c.cuba) ?? { cuba: c.cuba, coladas: 0, bruto_kg: 0 };
    x.coladas += 1;
    x.bruto_kg = redondear(x.bruto_kg + c.bruto_kg, 3);
    porCuba.set(c.cuba, x);
  }
  const porProducto = new Map<
    string,
    { codigo: string; buenas: number; malas: number; kg_buenos: number; kg_malos: number }
  >();
  for (const i of items) {
    if (
      filtros.producto !== undefined &&
      i.codigo.toLowerCase() !== filtros.producto.toLowerCase()
    ) {
      continue;
    }
    productos.set(i.product_id, i.codigo);
    const x = porProducto.get(i.product_id) ?? {
      codigo: i.codigo,
      buenas: 0,
      malas: 0,
      kg_buenos: 0,
      kg_malos: 0,
    };
    x.buenas += i.buenas;
    x.malas += i.malas;
    x.kg_buenos = redondear(x.kg_buenos + netoKg(i.buenas, i.peso_kg), 3);
    x.kg_malos = redondear(x.kg_malos + netoKg(i.malas, i.peso_kg), 3);
    porProducto.set(i.product_id, x);
  }
  // Campañas: coladas entre sinterizaciones de cada cuba.
  const campanas = new Map<string, { cuba: string; campana: number; coladas: number }>();
  for (const c of porColada) {
    const k = `${c.cuba}|${c.campana}`;
    const x = campanas.get(k) ?? { cuba: c.cuba, campana: c.campana, coladas: 0 };
    x.coladas += 1;
    campanas.set(k, x);
  }
  // Reproceso y rechazos del coordinador.
  const reproceso = items.reduce(
    (a, i) => {
      const enRepro = i.reproceso - i.recuperar - i.r2r;
      a.piezas_en_reproceso += enRepro;
      a.kg_en_reproceso += netoKg(enRepro, i.peso_kg);
      a.piezas_recuperadas += i.recuperar;
      a.kg_recuperados += netoKg(i.recuperar, i.peso_kg);
      a.piezas_a_rechazo += i.r2r;
      a.kg_a_rechazo += netoKg(i.r2r, i.peso_kg);
      a.costo_total += i.costo;
      return a;
    },
    {
      piezas_en_reproceso: 0,
      kg_en_reproceso: 0,
      piezas_recuperadas: 0,
      kg_recuperados: 0,
      piezas_a_rechazo: 0,
      kg_a_rechazo: 0,
      costo_total: 0,
    },
  );
  const rechazos = [...porProducto.keys()].map((id) => {
    const its = items.filter((i) => i.product_id === id);
    const piezas = its.reduce((s, i) => s + netosDeItem(i).rechazadas, 0);
    const producidas = its.reduce((s, i) => s + i.buenas + i.malas, 0);
    return {
      codigo: productos.get(id) ?? '',
      piezas,
      kg: redondear(
        its.reduce((s, i) => s + netoKg(netosDeItem(i).rechazadas, i.peso_kg), 0),
        3,
      ),
      pct_sobre_producido: producidas > 0 ? redondear((piezas / producidas) * 100, 2) : null,
    };
  });
  const sinterizacion = porColada.filter((c) => c.sinterizacion).length;
  const meses = new Map<
    string,
    { mes: string; coladas: number; bruto_kg: number; neto_bueno_kg: number }
  >();
  for (const c of porColada) {
    const m = meses.get(c.fecha.slice(0, 7)) ?? {
      mes: c.fecha.slice(0, 7),
      coladas: 0,
      bruto_kg: 0,
      neto_bueno_kg: 0,
    };
    m.coladas += 1;
    m.bruto_kg = redondear(m.bruto_kg + c.bruto_kg, 3);
    m.neto_bueno_kg = redondear(m.neto_bueno_kg + c.neto_bueno_kg, 3);
    meses.set(m.mes, m);
  }
  return {
    desde,
    hasta,
    por_mes: [...meses.values()].map((m) => ({
      ...m,
      eficiencia_buenas_pct:
        m.bruto_kg > 0 ? redondear((m.neto_bueno_kg / m.bruto_kg) * 100, 2) : null,
    })),
    por_colada: porColada,
    por_clase: porClase,
    total: totalizar(porClase),
    consumo,
    por_cuba: [...porCuba.values()],
    // v3.5 (I6): % bueno y % malo sobre lo producido (piezas buenas + malas del producto).
    por_producto: [...porProducto.values()].map((x) => {
      const producidas = x.buenas + x.malas;
      return {
        ...x,
        pct_buenas: producidas > 0 ? redondear((x.buenas / producidas) * 100, 2) : null,
        pct_malas: producidas > 0 ? redondear((x.malas / producidas) * 100, 2) : null,
      };
    }),
    coladas_de_sinterizacion: sinterizacion,
    campanas: [...campanas.values()],
    reproceso: {
      ...reproceso,
      kg_en_reproceso: redondear(reproceso.kg_en_reproceso, 3),
      kg_recuperados: redondear(reproceso.kg_recuperados, 3),
      kg_a_rechazo: redondear(reproceso.kg_a_rechazo, 3),
      costo_total: redondear(reproceso.costo_total, 2),
    },
    rechazos,
  };
}

/** Indicador de devoluciones (coordinador y administrador). */
export async function indicadorDevoluciones(
  db: D1Database,
  desde: string,
  hasta: string,
  cliente?: string,
) {
  const { results: devs } = await db
    .prepare(
      `SELECT r.id, po.cliente, p.codigo, p.familia3 AS familia, p.clase, p.peso_kg, r.cantidad, r.motivo,
         (SELECT l.id FROM req_lines l WHERE l.return_id = r.id) AS req_id
       FROM customer_returns r JOIN purchase_orders po ON po.id = r.purchase_order_id
       JOIN products p ON p.id = r.product_id
       WHERE r.estado = 'registrada' AND r.fecha BETWEEN ? AND ? AND (? IS NULL OR lower(po.cliente) = lower(?))`,
    )
    .bind(desde, hasta, cliente ?? null, cliente ?? null)
    .all<{
      id: string;
      cliente: string;
      codigo: string;
      familia: string | null;
      clase: string | null;
      peso_kg: number | null;
      cantidad: number;
      motivo: string;
      req_id: string | null;
    }>();
  const { results: ent } = await db
    .prepare('SELECT COALESCE(SUM(cantidad), 0) AS n FROM po_assignments WHERE reposicion = 0')
    .all<{ n: number }>();
  const lineas = (await listarLineas(db, new Date().toISOString(), { tipo: 'devolucion' })).filter(
    (l) => l.estado !== 'anulada',
  );
  const agrupar = (clave: (d: (typeof devs)[number]) => string) => {
    const m = new Map<string, { clave: string; piezas: number; kg: number }>();
    for (const d of devs) {
      const x = m.get(clave(d)) ?? { clave: clave(d), piezas: 0, kg: 0 };
      x.piezas += d.cantidad;
      x.kg = redondear(x.kg + netoKg(d.cantidad, d.peso_kg ?? 0), 3);
      m.set(x.clave, x);
    }
    return [...m.values()];
  };
  const piezas = devs.reduce((s, d) => s + d.cantidad, 0);
  // Costo de reposición no cobrable: kg netos repuestos × costo vigente por kg (misma tabla de costos).
  const { results: rep } = await db
    .prepare(
      `SELECT a.cantidad, p.peso_kg, p.familia3 AS familia, p.clase, a.created_at FROM po_assignments a
       JOIN products p ON p.id = a.product_id WHERE a.reposicion = 1 AND substr(a.created_at, 1, 10) BETWEEN ? AND ?`,
    )
    .bind(desde, hasta)
    .all<{
      cantidad: number;
      peso_kg: number | null;
      familia: string | null;
      clase: string | null;
      created_at: string;
    }>();
  let costo = 0;
  for (const r of rep) {
    const c = await db
      .prepare(
        'SELECT costo_kg FROM cost_catalog WHERE familia = ? AND clase = ? AND vigente_desde <= ? ORDER BY vigente_desde DESC LIMIT 1',
      )
      .bind(r.familia ?? '', r.clase ?? '', diaBogota(r.created_at))
      .first<{ costo_kg: number }>();
    costo += costoPorKg(netoKg(r.cantidad, r.peso_kg ?? 0), c?.costo_kg ?? 0);
  }
  return {
    desde,
    hasta,
    piezas_devueltas: piezas,
    kg_devueltos: redondear(
      devs.reduce((s, d) => s + netoKg(d.cantidad, d.peso_kg ?? 0), 0),
      3,
    ),
    pct_sobre_entregado:
      (ent[0]?.n ?? 0) > 0 ? redondear((piezas / (ent[0]?.n ?? 1)) * 100, 2) : null,
    por_cliente: agrupar((d) => d.cliente),
    por_producto: agrupar((d) => d.codigo),
    por_clase: agrupar((d) => d.clase ?? 'sin clase'),
    por_familia: agrupar((d) => d.familia ?? 'sin familia'),
    por_motivo: agrupar((d) => d.motivo),
    reposiciones_pendientes: lineas.filter((l) => l.pendientes > 0).length,
    reposiciones_cumplidas: lineas.filter((l) => l.pendientes === 0).length,
    costo_reposicion_no_cobrable: redondear(costo, 2),
  };
}
