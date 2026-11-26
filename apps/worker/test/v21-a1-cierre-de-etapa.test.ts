// v2.1 · A1: cerrar una etapa sin piezas en proceso y mostrar las piezas "en suborden".
// Escenario real (PRUEBA-1): 1000 piezas; la novedad de 100 llega en la ÚLTIMA etapa (y en la
// primera); las buenas siempre siguen a la siguiente etapa.
import {
  type DetalleOrdenProduccion,
  type NovedadEtapa,
  type OrdenProduccion,
  type Producto,
  type TipoNovedadEtapa,
  uuidv7,
} from '@catmetal/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { api, sesion, type SesionDeRol } from './fase2-helpers';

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
        codigo: `A1-${uuidv7().slice(-12)}`,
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
      body: { nombre: `Poros ${uuidv7().slice(-10)}`, exige_foto: false },
    })
  ).json<TipoNovedadEtapa>();
});

async function nuevaOrden(cantidad: number): Promise<OrdenProduccion> {
  const r = await api('/mfg-orders', {
    token: coordinador.token,
    body: {
      codigo: `A1O-${uuidv7().slice(-12)}`,
      product_id: producto.id,
      cantidad,
      fecha_entrega: '2027-06-30',
      ruta: 'fundicion,mecanizado,alistamiento',
    },
  });
  expect(r.status).toBe(201);
  return r.json<OrdenProduccion>();
}

async function reportar(orderId: string, cuerpo: Record<string, unknown>): Promise<Response> {
  return api(`/mfg-orders/${orderId}/reports`, {
    token: supervisor.token,
    body: { id: uuidv7(), client_created_at: new Date().toISOString(), ...cuerpo },
  });
}

async function detalle(id: string): Promise<DetalleOrdenProduccion> {
  return (await api(`/mfg-orders/${id}`, { token: admin.token })).json<DetalleOrdenProduccion>();
}

/** Pasa `buenas` por una etapa completa (inicio + entrega con fin). */
async function terminar(orderId: string, etapa: string, buenas: number) {
  expect((await reportar(orderId, { etapa, tipo: 'inicio' })).status).toBe(201);
  expect((await reportar(orderId, { etapa, tipo: 'avance', buenas, fin: true })).status).toBe(201);
}

async function aprobarNovedad(orderId: string, novedadId: string, extra = {}) {
  const d = await detalle(orderId);
  const n = d.novedades.find((x) => x.id === novedadId) as NovedadEtapa;
  const r = await api(`/stage-incidents/${novedadId}/approve`, {
    token: admin.token,
    body: { version: n.version, ...extra },
  });
  expect(r.status).toBe(200);
}

async function reportarConNovedad(orderId: string, etapa: string, buenas: number, fin: boolean) {
  const id = uuidv7();
  const r = await reportar(orderId, {
    etapa,
    tipo: 'avance',
    buenas,
    fin,
    novedad: { id, tipo_id: tipo.id, cantidad: 100, descripcion: 'Poros visibles', fotos: [] },
  });
  expect(r.status).toBe(201);
  return id;
}

describe('A1 · novedad en la ÚLTIMA etapa', () => {
  it('con en proceso 0 se puede terminar la etapa con una entrega de 0 y fin', async () => {
    const o = await nuevaOrden(1000);
    await terminar(o.id, 'fundicion', 1000);
    await terminar(o.id, 'mecanizado', 1000);
    await reportar(o.id, { etapa: 'alistamiento', tipo: 'inicio' });
    const nov = await reportarConNovedad(o.id, 'alistamiento', 900, false);
    await aprobarNovedad(o.id, nov);

    let d = await detalle(o.id);
    const antes = d.saldos.find((s) => s.etapa === 'alistamiento')!;
    expect([antes.entradas, antes.buenas, antes.detenidas, antes.en_proceso]).toEqual([
      1000, 900, 100, 0,
    ]);
    // Las 100 aprobadas ya están en la suborden, no "detenidas".
    expect(antes.en_suborden).toBe(100);

    // Intentar entregar 900 más no cabe: no hay piezas en la etapa.
    const mas = await reportar(o.id, {
      etapa: 'alistamiento',
      tipo: 'avance',
      buenas: 900,
      fin: true,
    });
    expect(mas.status).toBe(409);

    // Terminar la etapa sin entregar piezas.
    const fin = await reportar(o.id, {
      etapa: 'alistamiento',
      tipo: 'avance',
      buenas: 0,
      fin: true,
    });
    expect(fin.status).toBe(201);
    d = await detalle(o.id);
    const despues = d.saldos.find((s) => s.etapa === 'alistamiento')!;
    expect(despues.estado).toBe('terminada');
    expect(despues.en_suborden).toBe(100);
    expect(d.subordenes).toHaveLength(1);
    expect(d.subordenes[0]!.origen_novedad_id).toBe(nov);
  });

  it('una etapa con en proceso 0 no se ve "en proceso" detrás de una etapa siguiente terminada', async () => {
    const o = await nuevaOrden(1000);
    await terminar(o.id, 'fundicion', 1000);
    await terminar(o.id, 'mecanizado', 1000);
    await reportar(o.id, { etapa: 'alistamiento', tipo: 'inicio' });
    const nov = await reportarConNovedad(o.id, 'alistamiento', 900, false);
    await aprobarNovedad(o.id, nov);
    // El coordinador recibe las 900 y termina la recepción (como en la prueba del usuario).
    const rec = await api(`/mfg-orders/${o.id}/receptions`, {
      token: coordinador.token,
      body: {
        id: uuidv7(),
        recibidas: 900,
        fin: true,
        client_created_at: new Date().toISOString(),
      },
    });
    expect(rec.status).toBe(201);
    const d = await detalle(o.id);
    const estados = Object.fromEntries(d.saldos.map((s) => [s.etapa, s.estado]));
    expect(estados).toMatchObject({ recepcion: 'terminada', alistamiento: 'terminada' });
  });
});

describe('A1 · novedad en la PRIMERA etapa', () => {
  it('las buenas siguen a la etapa siguiente y la primera se termina con 0 y fin', async () => {
    const o = await nuevaOrden(1000);
    await reportar(o.id, { etapa: 'fundicion', tipo: 'inicio' });
    const nov = await reportarConNovedad(o.id, 'fundicion', 900, false);
    await aprobarNovedad(o.id, nov, { reponer_desde_inicio: true });

    let d = await detalle(o.id);
    expect(d.saldos.find((s) => s.etapa === 'mecanizado')!.entradas).toBe(900);
    const f = d.saldos.find((s) => s.etapa === 'fundicion')!;
    expect([f.en_proceso, f.en_suborden, f.estado]).toEqual([0, 100, 'en_proceso']);

    const fin = await reportar(o.id, { etapa: 'fundicion', tipo: 'avance', buenas: 0, fin: true });
    expect(fin.status).toBe(201);
    d = await detalle(o.id);
    expect(d.saldos.find((s) => s.etapa === 'fundicion')!.estado).toBe('terminada');
    // Mecanizado puede iniciar con las 900 que ya le llegaron.
    expect((await reportar(o.id, { etapa: 'mecanizado', tipo: 'inicio' })).status).toBe(201);
  });
});
