// Auditoría (docs/spec.md §4): toda escritura de negocio inserta su fila de `audit_log` en el MISMO
// `db.batch()`. Estas funciones DEVUELVEN la sentencia preparada; nunca la ejecutan.
//
// Lista blanca por entidad: solo se guardan en `datos_antes`/`datos_despues` las columnas listadas.
// Un campo nuevo no se audita hasta que se agregue aquí, así un secreto (`password_hash`,
// `token_hash`, tokens, contraseñas) nunca llega a la auditoría por accidente.
//
// Convención de `entidad_id` (la comparte scripts/seed.mjs y la usa /sync/pull):
// - tablas con id propio: el `id` de la fila;
// - `order_supervisors`: `'<order_id>:<user_id>'`; `order_planned_materials`: `'<order_id>:<material_id>'`;
// - `settings`: la `clave`.
// Para eventos de sesión se usa la entidad `refresh_tokens` con el id del token afectado (en el
// logout por access token, sin cookie, el id de la familia).

import { ahoraIso, ALERTA_RELOJ_MS, esUuidV7, uuidv7 } from '@catmetal/shared';

export const COLUMNAS_AUDITABLES = {
  users: [
    'id',
    'nombre',
    // Sin 'email' (ADR 0013, H-11): un dato personal que la auditoría inmutable no puede rectificar
    // ni suprimir (Ley 1581). El id identifica al usuario.
    'rol',
    'activo',
    'intentos_fallidos',
    'bloqueado_hasta',
    'created_at',
    'updated_at',
    // Marca (no el valor) de que un admin restableció la contraseña.
    'password_restablecida',
  ],
  refresh_tokens: [
    'id',
    'user_id',
    'device_id',
    'familia_id',
    'expira_at',
    'revocado_at',
    'reemplazado_por',
  ],
  devices: ['id', 'user_id', 'nombre', 'user_agent', 'instalacion_id', 'ultimo_sync_at'],
  // Cupos de login (ADR 0018): sin IP, sin nonce y sin origen. `entidad_id` = user_id. Sin descriptor de
  // sync: estas filas nunca viajan por /sync/pull, y /audit solo se las muestra al admin.
  login_cupos: ['user_id', 'tipo', 'fallos', 'bloqueado_hasta'],
  // Entidades de negocio (Fase 2). Se listan todas aquí para que las tareas de consumos, novedades,
  // evidencias y validaciones no tengan que editar este archivo en paralelo.
  settings: ['clave', 'valor', 'actualizado_por', 'created_at', 'updated_at'],
  materials: [
    'id',
    'codigo',
    'nombre',
    'unidad',
    'costo_unitario_cop',
    'activo',
    'created_at',
    'updated_at',
  ],
  production_orders: [
    'id',
    'codigo',
    'linea',
    'estado',
    'fecha_inicio',
    'fecha_fin',
    'creada_por',
    'created_at',
    'updated_at',
    // Al finalizar: si se forzó con consumos pendientes y cuántos había (docs/spec.md §7).
    'force',
    'pendientes',
  ],
  order_supervisors: ['order_id', 'user_id', 'asignado_por', 'activo', 'created_at', 'updated_at'],
  order_planned_materials: [
    'order_id',
    'material_id',
    'cantidad_planeada',
    'unidad',
    'created_at',
    'updated_at',
  ],
  consumptions: [
    'id',
    'order_id',
    'material_id',
    'cantidad',
    'unidad',
    'cantidad_en_unidad_plan',
    'lote',
    'costo_unitario_cop_snapshot',
    'registrado_por',
    'device_id',
    'client_created_at',
    'server_received_at',
    'estado',
    'corrige_a',
    'registro_tardio',
    'requiere_novedad',
    'version',
    'created_at',
    'updated_at',
  ],
  incidents: [
    'id',
    'consumption_id',
    'tipo',
    'descripcion',
    'registrado_por',
    'client_created_at',
    'server_received_at',
    'created_at',
    'updated_at',
  ],
  // Sin `storage_key`: es interno y nunca se expone por la API (GET /audit la mostraría).
  evidences: [
    'id',
    'incident_id',
    'mime',
    'tamano_bytes',
    'sha256',
    'subido',
    'subido_at',
    'created_at',
    'updated_at',
  ],
  validations: [
    'id',
    'consumption_id',
    'decision',
    'motivo',
    'validado_por',
    'client_created_at',
    'server_received_at',
    'created_at',
    'updated_at',
  ],
  // Producción por etapas (v2, ADR 0030): fila completa salvo las claves internas de R2, así la
  // restauración puede revertirlas al corte (clase `revertible`). `escritura_id` nunca se audita.
  products: [
    'id',
    'codigo',
    'cliente',
    'descripcion',
    'material',
    'peso_kg',
    'ruta_habitual',
    'familia',
    'familia3',
    'clase',
    'activo',
    'version',
    'creado_por',
    'created_at',
    'updated_at',
  ],
  incident_types: [
    'id',
    'nombre',
    'nombre_normalizado',
    'exige_foto',
    'activo',
    'sistema',
    'creado_por',
    'version',
    'created_at',
    'updated_at',
  ],
  mfg_orders: [
    'id',
    'codigo',
    'product_id',
    'producto_codigo',
    'producto_cliente',
    'producto_descripcion',
    'producto_material',
    'producto_peso_kg',
    'cantidad',
    'fecha_entrega',
    'ruta',
    'parent_id',
    'raiz_id',
    'origen_novedad_id',
    'estado',
    'cerrada_at',
    'creada_por',
    'responsable_id',
    'purchase_order_id',
    'version',
    'correccion_id',
    'created_at',
    'updated_at',
  ],
  stage_reports: [
    'id',
    'order_id',
    'etapa',
    'tipo',
    'buenas',
    'fin',
    'plano',
    'modelo',
    'molde',
    'reportado_por',
    'client_created_at',
    'server_received_at',
    'correccion_id',
    'created_at',
    'updated_at',
  ],
  stage_incidents: [
    'id',
    'order_id',
    'etapa',
    'tipo_id',
    'cantidad',
    'descripcion',
    'estado',
    'corrige_a',
    'reponer_desde_inicio',
    'decidida_por',
    'decidida_at',
    'motivo_decision',
    'reportado_por',
    'client_created_at',
    'server_received_at',
    'version',
    'correccion_id',
    'created_at',
    'updated_at',
  ],
  // v2.2 (ADR 0045): coladas y las órdenes vaciadas en ellas.
  heats: [
    'id',
    'fecha_hora',
    'familia',
    'chatarra_kg',
    'retorno_kg',
    'aleaciones_kg',
    'registrada_por',
    'client_created_at',
    'server_received_at',
    'version',
    'correccion_id',
    'created_at',
    'updated_at',
  ],
  heat_orders: ['id', 'heat_id', 'order_id', 'piezas', 'correccion_id', 'created_at', 'updated_at'],
  // Sin `storage_key` (como `evidences`): es interno y nunca se expone por la API.
  incident_photos: [
    'id',
    'incident_id',
    'mime',
    'tamano_bytes',
    'sha256',
    'subido',
    'subido_at',
    'created_at',
    'updated_at',
  ],
  // Sin `pdf_storage_key`: interno, nunca se expone por la API.
  purchase_orders: [
    'id',
    'numero',
    'cliente',
    'fecha',
    'fecha_envio',
    'observaciones',
    'creada_por',
    'pdf_tamano_bytes',
    'pdf_sha256',
    'pdf_subido',
    'pdf_subido_at',
    'estado',
    'cerrada_at',
    'created_at',
    'updated_at',
  ],
  purchase_order_lines: [
    'id',
    'purchase_order_id',
    'product_id',
    'descripcion',
    'cantidad',
    'unidad',
    'precio_unitario',
    'correccion_id',
    'created_at',
    'updated_at',
  ],
  po_allocations: [
    'id',
    'line_id',
    'order_id',
    'cantidad',
    'asignada_por',
    'correccion_id',
    'created_at',
    'updated_at',
  ],
  corrections: [
    'id',
    'entidad',
    'entidad_id',
    'campo',
    'valor_anterior',
    'valor_nuevo',
    'motivo',
    'corregido_por',
    'order_id',
    'created_at',
    'updated_at',
  ],
  import_batches: [
    'id',
    'nombre_archivo',
    'huella',
    'estado',
    'total_filas',
    'nuevas',
    'cambian',
    'sin_cambios',
    'errores',
    'creado_por',
    'aplicado_por',
    'aplicado_at',
    'created_at',
    'updated_at',
  ],
  import_rows: [
    'id',
    'batch_id',
    'numero_fila',
    'codigo',
    'cliente',
    'descripcion',
    'material',
    'peso_kg',
    'clase',
    'product_id',
    'version_vista',
    'errores_json',
    'cambios_json',
    'created_at',
    'updated_at',
  ],
  pours: [
    'id',
    'fecha',
    'numero',
    'cuba',
    'familia',
    'clase',
    'sinterizacion',
    'campana',
    'estado',
    'aprobacion',
    'observacion',
    'motivo_devolucion',
    'reabierta_at',
    'registrada_por',
    'cerrada_at',
    'cerrada_por',
    'aprobada_por',
    'aprobada_at',
    'correccion_pendiente',
    'client_created_at',
    'server_received_at',
    'version',
    'created_at',
    'updated_at',
  ],
  pour_charges: [
    'id',
    'pour_id',
    'tipo',
    'clave',
    'nombre',
    'cantidad',
    'unidad',
    'created_at',
    'correccion_id',
    'anulada',
    'updated_at',
  ],
  pour_items: [
    'id',
    'pour_id',
    'product_id',
    'buenas',
    'malas',
    'peso_kg',
    'clase_producto',
    'correccion_id',
    'created_at',
    'updated_at',
  ],
  pour_decisions: [
    'id',
    'item_id',
    'tipo',
    'piezas',
    'motivo',
    'costo_kg',
    'decidida_por',
    'created_at',
  ],
  pour_corrections: [
    'id',
    'pour_id',
    'solicitada_por',
    'motivo',
    'antes_json',
    'despues_json',
    'estado',
    'decidida_por',
    'decidida_at',
    'motivo_decision',
    'created_at',
    'updated_at',
  ],
  req_lines: [
    'id',
    'codigo',
    'orden_codigo',
    'linea',
    'interno',
    'prioridad',
    'cliente',
    'product_id',
    'unidades',
    'fecha_entrega',
    'observacion',
    'estado',
    'tipo',
    'purchase_order_id',
    'purchase_order_line_id',
    'return_id',
    'lote_id',
    'lote_at',
    'lote_por',
    'anulada_motivo',
    'creada_por',
    'version',
    'created_at',
    'updated_at',
  ],
  print_batches: ['id', 'numero', 'formato', 'creado_por', 'cantidad', 'created_at'],
  customer_returns: [
    'id',
    'purchase_order_id',
    'product_id',
    'cantidad',
    'motivo',
    'fecha',
    'group_id',
    'observacion',
    'evidencia_key',
    'estado',
    'anulada_motivo',
    'creada_por',
    'version',
    'created_at',
    'updated_at',
  ],
  po_assignments: [
    'id',
    'purchase_order_line_id',
    'product_id',
    'cantidad',
    'reposicion',
    'asignada_por',
    'created_at',
  ],
  stage_outputs: ['id', 'etapa', 'product_id', 'piezas', 'registrada_por', 'created_at'],
  stage_switches: ['etapa', 'activa', 'updated_by', 'updated_at'],
  catalog_items: [
    'id',
    'tipo',
    'clave',
    'nombre',
    'familia',
    'unidad',
    'valor',
    'orden',
    'activo',
    'clases',
    'created_at',
    'updated_at',
  ],
  cost_catalog: ['id', 'familia', 'clase', 'costo_kg', 'vigente_desde', 'creado_por', 'created_at'],
} as const satisfies Record<string, readonly string[]>;

