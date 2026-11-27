// Informes del administrador (v2.2, ADR 0045, 0047, 0049): eficiencia de material y rechazos por
// cliente, producto, familia y periodo. Solo lectura y derivados: ningún total se guarda; se
// calculan sobre las filas de coladas, órdenes, novedades y órdenes de compra. Fechas en
// America/Bogota (UTC−5, sin horario de verano): coladas por `fecha_hora`; rechazos por la fecha de
// la decisión del administrador.
//
// Eficiencia = Σ neto ÷ Σ bruto repartido (el bruto de cada colada se reparte entre sus órdenes en
// proporción a su neto). Rechazado = piezas de novedades aprobadas × peso neto de la orden; perdido =
// lo repuesto desde fundición (la suborden de la novedad arranca en fundición). Los porcentajes de
// rechazo son sobre el metal fundido (bruto repartido) del mismo grupo y periodo.

import {
  acumuladoVacio,
  BOM_CSV,
  calcularColada,
  eficienciaDe,
  filaCsv,
  type FamiliaMaterial,
  type FilaEficienciaCliente,
  type FilaEficienciaFamilia,
  type FilaEficienciaMes,
  type FilaEficienciaOrden,
  type FilaEficienciaReferencia,
  type FilaRechazoCliente,
  type FilaRechazoFamilia,
  type FilaRechazoProducto,
  type InformeEficiencia,
  type InformeRechazos,
  porcentaje,
  redondear,
  type SeccionCsvInforme,
  sumarAcumulado,
  type AcumuladoEficiencia,
} from '@catmetal/shared';

export interface PeriodoInforme {
  desde: string;
  hasta: string;
}

/** Día de calendario de Bogotá de un instante ISO (UTC−5 fijo). */
export function diaDeBogota(iso: string): string {
  return new Date(Date.parse(iso) - 5 * 3_600_000).toISOString().slice(0, 10);
}

/** Periodo por defecto: del primer día del mes en curso (Bogotá) hasta hoy. */
export function periodoPorDefecto(ahora: string): PeriodoInforme {
  const hoy = diaDeBogota(ahora);
  return { desde: `${hoy.slice(0, 7)}-01`, hasta: hoy };
}

/** Resuelve los extremos opcionales de la consulta (el que falte toma el valor por defecto). */
export function resolverPeriodo(
  desde: string | undefined,
  hasta: string | undefined,
  ahora: string,
): PeriodoInforme {
  const porDefecto = periodoPorDefecto(ahora);
  return { desde: desde ?? porDefecto.desde, hasta: hasta ?? porDefecto.hasta };
}

interface FilaColadaOrden {
  heat_id: string;
  dia: string;
  fecha_hora: string;
  familia_colada: FamiliaMaterial;
  chatarra_kg: number;
  retorno_kg: number;
  aleaciones_kg: number;
  heat_order_id: string;
  order_id: string;
  piezas: number;
  codigo: string;
  product_id: string;
  producto_codigo: string;
  producto_descripcion: string;
  peso_kg: number | null;
  familia_producto: FamiliaMaterial | null;
  cliente: string | null;
}

const bruto = (f: Pick<FilaColadaOrden, 'chatarra_kg' | 'retorno_kg' | 'aleaciones_kg'>) =>
  f.chatarra_kg + f.retorno_kg + f.aleaciones_kg;

