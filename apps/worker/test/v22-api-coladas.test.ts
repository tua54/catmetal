// v2.2 · B1 (ADR 0045, 0046): coladas (carga al horno) con sus órdenes, peso bruto, neto y eficiencia,
// por la API real sobre la D1 local. Incluye las validaciones del servidor, la idempotencia, las
// correcciones auditadas y la concurrencia determinista.
import type { Colada, Producto, ResultadoColada } from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { api, auditoriaDesde, esperarError, ultimoSeq } from './fase2-helpers';
import {
  type Actores,
  crearActores,
  cuerpoColada,
  nuevaOrden,
  nuevoProducto,
  producir,
  recibir,
  registrarColadaApi,
} from './v2-helpers';

let a: Actores;
let acero3: Producto;

beforeAll(async () => {
  a = await crearActores();
  acero3 = await nuevoProducto(a, { material: 'ACERO AL CARBONO', peso_kg: 3 });
});

async function cuenta(tabla: 'heats' | 'heat_orders'): Promise<number> {
  const fila = await env.DB.prepare(`SELECT count(*) AS n FROM ${tabla}`).first<{ n: number }>();
  return fila?.n ?? 0;
}

describe('registrar una colada', () => {
  it('el ejemplo del cliente: 200 + 50 + 5 = 255 kg de bruto; neto, eficiencia, retorno y reparto', async () => {
    const o1 = await nuevaOrden(a, 100, 'fundicion', acero3);
    const o2 = await nuevaOrden(a, 100, 'fundicion', acero3);
    const seq = await ultimoSeq();
    const r = await registrarColadaApi(
      a,
      cuerpoColada([
        { order_id: o1.id, piezas: 40 },
        { order_id: o2.id, piezas: 20 },
      ]),
    );
    expect(r.status).toBe(201);
    const { colada, advertencias, ya_registrada } = await r.json<ResultadoColada>();
    expect(ya_registrada).toBe(false);
    expect(advertencias).toEqual([]);
    expect(colada).toMatchObject({
      familia: 'acero',
      chatarra_kg: 200,
      retorno_kg: 50,
      aleaciones_kg: 5,
      bruto_kg: 255,
      neto_kg: 180,
      diferencia_kg: 75,
      fuera_de_rango: false,
      version: 1,
    });
    expect(colada.eficiencia_pct).toBeCloseTo(70.588, 2);
    // El bruto se reparte en proporción al neto: 40 y 20 piezas de 3 kg → 170 y 85 kg.
    const [x1, x2] = colada.ordenes;
    expect(x1).toMatchObject({ order_id: o1.id, piezas: 40, neto_kg: 120, peso_kg: 3 });
    expect(x1?.bruto_asignado_kg).toBeCloseTo(170, 6);
    expect(x2).toMatchObject({ order_id: o2.id, piezas: 20, neto_kg: 60 });
    expect(x2?.bruto_asignado_kg).toBeCloseTo(85, 6);
    // Auditoría en el mismo batch: la colada y una fila por orden (con la orden de producción).
    const filas = await auditoriaDesde(seq);
    expect(filas.map((f) => f.accion)).toEqual([
      'colada.registrar',
      'colada.orden',
      'colada.orden',
    ]);
    expect(filas.filter((f) => f.accion === 'colada.orden').map((f) => f.order_id)).toEqual([
      o1.id,
      o2.id,
    ]);
  });

  it('muchos a muchos: una orden en varias coladas y una colada para varias órdenes', async () => {
    const o1 = await nuevaOrden(a, 100, 'fundicion', acero3);
    const o2 = await nuevaOrden(a, 100, 'fundicion', acero3);
    const c1 = await (
      await registrarColadaApi(
        a,
        cuerpoColada(
          [
            { order_id: o1.id, piezas: 30 },
            { order_id: o2.id, piezas: 10 },
          ],
          { chatarra_kg: 150, retorno_kg: 0, aleaciones_kg: 0 },
        ),
      )
    ).json<ResultadoColada>();
    const c2 = await (
      await registrarColadaApi(
        a,
        cuerpoColada([{ order_id: o1.id, piezas: 25 }], {
          chatarra_kg: 100,
          retorno_kg: 0,
          aleaciones_kg: 0,
        }),
      )
    ).json<ResultadoColada>();
    const deO1 = await env.DB.prepare(
      'SELECT heat_id, piezas FROM heat_orders WHERE order_id = ? ORDER BY piezas',
    )
      .bind(o1.id)
      .all<{ heat_id: string; piezas: number }>();
    expect(deO1.results.map((f) => f.piezas)).toEqual([25, 30]);
    expect(new Set(deO1.results.map((f) => f.heat_id))).toEqual(
      new Set([c1.colada.id, c2.colada.id]),
    );
    const deC1 = await env.DB.prepare('SELECT count(*) AS n FROM heat_orders WHERE heat_id = ?')
      .bind(c1.colada.id)
      .first<{ n: number }>();
    expect(deC1?.n).toBe(2);
  });

  it('es idempotente por id: el mismo envío responde 200 sin escribir; otros datos con el mismo id, 409', async () => {
    const o = await nuevaOrden(a, 100, 'fundicion', acero3);
    const cuerpo = cuerpoColada([{ order_id: o.id, piezas: 20 }]);
    expect((await registrarColadaApi(a, cuerpo)).status).toBe(201);
    const seq = await ultimoSeq();
    const antes = [await cuenta('heats'), await cuenta('heat_orders')];
    const repetido = await registrarColadaApi(a, cuerpo);
    expect(repetido.status).toBe(200);
    expect((await repetido.json<ResultadoColada>()).ya_registrada).toBe(true);
    expect(await auditoriaDesde(seq)).toHaveLength(0);
    expect([await cuenta('heats'), await cuenta('heat_orders')]).toEqual(antes);
    await esperarError(
      await registrarColadaApi(a, { ...cuerpo, chatarra_kg: 999 }),
      409,
      'ID_DUPLICADO',
    );
  });

  it('avisa (sin bloquear) cuando la eficiencia sale del rango plausible', async () => {
    const o = await nuevaOrden(a, 100, 'fundicion', acero3);
    // 2 piezas × 3 kg = 6 kg de neto sobre 255 kg de bruto: 2,4 %.
    const r = await registrarColadaApi(a, cuerpoColada([{ order_id: o.id, piezas: 2 }]));
    expect(r.status).toBe(201);
    const { colada, advertencias } = await r.json<ResultadoColada>();
    expect(advertencias).toEqual(['EFICIENCIA_FUERA_DE_RANGO']);
    expect(colada.fuera_de_rango).toBe(true);
  });
});

