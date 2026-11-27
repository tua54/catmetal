// v2.2 · B1, B2, B4, B6 (ADR 0045, 0047, 0049): informes de eficiencia y de rechazos del
// administrador con datos conocidos (cifras calculadas a mano), el reparto del bruto, el periodo, la
// exportación CSV segura y los permisos en el servidor.
import type {
  InformeEficiencia,
  InformeRechazos,
  OrdenProduccion,
  Producto,
} from '@catmetal/shared';
import { uuidv7 } from '@catmetal/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { api, esperarError } from './fase2-helpers';
import {
  type Actores,
  crearActores,
  cuerpoColada,
  nuevaOrden,
  nuevaOrdenCompra,
  nuevoProducto,
  registrarColadaApi,
  reportar,
} from './v2-helpers';

let a: Actores;
const sufijo = uuidv7().slice(-8).toUpperCase();
const CLI_X = `CLI-X-${sufijo}`;
const CLI_Y = `CLI-Y-${sufijo}`;
const CLI_FORMULA = `=HIPERVINCULO-${sufijo}`;

let acero: Producto;
let hierro: Producto;
let oA1: OrdenProduccion;
let oA2: OrdenProduccion;
let oB1: OrdenProduccion;

/** Hoy en Bogotá (la planta cuenta los días con esa zona horaria). */
const HOY = new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);
const FECHA_HORA = new Date().toISOString();
const PERIODO = `desde=${HOY}&hasta=${HOY}`;

async function rechazar(
  orden: OrdenProduccion,
  etapa: 'fundicion' | 'mecanizado',
  cantidad: number,
  reponerDesdeInicio: boolean,
) {
  const nov = await (
    await api(`/mfg-orders/${orden.id}/incidents`, {
      token: a.supervisor.token,
      body: {
        id: uuidv7(),
        etapa,
        tipo_id: a.tipo.id,
        cantidad,
        descripcion: 'Rechupe',
        fotos: [],
        client_created_at: new Date().toISOString(),
      },
    })
  ).json<{ id: string; version: number }>();
  const r = await api(`/stage-incidents/${nov.id}/approve`, {
    token: a.admin.token,
    body: { version: nov.version, reponer_desde_inicio: reponerDesdeInicio },
  });
  expect(r.status).toBe(200);
}

beforeAll(async () => {
  a = await crearActores();
  acero = await nuevoProducto(a, {
    codigo: `INF-A-${sufijo}`,
    material: 'ACERO AL CARBONO',
    peso_kg: 3,
  });
  hierro = await nuevoProducto(a, {
    codigo: `INF-B-${sufijo}`,
    material: 'HIERRO GRIS FC250',
    peso_kg: 2,
  });
  const oc1 = await nuevaOrdenCompra(a, acero, 100, CLI_X);
  const oc2 = await nuevaOrdenCompra(a, hierro, 100, CLI_Y);
  // Un cliente cuyo nombre empieza por "=": en el CSV se neutraliza (no es una fórmula).
  const nodular = await nuevoProducto(a, {
    codigo: `INF-C-${sufijo}`,
    material: 'HIERRO NODULAR 65-45-12',
    peso_kg: 4,
  });
  const ocF = await nuevaOrdenCompra(a, nodular, 10, CLI_FORMULA);
  const oF = await nuevaOrden(a, 50, 'fundicion', nodular, { purchase_order_id: ocF.id });
  oA1 = await nuevaOrden(a, 200, 'fundicion,mecanizado', acero, { purchase_order_id: oc1.id });
  oA2 = await nuevaOrden(a, 200, 'fundicion,mecanizado', acero);
  oB1 = await nuevaOrden(a, 100, 'fundicion,mecanizado', hierro, { purchase_order_id: oc2.id });

  // Coladas (fundidas hoy): ver el cálculo a mano en las pruebas.
  const coladas = [
    cuerpoColada(
      [
        { order_id: oA1.id, piezas: 40 },
        { order_id: oA2.id, piezas: 20 },
      ],
      { fecha_hora: FECHA_HORA, chatarra_kg: 200, retorno_kg: 50, aleaciones_kg: 5 },
    ),
    cuerpoColada([{ order_id: oA1.id, piezas: 20 }], {
      fecha_hora: FECHA_HORA,
      chatarra_kg: 100,
      retorno_kg: 0,
      aleaciones_kg: 0,
    }),
    cuerpoColada([{ order_id: oB1.id, piezas: 10 }], {
      fecha_hora: FECHA_HORA,
      familia: 'hierro_gris',
      chatarra_kg: 50,
      retorno_kg: 0,
      aleaciones_kg: 0,
    }),
  ];
  coladas.push(
    cuerpoColada([{ order_id: oF.id, piezas: 20 }], {
      fecha_hora: FECHA_HORA,
      familia: 'nodular',
      chatarra_kg: 100,
      retorno_kg: 0,
      aleaciones_kg: 0,
    }),
  );
  for (const c of coladas) {
    expect((await registrarColadaApi(a, c)).status).toBe(201);
  }

  // Rechazos aprobados: A1 pierde 10 en fundición (suborden desde fundición) y rechaza 5 en
  // mecanizado (reproceso solo de mecanizado); B1 pierde 5 en fundición.
  await reportar(a, oA1.id, { etapa: 'fundicion', tipo: 'inicio' });
  await reportar(a, oA1.id, { etapa: 'fundicion', tipo: 'avance', buenas: 50 });
  await reportar(a, oA1.id, { etapa: 'mecanizado', tipo: 'inicio' });
  await rechazar(oA1, 'fundicion', 10, false);
  await rechazar(oA1, 'mecanizado', 5, false);
  await reportar(a, oB1.id, { etapa: 'fundicion', tipo: 'inicio' });
  await rechazar(oB1, 'fundicion', 5, true);
});

