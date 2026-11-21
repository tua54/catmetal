// F2.4: decisiones del administrador, suborden automática y cierre en cascada (R7, R8, R9).
import {
  type DetalleOrdenProduccion,
  type NovedadEtapa,
  type OrdenProduccion,
  type Producto,
  type TipoNovedadEtapa,
  uuidv7,
} from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { sentenciasDeCierre } from '../src/dominio/cierre';
import {
  api,
  auditoriaDesde,
  cambiarRolDirecto,
  contextoDe,
  esperarError,
  sesion,
  type SesionDeRol,
  ultimoSeq,
} from './fase2-helpers';

let admin: SesionDeRol;
let coordinador: SesionDeRol;
let supervisor: SesionDeRol;
let producto: Producto;
let tipo: TipoNovedadEtapa;

beforeAll(async () => {
  [admin, coordinador, supervisor] = await Promise.all([
    sesion('admin'),
    sesion('coordinador_logistica'),
    sesion('supervisor'),
  ]);
  producto = await (
    await api('/products', {
      token: coordinador.token,
      body: {
        codigo: `DE-${uuidv7().slice(-12)}`,
        cliente: 'CLI1',
        descripcion: 'Buje',
        material: 'Bronce',
        peso_kg: 1,
      },
    })
  ).json<Producto>();
  tipo = await (
    await api('/incident-types', {
      token: supervisor.token,
      body: { nombre: `Rechupe ${uuidv7().slice(-10)}`, exige_foto: false },
    })
  ).json<TipoNovedadEtapa>();
});

async function nuevaOrden(cantidad: number, ruta: string): Promise<OrdenProduccion> {
  const r = await api('/mfg-orders', {
    token: coordinador.token,
    body: {
      codigo: `DO-${uuidv7().slice(-12)}`,
      product_id: producto.id,
      cantidad,
      fecha_entrega: '2027-04-30',
      ruta,
    },
  });
  expect(r.status).toBe(201);
  return r.json<OrdenProduccion>();
}

async function reportar(
  orderId: string,
  cuerpo: Record<string, unknown>,
  token = supervisor.token,
) {
  const r = await api(`/mfg-orders/${orderId}/reports`, {
    token,
    body: { id: uuidv7(), client_created_at: new Date().toISOString(), ...cuerpo },
  });
  expect([200, 201]).toContain(r.status);
  return r;
}

/** Inicia la etapa y reporta `buenas` con una novedad pendiente de `cantidad` piezas. */
async function conNovedad(
  orderId: string,
  etapa: string,
  buenas: number,
  cantidad: number,
  prefijo: Record<string, unknown>[] = [],
): Promise<string> {
  await reportar(orderId, { etapa, tipo: 'inicio' });
  for (const extra of prefijo) {
    await reportar(orderId, { etapa, tipo: 'avance', ...extra });
  }
  const id = uuidv7();
  await reportar(orderId, {
    etapa,
    tipo: 'avance',
    buenas,
    novedad: { id, tipo_id: tipo.id, cantidad, descripcion: 'Rechupe en la pieza', fotos: [] },
  });
  return id;
}

async function detalle(id: string) {
  return (await api(`/mfg-orders/${id}`, { token: admin.token })).json<DetalleOrdenProduccion>();
}

async function version(incidenteId: string, ordenId: string): Promise<number> {
  const d = await detalle(ordenId);
  return d.novedades.find((n) => n.id === incidenteId)!.version;
}

function aprobar(
  id: string,
  version: number,
  extra: Record<string, unknown> = {},
  token = admin.token,
) {
  return api(`/stage-incidents/${id}/approve`, { token, body: { version, ...extra } });
}

