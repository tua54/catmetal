// F6.1: indicadores y reportes de producción (ADR 0039, supuesto 10) con datos conocidos. Worker
// real y D1 local real. Los instantes de los eventos se fijan en la petición (`client_created_at`):
// un evento a las 02:00 UTC es del día anterior en Bogotá (UTC−5).
import {
  type DetalleOrdenProduccion,
  type OrdenProduccion,
  type Producto,
  type TipoNovedadEtapa,
  uuidv7,
} from '@catmetal/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Indicadores } from '../src/dominio/indicadores';
import { api, esperarError, sesion, type SesionDeRol } from './fase2-helpers';
import { PDF_PRUEBA, subirPdfPrueba } from './v2-pdf';

let admin: SesionDeRol;
let coordinador: SesionDeRol;
let sup1: SesionDeRol;
let sup2: SesionDeRol;
let tipo1: TipoNovedadEtapa;
let tipo2: TipoNovedadEtapa;

const T = (iso: string) => `${iso}:00.000Z`;
const sufijo = uuidv7().slice(-8).toUpperCase();
const dia = (desplazamiento: number) =>
  new Date(Date.now() + desplazamiento * 86_400_000).toISOString().slice(0, 10);

async function producto(codigo: string): Promise<Producto> {
  const r = await api('/products', {
    token: coordinador.token,
    body: { codigo, cliente: 'CLI9', descripcion: 'Buje', material: 'Bronce', peso_kg: 1 },
  });
  expect(r.status).toBe(201);
  return r.json<Producto>();
}

async function orden(
  codigo: string,
  p: Producto,
  cantidad: number,
  ruta: string,
  fecha = dia(60),
): Promise<OrdenProduccion> {
  const r = await api('/mfg-orders', {
    token: coordinador.token,
    body: {
      codigo: `${codigo}-${sufijo}`,
      product_id: p.id,
      cantidad,
      fecha_entrega: fecha,
      ruta,
    },
  });
  expect(r.status).toBe(201);
  return r.json<OrdenProduccion>();
}

async function reportar(
  s: SesionDeRol,
  orderId: string,
  cuerpo: Record<string, unknown>,
  cuando: string,
) {
  const r = await api(`/mfg-orders/${orderId}/reports`, {
    token: s.token,
    body: { id: uuidv7(), client_created_at: cuando, ...cuerpo },
  });
  expect([200, 201]).toContain(r.status);
}

const novedad = (tipo: TipoNovedadEtapa, cantidad: number) => ({
  id: uuidv7(),
  tipo_id: tipo.id,
  cantidad,
  descripcion: 'Defecto',
  fotos: [],
});

async function recibir(orderId: string, recibidas: number, fin = false) {
  const r = await api(`/mfg-orders/${orderId}/receptions`, {
    token: coordinador.token,
    body: { id: uuidv7(), recibidas, fin, client_created_at: new Date().toISOString() },
  });
  expect(r.status).toBe(201);
}

async function aprobar(ordenId: string, incidenteId: string): Promise<string | null> {
  const d = await (
    await api(`/mfg-orders/${ordenId}`, { token: admin.token })
  ).json<DetalleOrdenProduccion>();
  const n = d.novedades.find((x) => x.id === incidenteId)!;
  const r = await api(`/stage-incidents/${incidenteId}/approve`, {
    token: admin.token,
    body: { version: n.version },
  });
  expect(r.status).toBe(200);
  return (await r.json<{ suborden_id: string | null }>()).suborden_id;
}

let ordenCompraId: string;

