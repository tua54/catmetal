// F2.3: reportes de etapa y novedades de etapa (R3, R4, R5, conservación, idempotencia, permisos).
import {
  type DetalleOrdenProduccion,
  type NovedadEtapa,
  type OrdenProduccion,
  type Producto,
  type TipoNovedadEtapa,
  uuidv7,
} from '@catmetal/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  api,
  auditoriaDesde,
  esperarError,
  sesion,
  type SesionDeRol,
  ultimoSeq,
} from './fase2-helpers';

let admin: SesionDeRol;
let coordinador: SesionDeRol;
let supervisor: SesionDeRol;
let otroSupervisor: SesionDeRol;
let producto: Producto;
let tipoSimple: TipoNovedadEtapa;
let tipoConFoto: TipoNovedadEtapa;

beforeAll(async () => {
  [admin, coordinador, supervisor, otroSupervisor] = await Promise.all([
    sesion('admin'),
    sesion('coordinador_logistica'),
    sesion('supervisor'),
    sesion('supervisor'),
  ]);
  producto = await (
    await api('/products', {
      token: coordinador.token,
      body: {
        codigo: `ET-${uuidv7().slice(-12)}`,
        cliente: 'CLI1',
        descripcion: 'Buje',
        material: 'Bronce',
        peso_kg: 1,
      },
    })
  ).json<Producto>();
  const tipo = async (exige_foto: boolean) =>
    (
      await api('/incident-types', {
        token: supervisor.token,
        body: { nombre: `Defecto ${uuidv7().slice(-10)}`, exige_foto },
      })
    ).json<TipoNovedadEtapa>();
  tipoSimple = await tipo(false);
  tipoConFoto = await tipo(true);
});

async function nuevaOrden(cantidad = 100, ruta = 'fundicion,mecanizado,alistamiento') {
  const r = await api('/mfg-orders', {
    token: coordinador.token,
    body: {
      codigo: `EO-${uuidv7().slice(-12)}`,
      product_id: producto.id,
      cantidad,
      fecha_entrega: '2027-02-28',
      ruta,
    },
  });
  expect(r.status).toBe(201);
  return r.json<OrdenProduccion>();
}

function reportar(
  token: string,
  orderId: string,
  cuerpo: Record<string, unknown>,
): Promise<Response> {
  return api(`/mfg-orders/${orderId}/reports`, {
    token,
    body: { id: uuidv7(), client_created_at: new Date().toISOString(), ...cuerpo },
  });
}

const inicio = (etapa: string) => ({ etapa, tipo: 'inicio' });
const avance = (etapa: string, buenas: number, extra: Record<string, unknown> = {}) => ({
  etapa,
  tipo: 'avance',
  buenas,
  ...extra,
});

function novedad(tipo: TipoNovedadEtapa, cantidad: number, fotos: unknown[] = []) {
  return { id: uuidv7(), tipo_id: tipo.id, cantidad, descripcion: 'Poros visibles', fotos };
}

function foto() {
  return {
    id: uuidv7(),
    mime: 'image/jpeg',
    tamano_bytes: 1234,
    sha256: 'a'.repeat(64),
  };
}

async function detalle(id: string) {
  return (await api(`/mfg-orders/${id}`, { token: admin.token })).json<DetalleOrdenProduccion>();
}