describe('validaciones del servidor (no escriben nada)', () => {
  async function sinEscribir(cuerpo: Record<string, unknown>, estado: number, codigo: string) {
    const seq = await ultimoSeq();
    const antes = [await cuenta('heats'), await cuenta('heat_orders')];
    await esperarError(await registrarColadaApi(a, cuerpo), estado, codigo);
    expect(await auditoriaDesde(seq)).toHaveLength(0);
    expect([await cuenta('heats'), await cuenta('heat_orders')]).toEqual(antes);
  }

  it('las órdenes deben ser de la familia de la colada', async () => {
    const hierro = await nuevoProducto(a, { material: 'HIERRO GRIS FC250', peso_kg: 2 });
    expect(hierro.familia).toBe('hierro_gris');
    const oHierro = await nuevaOrden(a, 50, 'fundicion', hierro);
    const oAcero = await nuevaOrden(a, 50, 'fundicion', acero3);
    await sinEscribir(
      cuerpoColada([
        { order_id: oAcero.id, piezas: 10 },
        { order_id: oHierro.id, piezas: 10 },
      ]),
      422,
      'FAMILIA_NO_COINCIDE',
    );
    // Un producto sin familia tampoco coincide con ninguna.
    const raro = await nuevoProducto(a, { material: 'BRONCE SAE 40', peso_kg: 2 });
    expect(raro.familia).toBeNull();
    const oRaro = await nuevaOrden(a, 50, 'fundicion', raro);
    await sinEscribir(
      cuerpoColada([{ order_id: oRaro.id, piezas: 5 }]),
      422,
      'FAMILIA_NO_COINCIDE',
    );
  });

  it('el producto debe tener peso; la ruta, fundición; la orden, estar abierta y existir', async () => {
    const sinPeso = await nuevoProducto(a, { material: 'ACERO', peso_kg: null });
    const oSinPeso = await nuevaOrden(a, 50, 'fundicion', sinPeso);
    await sinEscribir(
      cuerpoColada([{ order_id: oSinPeso.id, piezas: 5 }]),
      422,
      'PESO_PRODUCTO_NO_DEFINIDO',
    );
    const oMecanizado = await nuevaOrden(a, 50, 'mecanizado', acero3);
    await sinEscribir(
      cuerpoColada([{ order_id: oMecanizado.id, piezas: 5 }]),
      422,
      'COLADA_ORDEN_SIN_FUNDICION',
    );
    const oCerrada = await nuevaOrden(a, 10, 'fundicion', acero3);
    await producir(a, oCerrada.id, 'fundicion', 10);
    await recibir(a, oCerrada.id, 10, { fin: true });
    await sinEscribir(cuerpoColada([{ order_id: oCerrada.id, piezas: 5 }]), 409, 'ORDEN_CERRADA');
    await sinEscribir(
      cuerpoColada([{ order_id: '019a0000-0000-7000-8000-0000000000aa', piezas: 5 }]),
      404,
      'NO_ENCONTRADO',
    );
  });

  it('el neto no puede superar el bruto', async () => {
    const o = await nuevaOrden(a, 100, 'fundicion', acero3);
    // 40 piezas × 3 kg = 120 kg de neto sobre 100 kg de bruto.
    await sinEscribir(
      cuerpoColada([{ order_id: o.id, piezas: 40 }], {
        chatarra_kg: 100,
        retorno_kg: 0,
        aleaciones_kg: 0,
      }),
      422,
      'NETO_EXCEDE_BRUTO',
    );
  });

  it('kg negativos, bruto cero, sin órdenes y órdenes repetidas son errores de validación', async () => {
    const o = await nuevaOrden(a, 100, 'fundicion', acero3);
    const una = [{ order_id: o.id, piezas: 5 }];
    await sinEscribir(cuerpoColada(una, { chatarra_kg: -1 }), 400, 'VALIDACION');
    await sinEscribir(
      cuerpoColada(una, { chatarra_kg: 0, retorno_kg: 0, aleaciones_kg: 0 }),
      400,
      'VALIDACION',
    );
    await sinEscribir(cuerpoColada([]), 400, 'VALIDACION');
    await sinEscribir(
      cuerpoColada([
        { order_id: o.id, piezas: 5 },
        { order_id: o.id, piezas: 6 },
      ]),
      400,
      'VALIDACION',
    );
    await sinEscribir(cuerpoColada(una, { familia: 'bronce' }), 400, 'VALIDACION');
    await sinEscribir(cuerpoColada(una, { chatarra_kg: 1.2345 }), 400, 'VALIDACION');
    await sinEscribir(cuerpoColada([{ order_id: o.id, piezas: 0 }]), 400, 'VALIDACION');
  });
});

