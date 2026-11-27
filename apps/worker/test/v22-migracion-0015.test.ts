// v2.2 (ADR 0048): la migración 0015 reconstruye `route_steps`, `mfg_orders`, `stage_reports`,
// `stage_incidents` y `corrections` (SQLite no permite cambiar un CHECK) y recrea la vista de saldos
// y 43 triggers. Se prueba sobre la D1 local aparte (`DB_MIGRACION`): se aplican las migraciones hasta
// la 0014, se cargan datos de la v2.1 y después se aplican la 0015 y la 0016 como en producción.
// Verifica que no se pierde ni cambia ninguna fila, que las FK quedan íntegras (incluida la
// autorreferencia de `mfg_orders`) y que los triggers de inmutabilidad siguen vivos.
import { uuidv7 } from '@catmetal/shared';
import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';

const db = env.DB_MIGRACION;
const t = new Date().toISOString();

const SUPERVISOR = uuidv7();
const COORDINADOR = uuidv7();
const ADMIN = uuidv7();
const PRODUCTO = uuidv7();
const ORDEN = uuidv7();
const ORDEN_HIJA = uuidv7();
const TIPO = uuidv7();
const INICIO = uuidv7();
const AVANCE = uuidv7();
const NOVEDAD_APROBADA = uuidv7();
const NOVEDAD_PENDIENTE = uuidv7();
const CORRECCION = uuidv7();
const OC = uuidv7();

type Fila = Record<string, unknown>;

async function todas<T = Fila>(sql: string, ...parametros: unknown[]): Promise<T[]> {
  const { results } = await db
    .prepare(sql)
    .bind(...parametros)
    .all<T>();
  return results;
}

function usuario(id: string, rol: string): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO users (id, nombre, email, password_hash, rol, activo, intentos_fallidos,
         bloqueado_hasta, created_at, updated_at, escritura_id)
       VALUES (?, ?, ?, 'pbkdf2-sha256$100000$c2Fs$aGFzaA', ?, 1, 0, NULL, ?, ?, ?)`,
    )
    .bind(id, `Usuario ${rol}`, `${id}@catmetal.test`, rol, t, t, uuidv7());
}

function orden(
  id: string,
  codigo: string,
  ruta: string,
  padre: string | null,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO mfg_orders (id, codigo, product_id, producto_codigo, producto_cliente,
         producto_descripcion, producto_material, producto_peso_kg, cantidad, fecha_entrega, ruta,
         parent_id, raiz_id, origen_novedad_id, estado, cerrada_at, creada_por, version, created_at,
         updated_at, escritura_id)
       VALUES (?, ?, ?, 'BUJE-1', 'ACME', 'Buje', 'ACERO AL CARBONO', 2.5, ?, '2026-12-31', ?, ?, ?,
         ?, 'abierta', NULL, ?, 1, ?, ?, ?)`,
    )
    .bind(
      id,
      codigo,
      PRODUCTO,
      padre === null ? 100 : 10,
      ruta,
      padre,
      padre === null ? id : ORDEN,
      padre === null ? null : NOVEDAD_APROBADA,
      COORDINADOR,
      t,
      t,
      uuidv7(),
    );
}

function reporte(id: string, tipo: string, buenas: number): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO stage_reports (id, order_id, etapa, tipo, buenas, fin, reportado_por,
         client_created_at, server_received_at, created_at, updated_at, escritura_id)
       VALUES (?, ?, 'fundicion', ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, ORDEN, tipo, buenas, SUPERVISOR, t, t, t, t, uuidv7());
}

