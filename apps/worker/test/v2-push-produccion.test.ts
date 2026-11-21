// F3.1: las mutaciones de planta de la v2 (`etapa.reportar`, `novedad_etapa.crear`,
// `novedad_etapa.corregir`) viajan por `/sync/push` con el MISMO comando de dominio que la ruta REST
// (ADR 0034), y el tablero de planta (`GET /plant/board`). Worker real y D1 local real.
import { type TableroPlanta, uuidv7 } from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { registrarReporteEtapa } from '../src/dominio/etapas';
import { ejecutarPlan } from '../src/dominio/plan';
import { COSTO_MAXIMO_PASO, PresupuestoConsultas } from '../src/sync/presupuesto';
import { api, auditoriaDesde, contextoDe, ultimoSeq } from './fase2-helpers';
import { mutacion, pushOk } from './fase3-helpers';
import { type Actores, crearActores, detalle, nuevaOrden, producir, recibir } from './v2-helpers';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let a: Actores;

beforeAll(async () => {
  a = await crearActores();
});

const ahora = () => new Date().toISOString();

function inicio(orderId: string, etapa = 'fundicion', id = uuidv7()) {
  return mutacion('etapa.reportar', {
    id,
    order_id: orderId,
    etapa,
    tipo: 'inicio',
    client_created_at: ahora(),
  });
}

function avance(
  orderId: string,
  buenas: number,
  extra: Record<string, unknown> = {},
  etapa = 'fundicion',
  id = uuidv7(),
) {
  return mutacion('etapa.reportar', {
    id,
    order_id: orderId,
    etapa,
    tipo: 'avance',
    buenas,
    client_created_at: ahora(),
    ...extra,
  });
}

function foto() {
  return {
    id: uuidv7(),
    mime: 'image/jpeg' as const,
    tamano_bytes: 1000,
    sha256: 'b'.repeat(64),
  };
}

function novedadEnReporte(cantidad: number, fotos: ReturnType<typeof foto>[] = []) {
  return { id: uuidv7(), tipo_id: a.tipo.id, cantidad, descripcion: 'Rechupe', fotos };
}

const empujar = (...mutaciones: unknown[]) =>
  pushOk(a.supervisor.token, a.supervisor.usuario.id, mutaciones);

async function guardada(mutationId: string) {
  return env.DB.prepare('SELECT resultado, payload_json FROM sync_mutations WHERE mutation_id = ?')
    .bind(mutationId)
    .first<{ resultado: string; payload_json: string | null }>();
}