describe('permisos (B1, B4)', () => {
  it('solo el supervisor registra; el coordinador y el administrador no; sin sesión, 401', async () => {
    const o = await nuevaOrden(a, 100, 'fundicion', acero3);
    const cuerpo = cuerpoColada([{ order_id: o.id, piezas: 5 }]);
    await esperarError(
      await registrarColadaApi(a, cuerpo, a.coordinador.token),
      403,
      'PERMISO_DENEGADO',
    );
    await esperarError(await registrarColadaApi(a, cuerpo, a.admin.token), 403, 'PERMISO_DENEGADO');
    expect((await api('/heats', { body: cuerpo })).status).toBe(401);
  });

  it('el listado y el detalle son un informe: solo el administrador', async () => {
    const o = await nuevaOrden(a, 100, 'fundicion', acero3);
    const { colada } = await (
      await registrarColadaApi(a, cuerpoColada([{ order_id: o.id, piezas: 10 }]))
    ).json<ResultadoColada>();
    for (const t of [a.supervisor.token, a.coordinador.token]) {
      await esperarError(await api('/heats', { token: t }), 403, 'PERMISO_DENEGADO');
      await esperarError(await api(`/heats/${colada.id}`, { token: t }), 403, 'PERMISO_DENEGADO');
    }
    const detalle = await api(`/heats/${colada.id}`, { token: a.admin.token });
    expect(detalle.status).toBe(200);
    expect(await detalle.json<Colada>()).toMatchObject({ id: colada.id, bruto_kg: 255 });
    const lista = await (
      await api('/heats?limite=100', { token: a.admin.token })
    ).json<{
      coladas: Colada[];
    }>();
    expect(lista.coladas.map((c) => c.id)).toContain(colada.id);
    const hierro = await (
      await api('/heats?familia=hierro_gris&limite=100', { token: a.admin.token })
    ).json<{ coladas: Colada[] }>();
    expect(hierro.coladas.map((c) => c.id)).not.toContain(colada.id);
    await esperarError(
      await api('/heats/019a0000-0000-7000-8000-0000000000bb', { token: a.admin.token }),
      404,
      'NO_ENCONTRADO',
    );
  });
});