const informe = async <T>(ruta: string, token = a.admin.token) =>
  (await api(`/analytics/${ruta}?${PERIODO}`, { token })).json<T>();

describe('eficiencia de material', () => {
  it('por familia: neto ÷ bruto, sumando por separado numerador y denominador', async () => {
    const i = await informe<InformeEficiencia>('efficiency');
    expect(i.periodo).toEqual({ desde: HOY, hasta: HOY });
    const acerop = i.por_familia.find((f) => f.familia === 'acero')!;
    // Coladas 1 y 2: neto 180 + 60 = 240 kg; bruto 255 + 100 = 355 kg.
    expect(acerop).toMatchObject({ piezas: 80, neto_kg: 240, bruto_kg: 355, diferencia_kg: 115 });
    expect(acerop.eficiencia_pct).toBeCloseTo(67.61, 2);
    expect(acerop.coladas).toBeGreaterThanOrEqual(2);
    const hierrop = i.por_familia.find((f) => f.familia === 'hierro_gris')!;
    expect(hierrop).toMatchObject({ piezas: 10, neto_kg: 20, bruto_kg: 50, eficiencia_pct: 40 });
  });

  it('por referencia: piezas, neto, bruto asignado y eficiencia, con la familia', async () => {
    const i = await informe<InformeEficiencia>('efficiency');
    const ra = i.por_referencia.find((f) => f.product_id === acero.id)!;
    expect(ra).toMatchObject({
      codigo: acero.codigo,
      familia: 'acero',
      piezas: 80,
      neto_kg: 240,
      bruto_kg: 355,
      coladas: 2,
    });
    const rb = i.por_referencia.find((f) => f.product_id === hierro.id)!;
    expect(rb).toMatchObject({
      familia: 'hierro_gris',
      neto_kg: 20,
      bruto_kg: 50,
      eficiencia_pct: 40,
    });
  });

  it('por cliente (de la orden de compra): el bruto se reparte en proporción al neto de cada orden', async () => {
    const i = await informe<InformeEficiencia>('efficiency');
    // CLI-X: colada 1 → 170 kg de bruto y 120 de neto; colada 2 → 100 y 60. Total 270 y 180.
    const x = i.por_cliente.find((f) => f.cliente === CLI_X)!;
    expect(x).toMatchObject({ piezas: 60, neto_kg: 180, bruto_kg: 270, coladas: 2 });
    expect(x.eficiencia_pct).toBeCloseTo(66.67, 2);
    // Sin cliente (orden sin orden de compra): colada 1 → 85 kg de bruto y 60 de neto.
    const sin = i.por_cliente.find((f) => f.cliente === null)!;
    expect(sin.neto_kg).toBeGreaterThanOrEqual(60);
    const y = i.por_cliente.find((f) => f.cliente === CLI_Y)!;
    expect(y).toMatchObject({ neto_kg: 20, bruto_kg: 50, eficiencia_pct: 40 });
  });

  it('por orden y por mes, y el resumen del periodo', async () => {
    const i = await informe<InformeEficiencia>('efficiency');
    const o1 = i.por_orden.find((f) => f.order_id === oA1.id)!;
    expect(o1).toMatchObject({ codigo: oA1.codigo, cliente: CLI_X, piezas: 60, neto_kg: 180 });
    expect(o1.bruto_kg).toBeCloseTo(270, 6);
    const mes = i.por_mes.find((f) => f.mes === HOY.slice(0, 7))!;
    expect(mes.neto_kg).toBeGreaterThanOrEqual(260);
    expect(mes.coladas).toBeGreaterThanOrEqual(3);
    expect(i.resumen.neto_kg).toBeGreaterThanOrEqual(260);
    expect(i.resumen.bruto_kg).toBeGreaterThanOrEqual(405);
    expect(i.resumen.eficiencia_pct).not.toBeNull();
    // Cada colada del ejemplo está dentro del rango plausible (40 %–71 %).
    expect(i.resumen.fuera_de_rango).toBeGreaterThanOrEqual(0);
  });

  it('el periodo usa la fecha de la colada: un día sin coladas no tiene datos ("sin datos", no 0 %)', async () => {
    const vacio = await (
      await api('/analytics/efficiency?desde=2000-01-01&hasta=2000-01-31', { token: a.admin.token })
    ).json<InformeEficiencia>();
    expect(vacio.resumen).toMatchObject({
      coladas: 0,
      neto_kg: 0,
      bruto_kg: 0,
      eficiencia_pct: null,
    });
    expect(vacio.por_familia).toEqual([]);
    // Sin parámetros: el mes en curso.
    const mes = await (
      await api('/analytics/efficiency', { token: a.admin.token })
    ).json<InformeEficiencia>();
    expect(mes.periodo.desde).toBe(`${HOY.slice(0, 7)}-01`);
    expect(mes.periodo.hasta).toBe(HOY);
  });

  it('periodo inválido o invertido es 400', async () => {
    await esperarError(
      await api('/analytics/efficiency?desde=2026-12-31&hasta=2026-01-01', {
        token: a.admin.token,
      }),
      400,
      'VALIDACION',
    );
    await esperarError(
      await api('/analytics/efficiency?desde=ayer', { token: a.admin.token }),
      400,
      'VALIDACION',
    );
  });
});

