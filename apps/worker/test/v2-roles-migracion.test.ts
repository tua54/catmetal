// F1.1 (ADR 0031, enmendado por ADR 0038 AR-05): la migración 0010 reconstruye `users` con el CHECK
// de los roles de la v2 y mapea `jefe` → `coordinador_logistica`, con una fila de auditoría
// `usuario.rol_migrado` por usuario migrado (actor NULL). También recrea, con el mismo nombre, el
// trigger del validador de consumos: ahora exige un `admin` activo.
//
// Se prueba sobre una D1 local aparte (`DB_MIGRACION`, solo de pruebas): se aplican las migraciones
// hasta la 0009, se cargan datos con el rol viejo (incluidas filas que referencian a los jefes por
// FK) y después se aplica la 0010 con el mismo mecanismo de las pruebas (`applyD1Migrations`).
import { esUuidV7, uuidv7 } from '@catmetal/shared';
import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';

const db = env.DB_MIGRACION;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const t = new Date().toISOString();

const JEFE_ACTIVO = uuidv7();
const JEFE_INACTIVO = uuidv7();
const SUPERVISOR = uuidv7();
const ADMIN = uuidv7();
const ADMIN_INACTIVO = uuidv7();
const DISPOSITIVO = uuidv7();
const MATERIAL = uuidv7();
const ORDEN = uuidv7();
const CONSUMO_VALIDADO = uuidv7();

type Fila = Record<string, unknown>;

async function todas<T = Fila>(sql: string, ...parametros: unknown[]): Promise<T[]> {
  const { results } = await db
    .prepare(sql)
    .bind(...parametros)
    .all<T>();
  return results;
}

async function triggers(base: D1Database): Promise<string[]> {
  const { results } = await base
    .prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name")
    .all<{ name: string }>();
  return results.map((r) => r.name);
}

function usuario(id: string, rol: string, activo = 1): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO users (id, nombre, email, password_hash, rol, activo, intentos_fallidos,
         bloqueado_hasta, created_at, updated_at, escritura_id)
       VALUES (?, ?, ?, 'pbkdf2-sha256$100000$c2Fs$aGFzaA', ?, ?, 2, NULL, ?, ?, ?)`,
    )
    .bind(id, `Usuario ${rol}`, `${id}@catmetal.test`, rol, activo, t, t, uuidv7());
}

function consumo(id: string): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO consumptions (id, order_id, material_id, cantidad, unidad, cantidad_en_unidad_plan,
         lote, costo_unitario_cop_snapshot, registrado_por, device_id, client_created_at,
         server_received_at, created_at, updated_at)
       VALUES (?, ?, ?, 10, 'kg', 10, 'L-1', 1200, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, ORDEN, MATERIAL, SUPERVISOR, DISPOSITIVO, t, t, t, t);
}

function validacion(consumoId: string, validadoPor: string): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO validations (id, consumption_id, decision, motivo, validado_por, client_created_at,
         server_received_at, created_at, updated_at)
       VALUES (?, ?, 'aprobado', NULL, ?, ?, ?, ?, ?)`,
    )
    .bind(uuidv7(), consumoId, validadoPor, t, t, t, t);
}

let usuariosAntes: Fila[] = [];
let triggersAntes: string[] = [];
let seqAntes = 0;
const filasAntes: Record<string, number> = {};
const TABLAS = [
  'users',
  'devices',
  'materials',
  'production_orders',
  'order_supervisors',
  'consumptions',
  'validations',
  'audit_log',
];

