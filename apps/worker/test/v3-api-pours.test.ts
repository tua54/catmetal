// v3 · V2/V3/V3b (ADR 0051, 0054–0057): colada por la API real sobre la D1 local. Carga por catálogo,
// numeración del día, idempotencia, cierre, decisiones del coordinador (aprobar, reproceso, rechazo,
// recuperar), costo vigente y permisos.
import { uuidv7 } from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { api, esperarError } from './fase2-helpers';
import { type Actores, crearActores, nuevoProducto } from './v2-helpers';

let a: Actores;
let producto: { id: string; codigo: string };

async function clasificar(id: string, familia3: string, clase: string): Promise<void> {
  await env.DB.prepare(
    'UPDATE products SET familia3 = ?, clase = ?, version = version + 1 WHERE id = ?',
  )
    .bind(familia3, clase, id)
    .run();
}

function cuerpo(extra: Record<string, unknown> = {}, renglones?: unknown[]) {
  return {
    id: uuidv7(),
    client_created_at: new Date().toISOString(),
    cuba: 'hierro_300',
    familia: 'gris',
    clase: 'cl20',
    sinterizacion: false,
    cargas: [
      { tipo: 'material', clave: 'chatarra_hr', cantidad: 200, unidad: 'kg' },
      { tipo: 'material', clave: 'retorno', cantidad: 100, unidad: 'kg' },
      { tipo: 'consumible', clave: 'termocuplas', cantidad: 2, unidad: 'und' },
    ],
    renglones: renglones ?? [{ id: uuidv7(), product_id: producto.id, buenas: 10, malas: 2 }],
    ...extra,
  };
}

beforeAll(async () => {
  a = await crearActores();
  producto = await nuevoProducto(a, { material: 'GRIS', peso_kg: 5 });
  await clasificar(producto.id, 'gris', 'cl20');
  await env.DB.prepare(
    `INSERT INTO cost_catalog (id, familia, clase, costo_kg, vigente_desde, creado_por, created_at)
     VALUES (?, 'gris', 'cl20', 4, '2020-01-01', ?, ?)`,
  )
    .bind(uuidv7(), a.admin.usuario.id, new Date().toISOString())
    .run();
});