export type EntidadAuditada = keyof typeof COLUMNAS_AUDITABLES;

/**
 * Columnas booleanas de la lista blanca: en D1 son 0/1, en la auditoría se guardan como
 * `true/false`, igual que en la API y en el seed (ADR 0010, H13).
 */
export const COLUMNAS_BOOLEANAS: Readonly<Record<EntidadAuditada, readonly string[]>> = {
  users: ['activo'],
  refresh_tokens: [],
  devices: [],
  login_cupos: [],
  settings: [],
  materials: ['activo'],
  production_orders: ['force'],
  order_supervisors: ['activo'],
  order_planned_materials: [],
  consumptions: ['registro_tardio', 'requiere_novedad'],
  incidents: [],
  evidences: ['subido'],
  validations: [],
  products: ['activo'],
  incident_types: ['exige_foto', 'activo', 'sistema'],
  mfg_orders: [],
  stage_reports: ['fin', 'plano', 'modelo', 'molde'],
  heats: [],
  heat_orders: [],
  stage_incidents: ['reponer_desde_inicio'],
  incident_photos: ['subido'],
  purchase_orders: ['pdf_subido'],
  purchase_order_lines: [],
  po_allocations: [],
  corrections: [],
  import_batches: [],
  import_rows: [],
  pours: ['sinterizacion', 'correccion_pendiente'],
  pour_charges: ['anulada'],
  pour_items: [],
  pour_decisions: [],
  pour_corrections: [],
  req_lines: [],
  print_batches: [],
  customer_returns: [],
  po_assignments: ['reposicion'],
  stage_outputs: [],
  stage_switches: ['activa'],
  catalog_items: ['activo'],
  cost_catalog: [],
};