describe('reportes de etapa', () => {
  it('inicio y avances parciales: saldos de la etapa y de la siguiente, con auditoría', async () => {
    const o = await nuevaOrden(100);
    const seq = await ultimoSeq();
    expect((await reportar(supervisor.token, o.id, inicio('fundicion'))).status).toBe(201);
    expect((await reportar(supervisor.token, o.id, avance('fundicion', 40))).status).toBe(201);
    const fin = await reportar(supervisor.token, o.id, avance('fundicion', 60, { fin: true }));
    expect(fin.status).toBe(201);
    const d = await detalle(o.id);
    expect(d.saldos.map((s) => [s.etapa, s.entradas, s.buenas, s.en_proceso, s.estado])).toEqual([
      ['fundicion', 100, 100, 0, 'terminada'],
      ['mecanizado', 100, 0, 100, 'pendiente'],
      ['alistamiento', 0, 0, 0, 'pendiente'],
      ['recepcion', 0, 0, 0, 'pendiente'],
    ]);
    expect((await auditoriaDesde(seq)).map((f) => f.accion)).toEqual([
      'etapa.iniciar',
      'etapa.reportar',
      'etapa.reportar',
    ]);
  });

  it('el inicio es idempotente por id y por (orden, etapa): no escribe de nuevo', async () => {
    const o = await nuevaOrden();
    const id = uuidv7();
    const cuerpo = { id, ...inicio('fundicion'), client_created_at: new Date().toISOString() };
    const primera = await api(`/mfg-orders/${o.id}/reports`, {
      token: supervisor.token,
      body: cuerpo,
    });
    expect(primera.status).toBe(201);
    const seq = await ultimoSeq();
    const mismoId = await api(`/mfg-orders/${o.id}/reports`, {
      token: supervisor.token,
      body: cuerpo,
    });
    expect(mismoId.status).toBe(200);
    expect(await mismoId.json()).toMatchObject({ ya_registrado: true });
    const otroId = await reportar(otroSupervisor.token, o.id, inicio('fundicion'));
    expect(otroId.status).toBe(200);
    expect(await auditoriaDesde(seq)).toHaveLength(0);
    expect((await detalle(o.id)).reportes).toHaveLength(1);
    // Mismo id con otros datos → 409.
    await esperarError(
      await api(`/mfg-orders/${o.id}/reports`, {
        token: supervisor.token,
        body: { ...cuerpo, ...avance('fundicion', 5) },
      }),
      409,
      'ID_DUPLICADO',
    );
  });

  it('avance sin inicio → ETAPA_NO_INICIADA; inicio sin entradas → ETAPA_SIN_ENTRADAS', async () => {
    const o = await nuevaOrden();
    await esperarError(
      await reportar(supervisor.token, o.id, avance('fundicion', 5)),
      409,
      'ETAPA_NO_INICIADA',
    );
    await esperarError(
      await reportar(supervisor.token, o.id, inicio('mecanizado')),
      409,
      'ETAPA_SIN_ENTRADAS',
    );
  });

  it('conservación: no se pueden reportar más buenas que las entradas y nada queda escrito', async () => {
    const o = await nuevaOrden(100);
    await reportar(supervisor.token, o.id, inicio('fundicion'));
    const seq = await ultimoSeq();
    await esperarError(
      await reportar(supervisor.token, o.id, avance('fundicion', 101)),
      409,
      'CONSERVACION_ETAPA',
    );
    expect(await auditoriaDesde(seq)).toHaveLength(0);
    expect((await detalle(o.id)).reportes).toHaveLength(1);
  });

  it('una etapa fuera de la ruta → 422; la recepción no se reporta por aquí → 400', async () => {
    const o = await nuevaOrden(10, 'mecanizado');
    await esperarError(
      await reportar(supervisor.token, o.id, inicio('fundicion')),
      422,
      'ETAPA_FUERA_DE_RUTA',
    );
    expect((await reportar(supervisor.token, o.id, avance('recepcion', 1))).status).toBe(400);
  });

  it('solo el supervisor reporta; la orden debe existir', async () => {
    const o = await nuevaOrden();
    for (const s of [coordinador, admin]) {
      await esperarError(
        await reportar(s.token, o.id, inicio('fundicion')),
        403,
        'PERMISO_DENEGADO',
      );
    }
    await esperarError(
      await reportar(supervisor.token, uuidv7(), inicio('fundicion')),
      404,
      'NO_ENCONTRADO',
    );
  });

  it('un avance con novedad: las rechazadas detienen piezas y todo va en el mismo batch', async () => {
    const o = await nuevaOrden(100);
    await reportar(supervisor.token, o.id, inicio('fundicion'));
    const ok = await reportar(
      supervisor.token,
      o.id,
      avance('fundicion', 90, { novedad: novedad(tipoSimple, 10) }),
    );
    expect(ok.status).toBe(201);
    const d = await detalle(o.id);
    expect(d.saldos[0]).toMatchObject({ buenas: 90, detenidas: 10, en_proceso: 0 });
    expect(d.novedades).toHaveLength(1);
    expect(d.novedades[0]).toMatchObject({ estado: 'pendiente', cantidad: 10, falta_foto: false });

    const o2 = await nuevaOrden(100);
    await reportar(supervisor.token, o2.id, inicio('fundicion'));
    const seq = await ultimoSeq();
    await esperarError(
      await reportar(
        supervisor.token,
        o2.id,
        avance('fundicion', 95, { novedad: novedad(tipoSimple, 10) }),
      ),
      409,
      'CONSERVACION_ETAPA',
    );
    expect(await auditoriaDesde(seq)).toHaveLength(0);
    const d2 = await detalle(o2.id);
    expect(d2.reportes).toHaveLength(1);
    expect(d2.novedades).toHaveLength(0);
  });

  it('una novedad sin foto con un tipo que la exige se acepta y queda con falta_foto (AR-10)', async () => {
    const o = await nuevaOrden(100);
    await reportar(supervisor.token, o.id, inicio('fundicion'));
    const sin = await reportar(
      supervisor.token,
      o.id,
      avance('fundicion', 50, { novedad: novedad(tipoConFoto, 5) }),
    );
    expect(sin.status).toBe(201);
    const con = await reportar(
      supervisor.token,
      o.id,
      avance('fundicion', 10, { novedad: novedad(tipoConFoto, 5, [foto()]) }),
    );
    expect(con.status).toBe(201);
    const d = await detalle(o.id);
    expect(d.novedades.map((n) => [n.falta_foto, n.fotos.length]).sort()).toEqual([
      [false, 1],
      [true, 0],
    ]);
    expect(d.novedades.flatMap((n) => n.fotos).every((f) => f.subido === false)).toBe(true);
  });

  it('el id de una novedad o de una foto repetido → 409 ID_DUPLICADO sin escribir', async () => {
    const o = await nuevaOrden(100);
    await reportar(supervisor.token, o.id, inicio('fundicion'));
    const n = novedad(tipoSimple, 1);
    expect(
      (await reportar(supervisor.token, o.id, avance('fundicion', 1, { novedad: n }))).status,
    ).toBe(201);
    const seq = await ultimoSeq();
    await esperarError(
      await reportar(supervisor.token, o.id, avance('fundicion', 1, { novedad: n })),
      409,
      'ID_DUPLICADO',
    );
    expect(await auditoriaDesde(seq)).toHaveLength(0);
  });
});