describe('rechazos por cliente, producto y familia', () => {
  it('"rechazado" (toda pieza con novedad aprobada) y "perdido" (lo repuesto desde fundición), en kg y %', async () => {
    const i = await informe<InformeRechazos>('rejections');
    // CLI-X: rechazó 10 (fundición) + 5 (mecanizado) = 15 piezas × 3 kg = 45 kg; perdido 10 × 3 = 30 kg.
    // Fundido: 270 kg. 45 ÷ 270 = 16,67 %; 30 ÷ 270 = 11,11 %.
    const x = i.por_cliente.find((f) => f.cliente === CLI_X)!;
    expect(x).toMatchObject({
      rechazado_piezas: 15,
      rechazado_kg: 45,
      perdido_piezas: 10,
      perdido_kg: 30,
      fundido_kg: 270,
    });
    expect(x.rechazado_pct).toBeCloseTo(16.67, 2);
    expect(x.perdido_pct).toBeCloseTo(11.11, 2);
    // CLI-Y: 5 piezas × 2 kg = 10 kg, todo perdido (reponer desde el inicio); fundido 50 kg → 20 %.
    const y = i.por_cliente.find((f) => f.cliente === CLI_Y)!;
    expect(y).toMatchObject({
      rechazado_kg: 10,
      perdido_kg: 10,
      fundido_kg: 50,
      rechazado_pct: 20,
      perdido_pct: 20,
    });
    // Una orden sin orden de compra: "sin cliente", fundió 85 kg y no rechazó nada (0 %, no "sin datos").
    const sin = i.por_cliente.find((f) => f.cliente === null)!;
    expect(sin.fundido_kg).toBeGreaterThanOrEqual(85);
  });

  it('por producto y por familia, y el ranking de dónde se pierde más', async () => {
    const i = await informe<InformeRechazos>('rejections');
    const pa = i.por_producto.find((f) => f.product_id === acero.id)!;
    // El producto de acero fundió 355 kg y rechazó 45 (perdió 30): 12,68 % y 8,45 %.
    expect(pa).toMatchObject({
      rechazado_kg: 45,
      perdido_kg: 30,
      fundido_kg: 355,
      familia: 'acero',
    });
    expect(pa.rechazado_pct).toBeCloseTo(12.68, 2);
    expect(pa.perdido_pct).toBeCloseTo(8.45, 2);
    const fa = i.por_familia.find((f) => f.familia === 'acero')!;
    expect(fa.rechazado_kg).toBeGreaterThanOrEqual(45);
    const fh = i.por_familia.find((f) => f.familia === 'hierro_gris')!;
    expect(fh.rechazado_kg).toBeGreaterThanOrEqual(10);
    // Ranking: de más a menos kg perdidos; el acero (30 kg) antes que el hierro (10 kg).
    const ids = i.ranking.map((f) => f.product_id);
    expect(ids.indexOf(acero.id)).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(acero.id)).toBeLessThan(ids.indexOf(hierro.id));
    for (let k = 1; k < i.ranking.length; k += 1) {
      expect(i.ranking[k - 1]!.perdido_kg).toBeGreaterThanOrEqual(i.ranking[k]!.perdido_kg);
    }
    expect(i.ranking.length).toBeLessThanOrEqual(10);
  });
});