export type DatosAuditoria = Record<string, unknown>;

export interface EntradaAuditoria {
  /**
   * Id de la fila de auditoría; por defecto, un UUID v7 nuevo. Se fija cuando una sentencia
   * posterior del mismo batch debe depender de que ESTA fila se haya insertado.
   */
  id?: string;
  entidad: EntidadAuditada;
  entidad_id: string;
  accion: string;
  /** NULL en acciones del sistema. */
  actor_id: string | null;
  device_id: string | null;
  /**
   * Orden a la que pertenece la entidad (orden, asignación, plan, consumo, novedad, evidencia,
   * validación). Obligatorio para esas entidades (ADR 0010); NULL en las demás.
   */
  order_id?: string | null;
  antes?: DatosAuditoria | null;
  despues?: DatosAuditoria | null;
  /**
   * Hora de registro en el dispositivo (`client_created_at`), solo para la trazabilidad: NO se usa
   * para la alerta de reloj (ADR 0019).
   */
  client_at?: string | null;
  /** Hora del servidor; por defecto, ahora. */
  server_at?: string;
  /**
   * Alerta de reloj de la PETICIÓN que escribe esta fila: la hora del dispositivo al enviar
   * (`enviado_at` del push o `X-Hora-Dispositivo`) difiere de la del servidor al recibir en más de
   * 10 min (ADR 0019). Ausente (cron, mantenimiento, petición sin hora de envío) → 0.
   */
  alerta_reloj?: boolean;
}