describe('push de mutaciones de planta', () => {
  it('un lote en orden (inicio y avance con novedad y fotos) se aplica y deja auditoría', async () => {
    const o = await nuevaOrden(a, 100);
    const seq = await ultimoSeq();
    const m1 = inicio(o.id);
    const m2 = avance(o.id, 90, { novedad: novedadEnReporte(10, [foto(), foto()]) });
    const resultados = await empujar(m1, m2);
    expect(resultados.map((r) => r.resultado)).toEqual(['aplicada', 'aplicada']);
    const d = await detalle(a, o.id);
    expect(d.saldos[0]).toMatchObject({ buenas: 90, detenidas: 10, en_proceso: 0 });
    expect(d.novedades[0]!.fotos).toHaveLength(2);
    expect((await auditoriaDesde(seq)).map((f) => f.accion)).toEqual([
      'etapa.iniciar',
      'etapa.reportar',
      'novedad_etapa.crear',
      'foto_novedad_etapa.crear',
      'foto_novedad_etapa.crear',
    ]);
    expect((await guardada(m1.mutation_id))?.resultado).toBe('aplicada');
    expect((await guardada(m2.mutation_id))?.resultado).toBe('aplicada');
  });

  it('reenviar el lote devuelve lo guardado y no escribe nada más', async () => {
    const o = await nuevaOrden(a, 20);
    const lote = [inicio(o.id), avance(o.id, 5)];
    const primero = await empujar(...lote);
    const seq = await ultimoSeq();
    const segundo = await empujar(...lote);
    expect(segundo).toEqual(primero);
    expect(await auditoriaDesde(seq)).toHaveLength(0);
    expect((await detalle(a, o.id)).reportes).toHaveLength(2);
  });

  it('el mismo reporte con otro mutation_id es aplicada sin escribir; con otros datos, conflicto', async () => {
    const o = await nuevaOrden(a, 20);
    await empujar(inicio(o.id));
    const id = uuidv7();
    const [primera] = await empujar(avance(o.id, 5, {}, 'fundicion', id));
    expect(primera?.resultado).toBe('aplicada');
    const seq = await ultimoSeq();
    const [igual] = await empujar(avance(o.id, 5, {}, 'fundicion', id));
    expect(igual?.resultado).toBe('aplicada');
    expect(await auditoriaDesde(seq)).toHaveLength(0);
    const [distinto] = await empujar(avance(o.id, 6, {}, 'fundicion', id));
    expect(distinto).toMatchObject({ resultado: 'conflicto', code: 'ID_DUPLICADO' });
    expect((await detalle(a, o.id)).saldos[0]).toMatchObject({ buenas: 5 });
  });

  it('las invariantes rechazan con su código y la mutación rechazada queda guardada', async () => {
    const o = await nuevaOrden(a, 100, 'fundicion,mecanizado');
    const sinIniciar = avance(o.id, 5);
    const sinEntradas = inicio(o.id, 'mecanizado');
    const [r1, r2] = await empujar(sinIniciar, sinEntradas);
    expect(r1).toMatchObject({ resultado: 'rechazada', code: 'ETAPA_NO_INICIADA' });
    expect(r2).toMatchObject({ resultado: 'rechazada', code: 'ETAPA_SIN_ENTRADAS' });
    const guardadaRechazada = await guardada(sinIniciar.mutation_id);
    expect(guardadaRechazada?.resultado).toBe('rechazada');
    expect(JSON.parse(guardadaRechazada!.payload_json!)).toMatchObject({ tipo: 'etapa.reportar' });
    await empujar(inicio(o.id));
    const exceso = avance(o.id, 101);
    expect((await empujar(exceso))[0]).toMatchObject({
      resultado: 'rechazada',
      code: 'CONSERVACION_ETAPA',
    });
    expect((await detalle(a, o.id)).reportes).toHaveLength(1);
  });

  it('si el inicio se rechaza, el avance siguiente del lote responde ETAPA_NO_INICIADA', async () => {
    const o = await nuevaOrden(a, 10, 'mecanizado');
    const resultados = await empujar(inicio(o.id, 'fundicion'), avance(o.id, 3, {}, 'fundicion'));
    expect(resultados.map((r) => [r.resultado, r.code])).toEqual([
      ['rechazada', 'ETAPA_FUERA_DE_RUTA'],
      ['rechazada', 'ETAPA_FUERA_DE_RUTA'],
    ]);
  });

  it('dos tablets envían el inicio de la misma etapa a la vez: ambas aplicadas, una fila', async () => {
    const o = await nuevaOrden(a, 10);
    const otra = await crearActores();
    const [r1, r2] = await Promise.all([
      pushOk(a.supervisor.token, a.supervisor.usuario.id, [inicio(o.id)]),
      pushOk(otra.supervisor.token, otra.supervisor.usuario.id, [inicio(o.id)]),
    ]);
    expect([r1[0]?.resultado, r2[0]?.resultado]).toEqual(['aplicada', 'aplicada']);
    expect((await detalle(a, o.id)).reportes).toHaveLength(1);
  });

  it('novedad suelta: el supervisor en una etapa productiva sí; en la recepción, rechazada', async () => {
    const o = await nuevaOrden(a, 50);
    const base = {
      tipo_id: a.tipo.id,
      cantidad: 0,
      descripcion: 'Máquina parada',
      fotos: [],
      client_created_at: ahora(),
    };
    const ok = mutacion('novedad_etapa.crear', {
      ...base,
      id: uuidv7(),
      order_id: o.id,
      etapa: 'fundicion',
    });
    const mala = mutacion('novedad_etapa.crear', {
      ...base,
      id: uuidv7(),
      order_id: o.id,
      etapa: 'recepcion',
    });
    const [r1, r2] = await empujar(ok, mala);
    expect(r1?.resultado).toBe('aplicada');
    expect(r2).toMatchObject({ resultado: 'rechazada', code: 'PERMISO_DENEGADO' });
    // El mismo envío con otro mutation_id pero la misma novedad: aplicada por clave natural.
    const repetida = mutacion(
      'novedad_etapa.crear',
      { ...ok.payload },
      { client_created_at: ok.client_created_at },
    );
    expect((await empujar(repetida))[0]?.resultado).toBe('aplicada');
    expect((await detalle(a, o.id)).novedades).toHaveLength(1);
  });

  it('corregir una novedad rechazada por el push: aplica y la original pasa a corregida', async () => {
    const o = await nuevaOrden(a, 30);
    await empujar(inicio(o.id));
    const nov = novedadEnReporte(5);
    await empujar(avance(o.id, 20, { novedad: nov }));
    const v = (await detalle(a, o.id)).novedades[0]!.version;
    await api(`/stage-incidents/${nov.id}/reject`, {
      token: a.admin.token,
      body: { version: v, motivo: 'Cantidad dudosa' },
    });
    const corregir = mutacion('novedad_etapa.corregir', {
      id: uuidv7(),
      corrige_a: nov.id,
      tipo_id: a.tipo.id,
      cantidad: 3,
      descripcion: 'Recontadas',
      fotos: [],
      client_created_at: ahora(),
    });
    const [r] = await empujar(corregir);
    expect(r?.resultado).toBe('aplicada');
    const d = await detalle(a, o.id);
    expect(d.novedades.find((n) => n.id === nov.id)?.estado).toBe('corregida');
    expect(d.saldos[0]).toMatchObject({ detenidas: 3 });
    // Corregir otra vez lo ya corregido: rechazada.
    const otra = mutacion('novedad_etapa.corregir', {
      id: uuidv7(),
      corrige_a: nov.id,
      tipo_id: a.tipo.id,
      cantidad: 1,
      descripcion: 'Otra',
      fotos: [],
      client_created_at: ahora(),
    });
    expect((await empujar(otra))[0]).toMatchObject({
      resultado: 'rechazada',
      code: 'NOVEDAD_NO_RECHAZADA',
    });
  });

  it('el coordinador y el admin no empujan mutaciones de planta (sin permiso de producción)', async () => {
    const o = await nuevaOrden(a, 10);
    for (const s of [a.coordinador, a.admin]) {
      const [r] = await pushOk(s.token, s.usuario.id, [inicio(o.id)]);
      expect(r).toMatchObject({ resultado: 'rechazada', code: 'PERMISO_DENEGADO' });
    }
    expect((await detalle(a, o.id)).reportes).toHaveLength(0);
  });

  it('el paso más caro (reporte con novedad y 5 fotos) cabe bajo el costo máximo del presupuesto', async () => {
    const o = await nuevaOrden(a, 100);
    await empujar(inicio(o.id));
    const presupuesto = new PresupuestoConsultas();
    const base = await contextoDe('supervisor');
    const ctx = {
      ...base,
      actor: { id: a.supervisor.usuario.id, rol: 'supervisor' as const },
      db: presupuesto.envolver(env.DB),
    };
    const plan = await registrarReporteEtapa(ctx, o.id, {
      id: uuidv7(),
      etapa: 'fundicion',
      tipo: 'avance',
      buenas: 10,
      fin: false,
      client_created_at: ahora(),
      novedad: novedadEnReporte(
        5,
        Array.from({ length: 5 }, () => foto()),
      ),
    });
    // Lecturas del comando + las sentencias del batch + la fila de `sync_mutations`.
    const costo = presupuesto.usadas + plan.sentencias.length + 1;
    expect(costo).toBeLessThan(COSTO_MAXIMO_PASO);
    await ejecutarPlan(ctx.db, plan);
  });
});