describe('novedades sueltas y correcciones', () => {
  it('el supervisor registra en una etapa productiva; en la recepción solo el coordinador', async () => {
    const o = await nuevaOrden(100, 'fundicion');
    const cuerpo = (etapa: string) => ({
      ...novedad(tipoSimple, 3),
      etapa,
      client_created_at: new Date().toISOString(),
    });
    const r = await api(`/mfg-orders/${o.id}/incidents`, {
      token: supervisor.token,
      body: cuerpo('fundicion'),
    });
    expect(r.status).toBe(201);
    expect(await r.json<NovedadEtapa>()).toMatchObject({
      estado: 'pendiente',
      reportado_por: supervisor.usuario.id,
    });
    await esperarError(
      await api(`/mfg-orders/${o.id}/incidents`, {
        token: supervisor.token,
        body: cuerpo('recepcion'),
      }),
      403,
      'PERMISO_DENEGADO',
    );
    await esperarError(
      await api(`/mfg-orders/${o.id}/incidents`, {
        token: coordinador.token,
        body: cuerpo('fundicion'),
      }),
      403,
      'PERMISO_DENEGADO',
    );
    // La recepción aún no tiene entradas: 3 piezas detenidas romperían la conservación.
    await esperarError(
      await api(`/mfg-orders/${o.id}/incidents`, {
        token: coordinador.token,
        body: cuerpo('recepcion'),
      }),
      409,
      'CONSERVACION_ETAPA',
    );
    // Una novedad informativa (0 piezas) sí se registra.
    const rec = await api(`/mfg-orders/${o.id}/incidents`, {
      token: coordinador.token,
      body: { ...cuerpo('recepcion'), cantidad: 0 },
    });
    expect(rec.status).toBe(201);
  });

  it('corregir exige una novedad rechazada y del mismo autor', async () => {
    const o = await nuevaOrden(100, 'fundicion');
    const creada = await (
      await api(`/mfg-orders/${o.id}/incidents`, {
        token: supervisor.token,
        body: {
          ...novedad(tipoSimple, 2),
          etapa: 'fundicion',
          client_created_at: new Date().toISOString(),
        },
      })
    ).json<NovedadEtapa>();
    const cuerpo = { ...novedad(tipoSimple, 2), client_created_at: new Date().toISOString() };
    await esperarError(
      await api(`/stage-incidents/${creada.id}/correct`, {
        token: otroSupervisor.token,
        body: cuerpo,
      }),
      403,
      'PERMISO_DENEGADO',
    );
    await esperarError(
      await api(`/stage-incidents/${creada.id}/correct`, { token: supervisor.token, body: cuerpo }),
      409,
      'NOVEDAD_NO_RECHAZADA',
    );
    await esperarError(
      await api(`/stage-incidents/${uuidv7()}/correct`, { token: supervisor.token, body: cuerpo }),
      404,
      'NO_ENCONTRADO',
    );
  });
});