/** Filas (una por orden de cada colada) del periodo, agrupadas por colada. */
async function coladasDelPeriodo(
  db: D1Database,
  periodo: PeriodoInforme,
): Promise<Map<string, FilaColadaOrden[]>> {
  const { results } = await db
    .prepare(
      `SELECT h.id AS heat_id, date(h.fecha_hora, '-5 hours') AS dia, h.fecha_hora,
              h.familia AS familia_colada, h.chatarra_kg, h.retorno_kg, h.aleaciones_kg,
              x.id AS heat_order_id, x.order_id, x.piezas, o.codigo, o.product_id,
              o.producto_codigo, o.producto_descripcion, o.producto_peso_kg AS peso_kg,
              p.familia AS familia_producto,
              (SELECT po.cliente FROM purchase_orders AS po WHERE po.id = o.purchase_order_id) AS cliente
       FROM heats AS h
       JOIN heat_orders AS x ON x.heat_id = h.id
       JOIN mfg_orders AS o ON o.id = x.order_id
       JOIN products AS p ON p.id = o.product_id
       WHERE date(h.fecha_hora, '-5 hours') >= ?1 AND date(h.fecha_hora, '-5 hours') <= ?2
       ORDER BY h.fecha_hora, h.id, x.id`,
    )
    .bind(periodo.desde, periodo.hasta)
    .all<FilaColadaOrden>();
  const porColada = new Map<string, FilaColadaOrden[]>();
  for (const fila of results) {
    const lista = porColada.get(fila.heat_id);
    if (lista === undefined) {
      porColada.set(fila.heat_id, [fila]);
    } else {
      lista.push(fila);
    }
  }
  return porColada;
}

interface Acum {
  a: AcumuladoEficiencia;
  heats: Set<string>;
}
const nuevoAcum = (): Acum => ({ a: acumuladoVacio(), heats: new Set() });

function filaAcum(acum: Acum) {
  return {
    coladas: acum.heats.size,
    piezas: acum.a.piezas,
    neto_kg: redondear(acum.a.neto_kg, 3),
    bruto_kg: redondear(acum.a.bruto_kg, 3),
    eficiencia_pct: pctRedondeado(eficienciaDe(acum.a)),
    diferencia_kg: redondear(acum.a.bruto_kg - acum.a.neto_kg, 3),
  };
}

function pctRedondeado(valor: number | null): number | null {
  return valor === null ? null : redondear(valor, 2);
}

function acumular<K>(
  mapa: Map<K, Acum>,
  clave: K,
  heatId: string,
  fila: Parameters<typeof sumarAcumulado>[1],
) {
  let acum = mapa.get(clave);
  if (acum === undefined) {
    acum = nuevoAcum();
    mapa.set(clave, acum);
  }
  sumarAcumulado(acum.a, fila);
  acum.heats.add(heatId);
}

const porNombre = (a: string | null, b: string | null) => (a ?? '￿').localeCompare(b ?? '￿', 'es');