beforeAll(async () => {
  const migraciones = env.TEST_MIGRATIONS;
  const hasta0009 = migraciones.filter((m) => m.name < '0010');
  expect(migraciones.some((m) => m.name.startsWith('0010_'))).toBe(true);
  await applyD1Migrations(db, hasta0009);

  // Datos con el rol viejo: dos jefes (uno inactivo), un supervisor, dos admin y filas que apuntan a
  // los jefes por FK (orden creada, asignación, validación y auditoría con actor).
  await db.batch([
    usuario(JEFE_ACTIVO, 'jefe'),
    usuario(JEFE_INACTIVO, 'jefe', 0),
    usuario(SUPERVISOR, 'supervisor'),
    usuario(ADMIN, 'admin'),
    usuario(ADMIN_INACTIVO, 'admin', 0),
    db
      .prepare(
        "INSERT INTO devices (id, user_id, nombre, created_at, updated_at) VALUES (?, ?, 'Tablet', ?, ?)",
      )
      .bind(DISPOSITIVO, SUPERVISOR, t, t),
    db
      .prepare(
        `INSERT INTO materials (id, codigo, nombre, unidad, costo_unitario_cop, created_at, updated_at)
         VALUES (?, 'MAT-1', 'Arena', 'kg', 1200, ?, ?)`,
      )
      .bind(MATERIAL, t, t),
    db
      .prepare(
        `INSERT INTO production_orders (id, codigo, linea, estado, creada_por, created_at, updated_at)
         VALUES (?, 'OP-1', 'Moldeo', 'en_proceso', ?, ?, ?)`,
      )
      .bind(ORDEN, JEFE_ACTIVO, t, t),
    db
      .prepare(
        `INSERT INTO order_supervisors (order_id, user_id, asignado_por, activo, created_at, updated_at)
         VALUES (?, ?, ?, 1, ?, ?)`,
      )
      .bind(ORDEN, SUPERVISOR, JEFE_ACTIVO, t, t),
    consumo(CONSUMO_VALIDADO),
    validacion(CONSUMO_VALIDADO, JEFE_ACTIVO),
    db
      .prepare(
        `INSERT INTO audit_log (id, entidad, entidad_id, accion, actor_id, server_at, created_at,
           updated_at) VALUES (?, 'production_orders', ?, 'orden.crear', ?, ?, ?, ?)`,
      )
      .bind(uuidv7(), ORDEN, JEFE_ACTIVO, t, t, t),
  ]);

  usuariosAntes = await todas('SELECT * FROM users ORDER BY id');
  triggersAntes = await triggers(db);
  seqAntes =
    (await db.prepare('SELECT max(seq) AS s FROM audit_log').first<{ s: number }>())?.s ?? 0;
  for (const tabla of TABLAS) {
    filasAntes[tabla] =
      (await db.prepare(`SELECT count(*) AS n FROM ${tabla}`).first<{ n: number }>())?.n ?? -1;
  }

  // La 0010 (y solo las que falten) con el mismo mecanismo que el resto de las pruebas.
  // Solo hasta la 0010: las posteriores (v2, 0011 y 0012) agregan tablas, triggers y semillas.
  await applyD1Migrations(
    db,
    migraciones.filter((m) => m.name < '0011'),
  );
});

