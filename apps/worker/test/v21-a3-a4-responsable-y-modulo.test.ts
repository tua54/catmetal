// v2.1 · A3 (supervisor responsable, solo informativo) y A4 (módulo de consumo apagado).
import {
  type DetalleOrdenProduccion,
  type OrdenProduccion,
  type Producto,
  type TableroPlanta,
  uuidv7,
} from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { BASE, cabecerasCliente, ORIGEN } from './auth-helpers';
import {
  api,
  auditoriaDesde,
  esperarError,
  sesion,
  type SesionDeRol,
  ultimoSeq,
} from './fase2-helpers';
import { type Actores, crearActores, nuevoProducto, reportar } from './v2-helpers';

let a: Actores;
let otroSupervisor: SesionDeRol;
let p: Producto;

beforeAll(async () => {
  a = await crearActores();
  otroSupervisor = await sesion('supervisor');
  p = await nuevoProducto(a);
});

async function crear(extra: Record<string, unknown> = {}, token = a.coordinador.token) {
  return api('/mfg-orders', {
    token,
    body: {
      codigo: `A3-${uuidv7().slice(-12)}`,
      product_id: p.id,
      cantidad: 100,
      fecha_entrega: '2027-09-30',
      ruta: 'fundicion,mecanizado',
      ...extra,
    },
  });
}

const asignarResp = (
  id: string,
  responsable_id: string | null,
  version: number,
  token = a.coordinador.token,
) => api(`/mfg-orders/${id}/responsible`, { token, body: { responsable_id, version } });

describe('A3 · supervisor responsable (solo informativo)', () => {
  it('el coordinador lo indica al crear la orden; sin responsable por defecto', async () => {
    const sin = await (await crear()).json<OrdenProduccion>();
    expect(sin.responsable_id).toBeNull();
    const r = await crear({ responsable_id: a.supervisor.usuario.id });
    expect(r.status).toBe(201);
    expect((await r.json<OrdenProduccion>()).responsable_id).toBe(a.supervisor.usuario.id);
  });

  it('se asigna, reasigna y quita con auditoría; coordinador y admin pueden, el supervisor no', async () => {
    const o = await (await crear()).json<OrdenProduccion>();
    const seq = await ultimoSeq();
    const r1 = await asignarResp(o.id, a.supervisor.usuario.id, o.version);
    expect(r1.status).toBe(200);
    const o1 = await r1.json<OrdenProduccion>();
    expect(o1).toMatchObject({ responsable_id: a.supervisor.usuario.id, version: o.version + 1 });

    // El admin reasigna.
    const r2 = await asignarResp(o.id, otroSupervisor.usuario.id, o1.version, a.admin.token);
    expect(r2.status).toBe(200);
    const o2 = await r2.json<OrdenProduccion>();
    // Quitar el responsable.
    const r3 = await asignarResp(o.id, null, o2.version);
    expect((await r3.json<OrdenProduccion>()).responsable_id).toBeNull();

    const filas = (await auditoriaDesde(seq)).filter(
      (f) => f.accion === 'orden_produccion.responsable',
    );
    expect(filas).toHaveLength(3);

    await esperarError(
      await asignarResp(o.id, a.supervisor.usuario.id, o2.version + 1, a.supervisor.token),
      403,
      'PERMISO_DENEGADO',
    );
  });

  it('el mismo responsable no escribe; una versión vieja es conflicto; solo un supervisor activo', async () => {
    const o = await (
      await crear({ responsable_id: a.supervisor.usuario.id })
    ).json<OrdenProduccion>();
    const seq = await ultimoSeq();
    expect((await asignarResp(o.id, a.supervisor.usuario.id, o.version)).status).toBe(200);
    expect(await auditoriaDesde(seq)).toHaveLength(0);
    await esperarError(await asignarResp(o.id, otroSupervisor.usuario.id, 99), 409, 'CONFLICTO');
    // Un coordinador (no supervisor) no puede ser responsable.
    await esperarError(
      await asignarResp(o.id, a.coordinador.usuario.id, o.version),
      422,
      'RESPONSABLE_INVALIDO',
    );
    await esperarError(
      await crear({ responsable_id: a.admin.usuario.id }),
      422,
      'RESPONSABLE_INVALIDO',
    );
    await esperarError(
      await asignarResp(uuidv7(), a.supervisor.usuario.id, 1),
      404,
      'NO_ENCONTRADO',
    );
  });

  it('R3 no cambia: cualquier supervisor reporta cualquier etapa, sea o no el responsable', async () => {
    const o = await (
      await crear({ responsable_id: otroSupervisor.usuario.id })
    ).json<OrdenProduccion>();
    // `a.supervisor` NO es el responsable y reporta sin problema.
    expect((await reportar(a, o.id, { etapa: 'fundicion', tipo: 'inicio' })).status).toBe(201);
  });

  it('el detalle, la lista (filtro por responsable), el tablero y los indicadores lo muestran', async () => {
    const o = await (
      await crear({ responsable_id: a.supervisor.usuario.id })
    ).json<OrdenProduccion>();
    const d = await (
      await api(`/mfg-orders/${o.id}`, { token: a.admin.token })
    ).json<DetalleOrdenProduccion>();
    expect(d.orden.responsable_id).toBe(a.supervisor.usuario.id);

    const mias = await (
      await api(`/mfg-orders?responsable=${a.supervisor.usuario.id}`, {
        token: a.coordinador.token,
      })
    ).json<{ ordenes: OrdenProduccion[]; responsables: { id: string; nombre: string }[] }>();
    expect(mias.ordenes.length).toBeGreaterThan(0);
    expect(mias.ordenes.every((x) => x.responsable_id === a.supervisor.usuario.id)).toBe(true);
    expect(mias.responsables.map((x) => x.id)).toContain(a.supervisor.usuario.id);

    const tablero = await (
      await api('/plant/board', { token: a.supervisor.token })
    ).json<TableroPlanta>();
    expect(tablero.ordenes.find((x) => x.id === o.id)?.responsable_id).toBe(
      a.supervisor.usuario.id,
    );
    expect(tablero.responsables.some((x) => x.id === a.supervisor.usuario.id)).toBe(true);

    const ind = await (
      await api(`/indicators?responsable=${a.supervisor.usuario.id}`, {
        // v2.2 (B4): los indicadores son solo del administrador.
        token: a.admin.token,
      })
    ).json<{
      avance_ordenes: {
        orden_id: string;
        responsable_id: string | null;
        responsable: string | null;
      }[];
    }>();
    expect(ind.avance_ordenes.map((f) => f.orden_id)).toContain(o.id);
    expect(ind.avance_ordenes.every((f) => f.responsable_id === a.supervisor.usuario.id)).toBe(
      true,
    );
    expect(ind.avance_ordenes.every((f) => f.responsable !== null)).toBe(true);
  });

  it('lista de supervisores para elegir: coordinador y admin; el supervisor no', async () => {
    const r = await api('/mfg-orders/supervisors', { token: a.coordinador.token });
    expect(r.status).toBe(200);
    const { supervisores } = await r.json<{ supervisores: { id: string; nombre: string }[] }>();
    expect(supervisores.map((s) => s.id)).toContain(a.supervisor.usuario.id);
    expect(supervisores.map((s) => s.id)).not.toContain(a.coordinador.usuario.id);
    expect((await api('/mfg-orders/supervisors', { token: a.admin.token })).status).toBe(200);
    await esperarError(
      await api('/mfg-orders/supervisors', { token: a.supervisor.token }),
      403,
      'PERMISO_DENEGADO',
    );
  });

  it('el trigger también exige un supervisor activo (SQL directo)', async () => {
    const o = await (await crear()).json<OrdenProduccion>();
    await expect(
      env.DB.prepare('UPDATE mfg_orders SET responsable_id = ?, version = version + 1 WHERE id = ?')
        .bind(a.coordinador.usuario.id, o.id)
        .run(),
    ).rejects.toThrow(/RESPONSABLE_INVALIDO/);
  });
});