describe('correcciones auditadas (R11): nunca se borra', () => {
  async function corregir(colada: string, campo: string, anterior: string, nuevo: string) {
    return api('/corrections', {
      token: a.admin.token,
      body: {
        entidad: campo === 'piezas' ? 'heat_orders' : 'heats',
        entidad_id: colada,
        campo,
        valor_anterior: anterior,
        valor_nuevo: nuevo,
        motivo: 'Error de pesaje en la báscula',
      },
    });
  }

  it('corrige los kilogramos con su corrección y su auditoría; la versión sube', async () => {
    const o = await nuevaOrden(a, 100, 'fundicion', acero3);
    const { colada } = await (
      await registrarColadaApi(a, cuerpoColada([{ order_id: o.id, piezas: 20 }]))
    ).json<ResultadoColada>();
    const seq = await ultimoSeq();
    const r = await corregir(colada.id, 'chatarra_kg', '200', '220.5');
    expect(r.status).toBe(201);
    const despues = await (
      await api(`/heats/${colada.id}`, { token: a.admin.token })
    ).json<Colada>();
    expect(despues).toMatchObject({ chatarra_kg: 220.5, bruto_kg: 275.5, version: 2 });
    expect((await auditoriaDesde(seq)).map((f) => f.accion)).toEqual([
      'correccion.crear',
      'correccion.aplicada',
    ]);
    // El valor anterior debe ser el actual: si no, otro cambio llegó antes.
    await esperarError(
      await corregir(colada.id, 'chatarra_kg', '200', '210'),
      409,
      'CORRECCION_DESACTUALIZADA',
    );
  });

  it('corrige las piezas de una orden de la colada y no deja el neto por encima del bruto', async () => {
    const o = await nuevaOrden(a, 100, 'fundicion', acero3);
    const { colada } = await (
      await registrarColadaApi(
        a,
        cuerpoColada([{ order_id: o.id, piezas: 20 }], {
          chatarra_kg: 100,
          retorno_kg: 0,
          aleaciones_kg: 0,
        }),
      )
    ).json<ResultadoColada>();
    const fila = colada.ordenes[0]!;
    expect((await corregir(fila.id, 'piezas', '20', '30')).status).toBe(201);
    // 50 piezas × 3 kg = 150 kg > 100 kg de bruto: se rechaza y no cambia nada.
    const seq = await ultimoSeq();
    await esperarError(await corregir(fila.id, 'piezas', '30', '50'), 422, 'NETO_EXCEDE_BRUTO');
    expect(await auditoriaDesde(seq)).toHaveLength(0);
    // Bajar el bruto por debajo del neto de la colada también se rechaza.
    await esperarError(
      await corregir(colada.id, 'chatarra_kg', '100', '80'),
      422,
      'NETO_EXCEDE_BRUTO',
    );
    // El bruto no puede quedar en cero ni los kg ser inválidos.
    await esperarError(await corregir(colada.id, 'chatarra_kg', '100', '-5'), 400, 'VALIDACION');
    const intacta = await (
      await api(`/heats/${colada.id}`, { token: a.admin.token })
    ).json<Colada>();
    expect(intacta).toMatchObject({ chatarra_kg: 100, version: 1 });
    expect(intacta.ordenes[0]?.piezas).toBe(30);
  });

  it('solo el administrador corrige; el supervisor y el coordinador no', async () => {
    const o = await nuevaOrden(a, 100, 'fundicion', acero3);
    const { colada } = await (
      await registrarColadaApi(a, cuerpoColada([{ order_id: o.id, piezas: 10 }]))
    ).json<ResultadoColada>();
    for (const t of [a.supervisor.token, a.coordinador.token]) {
      await esperarError(
        await api('/corrections', {
          token: t,
          body: {
            entidad: 'heats',
            entidad_id: colada.id,
            campo: 'retorno_kg',
            valor_anterior: '50',
            valor_nuevo: '60',
            motivo: 'Intento sin permiso',
          },
        }),
        403,
        'PERMISO_DENEGADO',
      );
    }
  });

  it('por SQL directo tampoco se cambia ni se borra: los triggers lo impiden', async () => {
    const o = await nuevaOrden(a, 100, 'fundicion', acero3);
    const { colada } = await (
      await registrarColadaApi(a, cuerpoColada([{ order_id: o.id, piezas: 10 }]))
    ).json<ResultadoColada>();
    await expect(
      env.DB.prepare('UPDATE heats SET chatarra_kg = 1, version = version + 1 WHERE id = ?')
        .bind(colada.id)
        .run(),
    ).rejects.toThrow(/solo cambian por corrección/);
    await expect(
      env.DB.prepare("UPDATE heats SET familia = 'nodular', version = version + 1 WHERE id = ?")
        .bind(colada.id)
        .run(),
    ).rejects.toThrow(/no cambian/);
    await expect(
      env.DB.prepare('DELETE FROM heats WHERE id = ?').bind(colada.id).run(),
    ).rejects.toThrow(/no admite DELETE/);
    await expect(env.DB.prepare('DELETE FROM heat_orders').run()).rejects.toThrow(
      /no admite DELETE/,
    );
    await expect(
      env.DB.prepare('UPDATE heat_orders SET piezas = 99 WHERE id = ?')
        .bind(colada.ordenes[0]!.id)
        .run(),
    ).rejects.toThrow(/solo cambian por corrección/);
  });
});