describe('registrar una colada', () => {
  it('201 con número del día, campaña, bruto y eficiencias; el reintento responde 200', async () => {
    const c = cuerpo();
    const r = await api('/pours', { token: a.supervisor.token, body: c });
    expect(r.status).toBe(201);
    const { pour, ya_registrada } = await r.json<{
      pour: Record<string, unknown>;
      ya_registrada: boolean;
    }>();
    expect(ya_registrada).toBe(false);
    expect(pour).toMatchObject({
      bruto_kg: 300,
      estado: 'abierta',
      aprobacion: 'pendiente',
      neto_bueno_kg: 50,
      neto_malo_kg: 10,
    });
    expect(pour.eficiencia_buenas_pct).toBeCloseTo(16.67, 1);
    expect(typeof pour.identificador).toBe('string');
    const otra = await api('/pours', { token: a.supervisor.token, body: c });
    expect(otra.status).toBe(200);
    const segunda = await api('/pours', { token: a.supervisor.token, body: cuerpo() });
    const n1 = pour.numero as number;
    expect((await segunda.json<{ pour: { numero: number } }>()).pour.numero).toBe(n1 + 1);
  });

  it('la clase debe ser de la familia y las cargas de la familia', async () => {
    await esperarError(
      await api('/pours', { token: a.supervisor.token, body: cuerpo({ clase: 'ferritico' }) }),
      422,
      'CLASE_NO_ES_DE_FAMILIA',
    );
    await esperarError(
      await api('/pours', {
        token: a.supervisor.token,
        body: cuerpo({
          cargas: [{ tipo: 'material', clave: 'ferrocromo_ac', cantidad: 10, unidad: 'kg' }],
        }),
      }),
      422,
      'CARGA_NO_VALIDA',
    );
  });

  it('v3.4 (H5): una colada puede sacar piezas de un producto de otra clase de la familia', async () => {
    const otro = await nuevoProducto(a, { material: 'GRIS', peso_kg: 3 });
    await clasificar(otro.id, 'gris', 'cl30');
    const r = await api('/pours', {
      token: a.supervisor.token,
      body: cuerpo({}, [{ id: uuidv7(), product_id: otro.id, buenas: 4, malas: 1 }]),
    });
    expect(r.status).toBe(201);
    const { pour } = await r.json<{ pour: Record<string, unknown> }>();
    expect(pour).toMatchObject({ clase: 'cl20', neto_bueno_kg: 12, neto_malo_kg: 3 });
  });

  it('v3.5 (I3): /pour-products lista los productos activos de la familia, de cualquier clase', async () => {
    const ferr = await nuevoProducto(a, { material: 'NODULAR', peso_kg: 2 });
    const perl = await nuevoProducto(a, { material: 'NODULAR', peso_kg: 2 });
    const inactivo = await nuevoProducto(a, { material: 'NODULAR', peso_kg: 2 });
    const gris = await nuevoProducto(a, { material: 'GRIS', peso_kg: 2 });
    await clasificar(ferr.id, 'nodular', 'ferritico');
    await clasificar(perl.id, 'nodular', 'perlitico');
    await clasificar(inactivo.id, 'nodular', 'ferritico');
    await env.DB.prepare('UPDATE products SET activo = 0, version = version + 1 WHERE id = ?')
      .bind(inactivo.id)
      .run();
    await clasificar(gris.id, 'gris', 'cl20');
    const r = await api('/pour-products?familia=nodular', { token: a.supervisor.token });
    expect(r.status).toBe(200);
    const filas = await r.json<{ product_id: string; clase: string; descripcion: string }[]>();
    const ids = filas.map((f) => f.product_id);
    expect(ids).toEqual(expect.arrayContaining([ferr.id, perl.id]));
    expect(ids).not.toContain(inactivo.id);
    expect(ids).not.toContain(gris.id);
    expect(new Set(filas.map((f) => f.clase))).toEqual(
      expect.objectContaining(new Set(['ferritico', 'perlitico'])),
    );
    expect(filas[0]).toHaveProperty('descripcion');
    // Un producto sin orden de producción entra a la colada y se cuenta en su clase.
    const colada = await api('/pours', {
      token: a.supervisor.token,
      body: cuerpo(
        {
          familia: 'nodular',
          clase: 'ferritico',
          cargas: [{ tipo: 'material', clave: 'chatarra_hr', cantidad: 300, unidad: 'kg' }],
        },
        [
          { id: uuidv7(), product_id: ferr.id, buenas: 90, malas: 0 },
          { id: uuidv7(), product_id: perl.id, buenas: 10, malas: 0 },
        ],
      ),
    });
    expect(colada.status).toBe(201);
  });

  it('solo el supervisor registra', async () => {
    await esperarError(
      await api('/pours', { token: a.coordinador.token, body: cuerpo() }),
      403,
      'PERMISO_DENEGADO',
    );
    await esperarError(
      await api('/pours', { token: a.admin.token, body: cuerpo() }),
      403,
      'PERMISO_DENEGADO',
    );
  });
});