/**
 * Condición SQL con sus parámetros: filtros de lectura y guardas de las sentencias principales.
 * NUNCA condiciona una auditoría ni una dependiente: para eso está `CondicionDeEscritura`.
 */
export interface CondicionSql {
  sql: string;
  parametros: readonly (string | number | null)[];
}

// ---------------------------------------------------------------------------------------------
// Marca de escritura (ADR 0028, A1)
// ---------------------------------------------------------------------------------------------
//
// La auditoría y las dependientes de una escritura condicional se condicionan a un valor que SOLO
// la sentencia principal de este batch pudo escribir, nunca a una coincidencia de horas o valores
// (dos peticiones pueden calcular el mismo `ahora`). `CondicionDeEscritura` es un tipo opaco: solo
// lo crean los cuatro constructores de abajo, y los helpers lo comprueban también en ejecución.

export type Parametro = string | number | null;

declare const MARCA_TIPO: unique symbol;

/** Condición "la principal de este batch aplicó". Solo la crean `porMarca`, `porPkNueva`, `porReserva` y `porAuditoria`. */
export interface CondicionDeEscritura {
  readonly [MARCA_TIPO]: 'CondicionDeEscritura';
  readonly tipo: 'marca' | 'pk_nueva' | 'reserva' | 'auditoria';
  readonly sql: string;
  readonly parametros: readonly Parametro[];
}

/** Marcador que `sentenciaDependiente` sustituye por la condición. */
export const MARCADOR_CONDICION = '{condicion_de_escritura}';

/** Tablas con la columna `escritura_id` (migración 0009). */
export const TABLAS_CON_MARCA = [
  'users',
  'refresh_tokens',
  'settings',
  'materials',
  'production_orders',
  'order_supervisors',
  'order_planned_materials',
  'consumptions',
  'incidents',
  'evidences',
  'validations',
  'products',
  'incident_types',
  'mfg_orders',
  'stage_reports',
  'stage_incidents',
  'heats',
  'heat_orders',
  'incident_photos',
  'purchase_orders',
  'purchase_order_lines',
  'po_allocations',
  'corrections',
  'import_batches',
  'import_rows',
  'pours',
  'req_lines',
  'customer_returns',
] as const;
export type TablaConMarca = (typeof TABLAS_CON_MARCA)[number];

