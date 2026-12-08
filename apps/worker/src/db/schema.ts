// Esquema de D1 (SQLite) con Drizzle: tablas de docs/spec.md §4 más las adiciones de las
// ADR 0008 y 0009 (ver docs/desviaciones.md D2).
//
// Convenciones:
// - Los nombres de las propiedades son los de las columnas (snake_case, en español como en la spec),
//   igual que los tipos de `@catmetal/shared`.
// - IDs: TEXT con UUID v7. Excepciones: `audit_log.seq` (cursor de sync, ADR 0005), `settings.clave`
//   y las PK compuestas de `order_supervisors` y `order_planned_materials`.
// - Fechas: TEXT con `Date.prototype.toISOString()` (24 caracteres, milisegundos y `Z`); un CHECK
//   rechaza cualquier otro formato para que el orden lexicográfico siga siendo el cronológico.
// - Booleanos: INTEGER 0/1 con CHECK (Drizzle los expone como `boolean`).
// - JSON: TEXT con `json_valid`.
// - Sin `ON DELETE CASCADE`: nada se borra (los triggers de `migrations/0001_triggers.sql` lo impiden).
// - Los CHECK se escriben con nombres de columna sin calificar: así los genera drizzle-kit tal cual.
// - Los triggers NO viven aquí: Drizzle no los gestiona (ADR 0006).

import {
  CAMPOS_CORREGIBLES,
  CLASES_FILA_IMPORTACION,
  DECISIONES,
  ESTADOS_CONSUMO,
  ESTADOS_IMPORTACION,
  ESTADOS_NOVEDAD_ETAPA,
  ESTADOS_ORDEN,
  ESTADOS_ORDEN_PRODUCCION,
  ETAPAS,
  ETAPAS_PRODUCTIVAS,
  FAMILIAS_MATERIAL,
  MAX_EVIDENCIA_BYTES,
  MAX_PDF_ORDEN_COMPRA_BYTES,
  MIMES_EVIDENCIA,
  RESULTADOS_MUTACION,
  ROLES,
  RUTAS,
  RUTAS_BASE,
  TIPOS_NOVEDAD,
  TIPOS_REPORTE_ETAPA,
  UNIDADES,
} from '@catmetal/shared';
import { sql, type SQL } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

/** Tamaño máximo de `sync_mutations.payload_json` (64 KiB, ADR 0009). */
export const MAX_PAYLOAD_JSON_BYTES = 65_536;

// ---------------------------------------------------------------------------------------------
// Ayudantes para los CHECK. Solo reciben nombres de columna y constantes del código (nunca datos
// de usuario), por eso es seguro construir el SQL con `sql.raw`.
// ---------------------------------------------------------------------------------------------

const IDENTIFICADOR = /^[a-z_][a-z0-9_]*$/;

function columna(nombre: string): string {
  if (!IDENTIFICADOR.test(nombre)) {
    throw new Error(`Nombre de columna no válido en un CHECK: ${nombre}`);
  }
  return nombre;
}

function literal(valor: string): string {
  return `'${valor.replaceAll("'", "''")}'`;
}

/** Texto `col IN ('a', 'b', ...)` con los valores de una constante de `@catmetal/shared`. */
function listaSql(nombre: string, valores: readonly string[]): string {
  return `${columna(nombre)} IN (${valores.map(literal).join(', ')})`;
}

/** `col IN ('a', 'b', ...)` con los valores de una constante de `@catmetal/shared`. */
function enLista(nombre: string, valores: readonly string[]): SQL {
  return sql.raw(listaSql(nombre, valores));
}

/** Booleano 0/1. */
function booleano(nombre: string): SQL {
  return sql.raw(`${columna(nombre)} IN (0, 1)`);
}

/** Patrón de `toISOString()`: `2026-10-29T20:55:00.000Z`. */
const PATRON_ISO = "'????-??-??T??:??:??.???Z'";

function condicionFecha(nombre: string): string {
  const c = columna(nombre);
  return `(length(${c}) = 24 AND ${c} GLOB ${PATRON_ISO})`;
}

/**
 * Fechas en formato `toISOString()`. Las obligatorias deben cumplirlo; las opcionales pueden ser NULL.
 */
function fechas(obligatorias: readonly string[], opcionales: readonly string[] = []): SQL {
  const partes = [
    ...obligatorias.map(condicionFecha),
    ...opcionales.map((nombre) => `(${columna(nombre)} IS NULL OR ${condicionFecha(nombre)})`),
  ];
  return sql.raw(partes.join(' AND '));
}

/** Texto JSON válido (o NULL si la columna lo admite). */
function json(nombre: string, nullable = false): SQL {
  const c = columna(nombre);
  return sql.raw(nullable ? `${c} IS NULL OR json_valid(${c})` : `json_valid(${c})`);
}

/** Columnas `created_at` y `updated_at`, presentes en todas las tablas. */
function marcasDeTiempo() {
  return {
    created_at: text('created_at').notNull(),
    updated_at: text('updated_at').notNull(),
  };
}

const MARCAS = ['created_at', 'updated_at'] as const;

/**
 * Marca de escritura (ADR 0028, A1): UUID v7 que fija la sentencia principal de cada escritura
 * auditada y que comprueban su auditoría y sus dependientes en el mismo batch. Es INTERNA: los tipos
 * `Fila*` la omiten, no entra en ninguna lista `COLUMNAS_*`, no la exporta el backup y nunca sale
 * por la API ni por `/sync/*`. Anulable: las filas anteriores a la migración 0009 quedan en NULL.
 * En `consumptions` es la marca de la última escritura DIRECTA (el trigger
 * `validations_aplica_decision` no la fija).
 */
function marcaDeEscritura() {
  return { escritura_id: text('escritura_id') };
}

/** Nombre de la columna de la marca de escritura (ADR 0028). */
export const COLUMNA_MARCA = 'escritura_id';

// ---------------------------------------------------------------------------------------------
// Usuarios, dispositivos y sesiones
// ---------------------------------------------------------------------------------------------

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    nombre: text('nombre').notNull(),
    /** Único y siempre en minúsculas (un CHECK lo exige). */
    email: text('email').notNull(),
    /** Formato autodescriptivo `pbkdf2-sha256$100000$<sal_b64>$<hash_b64>` (ADR 0007). */
    password_hash: text('password_hash').notNull(),
    rol: text('rol', { enum: ROLES }).notNull(),
    activo: integer('activo', { mode: 'boolean' }).notNull().default(true),
    intentos_fallidos: integer('intentos_fallidos').notNull().default(0),
    bloqueado_hasta: text('bloqueado_hasta'),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    uniqueIndex('users_email_unico').on(t.email),
    check('users_email_minusculas', sql`email = lower(email) AND length(trim(email)) > 0`),
    check('users_rol_valido', enLista('rol', ROLES)),
    check('users_activo_booleano', booleano('activo')),
    check('users_intentos_no_negativos', sql`intentos_fallidos >= 0`),
    check('users_fechas_iso', fechas(MARCAS, ['bloqueado_hasta'])),
  ],
);

export const devices = sqliteTable(
  'devices',
  {
    /** Lo propone el cliente (UUID v7 por usuario y navegador, ADR 0008). */
    id: text('id').primaryKey(),
    user_id: text('user_id')
      .notNull()
      .references(() => users.id),
    /** Id por navegador, compartido entre usuarios de una tablet (ADR 0008). */
    instalacion_id: text('instalacion_id'),
    nombre: text('nombre'),
    user_agent: text('user_agent'),
    ultimo_sync_at: text('ultimo_sync_at'),
    ...marcasDeTiempo(),
  },
  (t) => [
    index('devices_user_id').on(t.user_id),
    check('devices_fechas_iso', fechas(MARCAS, ['ultimo_sync_at'])),
  ],
);