beforeAll(async () => {
  [admin, coordinador, sup1, sup2] = await Promise.all([
    sesion('admin'),
    sesion('coordinador_logistica'),
    sesion('supervisor'),
    sesion('supervisor'),
  ]);
  const crearTipo = async (nombre: string) =>
    (
      await api('/incident-types', {
        token: sup1.token,
        body: { nombre: `${nombre} ${sufijo}`, exige_foto: false },
      })
    ).json<TipoNovedadEtapa>();
  tipo1 = await crearTipo('Poro');
  tipo2 = await crearTipo('Fisura');
  const p1 = await producto(`IND-P1-${sufijo}`);
  const p2 = await producto(`IND-P2-${sufijo}`);
  const p3 = await producto(`-IND-P3-${sufijo}`);

  // O1 (P1, 100, fundición → mecanizado), supervisor 1.
  const o1 = await orden('IND-O1', p1, 100, 'fundicion,mecanizado');
  await reportar(sup1, o1.id, { etapa: 'fundicion', tipo: 'inicio' }, T('2026-11-10T13:00'));
  const n1 = novedad(tipo1, 20);
  await reportar(
    sup1,
    o1.id,
    { etapa: 'fundicion', tipo: 'avance', buenas: 80, fin: true, novedad: n1 },
    T('2026-11-10T21:00'),
  );
  const subordenId = (await aprobar(o1.id, n1.id))!;
  await reportar(sup1, o1.id, { etapa: 'mecanizado', tipo: 'inicio' }, T('2026-11-12T12:00'));
  await reportar(
    sup1,
    o1.id,
    { etapa: 'mecanizado', tipo: 'avance', buenas: 70, fin: true, novedad: novedad(tipo2, 10) },
    T('2026-11-12T18:30'),
  );
  await recibir(o1.id, 60);
  // Suborden de O1 (20 piezas, mismo producto): produce y recibe todo.
  await reportar(sup1, subordenId, { etapa: 'fundicion', tipo: 'inicio' }, T('2026-11-13T13:00'));
  await reportar(
    sup1,
    subordenId,
    { etapa: 'fundicion', tipo: 'avance', buenas: 20, fin: true },
    T('2026-11-13T15:00'),
  );
  await reportar(sup1, subordenId, { etapa: 'mecanizado', tipo: 'inicio' }, T('2026-11-13T16:00'));
  await reportar(
    sup1,
    subordenId,
    { etapa: 'mecanizado', tipo: 'avance', buenas: 20, fin: true },
    T('2026-11-13T18:00'),
  );
  await recibir(subordenId, 20);

  // O2 (P2, 50, fundición), supervisor 2. El último evento es 02:00 UTC: día 11 en Bogotá.
  const o2 = await orden('IND-O2', p2, 50, 'fundicion');
  await reportar(sup2, o2.id, { etapa: 'fundicion', tipo: 'inicio' }, T('2026-11-11T13:00'));
  await reportar(
    sup2,
    o2.id,
    { etapa: 'fundicion', tipo: 'avance', buenas: 50, fin: true },
    T('2026-11-12T02:00'),
  );

  // O3: cerrada a tiempo; O4: cerrada tarde (entrega vencida); O5: abierta y vencida.
  for (const [codigo, fecha] of [
    ['IND-O3', dia(30)],
    ['IND-O4', dia(-20)],
  ] as const) {
    const o = await orden(codigo, p3, 10, 'fundicion', fecha);
    await reportar(sup2, o.id, { etapa: 'fundicion', tipo: 'inicio' }, new Date().toISOString());
    await reportar(
      sup2,
      o.id,
      { etapa: 'fundicion', tipo: 'avance', buenas: 10, fin: true },
      new Date().toISOString(),
    );
    await recibir(o.id, 10, true);
  }
  await orden('IND-O5', p1, 5, 'fundicion', dia(-10));

  // Orden de compra de 100 piezas de P1 con 30 asignadas (de lo recibido por O1).
  const oc = await (
    await api('/purchase-orders', {
      token: coordinador.token,
      body: {
        numero: `OC-IND-${sufijo}`,
        cliente: 'CLI9',
        fecha: dia(-1),
        lineas: [{ product_id: p1.id, descripcion: 'Buje', cantidad: 100 }],
        pdf: PDF_PRUEBA.meta,
      },
    })
  ).json<{ orden_compra: { id: string }; lineas: { id: string }[] }>();
  ordenCompraId = oc.orden_compra.id;
  // v2.2 (B5): el PDF debe estar subido para asignar.
  await subirPdfPrueba(coordinador.token, ordenCompraId);
  const a = await api('/allocations', {
    token: coordinador.token,
    body: { line_id: oc.lineas[0]!.id, order_id: o1.id, cantidad: 30 },
  });
  expect(a.status).toBe(201);
});

async function indicadores(query = '', token = admin.token): Promise<Indicadores> {
  const r = await api(`/indicators${query}`, { token });
  expect(r.status).toBe(200);
  return r.json<Indicadores>();
}