describe('tablero de planta', () => {
  it('órdenes abiertas con saldos, tipos activos y las novedades rechazadas propias por corregir', async () => {
    const o = await nuevaOrden(a, 40);
    await empujar(inicio(o.id));
    const nov = novedadEnReporte(4);
    await empujar(avance(o.id, 30, { novedad: nov }));
    const v = (await detalle(a, o.id)).novedades[0]!.version;
    await api(`/stage-incidents/${nov.id}/reject`, {
      token: a.admin.token,
      body: { version: v, motivo: 'Falta la causa' },
    });
    const otra = await crearActores();
    const propio = await (
      await api('/plant/board', { token: a.supervisor.token })
    ).json<TableroPlanta>();
    expect(propio.truncado).toBe(false);
    const orden = propio.ordenes.find((x) => x.id === o.id);
    expect(orden?.saldos[0]).toMatchObject({ buenas: 30, detenidas: 4, en_proceso: 6 });
    expect(propio.ordenes.every((x) => x.estado === 'abierta')).toBe(true);
    expect(propio.tipos_novedad.some((t) => t.id === a.tipo.id)).toBe(true);
    expect(propio.tipos_novedad.every((t) => t.activo)).toBe(true);
    expect(propio.novedades_por_corregir.map((n) => n.id)).toContain(nov.id);
    expect(JSON.stringify(propio)).not.toContain('storage_key');
    // Otro supervisor ve las mismas órdenes pero no las novedades ajenas.
    const ajeno = await (
      await api('/plant/board', { token: otra.supervisor.token })
    ).json<TableroPlanta>();
    expect(ajeno.ordenes.some((x) => x.id === o.id)).toBe(true);
    expect(ajeno.novedades_por_corregir.map((n) => n.id)).not.toContain(nov.id);
    // Una vez corregida, deja de aparecer.
    await empujar(
      mutacion('novedad_etapa.corregir', {
        id: uuidv7(),
        corrige_a: nov.id,
        tipo_id: a.tipo.id,
        cantidad: 2,
        descripcion: 'Recontadas',
        fotos: [],
        client_created_at: ahora(),
      }),
    );
    const despues = await (
      await api('/plant/board', { token: a.supervisor.token })
    ).json<TableroPlanta>();
    expect(despues.novedades_por_corregir.map((n) => n.id)).not.toContain(nov.id);
  });

  it('las órdenes cerradas no aparecen y se exige sesión', async () => {
    const o = await nuevaOrden(a, 10);
    await producir(a, o.id, 'fundicion', 10);
    await recibir(a, o.id, 10, { fin: true });
    expect((await detalle(a, o.id)).orden.estado).toBe('cerrada');
    const t = await (await api('/plant/board', { token: a.admin.token })).json<TableroPlanta>();
    expect(t.ordenes.some((x) => x.id === o.id)).toBe(false);
    expect((await api('/plant/board')).status).toBe(401);
  });
});