/** Tablas cuya clave primaria la genera el servidor (nunca el cliente) en la misma sentencia. */
export type TablaConPkDelServidor = 'refresh_tokens' | 'materials' | 'users';
const PK_DEL_SERVIDOR: Readonly<Record<TablaConPkDelServidor, readonly string[]>> = {
  refresh_tokens: ['id'],
  materials: ['id'],
  users: ['id'],
};

const IDENTIFICADOR = /^[a-z_][a-z0-9_]*$/;
const CREADAS = new WeakSet<object>();

function crear(
  tipo: CondicionDeEscritura['tipo'],
  sql: string,
  parametros: readonly Parametro[],
): CondicionDeEscritura {
  const condicion = Object.freeze({ tipo, sql, parametros: Object.freeze([...parametros]) });
  CREADAS.add(condicion);
  return condicion as unknown as CondicionDeEscritura;
}

/** Comprobación en ejecución: la condición salió de un constructor (no es un literal `{ sql }`). */
export function exigirCondicionDeEscritura(condicion: CondicionDeEscritura): void {
  if (typeof condicion !== 'object' || !CREADAS.has(condicion)) {
    throw new Error(
      'La condición de una auditoría o dependiente debe ser una CondicionDeEscritura',
    );
  }
}

function exigirUuid(valor: string, que: string): void {
  if (!esUuidV7(valor)) {
    throw new Error(`${que} debe ser un UUID v7 generado por el servidor`);
  }
}

function filtroClave(clave: Readonly<Record<string, Parametro>>): {
  sql: string;
  parametros: Parametro[];
} {
  const columnas = Object.keys(clave);
  if (columnas.length === 0) {
    throw new Error('La clave de una condición de escritura no puede estar vacía');
  }
  const parametros = columnas.map((columna) => {
    const valor = clave[columna];
    if (!IDENTIFICADOR.test(columna) || valor === null || valor === undefined) {
      throw new Error(`Clave inválida en una condición de escritura: ${columna}`);
    }
    return valor;
  });
  return { sql: columnas.map((c) => `${c} = ?`).join(' AND '), parametros };
}

/** Marca nueva para la sentencia principal de una escritura auditada (UUID v7). */
export function nuevaMarca(): string {
  return uuidv7();
}

/**
 * La fila (o filas) de `tabla` con `clave` tienen `escritura_id = escrituraId`: la marca que fijó
 * la principal de este batch. `clave` no tiene por qué ser la PK (la revocación de una familia usa
 * `familia_id`); sirve para que la búsqueda use un índice.
 */
export function porMarca(
  tabla: TablaConMarca,
  clave: Readonly<Record<string, Parametro>>,
  escrituraId: string,
): CondicionDeEscritura {
  if (!(TABLAS_CON_MARCA as readonly string[]).includes(tabla)) {
    throw new Error(`Tabla sin marca de escritura: ${String(tabla)}`);
  }
  exigirUuid(escrituraId, 'La marca de escritura');
  const filtro = filtroClave(clave);
  return crear(
    'marca',
    `EXISTS (SELECT 1 FROM ${tabla} WHERE ${filtro.sql} AND escritura_id = ?)`,
    [...filtro.parametros, escrituraId],
  );
}

/**
 * Existe la fila con esta clave primaria, que el SERVIDOR generó (UUID v7 nuevo) y que solo la
 * principal de este batch inserta. Nunca un id que manda el cliente (consumos, novedades,
 * validaciones, órdenes): ese id puede repetirse en otra petición.
 */
export function porPkNueva(tabla: TablaConPkDelServidor, id: string): CondicionDeEscritura {
  const pk = PK_DEL_SERVIDOR[tabla];
  exigirUuid(id, 'La clave primaria nueva');
  return crear(
    'pk_nueva',
    `EXISTS (SELECT 1 FROM ${tabla} WHERE ${pk.map((c) => `${c} = ?`).join(' AND ')})`,
    [id],
  );
}