describe('indicadores con datos conocidos', () => {
  it('% de piezas buenas por etapa, producto y supervisor (buenas ÷ (buenas + rechazos aprobados))', async () => {
    const i = await indicadores();
    const etapa = (e: string) => i.eficiencia.por_etapa.find((f) => f.clave === e);
    // Fundición: O1 80 + suborden 20 + O2 50 + O3 10 + O4 10 = 170 buenas; 20 rechazadas aprobadas.
    expect(etapa('fundicion')).toMatchObject({ buenas: 170, rechazadas: 20, pct_buenas: 89.5 });
    // Mecanizado: 70 + 20 buenas; la novedad de 10 sigue pendiente y no cuenta.
    expect(etapa('mecanizado')).toMatchObject({ buenas: 90, rechazadas: 0, pct_buenas: 100 });
    expect(etapa('recepcion')).toBeUndefined();
    const producto = (c: string) =>
      i.eficiencia.por_producto.find((f) => f.clave === `IND-${c}-${sufijo}`);
    expect(producto('P1')).toMatchObject({ buenas: 190, rechazadas: 20, pct_buenas: 90.5 });
    expect(producto('P2')).toMatchObject({ buenas: 50, rechazadas: 0, pct_buenas: 100 });
    const s1 = i.eficiencia.por_supervisor.find((f) => f.clave === sup1.usuario.id);
    expect(s1).toMatchObject({
      nombre: 'Persona supervisor',
      buenas: 190,
      rechazadas: 20,
      pct_buenas: 90.5,
    });
    const s2 = i.eficiencia.por_supervisor.find((f) => f.clave === sup2.usuario.id);
    expect(s2).toMatchObject({ buenas: 70, rechazadas: 0, pct_buenas: 100 });
  });

  it('rechazos por tipo: piezas aprobadas y pendientes', async () => {
    const i = await indicadores();
    const t1 = i.rechazos_por_tipo.find((f) => f.tipo_id === tipo1.id);
    const t2 = i.rechazos_por_tipo.find((f) => f.tipo_id === tipo2.id);
    expect(t1).toMatchObject({ novedades: 1, piezas_aprobadas: 20, piezas_pendientes: 0 });
    expect(t2).toMatchObject({ novedades: 1, piezas_aprobadas: 0, piezas_pendientes: 10 });
  });

  it('tiempo por etapa: del inicio al último fin, con la hora del evento', async () => {
    const i = await indicadores();
    const fundicion = i.tiempos_por_etapa.find((f) => f.etapa === 'fundicion')!;
    // O1 8 h, suborden 2 h, O2 13 h (de 13:00 a 02:00 UTC) y O3 y O4 casi 0 h.
    expect(fundicion.ordenes).toBe(5);
    expect(fundicion.horas_maximo).toBe(13);
    const mecanizado = i.tiempos_por_etapa.find((f) => f.etapa === 'mecanizado')!;
    // O1 6,5 h y la suborden 2 h.
    expect(mecanizado).toMatchObject({
      ordenes: 2,
      horas_minimo: 2,
      horas_maximo: 6.5,
      horas_promedio: 4.25,
    });
  });

  it('el período usa el día de Bogotá: un evento a las 02:00 UTC cuenta en el día anterior', async () => {
    const i = await indicadores('?desde=2026-11-11&hasta=2026-11-11');
    // Solo el avance de O2 (11 de nov. 21:00 en Bogotá); lo de O1 es del 10 y del 12 en adelante.
    expect(i.eficiencia.por_etapa.find((f) => f.clave === 'fundicion')).toMatchObject({
      buenas: 50,
      rechazadas: 0,
    });
    expect(i.eficiencia.por_etapa.find((f) => f.clave === 'mecanizado')).toBeUndefined();
    expect(i.tiempos_por_etapa).toEqual([
      expect.objectContaining({ etapa: 'fundicion', ordenes: 1, horas_promedio: 13 }),
    ]);
    const solo10 = await indicadores('?desde=2026-11-10&hasta=2026-11-10');
    expect(solo10.rechazos_por_tipo.find((f) => f.tipo_id === tipo1.id)?.novedades).toBe(1);
    expect(solo10.eficiencia.por_etapa.find((f) => f.clave === 'fundicion')?.buenas).toBe(80);
  });

  it('cumplimiento de la fecha de entrega: a tiempo, tarde y abiertas vencidas', async () => {
    const { cumplimiento } = await indicadores();
    expect(cumplimiento).toMatchObject({
      cerradas: 2,
      a_tiempo: 1,
      tarde: 1,
      pct_a_tiempo: 50,
      abiertas_vencidas: 1,
    });
    const futuro = await indicadores(`?desde=${dia(5)}&hasta=${dia(6)}`);
    expect(futuro.cumplimiento).toMatchObject({ cerradas: 0, pct_a_tiempo: null });
  });

  it('avance por orden (con sus subórdenes) y por orden de compra', async () => {
    const i = await indicadores();
    const o1 = i.avance_ordenes.find((o) => o.codigo === `IND-O1-${sufijo}`)!;
    // Recibidas: 60 de la raíz + 20 de su suborden, sobre las 100 de la orden original.
    expect(o1).toMatchObject({ cantidad: 100, recibidas: 80, pct_recibido: 80, vencida: false });
    const o5 = i.avance_ordenes.find((o) => o.codigo === `IND-O5-${sufijo}`)!;
    expect(o5).toMatchObject({ recibidas: 0, pct_recibido: 0, vencida: true });
    expect(i.avance_ordenes.some((o) => o.codigo === `IND-O3-${sufijo}`)).toBe(false);
    const oc = i.avance_ordenes_compra.find((o) => o.orden_compra_id === ordenCompraId)!;
    expect(oc).toMatchObject({ pedido: 100, asignado: 30, pct_asignado: 30 });
  });
});