/** `GET /efficiency`. */
export async function informeEficiencia(
  db: D1Database,
  periodo: PeriodoInforme,
  ahora: string,
): Promise<InformeEficiencia> {
  const porColada = await coladasDelPeriodo(db, periodo);
  const total = nuevoAcum();
  let fueraDeRango = 0;
  const familias = new Map<FamiliaMaterial, Acum>();
  const referencias = new Map<string, Acum>();
  const clientes = new Map<string | null, Acum>();
  const ordenes = new Map<string, Acum>();
  const meses = new Map<string, Acum>();
  const infoReferencia = new Map<
    string,
    { codigo: string; descripcion: string; familia: FamiliaMaterial | null }
  >();
  const infoOrden = new Map<
    string,
    { codigo: string; producto_codigo: string; cliente: string | null }
  >();

  for (const [heatId, filas] of porColada) {
    const primera = filas[0];
    if (primera === undefined) {
      continue;
    }
    const calculo = calcularColada(
      primera.chatarra_kg,
      primera.retorno_kg,
      primera.aleaciones_kg,
      filas.map((f) => ({ order_id: f.order_id, piezas: f.piezas, peso_kg: f.peso_kg ?? 0 })),
    );
    if (calculo.fuera_de_rango) {
      fueraDeRango += 1;
    }
    // Una colada cuenta una vez en el total, la familia y el mes; sus filas, en lo demás.
    const entera = {
      piezas: filas.reduce((s, f) => s + f.piezas, 0),
      neto_kg: calculo.neto_kg,
      bruto_asignado_kg: bruto(primera),
    };
    acumular(new Map([[0, total]]), 0, heatId, entera);
    acumular(familias, primera.familia_colada, heatId, entera);
    acumular(meses, primera.dia.slice(0, 7), heatId, entera);
    filas.forEach((f, i) => {
      const fila = calculo.filas[i];
      if (fila === undefined) {
        return;
      }
      acumular(referencias, f.product_id, heatId, fila);
      acumular(clientes, f.cliente, heatId, fila);
      acumular(ordenes, f.order_id, heatId, fila);
      infoReferencia.set(f.product_id, {
        codigo: f.producto_codigo,
        descripcion: f.producto_descripcion,
        familia: f.familia_producto,
      });
      infoOrden.set(f.order_id, {
        codigo: f.codigo,
        producto_codigo: f.producto_codigo,
        cliente: f.cliente,
      });
    });
  }

  const por_familia: FilaEficienciaFamilia[] = [...familias.entries()]
    .map(([familia, acum]) => ({ familia, ...filaAcum(acum) }))
    .sort((a, b) => b.neto_kg - a.neto_kg);
  const por_referencia: FilaEficienciaReferencia[] = [...referencias.entries()]
    .map(([product_id, acum]) => {
      const info = infoReferencia.get(product_id);
      return {
        product_id,
        codigo: info?.codigo ?? '',
        descripcion: info?.descripcion ?? '',
        familia: info?.familia ?? null,
        ...filaAcum(acum),
      };
    })
    .sort((a, b) => b.neto_kg - a.neto_kg || a.codigo.localeCompare(b.codigo));
  const por_cliente: FilaEficienciaCliente[] = [...clientes.entries()]
    .map(([cliente, acum]) => ({ cliente, ...filaAcum(acum) }))
    .sort((a, b) => b.neto_kg - a.neto_kg || porNombre(a.cliente, b.cliente));
  const por_orden: FilaEficienciaOrden[] = [...ordenes.entries()]
    .map(([order_id, acum]) => {
      const info = infoOrden.get(order_id);
      return {
        order_id,
        codigo: info?.codigo ?? '',
        producto_codigo: info?.producto_codigo ?? '',
        cliente: info?.cliente ?? null,
        ...filaAcum(acum),
      };
    })
    .sort((a, b) => a.codigo.localeCompare(b.codigo));
  const por_mes: FilaEficienciaMes[] = [...meses.entries()]
    .map(([mes, acum]) => ({ mes, ...filaAcum(acum) }))
    .sort((a, b) => a.mes.localeCompare(b.mes));

  return {
    periodo,
    generado_at: ahora,
    resumen: { ...filaAcum(total), fuera_de_rango: fueraDeRango },
    por_familia,
    por_referencia,
    por_cliente,
    por_orden,
    por_mes,
  };
}

interface FilaRechazo {
  order_id: string;
  product_id: string;
  producto_codigo: string;
  producto_descripcion: string;
  peso_kg: number | null;
  familia: FamiliaMaterial | null;
  cliente: string | null;
  cantidad: number;
  perdida: number;
}

interface AcumRechazo {
  fundido_kg: number;
  rechazado_piezas: number;
  rechazado_kg: number;
  perdido_piezas: number;
  perdido_kg: number;
}
const vacioRechazo = (): AcumRechazo => ({
  fundido_kg: 0,
  rechazado_piezas: 0,
  rechazado_kg: 0,
  perdido_piezas: 0,
  perdido_kg: 0,
});

function salidaRechazo(a: AcumRechazo) {
  return {
    fundido_kg: redondear(a.fundido_kg, 3),
    rechazado_piezas: a.rechazado_piezas,
    rechazado_kg: redondear(a.rechazado_kg, 3),
    rechazado_pct: pctRedondeado(porcentaje(a.rechazado_kg, a.fundido_kg)),
    perdido_piezas: a.perdido_piezas,
    perdido_kg: redondear(a.perdido_kg, 3),
    perdido_pct: pctRedondeado(porcentaje(a.perdido_kg, a.fundido_kg)),
  };
}