describe('cierre y decisiones del coordinador', () => {
  async function coladaCerrada(buenas = 10) {
    const renglon = uuidv7();
    const c = cuerpo({}, [{ id: renglon, product_id: producto.id, buenas, malas: 0 }]);
    expect((await api('/pours', { token: a.supervisor.token, body: c })).status).toBe(201);
    return { id: c.id, renglon };
  }
  const decidir = (id: string, decisiones: unknown[], token = a.coordinador.token) =>
    api(`/pours/${id}/decisions`, { token, body: { decisiones } });

  it('nada se decide con la colada abierta; cerrada y aprobada queda disponible', async () => {
    const { id, renglon } = await coladaCerrada();
    await esperarError(
      await decidir(id, [{ id: uuidv7(), item_id: renglon, tipo: 'aprobar', piezas: 10 }]),
      422,
      'COLADA_NO_CERRADA',
    );
    expect((await api(`/pours/${id}/close`, { token: a.supervisor.token, body: {} })).status).toBe(
      200,
    );
    await esperarError(
      await decidir(
        id,
        [{ id: uuidv7(), item_id: renglon, tipo: 'aprobar', piezas: 10 }],
        a.supervisor.token,
      ),
      403,
      'PERMISO_DENEGADO',
    );
    const r = await decidir(id, [{ id: uuidv7(), item_id: renglon, tipo: 'aprobar', piezas: 10 }]);
    expect(r.status).toBe(200);
    const p = await r.json<{
      aprobacion: string;
      renglones: { aprobadas: number; pendientes: number }[];
    }>();
    expect(p.aprobacion).toBe('aprobada');
    expect(p.renglones[0]).toMatchObject({ aprobadas: 10, pendientes: 0 });
  });

  it('reproceso con costo vigente, recuperación parcial, paso a rechazo y rechazo definitivo', async () => {
    const { id, renglon } = await coladaCerrada(10);
    await api(`/pours/${id}/close`, { token: a.supervisor.token, body: {} });
    const sin = await decidir(id, [
      { id: uuidv7(), item_id: renglon, tipo: 'reproceso', piezas: 4 },
    ]);
    await esperarError(sin, 400, 'VALIDACION');
    const d1 = await decidir(id, [
      { id: uuidv7(), item_id: renglon, tipo: 'aprobar', piezas: 3 },
      { id: uuidv7(), item_id: renglon, tipo: 'reproceso', piezas: 4, motivo: 'rebaba' },
      { id: uuidv7(), item_id: renglon, tipo: 'rechazo', piezas: 3, motivo: 'poros' },
    ]);
    expect(d1.status).toBe(200);
    const costo = await env.DB.prepare(
      "SELECT costo_kg FROM pour_decisions WHERE item_id = ? AND tipo = 'reproceso'",
    )
      .bind(renglon)
      .first<{ costo_kg: number }>();
    expect(costo?.costo_kg).toBe(4);
    const p1 = await d1.json<{
      aprobacion: string;
      renglones: Record<string, number>[];
      eficiencia_buenas_pct: number;
    }>();
    expect(p1.aprobacion).toBe('aprobada');
    expect(p1.renglones[0]).toMatchObject({ en_reproceso: 4, rechazadas: 3, aprobadas: 3 });
    // El rechazo resta del neto bueno: (10 - 3) × 5 = 35 kg sobre 300 kg de bruto.
    expect(p1.eficiencia_buenas_pct).toBeCloseTo(11.67, 1);
    const d2 = await decidir(id, [
      { id: uuidv7(), item_id: renglon, tipo: 'recuperar', piezas: 1 },
      {
        id: uuidv7(),
        item_id: renglon,
        tipo: 'reproceso_a_rechazo',
        piezas: 3,
        motivo: 'no recuperable',
      },
    ]);
    expect(d2.status).toBe(200);
    expect((await d2.json<{ renglones: Record<string, number>[] }>()).renglones[0]).toMatchObject({
      en_reproceso: 0,
      aprobadas: 4,
      rechazadas: 6,
    });
    await esperarError(
      await decidir(id, [{ id: uuidv7(), item_id: renglon, tipo: 'recuperar', piezas: 1 }]),
      422,
      'PIEZAS_EN_REPROCESO_INSUFICIENTES',
    );
    // Una decisión es inmutable (el rechazo es definitivo): ni UPDATE ni DELETE.
    await expect(
      env.DB.prepare('UPDATE pour_decisions SET piezas = 1 WHERE item_id = ?').bind(renglon).run(),
    ).rejects.toThrow();
    await expect(
      env.DB.prepare('DELETE FROM pour_decisions WHERE item_id = ?').bind(renglon).run(),
    ).rejects.toThrow();
  });

  it('v3.5 (J2): aprobar, reproceso, rechazo y recuperar en llamadas separadas deja la recuperación aplicada', async () => {
    const { id, renglon } = await coladaCerrada(20);
    await api(`/pours/${id}/close`, { token: a.supervisor.token, body: {} });
    const una = async (tipo: string, piezas: number, motivo?: string) =>
      decidir(id, [
        { id: uuidv7(), item_id: renglon, tipo, piezas, ...(motivo ? { motivo } : {}) },
      ]);
    expect((await una('aprobar', 10)).status).toBe(200);
    expect((await una('reproceso', 6, 'rebabas')).status).toBe(200);
    expect((await una('rechazo', 4, 'poros')).status).toBe(200);
    const r = await una('recuperar', 6);
    expect(r.status).toBe(200);
    const filas = (await r.json<{ renglones: Record<string, number>[] }>()).renglones[0];
    expect(filas).toMatchObject({ en_reproceso: 0, aprobadas: 16, rechazadas: 4 });
    const lista = await (
      await api('/pours?aprobacion=aprobada', { token: a.coordinador.token })
    ).json<{ id: string; renglones: Record<string, number>[] }[]>();
    expect(lista.find((x) => x.id === id)?.renglones[0]).toMatchObject({
      en_reproceso: 0,
      aprobadas: 16,
    });
  });

  it('no se decide más de lo pendiente', async () => {
    const { id, renglon } = await coladaCerrada(5);
    await api(`/pours/${id}/close`, { token: a.supervisor.token, body: {} });
    await esperarError(
      await decidir(id, [{ id: uuidv7(), item_id: renglon, tipo: 'aprobar', piezas: 6 }]),
      422,
      'PIEZAS_PENDIENTES_INSUFICIENTES',
    );
  });

  it('devolver por error de datos: el supervisor corrige y cierra de nuevo; no si ya hay decisiones', async () => {
    const { id, renglon } = await coladaCerrada(5);
    await api(`/pours/${id}/close`, { token: a.supervisor.token, body: {} });
    const dev = await api(`/pours/${id}/return`, {
      token: a.coordinador.token,
      body: { motivo: 'cantidad mal digitada' },
    });
    expect(dev.status).toBe(200);
    expect(await dev.json()).toMatchObject({ estado: 'abierta', aprobacion: 'devuelta' });
    const ed = await api(`/pours/${id}/items`, {
      token: a.supervisor.token,
      method: 'PUT',
      body: { renglones: [{ id: renglon, product_id: producto.id, buenas: 4, malas: 1 }] },
    });
    expect(ed.status).toBe(200);
    await api(`/pours/${id}/close`, { token: a.supervisor.token, body: {} });
    await decidir(id, [{ id: uuidv7(), item_id: renglon, tipo: 'aprobar', piezas: 1 }]);
    await esperarError(
      await api(`/pours/${id}/return`, {
        token: a.coordinador.token,
        body: { motivo: 'otra vez' },
      }),
      409,
      'COLADA_YA_APROBADA',
    );
  });

  it('cerrada es solo lectura: no se editan los renglones', async () => {
    const { id, renglon } = await coladaCerrada(5);
    await api(`/pours/${id}/close`, { token: a.supervisor.token, body: {} });
    await esperarError(
      await api(`/pours/${id}/items`, {
        token: a.supervisor.token,
        method: 'PUT',
        body: { renglones: [{ id: renglon, product_id: producto.id, buenas: 9, malas: 0 }] },
      }),
      409,
      'COLADA_CERRADA',
    );
  });
});