export const refresh_tokens = sqliteTable(
  'refresh_tokens',
  {
    id: text('id').primaryKey(),
    user_id: text('user_id')
      .notNull()
      .references(() => users.id),
    device_id: text('device_id')
      .notNull()
      .references(() => devices.id),
    /** HMAC-SHA256(REFRESH_SECRET, token) en hex (ADR 0007). Nunca el token. */
    token_hash: text('token_hash').notNull(),
    familia_id: text('familia_id').notNull(),
    expira_at: text('expira_at').notNull(),
    revocado_at: text('revocado_at'),
    /**
     * Id del token que lo reemplazó al rotar. Sin FK a propósito: la rotación inserta el nuevo y
     * luego actualiza el viejo en el mismo batch (ADR 0008).
     */
    reemplazado_por: text('reemplazado_por'),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    uniqueIndex('refresh_tokens_token_hash').on(t.token_hash),
    index('refresh_tokens_user_id').on(t.user_id),
    index('refresh_tokens_familia_id').on(t.familia_id),
    // Sesiones vigentes por usuario y dispositivo: middleware, login y revocaciones (ADR 0010, H7).
    index('refresh_tokens_vigentes_usuario')
      .on(t.user_id, t.device_id)
      .where(sql`revocado_at IS NULL`),
    // Purga del cron (revisión de la Fase 3, B5): `DELETE … WHERE expira_at < ?` sin recorrer la tabla.
    index('refresh_tokens_expira_at').on(t.expira_at),
    check('refresh_tokens_token_hash_hex', sql`length(token_hash) = 64`),
    check('refresh_tokens_fechas_iso', fechas([...MARCAS, 'expira_at'], ['revocado_at'])),
  ],
);

/**
 * Cupos de login por (cuenta, origen) (ADR 0018, M1). Tabla TÉCNICA, como `refresh_tokens`: no es
 * de negocio, no tiene trigger de inmutabilidad y el cron de mantenimiento purga las filas viejas.
 * Su historia de seguridad (bloqueos y desbloqueos) queda en `audit_log` (entidad `login_cupos`).
 */
export const login_cupos = sqliteTable(
  'login_cupos',
  {
    user_id: text('user_id')
      .notNull()
      .references(() => users.id),
    /**
     * `d:<nonce>` (dispositivo conocido), `ip:<hmac>` (origen desconocido: HMAC de la IP
     * normalizada, nunca la IP) o `g` (tope global de los orígenes desconocidos de la cuenta).
     */
    origen: text('origen').notNull(),
    fallos: integer('fallos').notNull(),
    /** Inicio de la ventana fija de 15 min (primer fallo). */
    ventana_inicio: text('ventana_inicio').notNull(),
    bloqueado_hasta: text('bloqueado_hasta'),
    /** Id aleatorio de la última reserva: encadena las sentencias del mismo batch. */
    reserva_id: text('reserva_id').notNull(),
    ...marcasDeTiempo(),
  },
  (t) => [
    primaryKey({ name: 'login_cupos_pk', columns: [t.user_id, t.origen] }),
    // Purga del cron: filas sin cambios hace más de 24 h, sin recorrer la tabla.
    index('login_cupos_updated_at').on(t.updated_at),
    check('login_cupos_fallos_no_negativos', sql`fallos >= 0`),
    check(
      'login_cupos_origen_valido',
      sql`origen = 'g' OR (origen GLOB 'd:?*' AND length(origen) <= 64) OR (origen GLOB 'ip:?*' AND length(origen) <= 64)`,
    ),
    check('login_cupos_fechas_iso', fechas([...MARCAS, 'ventana_inicio'], ['bloqueado_hasta'])),
  ],
);

// ---------------------------------------------------------------------------------------------
// Configuración
// ---------------------------------------------------------------------------------------------