function en<K>(mapa: Map<K, AcumRechazo>, clave: K): AcumRechazo {
  let a = mapa.get(clave);
  if (a === undefined) {
    a = vacioRechazo();
    mapa.set(clave, a);
  }
  return a;
}

/** `GET /rejections`. */
export async function informeRechazos(
  db: D1Database,
  periodo: PeriodoInforme,
  ahora: string,
): Promise<InformeRechazos> {
  const porColada = await coladasDelPeriodo(db, periodo);
  const { results: novedades } = await db
    .prepare(
      `SELECT o.id AS order_id, o.product_id, o.producto_codigo, o.producto_descripcion,
              o.producto_peso_kg AS peso_kg, p.familia,
              (SELECT po.cliente FROM purchase_orders AS po WHERE po.id = o.purchase_order_id) AS cliente,
              i.cantidad,
              CASE WHEN EXISTS (SELECT 1 FROM mfg_orders AS s
                                WHERE s.origen_novedad_id = i.id AND s.ruta LIKE 'fundicion%')
                   THEN 1 ELSE 0 END AS perdida
       FROM stage_incidents AS i
       JOIN mfg_orders AS o ON o.id = i.order_id
       JOIN products AS p ON p.id = o.product_id
       WHERE i.estado = 'aprobada' AND i.cantidad > 0
         AND date(i.decidida_at, '-5 hours') >= ?1 AND date(i.decidida_at, '-5 hours') <= ?2`,
    )
    .bind(periodo.desde, periodo.hasta)
    .all<FilaRechazo>();

  const total = vacioRechazo();
  const clientes = new Map<string | null, AcumRechazo>();
  const productos = new Map<string, AcumRechazo>();
  const familias = new Map<FamiliaMaterial | null, AcumRechazo>();
  const infoProducto = new Map<
    string,
    { codigo: string; descripcion: string; familia: FamiliaMaterial | null }
  >();

  // Metal fundido: el bruto de cada colada repartido entre sus órdenes.
  for (const filas of porColada.values()) {
    const primera = filas[0];
    if (primera === undefined) {
      continue;
    }
    const calculo = calcularColada(
      primera.chatarra_kg,
      primera.retorno_kg,
      primera.aleaciones_kg,
      filas.map((f) => ({ order_id: f.order_id, piezas: f.piezas, peso_kg: f.peso_kg ?? 0 })),
    );
    filas.forEach((f, i) => {
      const asignado = calculo.filas[i]?.bruto_asignado_kg ?? 0;
      total.fundido_kg += asignado;
      en(clientes, f.cliente).fundido_kg += asignado;
      en(productos, f.product_id).fundido_kg += asignado;
      en(familias, f.familia_producto).fundido_kg += asignado;
      infoProducto.set(f.product_id, {
        codigo: f.producto_codigo,
        descripcion: f.producto_descripcion,
        familia: f.familia_producto,
      });
    });
  }
  // Rechazos aprobados del periodo.
  for (const n of novedades) {
    const kg = n.cantidad * (n.peso_kg ?? 0);
    const grupos = [
      total,
      en(clientes, n.cliente),
      en(productos, n.product_id),
      en(familias, n.familia),
    ];
    for (const g of grupos) {
      g.rechazado_piezas += n.cantidad;
      g.rechazado_kg += kg;
      if (n.perdida === 1) {
        g.perdido_piezas += n.cantidad;
        g.perdido_kg += kg;
      }
    }
    infoProducto.set(n.product_id, {
      codigo: n.producto_codigo,
      descripcion: n.producto_descripcion,
      familia: n.familia,
    });
  }

  const por_cliente: FilaRechazoCliente[] = [...clientes.entries()]
    .map(([cliente, a]) => ({ cliente, ...salidaRechazo(a) }))
    .sort((a, b) => b.rechazado_kg - a.rechazado_kg || porNombre(a.cliente, b.cliente));
  const por_producto: FilaRechazoProducto[] = [...productos.entries()]
    .map(([product_id, a]) => {
      const info = infoProducto.get(product_id);
      return {
        product_id,
        codigo: info?.codigo ?? '',
        descripcion: info?.descripcion ?? '',
        familia: info?.familia ?? null,
        ...salidaRechazo(a),
      };
    })
    .sort((a, b) => b.rechazado_kg - a.rechazado_kg || a.codigo.localeCompare(b.codigo));
  const por_familia: FilaRechazoFamilia[] = [...familias.entries()]
    .map(([familia, a]) => ({ familia, ...salidaRechazo(a) }))
    .sort((a, b) => b.rechazado_kg - a.rechazado_kg);
  const ranking = [...por_producto]
    .filter((f) => f.perdido_kg > 0 || f.rechazado_kg > 0)
    .sort((a, b) => b.perdido_kg - a.perdido_kg || b.rechazado_kg - a.rechazado_kg)
    .slice(0, 10);

  return {
    periodo,
    generado_at: ahora,
    resumen: salidaRechazo(total),
    por_cliente,
    por_producto,
    por_familia,
    ranking,
  };
}

