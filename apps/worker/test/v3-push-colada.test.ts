// v3 (ADR 0051): la colada (`colada3.registrar`) y su cierre (`colada3.cerrar`) viajan por
// `/sync/push` con el mismo comando de dominio que la ruta REST, idempotentes, y con la fila
// `aplicada` en el mismo batch. Worker real y D1 local real.
import { uuidv7 } from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { auditoriaDesde, ultimoSeq } from './fase2-helpers';
import { mutacion, pushOk } from './fase3-helpers';
import { type Actores, crearActores, nuevoProducto } from './v2-helpers';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let a: Actores;
let prod: { id: string };

beforeAll(async () => {
  a = await crearActores();
  prod = await nuevoProducto(a, { peso_kg: 2 });
});

const empujar = (...m: unknown[]) => pushOk(a.supervisor.token, a.supervisor.usuario.id, m);

describe('colada3 por el outbox', () => {
  it('se aplica al volver la conexión, es idempotente y el cierre también viaja', async () => {
    const id = uuidv7();
    const cuerpo = {
      id,
      client_created_at: new Date().toISOString(),
      cuba: 'hierro_300',
      familia: 'gris',
      clase: 'cl20',
      sinterizacion: false,
      cargas: [{ tipo: 'material', clave: 'chatarra_hr', cantidad: 100, unidad: 'kg' }],
      renglones: [{ id: uuidv7(), product_id: prod.id, buenas: 4, malas: 1 }],
    };
    const seq = await ultimoSeq();
    const m = mutacion('colada3.registrar', cuerpo);
    const [r] = await empujar(m);
    expect(r).toMatchObject({ resultado: 'aplicada' });
    expect((await auditoriaDesde(seq)).map((f) => f.accion)).toEqual([
      'colada3.registrar',
      'colada3.renglon',
    ]);
    // Reenvío del lote y del mismo registro con otro mutation_id: no escribe nada más.
    const antes = await ultimoSeq();
    const [r2] = await empujar(m);
    expect(r2).toMatchObject({ resultado: 'aplicada' });
    const [r3] = await empujar(mutacion('colada3.registrar', cuerpo));
    expect(r3?.servidor).toMatchObject({ ya_registrada: true });
    expect(await ultimoSeq()).toBe(antes);
    const [c] = await empujar(mutacion('colada3.cerrar', { id }));
    expect(c).toMatchObject({ resultado: 'aplicada' });
    const fila = await env.DB.prepare('SELECT estado FROM pours WHERE id = ?')
      .bind(id)
      .first<{ estado: string }>();
    expect(fila?.estado).toBe('cerrada');
  });
});