export const settings = sqliteTable(
  'settings',
  {
    /** Por ejemplo `tolerancia_pct` o `sync_epoca` (ADR 0009). */
    clave: text('clave').primaryKey(),
    /** Valor JSON (por ejemplo `5` o `"0193…"`). */
    valor: text('valor').notNull(),
    /** NULL cuando lo escribe el sistema (migración inicial). */
    actualizado_por: text('actualizado_por').references(() => users.id),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  () => [check('settings_valor_json', json('valor')), check('settings_fechas_iso', fechas(MARCAS))],
);

// ---------------------------------------------------------------------------------------------
// Catálogos y órdenes
// ---------------------------------------------------------------------------------------------

export const materials = sqliteTable(
  'materials',
  {
    id: text('id').primaryKey(),
    codigo: text('codigo').notNull(),
    nombre: text('nombre').notNull(),
    unidad: text('unidad', { enum: UNIDADES }).notNull(),
    /** Pesos colombianos, entero. */
    costo_unitario_cop: integer('costo_unitario_cop').notNull(),
    activo: integer('activo', { mode: 'boolean' }).notNull().default(true),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    uniqueIndex('materials_codigo_unico').on(t.codigo),
    check('materials_unidad_valida', enLista('unidad', UNIDADES)),
    check('materials_costo_no_negativo', sql`costo_unitario_cop >= 0`),
    check('materials_activo_booleano', booleano('activo')),
    check('materials_fechas_iso', fechas(MARCAS)),
  ],
);

export const production_orders = sqliteTable(
  'production_orders',
  {
    id: text('id').primaryKey(),
    /** Por ejemplo `OP-2026-0587`. */
    codigo: text('codigo').notNull(),
    linea: text('linea').notNull(),
    estado: text('estado', { enum: ESTADOS_ORDEN }).notNull().default('planeada'),
    fecha_inicio: text('fecha_inicio'),
    fecha_fin: text('fecha_fin'),
    creada_por: text('creada_por')
      .notNull()
      .references(() => users.id),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    uniqueIndex('production_orders_codigo_unico').on(t.codigo),
    index('production_orders_estado').on(t.estado),
    check('production_orders_estado_valido', enLista('estado', ESTADOS_ORDEN)),
    check('production_orders_fechas_iso', fechas(MARCAS, ['fecha_inicio', 'fecha_fin'])),
  ],
);

export const order_supervisors = sqliteTable(
  'order_supervisors',
  {
    order_id: text('order_id')
      .notNull()
      .references(() => production_orders.id),
    user_id: text('user_id')
      .notNull()
      .references(() => users.id),
    asignado_por: text('asignado_por')
      .notNull()
      .references(() => users.id),
    activo: integer('activo', { mode: 'boolean' }).notNull().default(true),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    primaryKey({ name: 'order_supervisors_pk', columns: [t.order_id, t.user_id] }),
    index('order_supervisors_user_id').on(t.user_id),
    check('order_supervisors_activo_booleano', booleano('activo')),
    check('order_supervisors_fechas_iso', fechas(MARCAS)),
  ],
);

export const order_planned_materials = sqliteTable(
  'order_planned_materials',
  {
    order_id: text('order_id')
      .notNull()
      .references(() => production_orders.id),
    material_id: text('material_id')
      .notNull()
      .references(() => materials.id),
    cantidad_planeada: real('cantidad_planeada').notNull(),
    unidad: text('unidad', { enum: UNIDADES }).notNull(),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    primaryKey({ name: 'order_planned_materials_pk', columns: [t.order_id, t.material_id] }),
    index('order_planned_materials_material_id').on(t.material_id),
    check('order_planned_materials_cantidad_positiva', sql`cantidad_planeada > 0`),
    check('order_planned_materials_unidad_valida', enLista('unidad', UNIDADES)),
    check('order_planned_materials_fechas_iso', fechas(MARCAS)),
  ],
);

// ---------------------------------------------------------------------------------------------
// Consumos, novedades, evidencias y validaciones
// ---------------------------------------------------------------------------------------------

export const consumptions = sqliteTable(
  'consumptions',
  {
    /** Lo genera el cliente offline (UUID v7). */
    id: text('id').primaryKey(),
    order_id: text('order_id')
      .notNull()
      .references(() => production_orders.id),
    material_id: text('material_id')
      .notNull()
      .references(() => materials.id),
    cantidad: real('cantidad').notNull(),
    unidad: text('unidad', { enum: UNIDADES }).notNull(),
    /** Cantidad convertida a la unidad del plan (S11). */
    cantidad_en_unidad_plan: real('cantidad_en_unidad_plan').notNull(),
    lote: text('lote').notNull(),
    /** Costo unitario congelado al registrar (S12), en pesos. */
    costo_unitario_cop_snapshot: integer('costo_unitario_cop_snapshot').notNull(),
    registrado_por: text('registrado_por')
      .notNull()
      .references(() => users.id),
    device_id: text('device_id')
      .notNull()
      .references(() => devices.id),
    client_created_at: text('client_created_at').notNull(),
    server_received_at: text('server_received_at').notNull(),
    estado: text('estado', { enum: ESTADOS_CONSUMO }).notNull().default('pendiente'),
    /** Consumo rechazado que este corrige (S3). Un rechazado se corrige una sola vez. */
    corrige_a: text('corrige_a').references((): AnySQLiteColumn => consumptions.id),
    registro_tardio: integer('registro_tardio', { mode: 'boolean' }).notNull().default(false),
    requiere_novedad: integer('requiere_novedad', { mode: 'boolean' }).notNull().default(false),
    /** Control de concurrencia optimista: todo UPDATE la incrementa en 1 (trigger). */
    version: integer('version').notNull().default(1),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    index('consumptions_order_id_estado').on(t.order_id, t.estado),
    index('consumptions_registrado_por_created_at').on(t.registrado_por, t.created_at),
    uniqueIndex('consumptions_corrige_a_unico')
      .on(t.corrige_a)
      .where(sql`corrige_a IS NOT NULL`),
    index('consumptions_material_id').on(t.material_id),
    // Cola de validación del admin (ADR 0031): solo los pendientes, paginados por id (ADR 0010, H6).
    index('consumptions_pendientes_id')
      .on(t.id)
      .where(sql`estado = 'pendiente'`),
    // Consumos de una orden paginados por id (ADR 0010, H10).
    index('consumptions_order_id_id').on(t.order_id, t.id),
    check('consumptions_cantidad_positiva', sql`cantidad > 0`),
    check('consumptions_cantidad_plan_positiva', sql`cantidad_en_unidad_plan > 0`),
    check('consumptions_costo_no_negativo', sql`costo_unitario_cop_snapshot >= 0`),
    check('consumptions_unidad_valida', enLista('unidad', UNIDADES)),
    check('consumptions_estado_valido', enLista('estado', ESTADOS_CONSUMO)),
    check('consumptions_no_se_corrige_a_si_mismo', sql`corrige_a IS NULL OR corrige_a <> id`),
    check('consumptions_registro_tardio_booleano', booleano('registro_tardio')),
    check('consumptions_requiere_novedad_booleano', booleano('requiere_novedad')),
    check('consumptions_version_positiva', sql`version >= 1`),
    check(
      'consumptions_fechas_iso',
      fechas([...MARCAS, 'client_created_at', 'server_received_at']),
    ),
  ],
);

export const incidents = sqliteTable(
  'incidents',
  {
    id: text('id').primaryKey(),
    consumption_id: text('consumption_id')
      .notNull()
      .references(() => consumptions.id),
    tipo: text('tipo', { enum: TIPOS_NOVEDAD }).notNull(),
    descripcion: text('descripcion').notNull(),
    registrado_por: text('registrado_por')
      .notNull()
      .references(() => users.id),
    client_created_at: text('client_created_at').notNull(),
    server_received_at: text('server_received_at').notNull(),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    index('incidents_consumption_id').on(t.consumption_id),
    check('incidents_tipo_valido', enLista('tipo', TIPOS_NOVEDAD)),
    check('incidents_fechas_iso', fechas([...MARCAS, 'client_created_at', 'server_received_at'])),
  ],
);

export const evidences = sqliteTable(
  'evidences',
  {
    id: text('id').primaryKey(),
    incident_id: text('incident_id')
      .notNull()
      .references(() => incidents.id),
    /** Clave del objeto en R2. Nunca se expone en la API. */
    storage_key: text('storage_key').notNull(),
    mime: text('mime', { enum: MIMES_EVIDENCIA }).notNull(),
    tamano_bytes: integer('tamano_bytes').notNull(),
    /** SHA-256 en hex minúsculas. */
    sha256: text('sha256').notNull(),
    subido: integer('subido', { mode: 'boolean' }).notNull().default(false),
    subido_at: text('subido_at'),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    index('evidences_incident_id').on(t.incident_id),
    uniqueIndex('evidences_storage_key_unico').on(t.storage_key),
    check('evidences_mime_valido', enLista('mime', MIMES_EVIDENCIA)),
    check(
      'evidences_tamano_valido',
      sql.raw(`tamano_bytes > 0 AND tamano_bytes <= ${String(MAX_EVIDENCIA_BYTES)}`),
    ),
    check('evidences_sha256_hex', sql`length(sha256) = 64 AND sha256 NOT GLOB '*[^0-9a-f]*'`),
    check('evidences_subido_booleano', booleano('subido')),
    check(
      'evidences_subido_coherente',
      sql`(subido = 0 AND subido_at IS NULL) OR (subido = 1 AND subido_at IS NOT NULL)`,
    ),
    check('evidences_fechas_iso', fechas(MARCAS, ['subido_at'])),
  ],
);

export const validations = sqliteTable(
  'validations',
  {
    id: text('id').primaryKey(),
    consumption_id: text('consumption_id')
      .notNull()
      .references(() => consumptions.id),
    decision: text('decision', { enum: DECISIONES }).notNull(),
    /** Obligatorio (mínimo 3 caracteres) si se rechaza. */
    motivo: text('motivo'),
    validado_por: text('validado_por')
      .notNull()
      .references(() => users.id),
    client_created_at: text('client_created_at').notNull(),
    server_received_at: text('server_received_at').notNull(),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    // Un consumo se decide una sola vez (también cubre el índice `validations(consumption_id)` de §4).
    uniqueIndex('validations_consumption_id_unico').on(t.consumption_id),
    check('validations_decision_valida', enLista('decision', DECISIONES)),
    check(
      'validations_motivo_si_rechaza',
      sql`decision = 'aprobado' OR (motivo IS NOT NULL AND length(trim(motivo)) >= 3)`,
    ),
    check('validations_fechas_iso', fechas([...MARCAS, 'client_created_at', 'server_received_at'])),
  ],
);

// ---------------------------------------------------------------------------------------------
// Producción por etapas (v2, ADR 0030 a 0038). Migraciones 0011 (tablas) y 0012 (vista y triggers).
//
// - Piezas: INTEGER con `CHECK (typeof(col) = 'integer')` (ADR 0038, AR-06): un texto o un real no
//   entran por afinidad.
// - `correccion_id` (AR-06): última corrección aplicada a la fila. Sin FK a `corrections` (como
//   `audit_log.order_id`) para no crear ciclos entre tablas (la restauración importa por partes):
//   lo valida el trigger de inmutabilidad de cada tabla corregible y nada se borra. Lo mismo
//   `mfg_orders.origen_novedad_id` y `stage_incidents.corrige_a`, que valida su trigger de inserción.
// - Fechas de calendario (`fecha_entrega`, `fecha`, `fecha_envio`): `AAAA-MM-DD` válidas.
// ---------------------------------------------------------------------------------------------

/** Fecha de calendario `AAAA-MM-DD` válida (`date()` normaliza las imposibles, como 2026-02-30). */
function condicionDia(nombre: string): string {
  const c = columna(nombre);
  return `(length(${c}) = 10 AND ${c} GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]' AND date(${c}) = ${c})`;
}

function dias(obligatorias: readonly string[], opcionales: readonly string[] = []): SQL {
  const partes = [
    ...obligatorias.map(condicionDia),
    ...opcionales.map((nombre) => `(${columna(nombre)} IS NULL OR ${condicionDia(nombre)})`),
  ];
  return sql.raw(partes.join(' AND '));
}

/** Entero (sin afinidad a real ni texto) mayor o igual que `minimo`. */
function piezas(nombre: string, minimo: 0 | 1): SQL {
  const c = columna(nombre);
  return sql.raw(`typeof(${c}) = 'integer' AND ${c} >= ${String(minimo)}`);
}

/** Texto no vacío (sin contar espacios) de hasta `maximo` caracteres; NULL si es opcional. */
function textoAcotado(nombre: string, maximo: number, opcional = false): SQL {
  const c = columna(nombre);
  const condicion = `length(trim(${c})) > 0 AND length(${c}) <= ${String(maximo)}`;
  return sql.raw(opcional ? `${c} IS NULL OR (${condicion})` : condicion);
}

/** SHA-256 en hex minúsculas (o NULL si la columna lo admite). */
function sha256Hex(nombre: string, opcional = false): SQL {
  const c = columna(nombre);
  const condicion = `length(${c}) = 64 AND ${c} NOT GLOB '*[^0-9a-f]*'`;
  return sql.raw(opcional ? `${c} IS NULL OR (${condicion})` : condicion);
}

/**
 * Catálogo fijo de las 14 rutas (7 base y 7 con Ingeniería, ADR 0048) y sus pasos, más `recepcion` al
 * final (ADR 0032). Inmutable.
 */
export const route_steps = sqliteTable(
  'route_steps',
  {
    ruta: text('ruta', { enum: RUTAS }).notNull(),
    etapa: text('etapa', { enum: ETAPAS }).notNull(),
    /** 1, 2, … en el orden de la ruta; `recepcion` es el último paso. */
    posicion: integer('posicion').notNull(),
    /** Etapa anterior de la ruta (NULL en el primer paso). */
    anterior: text('anterior', { enum: ETAPAS }),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    primaryKey({ name: 'route_steps_pk', columns: [t.ruta, t.etapa] }),
    uniqueIndex('route_steps_ruta_posicion_unico').on(t.ruta, t.posicion),
    check('route_steps_ruta_valida', enLista('ruta', RUTAS)),
    check('route_steps_etapa_valida', enLista('etapa', ETAPAS)),
    check(
      'route_steps_anterior_valida',
      sql.raw(`anterior IS NULL OR ${listaSql('anterior', ETAPAS_PRODUCTIVAS)}`),
    ),
    check('route_steps_posicion_valida', piezas('posicion', 1)),
    check('route_steps_fechas_iso', fechas(MARCAS)),
  ],
);

/** Catálogo de productos (ADR 0030, 0035). `codigo` en mayúsculas y sin espacios en los extremos. */
export const products = sqliteTable(
  'products',
  {
    id: text('id').primaryKey(),
    codigo: text('codigo').notNull(),
    cliente: text('cliente').notNull(),
    descripcion: text('descripcion').notNull(),
    material: text('material').notNull(),
    /** Kilogramos por pieza; NULL si no se conoce. */
    peso_kg: real('peso_kg'),
    /** Ruta que propone el formulario de la orden (no la impone). */
    ruta_habitual: text('ruta_habitual', { enum: RUTAS_BASE }),
    /**
     * v2.2 (ADR 0046): familia de material; NULL = sin familia. Su CHECK es de columna (sin nombre):
     * lo agregó la migración 0015 con `ALTER TABLE … ADD COLUMN`, igual que `purchase_orders.estado`.
     */
    familia: text('familia', { enum: FAMILIAS_MATERIAL }),
    /** v3 (ADR 0060): familia de tres valores y clase; NULL = por completar (migración 0017). */
    familia3: text('familia3', { enum: ['nodular', 'gris', 'aceros'] }),
    clase: text('clase'),
    activo: integer('activo', { mode: 'boolean' }).notNull().default(true),
    version: integer('version').notNull().default(1),
    creado_por: text('creado_por')
      .notNull()
      .references(() => users.id),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    uniqueIndex('products_codigo_unico').on(t.codigo),
    check(
      'products_codigo_normalizado',
      sql`codigo = upper(trim(codigo)) AND length(codigo) > 0 AND length(codigo) <= 60`,
    ),
    check('products_cliente_valido', textoAcotado('cliente', 120)),
    check('products_descripcion_valida', textoAcotado('descripcion', 300)),
    check('products_material_valido', textoAcotado('material', 120)),
    check('products_peso_positivo', sql`peso_kg IS NULL OR peso_kg > 0`),
    check(
      'products_ruta_habitual_valida',
      sql.raw(`ruta_habitual IS NULL OR ${listaSql('ruta_habitual', RUTAS_BASE)}`),
    ),
    check('products_activo_booleano', booleano('activo')),
    check('products_version_positiva', piezas('version', 1)),
    check('products_fechas_iso', fechas(MARCAS)),
  ],
);

/** Tipos de novedad (ADR 0033). `sistema = 1`: "Diferencia en recepción" (lo siembra la 0011). */
export const incident_types = sqliteTable(
  'incident_types',
  {
    id: text('id').primaryKey(),
    nombre: text('nombre').notNull(),
    /** Minúsculas, sin tildes ni espacios repetidos: evita duplicados ("Rebaba" / "rebaba"). */
    nombre_normalizado: text('nombre_normalizado').notNull(),
    exige_foto: integer('exige_foto', { mode: 'boolean' }).notNull().default(false),
    activo: integer('activo', { mode: 'boolean' }).notNull().default(true),
    sistema: integer('sistema', { mode: 'boolean' }).notNull().default(false),
    /** NULL solo en el tipo de sistema. */
    creado_por: text('creado_por').references(() => users.id),
    version: integer('version').notNull().default(1),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    uniqueIndex('incident_types_nombre_normalizado_unico').on(t.nombre_normalizado),
    check('incident_types_nombre_valido', textoAcotado('nombre', 80)),
    check(
      'incident_types_nombre_normalizado_valido',
      sql`nombre_normalizado = lower(trim(nombre_normalizado)) AND length(nombre_normalizado) > 0`,
    ),
    check('incident_types_exige_foto_booleano', booleano('exige_foto')),
    check('incident_types_activo_booleano', booleano('activo')),
    check('incident_types_sistema_booleano', booleano('sistema')),
    check('incident_types_creador', sql`sistema = 1 OR creado_por IS NOT NULL`),
    check('incident_types_version_positiva', piezas('version', 1)),
    check('incident_types_fechas_iso', fechas(MARCAS)),
  ],
);

/**
 * Orden de producción (ADR 0030). Copia los datos del producto al crearse (inmutable). Las
 * subórdenes tienen `parent_id`, `origen_novedad_id` (UNIQUE: una por novedad, ADR 0033) y la misma
 * `raiz_id` que su padre; en una raíz, `raiz_id = id`. El sufijo `-S<n>` está reservado para las
 * subórdenes (ADR 0038, AR-08).
 */
export const mfg_orders = sqliteTable(
  'mfg_orders',
  {
    id: text('id').primaryKey(),
    /** Codificación o lote de la orden, único. */
    codigo: text('codigo').notNull(),
    product_id: text('product_id')
      .notNull()
      .references(() => products.id),
    producto_codigo: text('producto_codigo').notNull(),
    producto_cliente: text('producto_cliente').notNull(),
    producto_descripcion: text('producto_descripcion').notNull(),
    producto_material: text('producto_material').notNull(),
    producto_peso_kg: real('producto_peso_kg'),
    cantidad: integer('cantidad').notNull(),
    fecha_entrega: text('fecha_entrega').notNull(),
    ruta: text('ruta', { enum: RUTAS }).notNull(),
    parent_id: text('parent_id').references((): AnySQLiteColumn => mfg_orders.id),
    raiz_id: text('raiz_id')
      .notNull()
      .references((): AnySQLiteColumn => mfg_orders.id),
    origen_novedad_id: text('origen_novedad_id'),
    estado: text('estado', { enum: ESTADOS_ORDEN_PRODUCCION }).notNull().default('abierta'),
    cerrada_at: text('cerrada_at'),
    creada_por: text('creada_por')
      .notNull()
      .references(() => users.id),
    /**
     * v2.1 (A3, ADR 0041): supervisor responsable, opcional y solo informativo. Cualquier supervisor
     * puede reportar cualquier etapa (R3). Cada cambio queda auditado.
     */
    responsable_id: text('responsable_id').references(() => users.id),
    /**
     * v2.2 (ADR 0047): orden de compra (y por tanto cliente) para la que se fabrica; NULL = sin
     * cliente. Las subórdenes lo heredan; cambiarlo es una corrección auditada.
     */
    purchase_order_id: text('purchase_order_id').references(() => purchase_orders.id),
    version: integer('version').notNull().default(1),
    correccion_id: text('correccion_id'),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    uniqueIndex('mfg_orders_codigo_unico').on(t.codigo),
    index('mfg_orders_responsable_id').on(t.responsable_id),
    index('mfg_orders_purchase_order_id').on(t.purchase_order_id),
    uniqueIndex('mfg_orders_origen_novedad_id_unico')
      .on(t.origen_novedad_id)
      .where(sql`origen_novedad_id IS NOT NULL`),
    index('mfg_orders_parent_id').on(t.parent_id),
    index('mfg_orders_raiz_id').on(t.raiz_id),
    index('mfg_orders_product_id').on(t.product_id),
    // Tablero de planta: órdenes abiertas.
    index('mfg_orders_abiertas_id')
      .on(t.id)
      .where(sql`estado = 'abierta'`),
    check('mfg_orders_codigo_valido', textoAcotado('codigo', 60)),
    // AR-08: `<código>-S<n>` es exclusivo de las subórdenes.
    check(
      'mfg_orders_codigo_reservado',
      sql`parent_id IS NOT NULL OR NOT (rtrim(codigo, '0123456789') <> codigo AND rtrim(codigo, '0123456789') GLOB '*-[Ss]')`,
    ),
    check('mfg_orders_cantidad_valida', piezas('cantidad', 1)),
    check('mfg_orders_ruta_valida', enLista('ruta', RUTAS)),
    check('mfg_orders_estado_valido', enLista('estado', ESTADOS_ORDEN_PRODUCCION)),
    check(
      'mfg_orders_cerrada_coherente',
      sql`(estado = 'abierta' AND cerrada_at IS NULL) OR (estado = 'cerrada' AND cerrada_at IS NOT NULL)`,
    ),
    check(
      'mfg_orders_arbol_coherente',
      sql`(parent_id IS NULL AND origen_novedad_id IS NULL AND raiz_id = id) OR (parent_id IS NOT NULL AND origen_novedad_id IS NOT NULL AND raiz_id <> id AND parent_id <> id)`,
    ),
    check('mfg_orders_peso_positivo', sql`producto_peso_kg IS NULL OR producto_peso_kg > 0`),
    check('mfg_orders_version_positiva', piezas('version', 1)),
    check('mfg_orders_fecha_entrega_valida', dias(['fecha_entrega'])),
    check('mfg_orders_fechas_iso', fechas(MARCAS, ['cerrada_at'])),
  ],
);

/**
 * Evento de etapa (ADR 0030, 0032; enmendado por AR-03 y AR-10): `inicio` (uno por orden y etapa
 * productiva, sin cantidades) o `avance` con `buenas` y `fin` declarativo. En `recepcion`, `buenas`
 * son las piezas recibidas. Inmutable salvo `buenas` por corrección (ADR 0037).
 */
export const stage_reports = sqliteTable(
  'stage_reports',
  {
    /** Lo genera el cliente offline (UUID v7). */
    id: text('id').primaryKey(),
    order_id: text('order_id')
      .notNull()
      .references(() => mfg_orders.id),
    etapa: text('etapa', { enum: ETAPAS }).notNull(),
    tipo: text('tipo', { enum: TIPOS_REPORTE_ETAPA }).notNull(),
    buenas: integer('buenas').notNull().default(0),
    fin: integer('fin', { mode: 'boolean' }).notNull().default(false),
    /** v2.2 (ADR 0048): elementos de Ingeniería; NULL en las demás etapas y en el `inicio`. */
    plano: integer('plano', { mode: 'boolean' }),
    modelo: integer('modelo', { mode: 'boolean' }),
    molde: integer('molde', { mode: 'boolean' }),
    reportado_por: text('reportado_por')
      .notNull()
      .references(() => users.id),
    client_created_at: text('client_created_at').notNull(),
    server_received_at: text('server_received_at').notNull(),
    correccion_id: text('correccion_id'),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    index('stage_reports_order_id_etapa').on(t.order_id, t.etapa),
    // R5 y AR-10: un solo `inicio` por orden y etapa (el dominio lo hace idempotente).
    uniqueIndex('stage_reports_inicio_unico')
      .on(t.order_id, t.etapa)
      .where(sql`tipo = 'inicio'`),
    check('stage_reports_etapa_valida', enLista('etapa', ETAPAS)),
    check('stage_reports_tipo_valido', enLista('tipo', TIPOS_REPORTE_ETAPA)),
    check('stage_reports_buenas_validas', piezas('buenas', 0)),
    check('stage_reports_fin_booleano', booleano('fin')),
    check(
      'stage_reports_inicio_sin_cantidades',
      sql`tipo <> 'inicio' OR (buenas = 0 AND fin = 0 AND etapa <> 'recepcion')`,
    ),
    check(
      'stage_reports_ingenieria_coherente',
      sql`(etapa = 'ingenieria' AND buenas = 0 AND ((tipo = 'inicio' AND plano IS NULL AND modelo IS NULL AND molde IS NULL) OR (tipo = 'avance' AND plano IN (0, 1) AND modelo IN (0, 1) AND molde IN (0, 1) AND (fin = 0 OR (plano = 1 AND modelo = 1 AND molde = 1))))) OR (etapa <> 'ingenieria' AND plano IS NULL AND modelo IS NULL AND molde IS NULL)`,
    ),
    check(
      'stage_reports_fechas_iso',
      fechas([...MARCAS, 'client_created_at', 'server_received_at']),
    ),
  ],
);

/**
 * Novedad o rechazo de una etapa (ADR 0033, enmendado por AR-02, AR-09 y AR-10): `cantidad` de
 * piezas detenidas (0 = informativa). La decisión vive en la misma fila; las transiciones las
 * protegen los triggers de la 0012.
 */
export const stage_incidents = sqliteTable(
  'stage_incidents',
  {
    /** Lo genera el cliente offline (UUID v7). */
    id: text('id').primaryKey(),
    order_id: text('order_id')
      .notNull()
      .references(() => mfg_orders.id),
    etapa: text('etapa', { enum: ETAPAS }).notNull(),
    tipo_id: text('tipo_id')
      .notNull()
      .references(() => incident_types.id),
    cantidad: integer('cantidad').notNull(),
    descripcion: text('descripcion').notNull(),
    estado: text('estado', { enum: ESTADOS_NOVEDAD_ETAPA }).notNull().default('pendiente'),
    /** Novedad `rechazada` que esta corrige (una sola corrección por novedad). */
    corrige_a: text('corrige_a'),
    /** Decisión del admin al aprobar: la suborden arranca en la primera etapa de la raíz. */
    reponer_desde_inicio: integer('reponer_desde_inicio', { mode: 'boolean' })
      .notNull()
      .default(false),
    decidida_por: text('decidida_por').references(() => users.id),
    decidida_at: text('decidida_at'),
    motivo_decision: text('motivo_decision'),
    reportado_por: text('reportado_por')
      .notNull()
      .references(() => users.id),
    client_created_at: text('client_created_at').notNull(),
    server_received_at: text('server_received_at').notNull(),
    version: integer('version').notNull().default(1),
    correccion_id: text('correccion_id'),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    index('stage_incidents_order_id_etapa').on(t.order_id, t.etapa),
    uniqueIndex('stage_incidents_corrige_a_unico')
      .on(t.corrige_a)
      .where(sql`corrige_a IS NOT NULL`),
    // Cola del administrador (ADR 0033).
    index('stage_incidents_pendientes_id')
      .on(t.id)
      .where(sql`estado = 'pendiente'`),
    index('stage_incidents_tipo_id').on(t.tipo_id),
    check('stage_incidents_etapa_valida', enLista('etapa', ETAPAS)),
    check('stage_incidents_ingenieria_sin_piezas', sql`etapa <> 'ingenieria' OR cantidad = 0`),
    check('stage_incidents_cantidad_valida', piezas('cantidad', 0)),
    check('stage_incidents_descripcion_valida', textoAcotado('descripcion', 500)),
    check('stage_incidents_estado_valido', enLista('estado', ESTADOS_NOVEDAD_ETAPA)),
    check('stage_incidents_no_se_corrige_a_si_misma', sql`corrige_a IS NULL OR corrige_a <> id`),
    check('stage_incidents_reponer_booleano', booleano('reponer_desde_inicio')),
    check(
      'stage_incidents_decision_coherente',
      sql`(estado = 'pendiente' AND decidida_por IS NULL AND decidida_at IS NULL AND motivo_decision IS NULL AND reponer_desde_inicio = 0) OR (estado <> 'pendiente' AND decidida_por IS NOT NULL AND decidida_at IS NOT NULL)`,
    ),
    check(
      'stage_incidents_motivo_valido',
      sql`(estado NOT IN ('rechazada', 'corregida') OR motivo_decision IS NOT NULL) AND (motivo_decision IS NULL OR length(trim(motivo_decision)) BETWEEN 5 AND 500)`,
    ),
    check('stage_incidents_version_positiva', piezas('version', 1)),
    check(
      'stage_incidents_fechas_iso',
      fechas([...MARCAS, 'client_created_at', 'server_received_at'], ['decidida_at']),
    ),
  ],
);

/**
 * Colada (carga al horno, ADR 0045): chatarra + retorno + aleaciones = peso bruto (derivado). Una sola
 * familia de material. La registra el supervisor (también sin conexión). Inmutable salvo los
 * kilogramos por corrección auditada.
 */
export const heats = sqliteTable(
  'heats',
  {
    /** Lo genera el cliente offline (UUID v7). */
    id: text('id').primaryKey(),
    /** Fecha y hora de la colada (ISO UTC, del dispositivo). */
    fecha_hora: text('fecha_hora').notNull(),
    familia: text('familia', { enum: FAMILIAS_MATERIAL }).notNull(),
    chatarra_kg: real('chatarra_kg').notNull(),
    retorno_kg: real('retorno_kg').notNull(),
    aleaciones_kg: real('aleaciones_kg').notNull(),
    registrada_por: text('registrada_por')
      .notNull()
      .references(() => users.id),
    client_created_at: text('client_created_at').notNull(),
    server_received_at: text('server_received_at').notNull(),
    version: integer('version').notNull().default(1),
    correccion_id: text('correccion_id'),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    index('heats_fecha_hora').on(t.fecha_hora),
    check('heats_familia_valida', enLista('familia', FAMILIAS_MATERIAL)),
    check(
      'heats_kg_validos',
      sql`chatarra_kg >= 0 AND chatarra_kg <= 1000000 AND retorno_kg >= 0 AND retorno_kg <= 1000000 AND aleaciones_kg >= 0 AND aleaciones_kg <= 1000000`,
    ),
    check('heats_bruto_positivo', sql`chatarra_kg + retorno_kg + aleaciones_kg > 0`),
    check('heats_version_positiva', piezas('version', 1)),
    check(
      'heats_fechas_iso',
      fechas(['fecha_hora', 'client_created_at', 'server_received_at', ...MARCAS]),
    ),
  ],
);

/** Órdenes vaciadas en una colada y sus piezas (muchos a muchos, ADR 0045). */
export const heat_orders = sqliteTable(
  'heat_orders',
  {
    id: text('id').primaryKey(),
    heat_id: text('heat_id')
      .notNull()
      .references(() => heats.id),
    order_id: text('order_id')
      .notNull()
      .references(() => mfg_orders.id),
    piezas: integer('piezas').notNull(),
    correccion_id: text('correccion_id'),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    uniqueIndex('heat_orders_heat_id_order_id_unico').on(t.heat_id, t.order_id),
    index('heat_orders_order_id').on(t.order_id),
    check('heat_orders_piezas_validas', piezas('piezas', 1)),
    check('heat_orders_fechas_iso', fechas(MARCAS)),
  ],
);

/** Fotos de una novedad de etapa: mismo contrato que `evidences` (ADR 0030, 0024). */
export const incident_photos = sqliteTable(
  'incident_photos',
  {
    id: text('id').primaryKey(),
    incident_id: text('incident_id')
      .notNull()
      .references(() => stage_incidents.id),
    /** Clave del objeto en R2. Nunca se expone en la API. */
    storage_key: text('storage_key').notNull(),
    mime: text('mime', { enum: MIMES_EVIDENCIA }).notNull(),
    tamano_bytes: integer('tamano_bytes').notNull(),
    sha256: text('sha256').notNull(),
    subido: integer('subido', { mode: 'boolean' }).notNull().default(false),
    subido_at: text('subido_at'),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    index('incident_photos_incident_id').on(t.incident_id),
    uniqueIndex('incident_photos_storage_key_unico').on(t.storage_key),
    check('incident_photos_mime_valido', enLista('mime', MIMES_EVIDENCIA)),
    check(
      'incident_photos_tamano_valido',
      sql.raw(`tamano_bytes > 0 AND tamano_bytes <= ${String(MAX_EVIDENCIA_BYTES)}`),
    ),
    check('incident_photos_sha256_hex', sha256Hex('sha256')),
    check('incident_photos_subido_booleano', booleano('subido')),
    check(
      'incident_photos_subido_coherente',
      sql`(subido = 0 AND subido_at IS NULL) OR (subido = 1 AND subido_at IS NOT NULL)`,
    ),
    check('incident_photos_fechas_iso', fechas(MARCAS, ['subido_at'])),
  ],
);

/** Orden de compra de un cliente con su PDF en R2 (ADR 0037). */
export const purchase_orders = sqliteTable(
  'purchase_orders',
  {
    id: text('id').primaryKey(),
    numero: text('numero').notNull(),
    cliente: text('cliente').notNull(),
    fecha: text('fecha').notNull(),
    fecha_envio: text('fecha_envio'),
    observaciones: text('observaciones'),
    creada_por: text('creada_por')
      .notNull()
      .references(() => users.id),
    /** `ordenes-compra/<id>` en el bucket privado. Nunca se expone en la API. */
    pdf_storage_key: text('pdf_storage_key'),
    pdf_tamano_bytes: integer('pdf_tamano_bytes'),
    pdf_sha256: text('pdf_sha256'),
    pdf_subido: integer('pdf_subido', { mode: 'boolean' }).notNull().default(false),
    pdf_subido_at: text('pdf_subido_at'),
    /**
     * v2.1 (A5, ADR 0042): `abierta` o `cerrada`. Se cierra sola cuando todas sus líneas tienen
     * asignada exactamente la cantidad pedida y se reabre si una corrección vuelve a dejar faltante.
     * "Parcial" se deriva (hay asignaciones y no está cerrada). La migración 0013 agrega el CHECK
     * de la columna y la 0014 los triggers (no se declaran aquí para no reconstruir la tabla).
     */
    estado: text('estado', { enum: ['abierta', 'cerrada'] })
      .notNull()
      .default('abierta'),
    cerrada_at: text('cerrada_at'),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    uniqueIndex('purchase_orders_cliente_numero_unico').on(t.cliente, t.numero),
    uniqueIndex('purchase_orders_pdf_storage_key_unico')
      .on(t.pdf_storage_key)
      .where(sql`pdf_storage_key IS NOT NULL`),
    check('purchase_orders_numero_valido', textoAcotado('numero', 60)),
    check('purchase_orders_cliente_valido', textoAcotado('cliente', 120)),
    check('purchase_orders_observaciones_validas', textoAcotado('observaciones', 1000, true)),
    check(
      'purchase_orders_pdf_declarado',
      sql.raw(
        `(pdf_storage_key IS NULL AND pdf_tamano_bytes IS NULL AND pdf_sha256 IS NULL) OR (pdf_storage_key IS NOT NULL AND pdf_tamano_bytes > 0 AND pdf_tamano_bytes <= ${String(MAX_PDF_ORDEN_COMPRA_BYTES)} AND pdf_sha256 IS NOT NULL)`,
      ),
    ),
    check('purchase_orders_pdf_sha256_hex', sha256Hex('pdf_sha256', true)),
    check('purchase_orders_pdf_subido_booleano', booleano('pdf_subido')),
    check(
      'purchase_orders_pdf_subido_coherente',
      sql`(pdf_subido = 0 AND pdf_subido_at IS NULL) OR (pdf_subido = 1 AND pdf_subido_at IS NOT NULL AND pdf_storage_key IS NOT NULL)`,
    ),
    check('purchase_orders_fechas_dia', dias(['fecha'], ['fecha_envio'])),
    check('purchase_orders_fechas_iso', fechas(MARCAS, ['pdf_subido_at'])),
  ],
);

/** Líneas de una orden de compra (ADR 0037). Inmutables salvo `cantidad` por corrección. */
export const purchase_order_lines = sqliteTable(
  'purchase_order_lines',
  {
    id: text('id').primaryKey(),
    purchase_order_id: text('purchase_order_id')
      .notNull()
      .references(() => purchase_orders.id),
    product_id: text('product_id')
      .notNull()
      .references(() => products.id),
    /** Descripción tal como viene en el PDF. */
    descripcion: text('descripcion').notNull(),
    cantidad: integer('cantidad').notNull(),
    unidad: text('unidad', { enum: UNIDADES }).notNull().default('und'),
    precio_unitario: real('precio_unitario'),
    correccion_id: text('correccion_id'),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    index('purchase_order_lines_purchase_order_id').on(t.purchase_order_id),
    index('purchase_order_lines_product_id').on(t.product_id),
    check('purchase_order_lines_descripcion_valida', textoAcotado('descripcion', 300)),
    check('purchase_order_lines_cantidad_valida', piezas('cantidad', 1)),
    check('purchase_order_lines_unidad_valida', enLista('unidad', UNIDADES)),
    check(
      'purchase_order_lines_precio_no_negativo',
      sql`precio_unitario IS NULL OR precio_unitario >= 0`,
    ),
    check('purchase_order_lines_fechas_iso', fechas(MARCAS)),
  ],
);

/** Piezas recibidas de una orden asignadas a una línea de orden de compra (ADR 0037). */
export const po_allocations = sqliteTable(
  'po_allocations',
  {
    id: text('id').primaryKey(),
    line_id: text('line_id')
      .notNull()
      .references(() => purchase_order_lines.id),
    order_id: text('order_id')
      .notNull()
      .references(() => mfg_orders.id),
    /** 0 solo por corrección (anula la asignación sin borrarla). */
    cantidad: integer('cantidad').notNull(),
    asignada_por: text('asignada_por')
      .notNull()
      .references(() => users.id),
    correccion_id: text('correccion_id'),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    index('po_allocations_line_id').on(t.line_id),
    index('po_allocations_order_id').on(t.order_id),
    check('po_allocations_cantidad_valida', piezas('cantidad', 0)),
    check('po_allocations_fechas_iso', fechas(MARCAS)),
  ],
);

/** Correcciones auditadas del administrador; las aplica un trigger (ADR 0037, AR-06, AR-09). */
export const corrections = sqliteTable(
  'corrections',
  {
    id: text('id').primaryKey(),
    entidad: text('entidad').notNull(),
    entidad_id: text('entidad_id').notNull(),
    campo: text('campo').notNull(),
    valor_anterior: text('valor_anterior').notNull(),
    valor_nuevo: text('valor_nuevo').notNull(),
    motivo: text('motivo').notNull(),
    corregido_por: text('corregido_por')
      .notNull()
      .references(() => users.id),
    /** Orden de producción afectada (historial y visibilidad); NULL en las líneas de compra. */
    order_id: text('order_id').references(() => mfg_orders.id),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    index('corrections_entidad_entidad_id').on(t.entidad, t.entidad_id),
    index('corrections_order_id').on(t.order_id),
    check(
      'corrections_campo_valido',
      sql.raw(`(entidad || '.' || campo) IN (${CAMPOS_CORREGIBLES.map(literal).join(', ')})`),
    ),
    check('corrections_motivo_valido', sql`length(trim(motivo)) BETWEEN 5 AND 500`),
    check('corrections_valores_distintos', sql`valor_anterior <> valor_nuevo`),
    check('corrections_fechas_iso', fechas(MARCAS)),
  ],
);

/** Lote de importación de productos (ADR 0035, AR-04, AR-13). */
export const import_batches = sqliteTable(
  'import_batches',
  {
    id: text('id').primaryKey(),
    nombre_archivo: text('nombre_archivo').notNull(),
    /** SHA-256 de las filas normalizadas: solo se deduplican los lotes `validado` (AR-13). */
    huella: text('huella').notNull(),
    estado: text('estado', { enum: ESTADOS_IMPORTACION }).notNull().default('validado'),
    total_filas: integer('total_filas').notNull(),
    nuevas: integer('nuevas').notNull(),
    cambian: integer('cambian').notNull(),
    sin_cambios: integer('sin_cambios').notNull(),
    errores: integer('errores').notNull(),
    creado_por: text('creado_por')
      .notNull()
      .references(() => users.id),
    aplicado_por: text('aplicado_por').references(() => users.id),
    aplicado_at: text('aplicado_at'),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    uniqueIndex('import_batches_huella_validado_unico')
      .on(t.huella)
      .where(sql`estado = 'validado'`),
    check('import_batches_nombre_valido', textoAcotado('nombre_archivo', 255)),
    check('import_batches_huella_hex', sha256Hex('huella')),
    check('import_batches_estado_valido', enLista('estado', ESTADOS_IMPORTACION)),
    check(
      'import_batches_contadores_validos',
      sql`typeof(total_filas) = 'integer' AND typeof(nuevas) = 'integer' AND typeof(cambian) = 'integer' AND typeof(sin_cambios) = 'integer' AND typeof(errores) = 'integer' AND nuevas >= 0 AND cambian >= 0 AND sin_cambios >= 0 AND errores >= 0 AND total_filas = nuevas + cambian + sin_cambios + errores`,
    ),
    check(
      'import_batches_aplicado_coherente',
      sql`(estado = 'validado' AND aplicado_por IS NULL AND aplicado_at IS NULL) OR (estado = 'aplicado' AND aplicado_por IS NOT NULL AND aplicado_at IS NOT NULL)`,
    ),
    check('import_batches_fechas_iso', fechas(MARCAS, ['aplicado_at'])),
  ],
);

/** Fila de un lote de importación con su clasificación (ADR 0035). */
export const import_rows = sqliteTable(
  'import_rows',
  {
    id: text('id').primaryKey(),
    batch_id: text('batch_id')
      .notNull()
      .references(() => import_batches.id),
    /** Número de fila en el archivo (para los mensajes). */
    numero_fila: integer('numero_fila').notNull(),
    codigo: text('codigo'),
    cliente: text('cliente'),
    descripcion: text('descripcion'),
    material: text('material'),
    peso_kg: real('peso_kg'),
    clase: text('clase', { enum: CLASES_FILA_IMPORTACION }).notNull(),
    /** Producto existente (`cambia`, `sin_cambios`) y su `version` vista en la vista previa. */
    product_id: text('product_id').references(() => products.id),
    version_vista: integer('version_vista'),
    errores_json: text('errores_json'),
    cambios_json: text('cambios_json'),
    ...marcasDeTiempo(),
    ...marcaDeEscritura(),
  },
  (t) => [
    uniqueIndex('import_rows_batch_id_numero_fila_unico').on(t.batch_id, t.numero_fila),
    index('import_rows_batch_id_clase').on(t.batch_id, t.clase),
    check('import_rows_numero_fila_valido', piezas('numero_fila', 1)),
    check('import_rows_clase_valida', enLista('clase', CLASES_FILA_IMPORTACION)),
    check('import_rows_peso_positivo', sql`peso_kg IS NULL OR peso_kg > 0`),
    check(
      'import_rows_producto_coherente',
      sql`(clase IN ('cambia', 'sin_cambios') AND product_id IS NOT NULL AND version_vista IS NOT NULL) OR (clase IN ('nueva', 'error') AND product_id IS NULL AND version_vista IS NULL) OR clase = 'conflicto'`,
    ),
    check(
      'import_rows_errores_coherentes',
      sql`(clase = 'error' AND errores_json IS NOT NULL) OR (clase <> 'error' AND errores_json IS NULL)`,
    ),
    check('import_rows_errores_json', json('errores_json', true)),
    check('import_rows_cambios_json', json('cambios_json', true)),
    check('import_rows_fechas_iso', fechas(MARCAS)),
  ],
);

// ---------------------------------------------------------------------------------------------
// Sincronización y auditoría
// ---------------------------------------------------------------------------------------------

export const sync_mutations = sqliteTable(
  'sync_mutations',
  {
    /** Garantiza la idempotencia de `/sync/push` (§6). */
    mutation_id: text('mutation_id').primaryKey(),
    user_id: text('user_id')
      .notNull()
      .references(() => users.id),
    device_id: text('device_id')
      .notNull()
      .references(() => devices.id),
    /** Tipo declarado por el cliente. Sin CHECK: una mutación inválida también se guarda (ADR 0009). */
    tipo: text('tipo').notNull(),
    resultado: text('resultado', { enum: RESULTADOS_MUTACION }).notNull(),
    respuesta_json: text('respuesta_json').notNull(),
    /** Payload original de las mutaciones `rechazada` o `conflicto` (ADR 0009). */
    payload_json: text('payload_json'),
    procesada_at: text('procesada_at').notNull(),
    ...marcasDeTiempo(),
  },
  (t) => [
    index('sync_mutations_user_id_procesada_at').on(t.user_id, t.procesada_at),
    // `sync_mutations_no_aplicadas_consumo` (índice por expresión sobre `json_extract`, revisión de
    // la Fase 3, B1) NO se declara aquí: drizzle-kit 0.31 no sabe generar índices por expresión (parte
    // la expresión en columnas entre comillas). Vive solo en migrations/0006 (custom) y la prueba
    // esquema-vs-migraciones lo excluye de la comparación.
    check('sync_mutations_resultado_valido', enLista('resultado', RESULTADOS_MUTACION)),
    check('sync_mutations_respuesta_json', json('respuesta_json')),
    check(
      'sync_mutations_payload_json',
      sql.raw(
        `payload_json IS NULL OR (json_valid(payload_json) AND length(payload_json) <= ${String(MAX_PAYLOAD_JSON_BYTES)})`,
      ),
    ),
    check('sync_mutations_fechas_iso', fechas([...MARCAS, 'procesada_at'])),
  ],
);

export const audit_log = sqliteTable(
  'audit_log',
  {
    /** Cursor de `/sync/pull` (ADR 0005). AUTOINCREMENT: nunca se reutiliza un valor. */
    seq: integer('seq').primaryKey({ autoIncrement: true }),
    id: text('id').notNull(),
    entidad: text('entidad').notNull(),
    entidad_id: text('entidad_id').notNull(),
    accion: text('accion').notNull(),
    /**
     * Orden a la que pertenece la entidad auditada (orden, asignación, plan, consumo, novedad,
     * evidencia, validación); NULL en las demás. Sin FK, igual que `entidad_id` (ADR 0010).
     */
    order_id: text('order_id'),
    /** NULL en acciones del sistema (migraciones, cron). */
    actor_id: text('actor_id').references(() => users.id),
    device_id: text('device_id').references(() => devices.id),
    /** Nunca contiene secretos (`password_hash`, `token_hash`…). */
    datos_antes: text('datos_antes'),
    datos_despues: text('datos_despues'),
    client_at: text('client_at'),
    server_at: text('server_at').notNull(),
    alerta_reloj: integer('alerta_reloj', { mode: 'boolean' }).notNull().default(false),
    ...marcasDeTiempo(),
  },
  (t) => [
    uniqueIndex('audit_log_id_unico').on(t.id),
    index('audit_log_entidad_entidad_id').on(t.entidad, t.entidad_id),
    index('audit_log_actor_id_seq').on(t.actor_id, t.seq),
    // Línea de tiempo de una orden y visibilidad del pull (ADR 0010, H8).
    index('audit_log_order_id_seq')
      .on(t.order_id, t.seq)
      .where(sql`order_id IS NOT NULL`),
    check('audit_log_datos_antes_json', json('datos_antes', true)),
    check('audit_log_datos_despues_json', json('datos_despues', true)),
    check('audit_log_alerta_reloj_booleano', booleano('alerta_reloj')),
    check('audit_log_fechas_iso', fechas([...MARCAS, 'server_at'], ['client_at'])),
  ],
);

// ---------------------------------------------------------------------------------------------
// Esquema completo, tipos y cliente
// ---------------------------------------------------------------------------------------------

export const schema = {
  users,
  devices,
  refresh_tokens,
  login_cupos,
  settings,
  materials,
  production_orders,
  order_supervisors,
  order_planned_materials,
  consumptions,
  incidents,
  evidences,
  validations,
  route_steps,
  products,
  incident_types,
  mfg_orders,
  stage_reports,
  stage_incidents,
  heats,
  heat_orders,
  incident_photos,
  purchase_orders,
  purchase_order_lines,
  po_allocations,
  corrections,
  import_batches,
  import_rows,
  sync_mutations,
  audit_log,
};

export type FilaUsuario = Omit<typeof users.$inferSelect, typeof COLUMNA_MARCA>;
export type NuevoUsuario = Omit<typeof users.$inferInsert, typeof COLUMNA_MARCA>;
export type FilaDispositivo = typeof devices.$inferSelect;
export type NuevoDispositivo = typeof devices.$inferInsert;
export type FilaRefreshToken = Omit<typeof refresh_tokens.$inferSelect, typeof COLUMNA_MARCA>;
export type NuevoRefreshToken = Omit<typeof refresh_tokens.$inferInsert, typeof COLUMNA_MARCA>;
export type FilaLoginCupo = typeof login_cupos.$inferSelect;
export type FilaSetting = Omit<typeof settings.$inferSelect, typeof COLUMNA_MARCA>;
export type NuevoSetting = Omit<typeof settings.$inferInsert, typeof COLUMNA_MARCA>;
export type FilaMaterial = Omit<typeof materials.$inferSelect, typeof COLUMNA_MARCA>;
export type NuevoMaterial = Omit<typeof materials.$inferInsert, typeof COLUMNA_MARCA>;
export type FilaOrden = Omit<typeof production_orders.$inferSelect, typeof COLUMNA_MARCA>;
export type NuevaOrden = Omit<typeof production_orders.$inferInsert, typeof COLUMNA_MARCA>;
export type FilaSupervisorOrden = Omit<typeof order_supervisors.$inferSelect, typeof COLUMNA_MARCA>;
export type NuevoSupervisorOrden = Omit<
  typeof order_supervisors.$inferInsert,
  typeof COLUMNA_MARCA
>;
export type FilaMaterialPlaneado = Omit<
  typeof order_planned_materials.$inferSelect,
  typeof COLUMNA_MARCA
>;
export type NuevoMaterialPlaneado = Omit<
  typeof order_planned_materials.$inferInsert,
  typeof COLUMNA_MARCA
>;
export type FilaConsumo = Omit<typeof consumptions.$inferSelect, typeof COLUMNA_MARCA>;
export type NuevoConsumo = Omit<typeof consumptions.$inferInsert, typeof COLUMNA_MARCA>;
export type FilaNovedad = Omit<typeof incidents.$inferSelect, typeof COLUMNA_MARCA>;
export type NuevaNovedad = Omit<typeof incidents.$inferInsert, typeof COLUMNA_MARCA>;
export type FilaEvidencia = Omit<typeof evidences.$inferSelect, typeof COLUMNA_MARCA>;
export type NuevaEvidencia = Omit<typeof evidences.$inferInsert, typeof COLUMNA_MARCA>;
export type FilaValidacion = Omit<typeof validations.$inferSelect, typeof COLUMNA_MARCA>;
export type NuevaValidacion = Omit<typeof validations.$inferInsert, typeof COLUMNA_MARCA>;
/** Tipos de las tablas v2 sin la marca de escritura (ADR 0028). */
type SinMarca<T> = Omit<T, typeof COLUMNA_MARCA>;
export type FilaPasoRuta = SinMarca<typeof route_steps.$inferSelect>;
export type FilaProducto = SinMarca<typeof products.$inferSelect>;
export type NuevoProducto = SinMarca<typeof products.$inferInsert>;
export type FilaTipoNovedad = SinMarca<typeof incident_types.$inferSelect>;
export type NuevoTipoNovedad = SinMarca<typeof incident_types.$inferInsert>;
export type FilaOrdenProduccion = SinMarca<typeof mfg_orders.$inferSelect>;
export type NuevaOrdenProduccion = SinMarca<typeof mfg_orders.$inferInsert>;
export type FilaColada = SinMarca<typeof heats.$inferSelect>;
export type NuevaColada = SinMarca<typeof heats.$inferInsert>;
export type FilaOrdenDeColada = SinMarca<typeof heat_orders.$inferSelect>;
export type NuevaOrdenDeColada = SinMarca<typeof heat_orders.$inferInsert>;
export type FilaReporteEtapa = SinMarca<typeof stage_reports.$inferSelect>;
export type NuevoReporteEtapa = SinMarca<typeof stage_reports.$inferInsert>;
export type FilaNovedadEtapa = SinMarca<typeof stage_incidents.$inferSelect>;
export type NuevaNovedadEtapa = SinMarca<typeof stage_incidents.$inferInsert>;
export type FilaFotoNovedad = SinMarca<typeof incident_photos.$inferSelect>;
export type NuevaFotoNovedad = SinMarca<typeof incident_photos.$inferInsert>;
export type FilaOrdenCompra = SinMarca<typeof purchase_orders.$inferSelect>;
export type NuevaOrdenCompra = SinMarca<typeof purchase_orders.$inferInsert>;
export type FilaLineaOrdenCompra = SinMarca<typeof purchase_order_lines.$inferSelect>;
export type NuevaLineaOrdenCompra = SinMarca<typeof purchase_order_lines.$inferInsert>;
export type FilaAsignacionOrdenCompra = SinMarca<typeof po_allocations.$inferSelect>;
export type NuevaAsignacionOrdenCompra = SinMarca<typeof po_allocations.$inferInsert>;
export type FilaCorreccion = SinMarca<typeof corrections.$inferSelect>;
export type NuevaCorreccion = SinMarca<typeof corrections.$inferInsert>;
export type FilaLoteImportacion = SinMarca<typeof import_batches.$inferSelect>;
export type NuevoLoteImportacion = SinMarca<typeof import_batches.$inferInsert>;
export type FilaFilaImportacionProductos = SinMarca<typeof import_rows.$inferSelect>;
export type NuevaFilaImportacionProductos = SinMarca<typeof import_rows.$inferInsert>;
export type FilaMutacionSync = typeof sync_mutations.$inferSelect;
export type NuevaMutacionSync = typeof sync_mutations.$inferInsert;
export type FilaAuditoria = typeof audit_log.$inferSelect;
export type NuevaAuditoria = typeof audit_log.$inferInsert;

/** Cliente Drizzle tipado sobre el binding D1. */
export function crearDb(d1: D1Database) {
  return drizzle(d1, { schema });
}

export type Db = ReturnType<typeof crearDb>;