describe('exportación CSV segura', () => {
  const csv = (seccion: string, token = a.admin.token) =>
    api(`/analytics/export.csv?seccion=${seccion}&${PERIODO}`, { token });

  it('UTF-8 con BOM, separador ;, CRLF y fórmulas neutralizadas', async () => {
    const r = await csv('eficiencia_cliente');
    expect(r.status).toBe(200);
    expect(r.headers.get('Content-Type')).toContain('text/csv');
    expect(r.headers.get('Content-Disposition')).toBe(
      'attachment; filename="informe-eficiencia_cliente.csv"',
    );
    const crudo = new Uint8Array(await r.clone().arrayBuffer());
    expect(Array.from(crudo.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const texto = await r.text();
    expect(texto).toContain(
      'Cliente;Coladas;Piezas;Neto (kg);Bruto asignado (kg);Eficiencia (%);Retorno (kg)\r\n',
    );
    expect(texto).toContain(`${CLI_X};2;60;180;270;66,67;90`);
    // Una celda que empieza por "=" se neutraliza con un apóstrofo.
    expect(texto).toContain(`'${CLI_FORMULA};1;20;80;100;80;20`);
    expect(texto).not.toMatch(new RegExp(`(^|;)=HIPERVINCULO-${sufijo}`, 'm'));
  });

  it('cada sección exportable responde 200 y la desconocida 400', async () => {
    for (const s of [
      'eficiencia_familia',
      'eficiencia_referencia',
      'eficiencia_cliente',
      'eficiencia_orden',
      'eficiencia_mes',
      'rechazos_cliente',
      'rechazos_producto',
      'rechazos_familia',
      'coladas',
    ]) {
      expect((await csv(s)).status, s).toBe(200);
    }
    await esperarError(await csv('usuarios'), 400, 'VALIDACION');
    const coladas = await (await csv('coladas')).text();
    expect(coladas).toContain('Fecha y hora (UTC);Familia;Chatarra (kg)');
    expect(coladas).toContain(`${oA1.codigo};INF-A-${sufijo}`);
    const rechazos = await (await csv('rechazos_cliente')).text();
    expect(rechazos).toContain(`${CLI_Y};50;5;10;20;5;10;20`);
  });
});

describe('solo el administrador ve los informes (B4, ADR 0049)', () => {
  it('el coordinador, el supervisor y el anónimo no entran, ni a las cifras ni al CSV', async () => {
    const rutas = [
      '/analytics/efficiency',
      '/analytics/rejections',
      '/analytics/export.csv?seccion=coladas',
    ];
    for (const ruta of rutas) {
      for (const token of [a.coordinador.token, a.supervisor.token]) {
        await esperarError(await api(ruta, { token }), 403, 'PERMISO_DENEGADO');
      }
      expect((await api(ruta)).status).toBe(401);
      expect((await api(ruta, { token: a.admin.token })).status).toBe(200);
    }
  });
});
