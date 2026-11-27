// v2.2 (ADR 0034, 0045, 0048): la colada (`colada.registrar`) y los reportes de Ingeniería viajan por
// `/sync/push` con el MISMO comando de dominio que la ruta REST, de forma idempotente y con la fila
// `aplicada` de `sync_mutations` en el mismo batch. Worker real y D1 local real.
import { uuidv7 } from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { auditoriaDesde, ultimoSeq } from './fase2-helpers';
import { mutacion, pushOk } from './fase3-helpers';
import {
  type Actores,
  crearActores,
  cuerpoColada,
  detalle,
  nuevaOrden,
  nuevoProducto,
} from './v2-helpers';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let a: Actores;

beforeAll(async () => {
  a = await crearActores();
});

const ahora = () => new Date().toISOString();
const empujar = (...mutaciones: unknown[]) =>
  pushOk(a.supervisor.token, a.supervisor.usuario.id, mutaciones);

async function filasDeColada(id: string) {
  const h = await env.DB.prepare('SELECT count(*) AS n FROM heats WHERE id = ?')
    .bind(id)
    .first<{ n: number }>();
  const x = await env.DB.prepare('SELECT count(*) AS n FROM heat_orders WHERE heat_id = ?')
    .bind(id)
    .first<{ n: number }>();
  return [h?.n, x?.n];
}

describe('colada.registrar por el outbox', () => {
  it('se aplica sin conexión al volver: colada, órdenes y auditoría en el mismo batch', async () => {
    const p = await nuevoProducto(a, { material: 'ACERO', peso_kg: 3 });
    const o1 = await nuevaOrden(a, 100, 'fundicion', p);
    const o2 = await nuevaOrden(a, 100, 'fundicion,mecanizado', p);
    const cuerpo = cuerpoColada([
      { order_id: o1.id, piezas: 40 },
      { order_id: o2.id, piezas: 20 },
    ]);
    const seq = await ultimoSeq();
    const m = mutacion('colada.registrar', cuerpo);
    const [r] = await empujar(m);
    expect(r).toMatchObject({ resultado: 'aplicada' });
    expect(r?.servidor).toMatchObject({ ya_registrada: false });
    expect(await filasDeColada(cuerpo.id)).toEqual([1, 2]);
    expect((await auditoriaDesde(seq)).map((f) => f.accion)).toEqual([
      'colada.registrar',
      'colada.orden',
      'colada.orden',
    ]);
    const guardada = await env.DB.prepare(
      'SELECT resultado, tipo FROM sync_mutations WHERE mutation_id = ?',
    )
      .bind(m.mutation_id)
      .first<{ resultado: string; tipo: string }>();
    expect(guardada).toEqual({ resultado: 'aplicada', tipo: 'colada.registrar' });
  });

  it('reenviar el lote o el mismo registro con otro mutation_id no escribe nada más', async () => {
    const p = await nuevoProducto(a, { material: 'ACERO', peso_kg: 3 });
    const o = await nuevaOrden(a, 100, 'fundicion', p);
    const cuerpo = cuerpoColada([{ order_id: o.id, piezas: 10 }]);
    const m = mutacion('colada.registrar', cuerpo);
    const primero = await empujar(m);
    const seq = await ultimoSeq();
    expect(await empujar(m)).toEqual(primero);
    const [otro] = await empujar(mutacion('colada.registrar', cuerpo));
    expect(otro?.resultado).toBe('aplicada');
    expect(otro?.servidor).toMatchObject({ ya_registrada: true });
    expect(await auditoriaDesde(seq)).toHaveLength(0);
    expect(await filasDeColada(cuerpo.id)).toEqual([1, 1]);
    // Con otros datos y el mismo id: conflicto (id repetido).
    const [distinto] = await empujar(mutacion('colada.registrar', { ...cuerpo, chatarra_kg: 999 }));
    expect(distinto).toMatchObject({ resultado: 'conflicto', code: 'ID_DUPLICADO' });
  });

  it('las reglas rechazan con su código y la mutación rechazada queda guardada', async () => {
    const acero = await nuevoProducto(a, { material: 'ACERO', peso_kg: 3 });
    const hierro = await nuevoProducto(a, { material: 'HIERRO GRIS', peso_kg: 3 });
    const oHierro = await nuevaOrden(a, 100, 'fundicion', hierro);
    const oAcero = await nuevaOrden(a, 100, 'fundicion', acero);
    const familia = mutacion(
      'colada.registrar',
      cuerpoColada([
        { order_id: oAcero.id, piezas: 5 },
        { order_id: oHierro.id, piezas: 5 },
      ]),
    );
    const exceso = mutacion(
      'colada.registrar',
      cuerpoColada([{ order_id: oAcero.id, piezas: 90 }], {
        chatarra_kg: 100,
        retorno_kg: 0,
        aleaciones_kg: 0,
      }),
    );
    const [r1, r2] = await empujar(familia, exceso);
    expect(r1).toMatchObject({ resultado: 'rechazada', code: 'FAMILIA_NO_COINCIDE' });
    expect(r2).toMatchObject({ resultado: 'rechazada', code: 'NETO_EXCEDE_BRUTO' });
    const fila = await env.DB.prepare('SELECT resultado FROM sync_mutations WHERE mutation_id = ?')
      .bind(familia.mutation_id)
      .first<{ resultado: string }>();
    expect(fila?.resultado).toBe('rechazada');
    expect(await filasDeColada((familia.payload as { id: string }).id)).toEqual([0, 0]);
  });

  it('solo el supervisor la envía: el coordinador y el administrador no tienen el permiso', async () => {
    const p = await nuevoProducto(a, { material: 'ACERO', peso_kg: 3 });
    const o = await nuevaOrden(a, 100, 'fundicion', p);
    for (const s of [a.coordinador, a.admin]) {
      const [r] = await pushOk(s.token, s.usuario.id, [
        mutacion('colada.registrar', cuerpoColada([{ order_id: o.id, piezas: 5 }])),
      ]);
      expect(r).toMatchObject({ resultado: 'rechazada', code: 'PERMISO_DENEGADO' });
    }
  });

  it('un payload inválido (kg negativos) se rechaza sin atascar el resto del lote', async () => {
    const p = await nuevoProducto(a, { material: 'ACERO', peso_kg: 3 });
    const o = await nuevaOrden(a, 100, 'fundicion', p);
    const mala = mutacion(
      'colada.registrar',
      cuerpoColada([{ order_id: o.id, piezas: 5 }], { chatarra_kg: -5 }),
    );
    const buena = mutacion('colada.registrar', cuerpoColada([{ order_id: o.id, piezas: 5 }]));
    const [r1, r2] = await empujar(mala, buena);
    expect(r1?.resultado).toBe('rechazada');
    expect(r2?.resultado).toBe('aplicada');
  });
});

