// F2.7: concurrencia determinista sobre la API real y la D1 local. Cada prueba lanza peticiones
// simultáneas sobre el MISMO estado inicial; el resultado correcto no depende del orden: exactamente
// las que caben tienen éxito y ninguna invariante queda rota.
import { uuidv7 } from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { api, auditoriaDesde, ultimoSeq } from './fase2-helpers';
import {
  type Actores,
  asignar,
  crearActores,
  detalle,
  nuevaLinea,
  nuevaOrden,
  nuevoProducto,
  producir,
  recibir,
  reportar,
} from './v2-helpers';

let a: Actores;

beforeAll(async () => {
  a = await crearActores();
});

const estados = (rs: Response[]) => rs.map((r) => r.status).sort((x, y) => x - y);

/** Invariante global de la orden: ningún paso con piezas negativas (vista `stage_balance`). */
async function conservaPiezas(orderId: string): Promise<boolean> {
  const f = await env.DB.prepare(
    'SELECT count(*) AS n FROM stage_balance WHERE order_id = ? AND en_proceso < 0',
  )
    .bind(orderId)
    .first<{ n: number }>();
  return f?.n === 0;
}

async function novedadPendiente(orderId: string, cantidad: number, etapa = 'fundicion') {
  const id = uuidv7();
  const r = await reportar(a, orderId, {
    etapa,
    tipo: 'avance',
    buenas: 0,
    novedad: { id, tipo_id: a.tipo.id, cantidad, descripcion: 'Rechazadas', fotos: [] },
  });
  expect(r.status).toBe(201);
  return id;
}

function decidir(id: string, version: number, accion: 'approve' | 'reject') {
  return api(`/stage-incidents/${id}/${accion}`, {
    token: a.admin.token,
    body: accion === 'approve' ? { version } : { version, motivo: 'No hay evidencia suficiente' },
  });
}

describe('concurrencia de planta', () => {
  it('dos reportes de avance que juntos pasan las entradas: solo uno entra', async () => {
    const o = await nuevaOrden(a, 100);
    await reportar(a, o.id, { etapa: 'fundicion', tipo: 'inicio' });
    const seq = await ultimoSeq();
    const rs = await Promise.all(
      [60, 60].map((buenas) =>
        api(`/mfg-orders/${o.id}/reports`, {
          token: a.supervisor.token,
          body: {
            id: uuidv7(),
            etapa: 'fundicion',
            tipo: 'avance',
            buenas,
            client_created_at: new Date().toISOString(),
          },
        }),
      ),
    );
    expect(estados(rs)).toEqual([201, 409]);
    const d = await detalle(a, o.id);
    expect(d.saldos[0]).toMatchObject({ buenas: 60, en_proceso: 40 });
    expect(await conservaPiezas(o.id)).toBe(true);
    expect((await auditoriaDesde(seq)).map((f) => f.accion)).toEqual(['etapa.reportar']);
  });

  it('dos avances que sí caben juntos: ambos entran', async () => {
    const o = await nuevaOrden(a, 100);
    await reportar(a, o.id, { etapa: 'fundicion', tipo: 'inicio' });
    const rs = await Promise.all(
      [60, 40].map((buenas) =>
        api(`/mfg-orders/${o.id}/reports`, {
          token: a.supervisor.token,
          body: {
            id: uuidv7(),
            etapa: 'fundicion',
            tipo: 'avance',
            buenas,
            client_created_at: new Date().toISOString(),
          },
        }),
      ),
    );
    expect(estados(rs)).toEqual([201, 201]);
    expect((await detalle(a, o.id)).saldos[0]).toMatchObject({ buenas: 100, en_proceso: 0 });
  });

  it('dos inicios simultáneos de la misma etapa: uno escribe y el otro responde como reintento', async () => {
    const o = await nuevaOrden(a, 10);
    const seq = await ultimoSeq();
    const rs = await Promise.all(
      [1, 2].map(() =>
        api(`/mfg-orders/${o.id}/reports`, {
          token: a.supervisor.token,
          body: {
            id: uuidv7(),
            etapa: 'fundicion',
            tipo: 'inicio',
            client_created_at: new Date().toISOString(),
          },
        }),
      ),
    );
    expect(estados(rs)).toEqual([200, 201]);
    expect((await detalle(a, o.id)).reportes).toHaveLength(1);
    expect(await auditoriaDesde(seq)).toHaveLength(1);
  });

  it('el mismo reporte (mismo id) enviado dos veces a la vez: una sola fila', async () => {
    const o = await nuevaOrden(a, 10);
    await reportar(a, o.id, { etapa: 'fundicion', tipo: 'inicio' });
    const cuerpo = {
      id: uuidv7(),
      etapa: 'fundicion',
      tipo: 'avance',
      buenas: 4,
      client_created_at: new Date().toISOString(),
    };
    const rs = await Promise.all(
      [1, 2].map(() =>
        api(`/mfg-orders/${o.id}/reports`, { token: a.supervisor.token, body: cuerpo }),
      ),
    );
    expect(estados(rs)).toEqual([200, 201]);
    expect((await detalle(a, o.id)).saldos[0]).toMatchObject({ buenas: 4 });
  });

  it('dos recepciones que juntas pasan lo entregado: solo una entra', async () => {
    const o = await nuevaOrden(a, 100);
    await producir(a, o.id, 'fundicion', 100);
    const rs = await Promise.all(
      [70, 70].map((recibidas) =>
        api(`/mfg-orders/${o.id}/receptions`, {
          token: a.coordinador.token,
          body: { id: uuidv7(), recibidas, client_created_at: new Date().toISOString() },
        }),
      ),
    );
    expect(estados(rs)).toEqual([201, 409]);
    expect((await detalle(a, o.id)).saldos.at(-1)).toMatchObject({ buenas: 70 });
    expect(await conservaPiezas(o.id)).toBe(true);
  });
});