describe('migración 0010: roles v2', () => {
  it('los jefes pasan a coordinador_logistica; el resto de cada fila queda igual', async () => {
    const despues = await todas('SELECT * FROM users ORDER BY id');
    expect(despues).toHaveLength(usuariosAntes.length);
    const esperado = usuariosAntes.map((u) => ({
      ...u,
      rol: u.rol === 'jefe' ? 'coordinador_logistica' : u.rol,
    }));
    expect(despues).toEqual(esperado);
    expect(despues.filter((u) => u.rol === 'jefe')).toEqual([]);
  });

  it('no pierde filas en ninguna tabla salvo las nuevas filas de auditoría', async () => {
    for (const tabla of TABLAS) {
      const n = (await db.prepare(`SELECT count(*) AS n FROM ${tabla}`).first<{ n: number }>())?.n;
      const extra = tabla === 'audit_log' ? 2 : 0;
      expect(n, tabla).toBe((filasAntes[tabla] ?? 0) + extra);
    }
  });

  it('registra una fila usuario.rol_migrado por usuario migrado, con actor NULL y seq sin saltos', async () => {
    const filas = await todas<{
      seq: number;
      id: string;
      entidad: string;
      entidad_id: string;
      actor_id: string | null;
      device_id: string | null;
      datos_antes: string;
      datos_despues: string;
      server_at: string;
      created_at: string;
      updated_at: string;
      client_at: string | null;
      alerta_reloj: number;
    }>("SELECT * FROM audit_log WHERE accion = 'usuario.rol_migrado' ORDER BY seq");
    expect(filas.map((f) => f.entidad_id).sort()).toEqual([JEFE_ACTIVO, JEFE_INACTIVO].sort());
    expect(filas.map((f) => f.seq)).toEqual([seqAntes + 1, seqAntes + 2]);
    for (const f of filas) {
      expect(f.entidad).toBe('users');
      expect(f.actor_id).toBeNull();
      expect(f.device_id).toBeNull();
      expect(f.client_at).toBeNull();
      expect(f.alerta_reloj).toBe(0);
      expect(esUuidV7(f.id), f.id).toBe(true);
      for (const fecha of [f.server_at, f.created_at, f.updated_at]) {
        expect(fecha).toMatch(ISO);
      }
      expect(JSON.parse(f.datos_antes)).toEqual({ id: f.entidad_id, rol: 'jefe' });
      expect(JSON.parse(f.datos_despues)).toEqual({
        id: f.entidad_id,
        rol: 'coordinador_logistica',
      });
    }
    expect(new Set(filas.map((f) => f.id)).size).toBe(2);
  });

  it('PRAGMA foreign_key_check queda vacío', async () => {
    expect(await todas('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('conserva todos los triggers y el índice único de email', async () => {
    expect(await triggers(db)).toEqual(triggersAntes);
    const indices = await todas<{ name: string; unique: number }>(
      'SELECT name, "unique" AS "unique" FROM pragma_index_list(\'users\') WHERE name NOT LIKE \'sqlite_autoindex_%\'',
    );
    expect(indices).toEqual([{ name: 'users_email_unico', unique: 1 }]);
    await expect(
      db.prepare('DELETE FROM users WHERE id = ?').bind(SUPERVISOR).run(),
    ).rejects.toThrow(/users no admite DELETE/);
  });

  it('el CHECK de rol admite solo los tres roles de la v2', async () => {
    await expect(usuario(uuidv7(), 'jefe').run()).rejects.toThrow(/users_rol_valido/);
    await usuario(uuidv7(), 'coordinador_logistica').run();
    await expect(
      db.prepare("UPDATE users SET rol = 'jefe' WHERE id = ?").bind(SUPERVISOR).run(),
    ).rejects.toThrow(/users_rol_valido/);
  });

  it('el validador de consumos es ahora un admin activo (mismo trigger, no se debilita)', async () => {
    const definicion = await db
      .prepare(
        "SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'validations_validador_jefe'",
      )
      .first<{ sql: string }>();
    expect(definicion?.sql).toContain("u.rol = 'admin'");
    expect(definicion?.sql).toContain('u.activo = 1');

    const [c1, c2, c3] = [uuidv7(), uuidv7(), uuidv7()];
    await db.batch([consumo(c1), consumo(c2), consumo(c3)]);
    await expect(validacion(c1, JEFE_ACTIVO).run()).rejects.toThrow(
      /solo un admin activo valida consumos/,
    );
    await expect(validacion(c1, SUPERVISOR).run()).rejects.toThrow(
      /solo un admin activo valida consumos/,
    );
    await expect(validacion(c1, ADMIN_INACTIVO).run()).rejects.toThrow(
      /solo un admin activo valida consumos/,
    );
    await validacion(c2, ADMIN).run();
    const estado = await db
      .prepare('SELECT estado FROM consumptions WHERE id = ?')
      .bind(c2)
      .first<{ estado: string }>();
    expect(estado?.estado).toBe('aprobado');
  });
});