// ---------------------------------------------------------------------------------------------
// CSV seguro (UTF-8 con BOM, `;`, CRLF y fórmulas neutralizadas: `filaCsv` de @catmetal/shared)
// ---------------------------------------------------------------------------------------------

type Celda = string | number | boolean | null;

function csv(nombre: string, encabezados: string[], filas: Celda[][]) {
  return {
    nombreArchivo: `informe-${nombre}.csv`,
    cuerpo: BOM_CSV + filaCsv(encabezados) + filas.map((fila) => filaCsv(fila)).join(''),
  };
}

const NOMBRE_FAMILIA: Record<FamiliaMaterial, string> = {
  acero: 'Acero',
  hierro_gris: 'Hierro gris',
  nodular: 'Nodular',
  inoxidable: 'Inoxidable',
  acero_manganeso: 'Acero al manganeso',
  alto_cromo: 'Alto cromo',
};
const nombreFamilia = (f: FamiliaMaterial | null) =>
  f === null ? 'Sin familia' : NOMBRE_FAMILIA[f];
const nombreCliente = (c: string | null) => c ?? 'Sin cliente';

/** Secciones de eficiencia y rechazos. La de coladas la arma `csvDeColadas`. */
export function csvDeInforme(
  seccion: Exclude<SeccionCsvInforme, 'coladas'>,
  eficiencia: InformeEficiencia | null,
  rechazos: InformeRechazos | null,
): { nombreArchivo: string; cuerpo: string } {
  const eEnc = [
    'Coladas',
    'Piezas',
    'Neto (kg)',
    'Bruto asignado (kg)',
    'Eficiencia (%)',
    'Retorno (kg)',
  ];
  const eFila = (f: {
    coladas: number;
    piezas: number;
    neto_kg: number;
    bruto_kg: number;
    eficiencia_pct: number | null;
    diferencia_kg: number;
  }): Celda[] => [f.coladas, f.piezas, f.neto_kg, f.bruto_kg, f.eficiencia_pct, f.diferencia_kg];
  const rEnc = [
    'Fundido (kg)',
    'Rechazado (piezas)',
    'Rechazado (kg)',
    'Rechazado (%)',
    'Perdido (piezas)',
    'Perdido (kg)',
    'Perdido (%)',
  ];
  const rFila = (f: {
    fundido_kg: number;
    rechazado_piezas: number;
    rechazado_kg: number;
    rechazado_pct: number | null;
    perdido_piezas: number;
    perdido_kg: number;
    perdido_pct: number | null;
  }): Celda[] => [
    f.fundido_kg,
    f.rechazado_piezas,
    f.rechazado_kg,
    f.rechazado_pct,
    f.perdido_piezas,
    f.perdido_kg,
    f.perdido_pct,
  ];
  switch (seccion) {
    case 'eficiencia_familia':
      return csv(
        seccion,
        ['Familia', ...eEnc],
        (eficiencia?.por_familia ?? []).map((f) => [nombreFamilia(f.familia), ...eFila(f)]),
      );
    case 'eficiencia_referencia':
      return csv(
        seccion,
        ['Referencia', 'Descripción', 'Familia', ...eEnc],
        (eficiencia?.por_referencia ?? []).map((f) => [
          f.codigo,
          f.descripcion,
          nombreFamilia(f.familia),
          ...eFila(f),
        ]),
      );
    case 'eficiencia_cliente':
      return csv(
        seccion,
        ['Cliente', ...eEnc],
        (eficiencia?.por_cliente ?? []).map((f) => [nombreCliente(f.cliente), ...eFila(f)]),
      );
    case 'eficiencia_orden':
      return csv(
        seccion,
        ['Orden', 'Referencia', 'Cliente', ...eEnc],
        (eficiencia?.por_orden ?? []).map((f) => [
          f.codigo,
          f.producto_codigo,
          nombreCliente(f.cliente),
          ...eFila(f),
        ]),
      );
    case 'eficiencia_mes':
      return csv(
        seccion,
        ['Mes', ...eEnc],
        (eficiencia?.por_mes ?? []).map((f) => [f.mes, ...eFila(f)]),
      );
    case 'rechazos_cliente':
      return csv(
        seccion,
        ['Cliente', ...rEnc],
        (rechazos?.por_cliente ?? []).map((f) => [nombreCliente(f.cliente), ...rFila(f)]),
      );
    case 'rechazos_producto':
      return csv(
        seccion,
        ['Referencia', 'Descripción', 'Familia', ...rEnc],
        (rechazos?.por_producto ?? []).map((f) => [
          f.codigo,
          f.descripcion,
          nombreFamilia(f.familia),
          ...rFila(f),
        ]),
      );
    case 'rechazos_familia':
      return csv(
        seccion,
        ['Familia', ...rEnc],
        (rechazos?.por_familia ?? []).map((f) => [nombreFamilia(f.familia), ...rFila(f)]),
      );
  }
}