describe('concurrencia de decisiones', () => {
  it('doble aprobación de la misma novedad: una suborden', async () => {
    const o = await nuevaOrden(a, 100);
    await reportar(a, o.id, { etapa: 'fundicion', tipo: 'inicio' });
    const inc = await novedadPendiente(o.id, 10);
    const v = (await detalle(a, o.id)).novedades[0]!.version;
    const otroAdmin = await crearActores();
    const seq = await ultimoSeq();
    const rs = await Promise.all([
      decidir(inc, v, 'approve'),
      api(`/stage-incidents/${inc}/approve`, {
        token: otroAdmin.admin.token,
        body: { version: v },
      }),
    ]);
    expect(estados(rs)).toEqual([200, 409]);
    const d = await detalle(a, o.id);
    expect(d.subordenes).toHaveLength(1);
    expect(d.novedades[0]).toMatchObject({ estado: 'aprobada' });
    expect(
      (await auditoriaDesde(seq)).filter((f) => f.accion === 'orden_produccion.crear_suborden'),
    ).toHaveLength(1);
  });

  it('aprobar y rechazar a la vez: gana una y el estado queda coherente', async () => {
    const o = await nuevaOrden(a, 100);
    await reportar(a, o.id, { etapa: 'fundicion', tipo: 'inicio' });
    const inc = await novedadPendiente(o.id, 10);
    const v = (await detalle(a, o.id)).novedades[0]!.version;
    const rs = await Promise.all([decidir(inc, v, 'approve'), decidir(inc, v, 'reject')]);
    expect(estados(rs)).toEqual([200, 409]);
    const d = await detalle(a, o.id);
    const estado = d.novedades[0]!.estado;
    expect(['aprobada', 'rechazada']).toContain(estado);
    expect(d.subordenes).toHaveLength(estado === 'aprobada' ? 1 : 0);
  });

  it('aprobar dos novedades distintas del mismo padre a la vez: códigos S1 y S2 distintos', async () => {
    const o = await nuevaOrden(a, 100);
    await reportar(a, o.id, { etapa: 'fundicion', tipo: 'inicio' });
    const n1 = await novedadPendiente(o.id, 5);
    const n2 = await novedadPendiente(o.id, 7);
    const d0 = await detalle(a, o.id);
    const version = (id: string) => d0.novedades.find((n) => n.id === id)!.version;
    const rs = await Promise.all([
      decidir(n1, version(n1), 'approve'),
      decidir(n2, version(n2), 'approve'),
    ]);
    expect(estados(rs)).toEqual([200, 200]);
    const d = await detalle(a, o.id);
    expect(d.subordenes.map((s) => s.codigo).sort()).toEqual([`${o.codigo}-S1`, `${o.codigo}-S2`]);
    expect(d.subordenes.map((s) => s.cantidad).sort((x, y) => x - y)).toEqual([5, 7]);
  });
});