describe('permisos, validación y CSV', () => {
  it('B4: solo lo ve el administrador; el coordinador, el supervisor y el anónimo no', async () => {
    expect((await api('/indicators', { token: admin.token })).status).toBe(200);
    await esperarError(
      await api('/indicators', { token: coordinador.token }),
      403,
      'PERMISO_DENEGADO',
    );
    await esperarError(
      await api('/indicators/export.csv?seccion=rechazos_tipo', { token: coordinador.token }),
      403,
      'PERMISO_DENEGADO',
    );
    await esperarError(await api('/indicators', { token: sup1.token }), 403, 'PERMISO_DENEGADO');
    expect((await api('/indicators')).status).toBe(401);
    expect(
      (await api('/indicators?desde=2026-11-12&hasta=2026-11-11', { token: admin.token })).status,
    ).toBe(400);
    expect((await api('/indicators?desde=ayer', { token: admin.token })).status).toBe(400);
  });

  it('el CSV es seguro: BOM, separador ;, CRLF y fórmulas neutralizadas', async () => {
    const r = await api('/indicators/export.csv?seccion=eficiencia_producto', {
      token: admin.token,
    });
    expect(r.status).toBe(200);
    expect(r.headers.get('Content-Type')).toContain('text/csv');
    expect(r.headers.get('Content-Disposition')).toBe(
      'attachment; filename="indicadores-eficiencia_producto.csv"',
    );
    // `text()` descarta el BOM al decodificar: se comprueba en los bytes crudos.
    const crudo = new Uint8Array(await r.clone().arrayBuffer());
    expect(Array.from(crudo.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const texto = await r.text();
    expect(texto).toContain('Grupo;Piezas buenas;Piezas rechazadas;% buenas\r\n');
    // El código de producto que empieza por "-" se neutraliza con un apóstrofo.
    expect(texto).toContain(`'-IND-P3-${sufijo};20;0;100`);
    expect(texto).toContain(`IND-P1-${sufijo};190;20;90,5`);
    for (const seccion of [
      'eficiencia_etapa',
      'eficiencia_supervisor',
      'rechazos_tipo',
      'tiempos_etapa',
      'avance_ordenes',
      'avance_ordenes_compra',
    ]) {
      expect(
        (await api(`/indicators/export.csv?seccion=${seccion}`, { token: admin.token })).status,
      ).toBe(200);
    }
    await esperarError(
      await api('/indicators/export.csv', { token: admin.token }),
      400,
      'VALIDACION',
    );
    await esperarError(
      await api('/indicators/export.csv?seccion=usuarios', { token: admin.token }),
      400,
      'VALIDACION',
    );
    await esperarError(
      await api('/indicators/export.csv?seccion=rechazos_tipo', { token: sup1.token }),
      403,
      'PERMISO_DENEGADO',
    );
  });
});