/**
 * La fila de `login_cupos` del usuario (y del `origen`, si se indica) quedó con `reserva_id =
 * reservaId`, que fijó la principal de este batch (ADR 0018). `bloqueada`: además, esa misma
 * escritura dejó un bloqueo.
 */
export function porReserva(
  userId: string,
  origen: string | null,
  reservaId: string,
  opciones: { bloqueada?: boolean } = {},
): CondicionDeEscritura {
  exigirUuid(reservaId, 'La reserva');
  const partes = ['user_id = ?'];
  const parametros: Parametro[] = [userId];
  if (origen !== null) {
    partes.push('origen = ?');
    parametros.push(origen);
  }
  partes.push('reserva_id = ?');
  parametros.push(reservaId);
  if (opciones.bloqueada === true) {
    partes.push('bloqueado_hasta IS NOT NULL');
  }
  return crear(
    'reserva',
    `EXISTS (SELECT 1 FROM login_cupos WHERE ${partes.join(' AND ')})`,
    parametros,
  );
}

/**
 * Existe la fila de auditoría `auditoriaId` (UUID v7 fijado en `EntradaAuditoria.id`), que solo se
 * inserta si la principal de este batch aplicó: encadena las dependientes a esa auditoría.
 */
export function porAuditoria(auditoriaId: string): CondicionDeEscritura {
  exigirUuid(auditoriaId, 'El id de la auditoría');
  return crear('auditoria', 'EXISTS (SELECT 1 FROM audit_log WHERE id = ?)', [auditoriaId]);
}

function normalizarBooleano(valor: unknown): unknown {
  if (valor === 1 || valor === true) {
    return true;
  }
  if (valor === 0 || valor === false) {
    return false;
  }
  return valor;
}

/** Copia solo las columnas de la lista blanca de la entidad y normaliza sus booleanos. */
export function filtrarDatos(
  entidad: EntidadAuditada,
  datos: DatosAuditoria | null | undefined,
): DatosAuditoria | null {
  if (datos === null || datos === undefined) {
    return null;
  }
  const permitidas: readonly string[] = COLUMNAS_AUDITABLES[entidad];
  const booleanas = COLUMNAS_BOOLEANAS[entidad];
  return Object.fromEntries(
    Object.entries(datos)
      .filter(([clave, valor]) => permitidas.includes(clave) && valor !== undefined)
      .map(([clave, valor]) => [
        clave,
        booleanas.includes(clave) ? normalizarBooleano(valor) : valor,
      ]),
  );
}

/**
 * `alerta_reloj` de una petición (ADR 0019): la hora del dispositivo AL ENVIAR difiere de la del
 * servidor al recibir en más de 10 min. Sin hora de envío (cliente viejo o formato inválido) →
 * false. Se calcula una vez por petición y se aplica a todas sus filas de auditoría.
 */
export function calcularAlertaReloj(
  enviadoAt: string | null | undefined,
  recibidoAt: string,
): boolean {
  if (enviadoAt === null || enviadoAt === undefined) {
    return false;
  }
  const diferencia = Math.abs(Date.parse(enviadoAt) - Date.parse(recibidoAt));
  return Number.isFinite(diferencia) && diferencia > ALERTA_RELOJ_MS;
}

const COLUMNAS_INSERT =
  'id, entidad, entidad_id, accion, order_id, actor_id, device_id, datos_antes, datos_despues, client_at, server_at, alerta_reloj, created_at, updated_at';
const MARCADORES = Array.from({ length: 14 }, () => '?').join(', ');

function valores(entrada: EntradaAuditoria): (string | number | null)[] {
  if (!Object.hasOwn(COLUMNAS_AUDITABLES, entrada.entidad)) {
    throw new Error(`Entidad sin lista blanca de auditoría: ${String(entrada.entidad)}`);
  }
  const serverAt = entrada.server_at ?? ahoraIso();
  const antes = filtrarDatos(entrada.entidad, entrada.antes);
  const despues = filtrarDatos(entrada.entidad, entrada.despues);
  return [
    entrada.id ?? uuidv7(),
    entrada.entidad,
    entrada.entidad_id,
    entrada.accion,
    entrada.order_id ?? null,
    entrada.actor_id,
    entrada.device_id,
    antes === null ? null : JSON.stringify(antes),
    despues === null ? null : JSON.stringify(despues),
    entrada.client_at ?? null,
    serverAt,
    entrada.alerta_reloj === true ? 1 : 0,
    serverAt,
    serverAt,
  ];
}