describe('Ingeniería por el outbox', () => {
  const todos = { plano: true, modelo: true, molde: true };
  const ing = (orderId: string, tipo: 'inicio' | 'avance', extra: Record<string, unknown> = {}) =>
    mutacion('etapa.reportar', {
      id: uuidv7(),
      order_id: orderId,
      etapa: 'ingenieria',
      tipo,
      client_created_at: ahora(),
      ...extra,
    });

  it('inicio, avance y fin en un lote; al terminar pasa la cantidad completa', async () => {
    const o = await nuevaOrden(a, 60, 'ingenieria,fundicion');
    const resultados = await empujar(
      ing(o.id, 'inicio'),
      ing(o.id, 'avance', { plano: true }),
      ing(o.id, 'avance', { fin: true, ...todos }),
    );
    expect(resultados.map((r) => r.resultado)).toEqual(['aplicada', 'aplicada', 'aplicada']);
    const d = await detalle(a, o.id);
    expect(d.saldos[0]).toMatchObject({ etapa: 'ingenieria', buenas: 60, estado: 'terminada' });
    expect(d.saldos[1]).toMatchObject({ etapa: 'fundicion', entradas: 60 });
  });

  it('terminar sin los tres elementos es un payload inválido y la fundición espera', async () => {
    const o = await nuevaOrden(a, 60, 'ingenieria,fundicion');
    const [r1, r2, r3] = await empujar(
      ing(o.id, 'inicio'),
      ing(o.id, 'avance', { fin: true, plano: true }),
      mutacion('etapa.reportar', {
        id: uuidv7(),
        order_id: o.id,
        etapa: 'fundicion',
        tipo: 'inicio',
        client_created_at: ahora(),
      }),
    );
    expect(r1?.resultado).toBe('aplicada');
    expect(r2?.resultado).toBe('rechazada');
    expect(r3).toMatchObject({ resultado: 'rechazada', code: 'ETAPA_SIN_ENTRADAS' });
  });
});
