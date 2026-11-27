// v2.2 · B3 (ADR 0048): etapa opcional de Ingeniería (plano, modelo y molde) por la API real y por
// SQL directo. Primera etapa de la ruta; no cuenta piezas; al terminarla pasa la cantidad completa
// de la orden a la siguiente etapa; una novedad sigue el ciclo normal; las subórdenes nunca la llevan.
import type {
  DetalleOrdenProduccion,
  OrdenProduccion,
  ReporteEtapa,
  TableroPlanta,
} from '@catmetal/shared';
import { ESTADO_HTTP_POR_CODIGO, uuidv7 } from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { api, auditoriaDesde, esperarError, ultimoSeq } from './fase2-helpers';
import {
  type Actores,
  crearActores,
  detalle,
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

const RUTA = 'ingenieria,fundicion,mecanizado';

function ordenConIngenieria(cantidad = 100, ruta = RUTA) {
  return nuevaOrden(a, cantidad, ruta);
}

async function saldosDe(orderId: string) {
  return (await detalle(a, orderId)).saldos.map((s) => ({
    etapa: s.etapa,
    entradas: s.entradas,
    buenas: s.buenas,
    en_proceso: s.en_proceso,
    estado: s.estado,
  }));
}

const todos = { plano: true, modelo: true, molde: true };

describe('crear la orden con Ingeniería (el coordinador decide)', () => {
  it('la ruta con Ingeniería es válida; sin ella, la orden sigue como antes; solo Ingeniería no existe', async () => {
    const con = await ordenConIngenieria();
    expect(con.ruta).toBe(RUTA);
    const sin = await nuevaOrden(a, 10, 'fundicion,mecanizado');
    expect(sin.ruta).toBe('fundicion,mecanizado');
    const p = await nuevoProducto(a);
    const r = await api('/mfg-orders', {
      token: a.coordinador.token,
      body: {
        codigo: `ING-${uuidv7().slice(-10)}`,
        product_id: p.id,
        cantidad: 5,
        fecha_entrega: '2027-07-31',
        ruta: 'ingenieria',
      },
    });
    await esperarError(r, 400, 'VALIDACION');
  });

  it('los saldos: Ingeniería recibe la cantidad completa y la fundición espera su fin', async () => {
    const o = await ordenConIngenieria(80);
    expect(await saldosDe(o.id)).toEqual([
      { etapa: 'ingenieria', entradas: 80, buenas: 0, en_proceso: 80, estado: 'pendiente' },
      { etapa: 'fundicion', entradas: 0, buenas: 0, en_proceso: 0, estado: 'pendiente' },
      { etapa: 'mecanizado', entradas: 0, buenas: 0, en_proceso: 0, estado: 'pendiente' },
      { etapa: 'recepcion', entradas: 0, buenas: 0, en_proceso: 0, estado: 'pendiente' },
    ]);
  });
});

describe('registrar Ingeniería (el supervisor, también sin conexión por el outbox)', () => {
  it('la fundición no puede empezar hasta que Ingeniería termine (R5)', async () => {
    const o = await ordenConIngenieria();
    const iniciarFundicion = () =>
      api(`/mfg-orders/${o.id}/reports`, {
        token: a.supervisor.token,
        body: {
          id: uuidv7(),
          etapa: 'fundicion',
          tipo: 'inicio',
          client_created_at: new Date().toISOString(),
        },
      });
    const sin = await iniciarFundicion();
    expect(sin.status).toBe(ESTADO_HTTP_POR_CODIGO.ETAPA_SIN_ENTRADAS);
    expect((await sin.json<{ code: string }>()).code).toBe('ETAPA_SIN_ENTRADAS');
    await reportar(a, o.id, { etapa: 'ingenieria', tipo: 'inicio' });
    await reportar(a, o.id, { etapa: 'ingenieria', tipo: 'avance', fin: true, ...todos });
    expect((await iniciarFundicion()).status).toBe(201);
  });

  it('inicio, avances que van marcando elementos y fin con los tres marcados; entonces pasa la cantidad completa', async () => {
    const o = await ordenConIngenieria(100);
    const seq = await ultimoSeq();
    const inicio = await reportar(a, o.id, { etapa: 'ingenieria', tipo: 'inicio' });
    expect(inicio.status).toBe(201);
    // Avance parcial: solo el plano y el modelo; no entrega nada.
    const parcial = await reportar(a, o.id, {
      etapa: 'ingenieria',
      tipo: 'avance',
      plano: true,
      modelo: true,
    });
    expect(parcial.status).toBe(201);
    expect((await saldosDe(o.id))[1]).toMatchObject({ etapa: 'fundicion', entradas: 0 });
    // Fin con los tres.
    const fin = await reportar(a, o.id, {
      etapa: 'ingenieria',
      tipo: 'avance',
      fin: true,
      ...todos,
    });
    expect(fin.status).toBe(201);
    const saldos = await saldosDe(o.id);
    expect(saldos[0]).toEqual({
      etapa: 'ingenieria',
      entradas: 100,
      buenas: 100,
      en_proceso: 0,
      estado: 'terminada',
    });
    expect(saldos[1]).toMatchObject({ etapa: 'fundicion', entradas: 100, en_proceso: 100 });
    // Los elementos quedan guardados en cada reporte; el inicio no marca ninguno.
    const reportes = (await detalle(a, o.id)).reportes as ReporteEtapa[];
    expect(
      reportes
        .filter((r) => r.etapa === 'ingenieria')
        .map((r) => [r.tipo, r.plano, r.modelo, r.molde]),
    ).toEqual([
      ['inicio', null, null, null],
      ['avance', true, true, false],
      ['avance', true, true, true],
    ]);
    expect((await auditoriaDesde(seq)).map((f) => f.accion)).toEqual([
      'etapa.iniciar',
      'etapa.reportar',
      'etapa.reportar',
    ]);
    // Ahora la fundición sí puede empezar y la orden sigue su curso normal hasta cerrarse.
    await producir(a, o.id, 'fundicion', 100);
    await producir(a, o.id, 'mecanizado', 100);
    await recibir(a, o.id, 100, { fin: true });
    expect((await detalle(a, o.id)).orden.estado).toBe('cerrada');
  });

  it('no se termina sin plano, modelo y molde; no cuenta piezas (el servidor lo comprueba)', async () => {
    const o = await ordenConIngenieria();
    await reportar(a, o.id, { etapa: 'ingenieria', tipo: 'inicio' });
    const seq = await ultimoSeq();
    for (const cuerpo of [
      { etapa: 'ingenieria', tipo: 'avance', fin: true },
      { etapa: 'ingenieria', tipo: 'avance', fin: true, plano: true, modelo: true },
      { etapa: 'ingenieria', tipo: 'avance', buenas: 5 },
      { etapa: 'fundicion', tipo: 'avance', plano: true },
    ]) {
      const r = await reportar(a, o.id, cuerpo);
      expect(r.status, JSON.stringify(cuerpo)).toBe(400);
    }
    expect(await auditoriaDesde(seq)).toHaveLength(0);
    expect((await saldosDe(o.id))[1]).toMatchObject({ entradas: 0 });
  });

  it('un reporte repetido (mismo id y mismos elementos) es idempotente; con otros elementos, ID_DUPLICADO', async () => {
    const o = await ordenConIngenieria();
    await reportar(a, o.id, { etapa: 'ingenieria', tipo: 'inicio' });
    const id = uuidv7();
    const cuerpo = {
      id,
      etapa: 'ingenieria',
      tipo: 'avance',
      plano: true,
      client_created_at: new Date().toISOString(),
    };
    const llamar = (extra = {}) =>
      api(`/mfg-orders/${o.id}/reports`, {
        token: a.supervisor.token,
        body: { ...cuerpo, ...extra },
      });
    expect((await llamar()).status).toBe(201);
    const seq = await ultimoSeq();
    expect((await llamar()).status).toBe(200);
    expect(await auditoriaDesde(seq)).toHaveLength(0);
    await esperarError(await llamar({ modelo: true }), 409, 'ID_DUPLICADO');
  });

  it('solo el supervisor lo registra: el coordinador y el administrador no', async () => {
    const o = await ordenConIngenieria();
    for (const t of [a.coordinador.token, a.admin.token]) {
      const r = await api(`/mfg-orders/${o.id}/reports`, {
        token: t,
        body: {
          id: uuidv7(),
          etapa: 'ingenieria',
          tipo: 'inicio',
          client_created_at: new Date().toISOString(),
        },
      });
      await esperarError(r, 403, 'PERMISO_DENEGADO');
    }
  });

  it('una orden sin Ingeniería en la ruta rechaza reportes de Ingeniería (ETAPA_FUERA_DE_RUTA)', async () => {
    const o = await nuevaOrden(a, 20, 'fundicion');
    const r = await reportar(a, o.id, { etapa: 'ingenieria', tipo: 'inicio' });
    await esperarError(
      await api(`/mfg-orders/${o.id}/reports`, {
        token: a.supervisor.token,
        body: {
          id: uuidv7(),
          etapa: 'ingenieria',
          tipo: 'inicio',
          client_created_at: new Date().toISOString(),
        },
      }),
      422,
      'ETAPA_FUERA_DE_RUTA',
    );
    expect(r.status).toBe(422);
  });

  it('el tablero de planta trae la etapa de Ingeniería con sus saldos', async () => {
    const o = await ordenConIngenieria(40);
    const tablero = await (
      await api('/plant/board', { token: a.supervisor.token })
    ).json<TableroPlanta>();
    const orden = tablero.ordenes.find((x) => x.id === o.id);
    expect(orden?.ruta).toBe(RUTA);
    expect(orden?.saldos.map((s) => s.etapa)).toEqual([
      'ingenieria',
      'fundicion',
      'mecanizado',
      'recepcion',
    ]);
  });
});

describe('novedades de Ingeniería (ciclo normal, sin piezas)', () => {
  async function novedadDe(orderId: string, cantidad = 0, tipo = a.tipo.id) {
    return api(`/mfg-orders/${orderId}/incidents`, {
      token: a.supervisor.token,
      body: {
        id: uuidv7(),
        etapa: 'ingenieria',
        tipo_id: tipo,
        cantidad,
        descripcion: 'Molde dañado',
        fotos: [],
        client_created_at: new Date().toISOString(),
      },
    });
  }

  it('una novedad con 0 piezas se crea, el admin la aprueba y no crea suborden; con piezas se rechaza', async () => {
    const o = await ordenConIngenieria();
    await reportar(a, o.id, { etapa: 'ingenieria', tipo: 'inicio' });
    await esperarError(await novedadDe(o.id, 3), 400, 'VALIDACION');
    const r = await novedadDe(o.id, 0);
    expect(r.status).toBe(201);
    const nov = await r.json<{ id: string; version: number }>();
    // Mientras esté pendiente no se puede cerrar la orden y Ingeniería puede terminar igual.
    const aprobada = await api(`/stage-incidents/${nov.id}/approve`, {
      token: a.admin.token,
      body: { version: nov.version },
    });
    expect(aprobada.status).toBe(200);
    expect((await detalle(a, o.id)).subordenes).toHaveLength(0);
  });

  it('una novedad pendiente de Ingeniería impide cerrar la orden; al decidirla, se cierra sola', async () => {
    const o = await ordenConIngenieria(10, 'ingenieria,fundicion');
    await reportar(a, o.id, { etapa: 'ingenieria', tipo: 'inicio' });
    await reportar(a, o.id, { etapa: 'ingenieria', tipo: 'avance', fin: true, ...todos });
    const nov = await (await novedadDe(o.id, 0)).json<{ id: string; version: number }>();
    await producir(a, o.id, 'fundicion', 10);
    await recibir(a, o.id, 10, { fin: true });
    // Todo recibido, pero la novedad pendiente bloquea el cierre automático.
    expect((await detalle(a, o.id)).orden.estado).toBe('abierta');
    const aprobada = await api(`/stage-incidents/${nov.id}/approve`, {
      token: a.admin.token,
      body: { version: nov.version },
    });
    expect(aprobada.status).toBe(200);
    expect((await detalle(a, o.id)).orden.estado).toBe('cerrada');
  });

  it('por SQL directo: una novedad de Ingeniería con piezas viola el CHECK', async () => {
    const o = await ordenConIngenieria();
    await expect(
      env.DB.prepare(
        `INSERT INTO stage_incidents (id, order_id, etapa, tipo_id, cantidad, descripcion, estado,
           reponer_desde_inicio, reportado_por, client_created_at, server_received_at, version,
           created_at, updated_at)
         VALUES (?, ?, 'ingenieria', ?, 2, 'x', 'pendiente', 0, ?, ?, ?, 1, ?, ?)`,
      )
        .bind(
          uuidv7(),
          o.id,
          a.tipo.id,
          a.supervisor.usuario.id,
          new Date().toISOString(),
          new Date().toISOString(),
          new Date().toISOString(),
          new Date().toISOString(),
        )
        .run(),
    ).rejects.toThrow(/INGENIERIA_SIN_PIEZAS/);
  });
});

describe('subórdenes: nunca llevan Ingeniería', () => {
  async function rechazoEnFundicion(o: OrdenProduccion, reponerDesdeInicio: boolean) {
    await reportar(a, o.id, { etapa: 'ingenieria', tipo: 'inicio' });
    await reportar(a, o.id, { etapa: 'ingenieria', tipo: 'avance', fin: true, ...todos });
    await reportar(a, o.id, { etapa: 'fundicion', tipo: 'inicio' });
    const nov = await (
      await api(`/mfg-orders/${o.id}/incidents`, {
        token: a.supervisor.token,
        body: {
          id: uuidv7(),
          etapa: 'fundicion',
          tipo_id: a.tipo.id,
          cantidad: 10,
          descripcion: 'Poros',
          fotos: [],
          client_created_at: new Date().toISOString(),
        },
      })
    ).json<{ id: string; version: number }>();
    const r = await api(`/stage-incidents/${nov.id}/approve`, {
      token: a.admin.token,
      body: { version: nov.version, reponer_desde_inicio: reponerDesdeInicio },
    });
    expect(r.status).toBe(200);
    return (await detalle(a, o.id)).subordenes[0] as OrdenProduccion;
  }

  it('el reproceso desde la etapa de la novedad no lleva Ingeniería', async () => {
    const o = await ordenConIngenieria(100);
    const s = await rechazoEnFundicion(o, false);
    expect(s.ruta).toBe('fundicion,mecanizado');
    expect(s.cantidad).toBe(10);
  });

  it('"reponer desde el inicio" arranca en la primera etapa productiva de la raíz, sin Ingeniería', async () => {
    const o = await ordenConIngenieria(100, 'ingenieria,fundicion,mecanizado');
    const s = await rechazoEnFundicion(o, true);
    expect(s.ruta).toBe('fundicion,mecanizado');
    // La suborden ve su primera etapa con las entradas completas (no espera a Ingeniería).
    const saldos = (await detalle(a, s.id)).saldos;
    expect(saldos[0]).toMatchObject({ etapa: 'fundicion', entradas: 10 });
  });

  it('por SQL directo: una suborden con Ingeniería en la ruta se rechaza', async () => {
    const o = await ordenConIngenieria(100);
    await reportar(a, o.id, { etapa: 'ingenieria', tipo: 'inicio' });
    await reportar(a, o.id, { etapa: 'ingenieria', tipo: 'avance', fin: true, ...todos });
    await reportar(a, o.id, { etapa: 'fundicion', tipo: 'inicio' });
    const nov = await (
      await api(`/mfg-orders/${o.id}/incidents`, {
        token: a.supervisor.token,
        body: {
          id: uuidv7(),
          etapa: 'fundicion',
          tipo_id: a.tipo.id,
          cantidad: 5,
          descripcion: 'Rebaba',
          fotos: [],
          client_created_at: new Date().toISOString(),
        },
      })
    ).json<{ id: string; version: number }>();
    await api(`/stage-incidents/${nov.id}/approve`, {
      token: a.admin.token,
      body: { version: nov.version },
    });
    const ahora = new Date().toISOString();
    await expect(
      env.DB.prepare(
        `INSERT INTO mfg_orders (id, codigo, product_id, producto_codigo, producto_cliente,
           producto_descripcion, producto_material, producto_peso_kg, cantidad, fecha_entrega, ruta,
           parent_id, raiz_id, origen_novedad_id, estado, creada_por, version, created_at, updated_at)
         SELECT ?, ?, product_id, producto_codigo, producto_cliente, producto_descripcion,
           producto_material, producto_peso_kg, 5, fecha_entrega, 'ingenieria,fundicion', id, raiz_id,
           ?, 'abierta', creada_por, 1, ?, ?
         FROM mfg_orders WHERE id = ?`,
      )
        .bind(uuidv7(), `${o.codigo}-S9`, nov.id, ahora, ahora, o.id)
        .run(),
    ).rejects.toThrow(/SUBORDEN_INVALIDA/);
  });
});

describe('triggers de la base (defensa en profundidad)', () => {
  it('no se termina sin los tres elementos ni con piezas, aun escribiendo por SQL', async () => {
    const o = await ordenConIngenieria();
    const insertar = (
      tipo: string,
      buenas: number,
      fin: number,
      p: number | null,
      m: number | null,
      mo: number | null,
    ) =>
      env.DB.prepare(
        `INSERT INTO stage_reports (id, order_id, etapa, tipo, buenas, fin, plano, modelo, molde,
           reportado_por, client_created_at, server_received_at, created_at, updated_at)
         VALUES (?, ?, 'ingenieria', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          uuidv7(),
          o.id,
          tipo,
          buenas,
          fin,
          p,
          m,
          mo,
          a.supervisor.usuario.id,
          new Date().toISOString(),
          new Date().toISOString(),
          new Date().toISOString(),
          new Date().toISOString(),
        )
        .run();
    await insertar('inicio', 0, 0, null, null, null);
    await expect(insertar('avance', 0, 1, 1, 1, 0)).rejects.toThrow(/INGENIERIA_INCOMPLETA/);
    await expect(insertar('avance', 3, 0, 1, 1, 1)).rejects.toThrow(/INGENIERIA_SIN_PIEZAS/);
    // Un `fin` completo sí entra y deja de ser editable (un reporte es inmutable).
    await insertar('avance', 0, 1, 1, 1, 1);
    await expect(
      env.DB.prepare(
        "UPDATE stage_reports SET molde = 0 WHERE etapa = 'ingenieria' AND order_id = ?",
      )
        .bind(o.id)
        .run(),
    ).rejects.toThrow(/inmutable/);
  });
});