/** Sentencia de auditoría para incluir en el mismo `db.batch()` que la escritura auditada. */
export function sentenciaAuditoria(db: D1Database, entrada: EntradaAuditoria): D1PreparedStatement {
  return db
    .prepare(`INSERT INTO audit_log (${COLUMNAS_INSERT}) VALUES (${MARCADORES})`)
    .bind(...valores(entrada));
}

/**
 * Variante condicional: `INSERT INTO audit_log (…) SELECT … WHERE <condición>`. La fila solo se
 * inserta si la sentencia principal de ESTE batch escribió su marca (ADR 0028). Va DESPUÉS de la
 * principal y antes de cualquier otra sentencia del batch que reescriba la marca de esa misma fila
 * (regla de orden).
 */
export function sentenciaAuditoriaCondicional(
  db: D1Database,
  entrada: EntradaAuditoria,
  condicion: CondicionDeEscritura,
): D1PreparedStatement {
  exigirCondicionDeEscritura(condicion);
  return db
    .prepare(
      `INSERT INTO audit_log (${COLUMNAS_INSERT}) SELECT ${MARCADORES} WHERE ${condicion.sql}`,
    )
    .bind(...valores(entrada), ...condicion.parametros);
}

/**
 * Sentencia DEPENDIENTE de una escritura (fila hija, revocación de sesiones, reinicio de cupos,
 * fila `aplicada` de `sync_mutations`…): solo escribe si la principal de este batch aplicó.
 * `sql` debe terminar con `MARCADOR_CONDICION` (en un `WHERE` o tras un `AND`), una sola vez;
 * se sustituye por la condición, cuyos parámetros se enlazan después de `parametros`.
 */
export function sentenciaDependiente(
  db: D1Database,
  sql: string,
  parametros: readonly Parametro[],
  condicion: CondicionDeEscritura,
): D1PreparedStatement {
  exigirCondicionDeEscritura(condicion);
  const texto = sql.trimEnd();
  if (
    !texto.endsWith(MARCADOR_CONDICION) ||
    texto.indexOf(MARCADOR_CONDICION) !== texto.length - MARCADOR_CONDICION.length
  ) {
    throw new Error(
      `Una sentencia dependiente debe terminar con ${MARCADOR_CONDICION}, una sola vez`,
    );
  }
  return db
    .prepare(`${texto.slice(0, -MARCADOR_CONDICION.length)}${condicion.sql}`)
    .bind(...parametros, ...condicion.parametros);
}

const JSON_PRODUCTO_AUDITADO = `json_object('id', p.id, 'codigo', p.codigo, 'cliente', p.cliente,
  'descripcion', p.descripcion, 'material', p.material, 'peso_kg', p.peso_kg,
  'ruta_habitual', p.ruta_habitual, 'familia', p.familia, 'familia3', p.familia3, 'clase', p.clase, 'activo', json(CASE WHEN p.activo = 1 THEN 'true' ELSE 'false' END),
  'version', p.version, 'creado_por', p.creado_por, 'created_at', p.created_at,
  'updated_at', p.updated_at)`;

/** UUID con forma de v4 generado en SQL (las filas de auditoría por conjuntos no pasan por JS). */
const UUID_SQL = `lower(substr(hex(randomblob(4)),1,8) || '-' || substr(hex(randomblob(2)),1,4) || '-4' ||
  substr(hex(randomblob(2)),2,3) || '-a' || substr(hex(randomblob(2)),2,3) || '-' || hex(randomblob(6)))`;

/**
 * Auditoría POR CONJUNTOS de los productos que escribió la importación (ADR 0035, AR-04): una fila
 * `audit_log` por cada producto con la `escritura_id` dada, en una sola sentencia, condicionada a la
 * marca del lote. Con `loteId` (ediciones) el "antes" sale de los cambios guardados en la vista previa
 * (`import_rows.cambios_json`) y de la versión anterior; sin él (altas), no hay "antes".
 */
