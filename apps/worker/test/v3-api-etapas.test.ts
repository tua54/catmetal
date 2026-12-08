/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call -- las respuestas JSON de la API se leen sin tipar en esta prueba de contrato */
// v3 (ADR 0053): con las demás etapas apagadas la línea se cumple con las piezas buenas de fundición;
// al encender mecanizado, las buenas aprobadas son su entrada y la línea solo se cumple con su salida.
import { uuidv7 } from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { api, esperarError } from './fase2-helpers';
import { type Actores, crearActores, nuevoProducto } from './v2-helpers';

let a: Actores;

beforeAll(async () => {
  a = await crearActores();
});

describe('interruptor de mecanizado', () => {
  it('paso de las piezas buenas a la siguiente etapa y cumplimiento de la orden', async () => {
    const p = await nuevoProducto(a, { peso_kg: 2 });
    await env.DB.prepare(
      "UPDATE products SET familia3='gris', clase='cl20', version=version+1 WHERE id=?",
    )
      .bind(p.id)
      .run();
    const linea = {
      id: uuidv7(),
      prioridad: 1,
      cliente: 'ETAPAS',
      product_id: p.id,
      unidades: 10,
      fecha_entrega: '2099-01-01',
    };
    await api('/req-lines', { token: a.coordinador.token, body: { lineas: [linea] } });
    const id = uuidv7();
    const item = uuidv7();
    await api('/pours', {
      token: a.supervisor.token,
      body: {
        id,
        client_created_at: new Date().toISOString(),
        cuba: 'hierro_300',
        familia: 'gris',
        clase: 'cl20',
        cargas: [{ tipo: 'material', clave: 'chatarra_hr', cantidad: 500, unidad: 'kg' }],
        renglones: [{ id: item, product_id: p.id, buenas: 10, malas: 0 }],
      },
    });
    await api(`/pours/${id}/close`, { token: a.supervisor.token, body: {} });
    await api(`/pours/${id}/decisions`, {
      token: a.coordinador.token,
      body: { decisiones: [{ id: uuidv7(), item_id: item, tipo: 'aprobar', piezas: 10 }] },
    });
    const cumplidas = async () =>
      (await (await api('/req-lines', { token: a.coordinador.token })).json<any[]>()).find(
        (l) => l.id === linea.id,
      ).cumplidas;
    expect(await cumplidas()).toBe(10); // solo fundición: la línea se cumple con las buenas
    const salida = (piezas: number) =>
      api('/stage-outputs', {
        token: a.supervisor.token,
        body: { id: uuidv7(), etapa: 'mecanizado', product_id: p.id, piezas },
      });
    await esperarError(await salida(1), 422, 'ETAPA_APAGADA');
    expect(
      (
        await api('/stage-switches/mecanizado', {
          token: a.admin.token,
          method: 'PUT',
          body: { activa: true },
        })
      ).status,
    ).toBe(200);
    try {
      expect(await cumplidas()).toBe(0); // entrada: 10 buenas; salida de mecanizado: 0
      const flujo = await (await api('/stage-flow', { token: a.supervisor.token })).json<any>();
      expect(flujo.ultima_etapa_activa).toBe('mecanizado');
      expect(flujo.productos.find((x: any) => x.product_id === p.id)).toMatchObject({
        fundicion_aprobadas: 10,
        mecanizado: 0,
      });
      await esperarError(await salida(11), 409, 'CONSERVACION_ETAPA');
      expect((await salida(6)).status).toBe(201);
      expect(await cumplidas()).toBe(6);
      expect((await salida(4)).status).toBe(201);
      expect(await cumplidas()).toBe(10);
      await esperarError(await salida(1), 409, 'CONSERVACION_ETAPA');
    } finally {
      await api('/stage-switches/mecanizado', {
        token: a.admin.token,
        method: 'PUT',
        body: { activa: false },
      });
    }
    expect(await cumplidas()).toBe(10); // apagada otra vez: vuelve a contar fundición; nada se borró
  });
});