describe('colada en dos momentos (v3.4, H9)', () => {
  it('se guarda sin piezas, no se cierra sin piezas y se cierra «sin piezas buenas» con observación', async () => {
    const c = cuerpo({}, []);
    const r = await api('/pours', { token: a.supervisor.token, body: c });
    expect(r.status).toBe(201);
    expect((await r.json<{ pour: { estado: string } }>()).pour.estado).toBe('abierta');
    await esperarError(
      await api(`/pours/${c.id}/close`, { token: a.supervisor.token, body: {} }),
      422,
      'COLADA_SIN_PIEZAS',
    );
    await esperarError(
      await api(`/pours/${c.id}/close`, { token: a.supervisor.token, body: { sin_piezas: true } }),
      400,
      'VALIDACION',
    );
    const ok = await api(`/pours/${c.id}/close`, {
      token: a.supervisor.token,
      body: { sin_piezas: true, observacion: 'Colada fría' },
    });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ estado: 'cerrada', aprobacion: 'aprobada' });
  });

  it('las piezas se agregan después con «Continuar» y entonces se cierra', async () => {
    const c = cuerpo({}, []);
    await api('/pours', { token: a.supervisor.token, body: c });
    const put = await api(`/pours/${c.id}/items`, {
      token: a.supervisor.token,
      method: 'PUT',
      body: { renglones: [{ id: uuidv7(), product_id: producto.id, buenas: 3, malas: 0 }] },
    });
    expect(put.status).toBe(200);
    // Sin cuerpo (como las tablets anteriores).
    const cierre = await api(`/pours/${c.id}/close`, { token: a.supervisor.token, method: 'POST' });
    expect(cierre.status).toBe(200);
    expect(await cierre.json()).toMatchObject({ estado: 'cerrada', aprobacion: 'pendiente' });
  });
});