export function auditoriaDeProductosImportados(
  ctx: {
    db: D1Database;
    actor: { id: string };
    deviceId: string | null;
    ahora: string;
    alertaReloj: boolean;
  },
  condicion: CondicionDeEscritura,
  opciones: { accion: string; marcaProductos: string; loteId: string | null },
): D1PreparedStatement {
  const conLote = opciones.loteId !== null;
  const antes = conLote
    ? `json_patch(json_object('version', p.version - 1),
         COALESCE((SELECT json_group_object(c.key, json_extract(c.value, '$.antes'))
                   FROM json_each(r.cambios_json) AS c), '{}'))`
    : 'NULL';
  return sentenciaDependiente(
    ctx.db,
    `INSERT INTO audit_log (${COLUMNAS_INSERT})
     SELECT ${UUID_SQL}, 'products', p.id, ?, NULL, ?, ?, ${antes}, ${JSON_PRODUCTO_AUDITADO}, NULL,
       ?, ?, ?, ?
     FROM products AS p ${conLote ? 'JOIN import_rows AS r ON r.product_id = p.id AND r.batch_id = ?' : ''}
     WHERE p.escritura_id = ? AND ${MARCADOR_CONDICION}`,
    [
      opciones.accion,
      ctx.actor.id,
      ctx.deviceId,
      ctx.ahora,
      ctx.alertaReloj ? 1 : 0,
      ctx.ahora,
      ctx.ahora,
      ...(conLote ? [opciones.loteId as string] : []),
      opciones.marcaProductos,
    ],
    condicion,
  );
}

/**
 * Auditoría POR CONJUNTOS de la impresión del requerimiento: una fila `audit_log` por cada línea que
 * pasó de `nueva` a `activa` en el lote (la principal las marcó con `escritura_id = marca`),
 * condicionada a esa marca. Sale de aquí porque todo `INSERT INTO audit_log` vive en este archivo.
 */
export function auditoriaDeImpresionDeRequerimiento(
  ctx: {
    db: D1Database;
    actor: { id: string };
    deviceId: string | null;
    ahora: string;
    alertaReloj: boolean;
  },
  opciones: { loteId: string; marca: string },
): D1PreparedStatement {
  return sentenciaDependiente(
    ctx.db,
    `INSERT INTO audit_log (${COLUMNAS_INSERT})
     SELECT ${UUID_SQL}, 'req_lines', l.id, 'requerimiento.imprimir', NULL, ?, ?,
       json_object('estado', 'nueva', 'version', l.version - 1),
       json_object('estado', 'activa', 'lote_id', l.lote_id, 'lote_at', l.lote_at, 'lote_por', l.lote_por,
         'version', l.version, 'updated_at', l.updated_at),
       NULL, ?, ?, ?, ?
     FROM req_lines AS l WHERE l.escritura_id = ? AND l.lote_id = ? AND ${MARCADOR_CONDICION}`,
    [
      ctx.actor.id,
      ctx.deviceId,
      ctx.ahora,
      ctx.alertaReloj ? 1 : 0,
      ctx.ahora,
      ctx.ahora,
      opciones.marca,
      opciones.loteId,
    ],
    porMarca('req_lines', { lote_id: opciones.loteId }, opciones.marca),
  );
}

/**
 * v3.5 (J10, I9): registra un uso de pantalla (tecla Imprimir Pantalla, impresión o descarga) en la
 * auditoría. Es un evento del usuario, no un cambio de datos: va por `entidad = 'uso_pantalla'` con
 * el id del evento (idempotente: un reintento no duplica la fila).
 */
export function sentenciaAuditoriaDeUso(
  db: D1Database,
  e: {
    id: string;
    tipo: 'captura_pantalla' | 'impresion' | 'descarga';
    pantalla: string;
    detalle: string | null;
    ocurrido_at: string;
    actor_id: string;
    device_id: string | null;
    server_at: string;
    alerta_reloj: boolean;
  },
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO audit_log (${COLUMNAS_INSERT})
       SELECT ?, 'uso_pantalla', ?, ?, NULL, ?, ?, NULL, json_object('pantalla', ?, 'detalle', ?, 'ocurrido_at', ?), ?, ?, ?, ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM audit_log WHERE id = ?)`,
    )
    .bind(
      e.id,
      e.actor_id,
      `uso.${e.tipo}`,
      e.actor_id,
      e.device_id,
      e.pantalla,
      e.detalle,
      e.ocurrido_at,
      e.ocurrido_at,
      e.server_at,
      e.alerta_reloj ? 1 : 0,
      e.server_at,
      e.server_at,
      e.id,
    );
}