/** CSV del detalle de coladas del periodo: una fila por orden de cada colada. */
export async function csvDeColadas(
  db: D1Database,
  periodo: PeriodoInforme,
): Promise<{ nombreArchivo: string; cuerpo: string }> {
  const porColada = await coladasDelPeriodo(db, periodo);
  const filas: Celda[][] = [];
  for (const lista of porColada.values()) {
    const primera = lista[0];
    if (primera === undefined) {
      continue;
    }
    const calculo = calcularColada(
      primera.chatarra_kg,
      primera.retorno_kg,
      primera.aleaciones_kg,
      lista.map((f) => ({ order_id: f.order_id, piezas: f.piezas, peso_kg: f.peso_kg ?? 0 })),
    );
    lista.forEach((f, i) => {
      filas.push([
        f.fecha_hora,
        nombreFamilia(f.familia_colada),
        f.chatarra_kg,
        f.retorno_kg,
        f.aleaciones_kg,
        redondear(calculo.bruto_kg, 3),
        redondear(calculo.neto_kg, 3),
        pctRedondeado(calculo.eficiencia_pct),
        f.codigo,
        f.producto_codigo,
        nombreCliente(f.cliente),
        f.piezas,
        redondear(calculo.filas[i]?.neto_kg ?? 0, 3),
        redondear(calculo.filas[i]?.bruto_asignado_kg ?? 0, 3),
      ]);
    });
  }
  return csv(
    'coladas',
    [
      'Fecha y hora (UTC)',
      'Familia',
      'Chatarra (kg)',
      'Retorno (kg)',
      'Aleaciones (kg)',
      'Bruto (kg)',
      'Neto de la colada (kg)',
      'Eficiencia de la colada (%)',
      'Orden',
      'Referencia',
      'Cliente',
      'Piezas',
      'Neto de la orden (kg)',
      'Bruto asignado (kg)',
    ],
    filas,
  );
}