function novedad(id: string, cantidad: number): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO stage_incidents (id, order_id, etapa, tipo_id, cantidad, descripcion, estado,
         reponer_desde_inicio, reportado_por, client_created_at, server_received_at, version,
         created_at, updated_at, escritura_id)
       VALUES (?, ?, 'fundicion', ?, ?, 'Rechupe', 'pendiente', 0, ?, ?, ?, 1, ?, ?, ?)`,
    )
    .bind(id, ORDEN, TIPO, cantidad, SUPERVISOR, t, t, t, t, uuidv7());
}

const TABLAS = [
  'users',
  'products',
  'incident_types',
  'mfg_orders',
  'stage_reports',
  'stage_incidents',
  'corrections',
  'purchase_orders',
  'purchase_order_lines',
  'po_allocations',
  'audit_log',
];

const antes: Record<string, Fila[]> = {};
let triggersAntes: string[] = [];

async function volcado(tabla: string, columnas: string): Promise<Fila[]> {
  return todas(`SELECT ${columnas} FROM ${tabla} ORDER BY rowid`);
}

beforeAll(async () => {
  const migraciones = env.TEST_MIGRATIONS;
  await applyD1Migrations(
    db,
    migraciones.filter((m) => m.name < '0015'),
  );
  await db.batch([
    usuario(SUPERVISOR, 'supervisor'),
    usuario(COORDINADOR, 'coordinador_logistica'),
    usuario(ADMIN, 'admin'),
    db
      .prepare(
        `INSERT INTO products (id, codigo, cliente, descripcion, material, peso_kg, ruta_habitual, activo,
           version, creado_por, created_at, updated_at)
         VALUES (?, 'BUJE-1', 'ACME', 'Buje', 'ACERO AL CARBONO', 2.5, NULL, 1, 1, ?, ?, ?)`,
      )
      .bind(PRODUCTO, COORDINADOR, t, t),
    db
      .prepare(
        `INSERT INTO incident_types (id, nombre, nombre_normalizado, exige_foto, activo, sistema,
           creado_por, version, created_at, updated_at)
         VALUES (?, 'Rechupe', 'rechupe', 0, 1, 0, ?, 1, ?, ?)`,
      )
      .bind(TIPO, SUPERVISOR, t, t),
    orden(ORDEN, 'OP-MIG-1', 'fundicion,mecanizado', null),
    reporte(INICIO, 'inicio', 0),
    reporte(AVANCE, 'avance', 60),
    novedad(NOVEDAD_APROBADA, 10),
    novedad(NOVEDAD_PENDIENTE, 5),
    db
      .prepare(
        `INSERT INTO purchase_orders (id, numero, cliente, fecha, creada_por, created_at, updated_at)
         VALUES (?, 'OC-1', 'ACME', '2026-11-01', ?, ?, ?)`,
      )
      .bind(OC, COORDINADOR, t, t),
  ]);
  // Una novedad aprobada con piezas crea su suborden (padre de la FK `origen_novedad_id`).
  await db.batch([
    db
      .prepare(
        `UPDATE stage_incidents SET estado = 'aprobada', decidida_por = ?, decidida_at = ?, version = 2,
           updated_at = ? WHERE id = ?`,
      )
      .bind(ADMIN, t, t, NOVEDAD_APROBADA),
    orden(ORDEN_HIJA, 'OP-MIG-1-S1', 'fundicion,mecanizado', ORDEN),
  ]);
  // Una corrección aplicada por su trigger (cantidad de la orden 100 → 120).
  await db
    .prepare(
      `INSERT INTO corrections (id, entidad, entidad_id, campo, valor_anterior, valor_nuevo, motivo,
         corregido_por, order_id, created_at, updated_at)
       VALUES (?, 'mfg_orders', ?, 'cantidad', '100', '120', 'Cliente amplió el pedido', ?, ?, ?, ?)`,
    )
    .bind(CORRECCION, ORDEN, ADMIN, ORDEN, t, t)
    .run();

  antes.mfg_orders = await volcado(
    'mfg_orders',
    'id, codigo, cantidad, ruta, parent_id, raiz_id, version',
  );
  antes.stage_reports = await volcado('stage_reports', 'id, order_id, etapa, tipo, buenas, fin');
  antes.stage_incidents = await volcado(
    'stage_incidents',
    'id, order_id, etapa, cantidad, estado, version',
  );
  antes.corrections = await volcado(
    'corrections',
    'id, entidad, entidad_id, campo, valor_anterior, valor_nuevo',
  );
  antes.route_steps = await volcado('route_steps', 'ruta, etapa, posicion, anterior');
  for (const tabla of TABLAS) {
    antes[`n_${tabla}`] = await todas(`SELECT count(*) AS n FROM ${tabla}`);
  }
  triggersAntes = (
    await todas<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name",
    )
  ).map((r) => r.name);

  await applyD1Migrations(
    db,
    migraciones.filter((m) => m.name >= '0015'),
  );
});

describe('migración 0015: reconstrucción sin pérdida', () => {
  it('conserva todas las filas de las tablas reconstruidas, con los mismos valores', async () => {
    expect(
      await volcado('mfg_orders', 'id, codigo, cantidad, ruta, parent_id, raiz_id, version'),
    ).toEqual(antes.mfg_orders);
    expect(await volcado('stage_reports', 'id, order_id, etapa, tipo, buenas, fin')).toEqual(
      antes.stage_reports,
    );
    expect(
      await volcado('stage_incidents', 'id, order_id, etapa, cantidad, estado, version'),
    ).toEqual(antes.stage_incidents);
    expect(
      await volcado('corrections', 'id, entidad, entidad_id, campo, valor_anterior, valor_nuevo'),
    ).toEqual(antes.corrections);
    // La corrección ya había cambiado la cantidad de la orden y subido su versión.
    expect(antes.mfg_orders?.[0]).toMatchObject({ cantidad: 120, version: 2 });
    for (const tabla of TABLAS) {
      expect(await todas(`SELECT count(*) AS n FROM ${tabla}`), tabla).toEqual(antes[`n_${tabla}`]);
    }
  });

  it('las columnas nuevas quedan en NULL y las FK íntegras', async () => {
    const o = await todas<{ purchase_order_id: string | null }>(
      'SELECT purchase_order_id FROM mfg_orders',
    );
    expect(o.every((f) => f.purchase_order_id === null)).toBe(true);
    const r = await todas<{ plano: unknown; modelo: unknown; molde: unknown }>(
      'SELECT plano, modelo, molde FROM stage_reports',
    );
    expect(r.every((f) => f.plano === null && f.modelo === null && f.molde === null)).toBe(true);
    expect(await todas('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('el catálogo de rutas conserva sus 19 pasos y suma los 26 de las rutas con Ingeniería', async () => {
    const despues = await volcado('route_steps', 'ruta, etapa, posicion, anterior');
    expect(despues.slice(0, 19)).toEqual(antes.route_steps);
    expect(despues).toHaveLength(45);
    const conIng = await todas<{ etapa: string; anterior: string | null }>(
      "SELECT etapa, anterior FROM route_steps WHERE ruta = 'ingenieria,fundicion,mecanizado' ORDER BY posicion",
    );
    expect(conIng).toEqual([
      { etapa: 'ingenieria', anterior: null },
      { etapa: 'fundicion', anterior: 'ingenieria' },
      { etapa: 'mecanizado', anterior: 'fundicion' },
      { etapa: 'recepcion', anterior: 'mecanizado' },
    ]);
  });

  it('recrea todos los triggers (más los nuevos) y la vista de saldos sigue dando lo mismo', async () => {
    const despues = (
      await todas<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name",
      )
    ).map((r) => r.name);
    for (const nombre of triggersAntes) {
      expect(despues, nombre).toContain(nombre);
    }
    expect(despues).toEqual(expect.arrayContaining(['heats_no_delete', 'heat_orders_inmutable']));
    const saldos = await todas(
      'SELECT etapa, entradas, buenas, detenidas, en_proceso FROM stage_balance WHERE order_id = ? ORDER BY posicion',
      ORDEN,
    );
    expect(saldos).toEqual([
      { etapa: 'fundicion', entradas: 120, buenas: 60, detenidas: 15, en_proceso: 45 },
      { etapa: 'mecanizado', entradas: 60, buenas: 0, detenidas: 0, en_proceso: 60 },
      { etapa: 'recepcion', entradas: 0, buenas: 0, detenidas: 0, en_proceso: 0 },
    ]);
  });

  it('los triggers de inmutabilidad y de conservación siguen protegiendo las tablas nuevas', async () => {
    await expect(db.prepare('DELETE FROM mfg_orders').run()).rejects.toThrow(/no admite DELETE/);
    await expect(db.prepare('DELETE FROM stage_reports').run()).rejects.toThrow(/no admite DELETE/);
    await expect(
      db.prepare('UPDATE stage_reports SET buenas = 1 WHERE id = ?').bind(AVANCE).run(),
    ).rejects.toThrow(/solo cambian por corrección/);
    await expect(
      db
        .prepare("UPDATE mfg_orders SET ruta = 'fundicion', version = version + 1 WHERE id = ?")
        .bind(ORDEN)
        .run(),
    ).rejects.toThrow(/los datos fijos/);
    await expect(
      db
        .prepare(
          `INSERT INTO stage_reports (id, order_id, etapa, tipo, buenas, fin, reportado_por,
             client_created_at, server_received_at, created_at, updated_at)
           VALUES (?, ?, 'fundicion', 'avance', 500, 0, ?, ?, ?, ?, ?)`,
        )
        .bind(uuidv7(), ORDEN, SUPERVISOR, t, t, t, t)
        .run(),
    ).rejects.toThrow(/CONSERVACION_ETAPA/);
    await expect(db.prepare('DELETE FROM route_steps').run()).rejects.toThrow(/no admite DELETE/);
    await expect(
      db
        .prepare(
          "INSERT INTO route_steps (ruta, etapa, posicion, created_at, updated_at) VALUES ('fundicion', 'fundicion', 9, ?, ?)",
        )
        .bind(t, t)
        .run(),
    ).rejects.toThrow(/catálogo fijo/);
  });

  it('el CHECK de etapa admite ingeniería y la suborden hereda el vínculo y no lleva Ingeniería', async () => {
    const conIng = uuidv7();
    await db
      .prepare(
        `INSERT INTO mfg_orders (id, codigo, product_id, producto_codigo, producto_cliente,
           producto_descripcion, producto_material, producto_peso_kg, cantidad, fecha_entrega, ruta,
           raiz_id, estado, creada_por, version, purchase_order_id, created_at, updated_at)
         VALUES (?, 'OP-ING', ?, 'BUJE-1', 'ACME', 'Buje', 'ACERO AL CARBONO', 2.5, 50, '2026-12-31',
           'ingenieria,fundicion', ?, 'abierta', ?, 1, ?, ?, ?)`,
      )
      .bind(conIng, PRODUCTO, conIng, COORDINADOR, OC, t, t)
      .run();
    const saldos = await todas(
      'SELECT etapa, entradas, buenas, en_proceso FROM stage_balance WHERE order_id = ? ORDER BY posicion',
      conIng,
    );
    expect(saldos).toEqual([
      { etapa: 'ingenieria', entradas: 50, buenas: 0, en_proceso: 50 },
      { etapa: 'fundicion', entradas: 0, buenas: 0, en_proceso: 0 },
      { etapa: 'recepcion', entradas: 0, buenas: 0, en_proceso: 0 },
    ]);
  });
});