describe('concurrencia determinista', () => {
  it('dos coladas simultáneas sobre la misma orden entran las dos (una orden puede tener varias)', async () => {
    const o = await nuevaOrden(a, 200, 'fundicion', acero3);
    const [r1, r2] = await Promise.all([
      registrarColadaApi(a, cuerpoColada([{ order_id: o.id, piezas: 20 }])),
      registrarColadaApi(a, cuerpoColada([{ order_id: o.id, piezas: 30 }])),
    ]);
    expect([r1.status, r2.status]).toEqual([201, 201]);
    const n = await env.DB.prepare(
      'SELECT count(*) AS n, sum(piezas) AS p FROM heat_orders WHERE order_id = ?',
    )
      .bind(o.id)
      .first<{ n: number; p: number }>();
    expect(n).toEqual({ n: 2, p: 50 });
  });

  it('el mismo registro enviado dos veces a la vez: uno escribe y el otro lo reconoce', async () => {
    const o = await nuevaOrden(a, 200, 'fundicion', acero3);
    const cuerpo = cuerpoColada([{ order_id: o.id, piezas: 20 }]);
    const [r1, r2] = await Promise.all([
      registrarColadaApi(a, cuerpo),
      registrarColadaApi(a, cuerpo),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 201]);
    const n = await env.DB.prepare('SELECT count(*) AS n FROM heats WHERE id = ?')
      .bind(cuerpo.id)
      .first<{ n: number }>();
    expect(n?.n).toBe(1);
  });

  it('dos correcciones simultáneas de la misma colada con el mismo valor anterior: gana una', async () => {
    const o = await nuevaOrden(a, 100, 'fundicion', acero3);
    const { colada } = await (
      await registrarColadaApi(a, cuerpoColada([{ order_id: o.id, piezas: 10 }]))
    ).json<ResultadoColada>();
    const corregir = (nuevo: string) =>
      api('/corrections', {
        token: a.admin.token,
        body: {
          entidad: 'heats',
          entidad_id: colada.id,
          campo: 'chatarra_kg',
          valor_anterior: '200',
          valor_nuevo: nuevo,
          motivo: 'Corrección concurrente de prueba',
        },
      });
    const [r1, r2] = await Promise.all([corregir('210'), corregir('230')]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
    const final = await (await api(`/heats/${colada.id}`, { token: a.admin.token })).json<Colada>();
    expect([210, 230]).toContain(final.chatarra_kg);
    expect(final.version).toBe(2);
  });

  it('una corrección de la colada y el registro de otra sobre la misma orden no se estorban', async () => {
    const o = await nuevaOrden(a, 100, 'fundicion', acero3);
    const { colada } = await (
      await registrarColadaApi(a, cuerpoColada([{ order_id: o.id, piezas: 10 }]))
    ).json<ResultadoColada>();
    const [reg, cor] = await Promise.all([
      registrarColadaApi(a, cuerpoColada([{ order_id: o.id, piezas: 15 }])),
      api('/corrections', {
        token: a.admin.token,
        body: {
          entidad: 'heats',
          entidad_id: colada.id,
          campo: 'aleaciones_kg',
          valor_anterior: '5',
          valor_nuevo: '6',
          motivo: 'Corrección simultánea de prueba',
        },
      }),
    ]);
    expect([reg.status, cor.status]).toEqual([201, 201]);
  });
});