/** Recepción sin pasar por la API (F2.5): reporte directo en D1, con todos los triggers. */
async function recibir(orderId: string, buenas: number) {
  const ahora = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO stage_reports (id, order_id, etapa, tipo, buenas, fin, reportado_por,
       client_created_at, server_received_at, created_at, updated_at)
     VALUES (?, ?, 'recepcion', 'avance', ?, 1, ?, ?, ?, ?, ?)`,
  )
    .bind(uuidv7(), orderId, buenas, coordinador.usuario.id, ahora, ahora, ahora, ahora)
    .run();
}

describe('aprobar y rechazar', () => {
  it('aprobar con piezas crea la suborden ligada (ruta desde la etapa) y audita todo', async () => {
    const o = await nuevaOrden(100, 'fundicion,mecanizado,alistamiento');
    const inc = await conNovedad(o.id, 'fundicion', 100, 0);
    await reportar(o.id, { etapa: 'fundicion', tipo: 'avance', buenas: 0 });
    // Novedad en mecanizado con 10 piezas: la suborden reprocesa desde mecanizado.
    await reportar(o.id, { etapa: 'mecanizado', tipo: 'inicio' });
    const incMec = uuidv7();
    await reportar(o.id, {
      etapa: 'mecanizado',
      tipo: 'avance',
      buenas: 90,
      novedad: {
        id: incMec,
        tipo_id: tipo.id,
        cantidad: 10,
        descripcion: 'Fuera de medida',
        fotos: [],
      },
    });
    const seq = await ultimoSeq();
    const r = await aprobar(incMec, await version(incMec, o.id));
    expect(r.status).toBe(200);
    const cuerpo = await r.json<{ estado: string; suborden_id: string }>();
    expect(cuerpo.estado).toBe('aprobada');
    const d = await detalle(o.id);
    expect(d.novedades.find((n) => n.id === incMec)).toMatchObject({
      estado: 'aprobada',
      decidida_por: admin.usuario.id,
    });
    expect(d.novedades.find((n) => n.id === inc)?.estado).toBe('pendiente');
    expect(d.subordenes).toHaveLength(1);
    expect(d.subordenes[0]).toMatchObject({
      id: cuerpo.suborden_id,
      codigo: `${o.codigo}-S1`,
      cantidad: 10,
      ruta: 'mecanizado,alistamiento',
      parent_id: o.id,
      raiz_id: o.id,
      origen_novedad_id: incMec,
      estado: 'abierta',
      producto_codigo: producto.codigo,
    });
    expect((await auditoriaDesde(seq)).map((f) => f.accion)).toEqual([
      'novedad_etapa.aprobar',
      'orden_produccion.crear_suborden',
    ]);
    // Otra decisión sobre la misma novedad: ya no está pendiente.
    await esperarError(await aprobar(incMec, 2), 409, 'NOVEDAD_NO_PENDIENTE');
  });

  it('"reponer desde el inicio" usa la ruta completa de la raíz; una recepción también', async () => {
    const o = await nuevaOrden(50, 'fundicion,mecanizado');
    await reportar(o.id, { etapa: 'fundicion', tipo: 'inicio' });
    await reportar(o.id, { etapa: 'fundicion', tipo: 'avance', buenas: 50 });
    await reportar(o.id, { etapa: 'mecanizado', tipo: 'inicio' });
    const inc = uuidv7();
    await reportar(o.id, {
      etapa: 'mecanizado',
      tipo: 'avance',
      buenas: 40,
      novedad: { id: inc, tipo_id: tipo.id, cantidad: 10, descripcion: 'Dañadas', fotos: [] },
    });
    const r = await aprobar(inc, await version(inc, o.id), { reponer_desde_inicio: true });
    expect(r.status).toBe(200);
    expect((await detalle(o.id)).subordenes[0]).toMatchObject({ ruta: 'fundicion,mecanizado' });
  });

  it('el rechazo exige motivo; deja la novedad rechazada y la orden sin cerrar', async () => {
    const o = await nuevaOrden(20, 'fundicion');
    const inc = await conNovedad(o.id, 'fundicion', 15, 5);
    const v = await version(inc, o.id);
    const sinMotivo = await api(`/stage-incidents/${inc}/reject`, {
      token: admin.token,
      body: { version: v },
    });
    expect(sinMotivo.status).toBe(400);
    const seq = await ultimoSeq();
    const r = await api(`/stage-incidents/${inc}/reject`, {
      token: admin.token,
      body: { version: v, motivo: 'Faltan fotos y no hay causa' },
    });
    expect(r.status).toBe(200);
    expect((await auditoriaDesde(seq)).map((f) => f.accion)).toEqual(['novedad_etapa.rechazar']);
    const d = await detalle(o.id);
    expect(d.novedades[0]).toMatchObject({
      estado: 'rechazada',
      motivo_decision: 'Faltan fotos y no hay causa',
    });
    expect(d.subordenes).toHaveLength(0);
    expect(d.saldos[0]).toMatchObject({ detenidas: 5 });
  });

  it('solo el admin decide; versión desactualizada → 409; autoaprobación → 403', async () => {
    const o = await nuevaOrden(20, 'fundicion');
    const inc = await conNovedad(o.id, 'fundicion', 15, 5);
    const v = await version(inc, o.id);
    for (const s of [supervisor, coordinador]) {
      await esperarError(await aprobar(inc, v, {}, s.token), 403, 'PERMISO_DENEGADO');
    }
    await esperarError(await aprobar(inc, v + 5), 409, 'CONFLICTO');
    await esperarError(await aprobar(uuidv7(), 1), 404, 'NO_ENCONTRADO');
    // Un supervisor ascendido a admin no aprueba lo que reportó él mismo.
    const ascendido = await sesion('supervisor');
    const o2 = await nuevaOrden(20, 'fundicion');
    const propia = uuidv7();
    await reportar(o2.id, { etapa: 'fundicion', tipo: 'inicio' }, ascendido.token);
    await reportar(
      o2.id,
      {
        etapa: 'fundicion',
        tipo: 'avance',
        buenas: 10,
        novedad: { id: propia, tipo_id: tipo.id, cantidad: 2, descripcion: 'Propia', fotos: [] },
      },
      ascendido.token,
    );
    await cambiarRolDirecto(ascendido.usuario.id, 'admin');
    await esperarError(
      await aprobar(propia, await version(propia, o2.id), {}, ascendido.token),
      403,
      'AUTOAPROBACION',
    );
    // Sigue pendiente: lo decide otro admin.
    expect((await aprobar(propia, await version(propia, o2.id))).status).toBe(200);
  });

  it('rechazar y corregir: la nueva novedad toma las piezas y la rechazada pasa a corregida', async () => {
    const o = await nuevaOrden(30, 'fundicion');
    const inc = await conNovedad(o.id, 'fundicion', 25, 5);
    await api(`/stage-incidents/${inc}/reject`, {
      token: admin.token,
      body: { version: await version(inc, o.id), motivo: 'Cantidad dudosa, revisar' },
    });
    const nueva = uuidv7();
    const seq = await ultimoSeq();
    const r = await api(`/stage-incidents/${inc}/correct`, {
      token: supervisor.token,
      body: {
        id: nueva,
        tipo_id: tipo.id,
        cantidad: 4,
        descripcion: 'Recontadas: 4',
        fotos: [],
        client_created_at: new Date().toISOString(),
      },
    });
    expect(r.status).toBe(201);
    expect(await r.json<NovedadEtapa>()).toMatchObject({ corrige_a: inc, estado: 'pendiente' });
    const d = await detalle(o.id);
    expect(d.novedades.find((n) => n.id === inc)?.estado).toBe('corregida');
    expect(d.saldos[0]).toMatchObject({ buenas: 25, detenidas: 4, en_proceso: 1 });
    expect((await auditoriaDesde(seq)).map((f) => f.accion)).toEqual([
      'novedad_etapa.crear',
      'novedad_etapa.corregida',
    ]);
    // Una novedad corregida no se corrige otra vez.
    await esperarError(
      await api(`/stage-incidents/${inc}/correct`, {
        token: supervisor.token,
        body: {
          id: uuidv7(),
          tipo_id: tipo.id,
          cantidad: 1,
          descripcion: 'Otra',
          fotos: [],
          client_created_at: new Date().toISOString(),
        },
      }),
      409,
      'NOVEDAD_NO_RECHAZADA',
    );
  });

  it('la cola: el admin ve todas, el supervisor solo las suyas; filtros por estado y orden', async () => {
    const o = await nuevaOrden(20, 'fundicion');
    await conNovedad(o.id, 'fundicion', 15, 5);
    const otro = await sesion('supervisor');
    const verAdmin = await (
      await api(`/stage-incidents?orden=${o.id}&estado=pendiente`, { token: admin.token })
    ).json<{ novedades: { orden_codigo: string; tipo_nombre: string }[] }>();
    expect(verAdmin.novedades).toHaveLength(1);
    expect(verAdmin.novedades[0]).toMatchObject({
      orden_codigo: o.codigo,
      tipo_nombre: tipo.nombre,
    });
    const propias = await (
      await api(`/stage-incidents?orden=${o.id}`, { token: supervisor.token })
    ).json<{ novedades: unknown[] }>();
    expect(propias.novedades).toHaveLength(1);
    const ajenas = await (
      await api(`/stage-incidents?orden=${o.id}`, { token: otro.token })
    ).json<{ novedades: unknown[] }>();
    expect(ajenas.novedades).toHaveLength(0);
    expect((await api('/stage-incidents')).status).toBe(401);
  });
});

describe('cierre automático', () => {
  it('aprobar la última novedad informativa cierra una orden completa; después ya no admite reportes', async () => {
    const o = await nuevaOrden(10, 'fundicion');
    await reportar(o.id, { etapa: 'fundicion', tipo: 'inicio' });
    const inc = uuidv7();
    await reportar(o.id, {
      etapa: 'fundicion',
      tipo: 'avance',
      buenas: 10,
      fin: true,
      novedad: { id: inc, tipo_id: tipo.id, cantidad: 0, descripcion: 'Solo aviso', fotos: [] },
    });
    await recibir(o.id, 10);
    expect((await detalle(o.id)).orden.estado).toBe('abierta');
    const seq = await ultimoSeq();
    expect((await aprobar(inc, await version(inc, o.id))).status).toBe(200);
    const d = await detalle(o.id);
    expect(d.orden).toMatchObject({ estado: 'cerrada' });
    expect(d.orden.cerrada_at).not.toBeNull();
    expect(d.subordenes).toHaveLength(0);
    expect((await auditoriaDesde(seq)).map((f) => f.accion)).toEqual([
      'novedad_etapa.aprobar',
      'orden_produccion.cerrar',
    ]);
    await esperarError(
      await api(`/mfg-orders/${o.id}/reports`, {
        token: supervisor.token,
        body: {
          id: uuidv7(),
          etapa: 'fundicion',
          tipo: 'avance',
          buenas: 0,
          client_created_at: new Date().toISOString(),
        },
      }),
      409,
      'ORDEN_CERRADA',
    );
  });

  it('el cierre en cascada de tres niveles ocurre en un solo batch, de abajo hacia arriba', async () => {
    const raiz = await nuevaOrden(100, 'fundicion');
    // Raíz: 90 buenas y 10 detenidas → suborden S1 (10).
    const n1 = await conNovedad(raiz.id, 'fundicion', 90, 10);
    const r1 = await (
      await aprobar(n1, await version(n1, raiz.id))
    ).json<{ suborden_id: string }>();
    // S1: 5 buenas y 5 detenidas → suborden S2 (5).
    const n2 = await conNovedad(r1.suborden_id, 'fundicion', 5, 5);
    const r2 = await (
      await aprobar(n2, await version(n2, r1.suborden_id))
    ).json<{ suborden_id: string }>();
    // S2: 5 buenas.
    await reportar(r2.suborden_id, { etapa: 'fundicion', tipo: 'inicio' });
    await reportar(r2.suborden_id, { etapa: 'fundicion', tipo: 'avance', buenas: 5, fin: true });
    await recibir(raiz.id, 90);
    await recibir(r1.suborden_id, 5);
    await recibir(r2.suborden_id, 5);
    for (const id of [raiz.id, r1.suborden_id, r2.suborden_id]) {
      expect((await detalle(id)).orden.estado).toBe('abierta');
    }
    const ctx = await contextoDe('admin');
    const seq = await ultimoSeq();
    const sentencias = await sentenciasDeCierre(ctx, r2.suborden_id);
    await env.DB.batch(sentencias);
    for (const id of [raiz.id, r1.suborden_id, r2.suborden_id]) {
      expect((await detalle(id)).orden.estado).toBe('cerrada');
    }
    const cerrados = (await auditoriaDesde(seq)).filter(
      (f) => f.accion === 'orden_produccion.cerrar',
    );
    expect(cerrados.map((f) => f.entidad_id)).toEqual([r2.suborden_id, r1.suborden_id, raiz.id]);
    // Repetirlo no cierra ni audita nada más.
    const seq2 = await ultimoSeq();
    await env.DB.batch(await sentenciasDeCierre(ctx, r2.suborden_id));
    expect(await auditoriaDesde(seq2)).toHaveLength(0);
  });

  it('una orden incompleta no se cierra aunque se intente', async () => {
    const o = await nuevaOrden(10, 'fundicion');
    await reportar(o.id, { etapa: 'fundicion', tipo: 'inicio' });
    await reportar(o.id, { etapa: 'fundicion', tipo: 'avance', buenas: 10 });
    await recibir(o.id, 9);
    const seq = await ultimoSeq();
    await env.DB.batch(await sentenciasDeCierre(await contextoDe('admin'), o.id));
    expect((await detalle(o.id)).orden.estado).toBe('abierta');
    expect(await auditoriaDesde(seq)).toHaveLength(0);
  });

  it('el árbol de subórdenes tiene tope de profundidad 10 (PROFUNDIDAD_MAXIMA)', async () => {
    let actual = await nuevaOrden(1, 'fundicion');
    for (let nivel = 1; nivel <= 10; nivel += 1) {
      const inc = await conNovedad(actual.id, 'fundicion', 0, 1);
      const r = await aprobar(inc, await version(inc, actual.id));
      expect(r.status).toBe(200);
      actual = (await detalle((await r.json<{ suborden_id: string }>()).suborden_id)).orden;
    }
    const inc = await conNovedad(actual.id, 'fundicion', 0, 1);
    const seq = await ultimoSeq();
    await esperarError(
      await aprobar(inc, await version(inc, actual.id)),
      422,
      'PROFUNDIDAD_MAXIMA',
    );
    expect(await auditoriaDesde(seq)).toHaveLength(0);
    // ~45 llamadas a la API en serie: con la suite completa en paralelo necesita más de 5 s.
  }, 120_000);
});