describe('cierre automático al terminar el día (V4)', () => {
  it('cierra las coladas abiertas de días anteriores y deja su auditoría; las de hoy siguen abiertas; las sin piezas no se cierran (H9)', async () => {
    const { cerrarVencidas } = await import('../src/dominio/pours');
    const t = new Date().toISOString();
    const insertar = async (id: string, numero: number) =>
      env.DB.prepare(
        `INSERT INTO pours (id, fecha, numero, cuba, familia, clase, sinterizacion, campana, estado, aprobacion, registrada_por,
           client_created_at, server_received_at, version, created_at, updated_at)
         VALUES (?, '2021-03-01', ?, 'hierro_300', 'gris', 'cl20', 0, 1, 'abierta', 'pendiente', ?, ?, ?, 1, ?, ?)`,
      )
        .bind(id, numero, a.supervisor.usuario.id, t, t, t, t)
        .run();
    const conPiezas = uuidv7();
    const sinPiezas = uuidv7();
    await insertar(conPiezas, 1);
    await insertar(sinPiezas, 2);
    await env.DB.prepare(
      `INSERT INTO pour_items (id, pour_id, product_id, buenas, malas, peso_kg, clase_producto, created_at, updated_at)
       VALUES (?, ?, ?, 2, 0, 5, 'cl20', ?, ?)`,
    )
      .bind(uuidv7(), conPiezas, producto.id, t, t)
      .run();
    const hoy = await api('/pours', { token: a.supervisor.token, body: cuerpo() });
    const hoyId = (await hoy.json<{ pour: { id: string } }>()).pour.id;
    expect(await cerrarVencidas(env.DB, t)).toBeGreaterThanOrEqual(1);
    const estado = async (id: string) =>
      env.DB.prepare('SELECT estado, aprobacion FROM pours WHERE id = ?')
        .bind(id)
        .first<{ estado: string; aprobacion: string }>();
    expect(await estado(conPiezas)).toEqual({ estado: 'cerrada', aprobacion: 'pendiente' });
    // Sin piezas: queda abierta (marcada en Mis coladas y en el tablero del coordinador).
    expect(await estado(sinPiezas)).toEqual({ estado: 'abierta', aprobacion: 'pendiente' });
    expect((await estado(hoyId))?.estado).toBe('abierta');
    const aud = async (id: string) =>
      (
        await env.DB.prepare(
          "SELECT count(*) AS n FROM audit_log WHERE entidad_id = ? AND accion = 'colada3.cerrar_auto'",
        )
          .bind(id)
          .first<{ n: number }>()
      )?.n;
    expect(await aud(conPiezas)).toBe(1);
    expect(await aud(sinPiezas)).toBe(0);
  });
});