describe('concurrencia de asignaciones y correcciones', () => {
  it('dos asignaciones que juntas pasan lo recibido: solo una entra', async () => {
    const p = await nuevoProducto(a);
    const o = await nuevaOrden(a, 100, 'fundicion', p);
    await producir(a, o.id, 'fundicion', 100);
    await recibir(a, o.id, 60);
    const l1 = await nuevaLinea(a, p, 100);
    const l2 = await nuevaLinea(a, p, 100);
    const rs = await Promise.all([asignar(a, l1, o.id, 40), asignar(a, l2, o.id, 40)]);
    expect(estados(rs)).toEqual([201, 409]);
    const f = await env.DB.prepare(
      'SELECT sum(cantidad) AS n FROM po_allocations WHERE order_id = ?',
    )
      .bind(o.id)
      .first<{ n: number }>();
    expect(f?.n).toBe(40);
  });

  it('dos asignaciones que juntas pasan lo que pide la línea: solo una entra', async () => {
    const p = await nuevoProducto(a);
    const o = await nuevaOrden(a, 100, 'fundicion', p);
    await producir(a, o.id, 'fundicion', 100);
    await recibir(a, o.id, 100);
    const linea = await nuevaLinea(a, p, 50);
    const rs = await Promise.all([asignar(a, linea, o.id, 30), asignar(a, linea, o.id, 30)]);
    expect(estados(rs)).toEqual([201, 409]);
    const f = await env.DB.prepare(
      'SELECT COALESCE(sum(cantidad), 0) AS n FROM po_allocations WHERE line_id = ?',
    )
      .bind(linea)
      .first<{ n: number }>();
    expect(f?.n).toBe(30);
  });

  it('una asignación y una corrección que baja lo recibido, a la vez: nunca asignado > recibido', async () => {
    const p = await nuevoProducto(a);
    const o = await nuevaOrden(a, 100, 'fundicion', p);
    await producir(a, o.id, 'fundicion', 100);
    const recepcion = await recibir(a, o.id, 80);
    const linea = await nuevaLinea(a, p, 100);
    await asignar(a, linea, o.id, 50);
    await Promise.all([
      asignar(a, linea, o.id, 20),
      api('/corrections', {
        token: a.admin.token,
        body: {
          entidad: 'stage_reports',
          entidad_id: recepcion,
          campo: 'buenas',
          valor_anterior: '80',
          valor_nuevo: '60',
          motivo: 'Se recibieron menos piezas',
        },
      }),
    ]);
    const f = await env.DB.prepare(
      `SELECT COALESCE((SELECT sum(cantidad) FROM po_allocations WHERE order_id = ?1), 0) AS asignado,
              COALESCE((SELECT sum(buenas) FROM stage_reports
                        WHERE order_id = ?1 AND etapa = 'recepcion'), 0) AS recibido`,
    )
      .bind(o.id)
      .first<{ asignado: number; recibido: number }>();
    expect(f!.asignado).toBeLessThanOrEqual(f!.recibido);
    expect(await conservaPiezas(o.id)).toBe(true);
  });

  it('un reporte y una corrección de la cantidad de la orden a la vez: la conservación se mantiene', async () => {
    const o = await nuevaOrden(a, 100);
    await reportar(a, o.id, { etapa: 'fundicion', tipo: 'inicio' });
    await Promise.all([
      api(`/mfg-orders/${o.id}/reports`, {
        token: a.supervisor.token,
        body: {
          id: uuidv7(),
          etapa: 'fundicion',
          tipo: 'avance',
          buenas: 90,
          client_created_at: new Date().toISOString(),
        },
      }),
      api('/corrections', {
        token: a.admin.token,
        body: {
          entidad: 'mfg_orders',
          entidad_id: o.id,
          campo: 'cantidad',
          valor_anterior: '100',
          valor_nuevo: '80',
          motivo: 'La orden era de 80 piezas',
        },
      }),
    ]);
    expect(await conservaPiezas(o.id)).toBe(true);
    const d = await detalle(a, o.id);
    expect(d.saldos[0]!.buenas).toBeLessThanOrEqual(d.orden.cantidad);
  });
});