describe('A4 · módulo de consumo de materia prima apagado', () => {
  async function conInterruptor(valor: string | undefined, ruta: string, token: string) {
    const headers = cabecerasCliente({ Origin: ORIGEN });
    headers.set('Authorization', `Bearer ${token}`);
    const peticion = new Request(`${BASE}/api/v1${ruta}`, { headers });
    // Se llama a la app con las variables de la prueba y el interruptor indicado.
    const entorno = { ...env, MODULO_CONSUMO: valor } as typeof env;
    return app.fetch(peticion, entorno, {
      waitUntil() {},
      passThroughOnException() {},
    } as unknown as ExecutionContext);
  }

  it.each([
    '/materials',
    '/orders',
    '/consumptions/abc',
    '/evidences/abc',
    '/validations/queue',
    '/reports/orders/abc/summary',
  ])('con el interruptor apagado %s responde MODULO_NO_DISPONIBLE (404)', async (ruta) => {
    for (const valor of [undefined, 'false', '']) {
      const r = await conInterruptor(valor, ruta, a.admin.token);
      await esperarError(r, 404, 'MODULO_NO_DISPONIBLE');
    }
  });

  // v3.1 (D5): los informes de la colada comparten el prefijo /reports con el módulo de consumo, pero
  // son de la v3: deben responder con el interruptor apagado (que es el valor por defecto).
  it.each(['/reports/v3', '/reports/returns'])(
    'con el interruptor apagado %s (informes de la v3) sigue disponible',
    async (ruta) => {
      for (const valor of [undefined, 'false']) {
        const r = await conInterruptor(valor, ruta, a.admin.token);
        expect(r.status).toBe(200);
      }
    },
  );

  it('con el interruptor apagado la producción por etapas sigue funcionando', async () => {
    for (const ruta of ['/mfg-orders', '/plant/board', '/products', '/purchase-orders']) {
      const r = await conInterruptor('false', ruta, a.coordinador.token);
      expect(r.status).toBe(200);
    }
  });

  it('con el interruptor encendido el módulo responde como antes (las pruebas v1 lo activan)', async () => {
    expect((await conInterruptor('true', '/materials', a.admin.token)).status).toBe(200);
  });
});
