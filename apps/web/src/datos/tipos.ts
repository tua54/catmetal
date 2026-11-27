// Tipos de las filas locales de IndexedDB (Dexie `catmetal-mp`, ADR 0012).
//
// Toda fila de datos lleva `user_id`: es la PARTICIÓN del usuario de la tablet compartida (§5). Dos
// usuarios que ven la misma entidad (por ejemplo, el admin y el supervisor de un consumo) tienen cada
// uno su copia, con su propio estado de sincronización.

import type {
  CodigoError,
  Consumo,
  Decision,
  EstadoOutbox,
  Evidencia,
  MimeEvidencia,
  MutacionDe,
  Novedad,
  Orden,
  Perfil,
  Rol,
  TableroPlanta,
  TipoMutacion,
  TipoNovedad,
  TipoResultadoMutacion,
  Unidad,
  Validacion,
} from '@catmetal/shared';

/**
 * Estado que la UI muestra de un registro local (§6 cliente, punto 2):
 * - `pendiente_sync`: tiene mutaciones propias en la cola (pendiente o enviando).
 * - `sincronizado`: el servidor lo tiene y sigue pendiente de validación.
 * - `aprobado` / `rechazado`: decisión del admin (el rechazo trae `motivo_rechazo`).
 * - `conflicto`: la última mutación propia volvió en conflicto de versión (`conflicto_servidor`).
 * - `rechazado_sync`: el servidor rechazó la última mutación propia (`error_sync`).
 */
export const ESTADOS_LOCALES = [
  'pendiente_sync',
  'sincronizado',
  'aprobado',
  'rechazado',
  'conflicto',
  'rechazado_sync',
] as const;
export type EstadoLocal = (typeof ESTADOS_LOCALES)[number];

/** Estados posibles de una novedad o validación local (no tienen decisión del admin). */
export type EstadoLocalSimple = Extract<
  EstadoLocal,
  'pendiente_sync' | 'sincronizado' | 'conflicto' | 'rechazado_sync'
>;

/** Error devuelto por el servidor para una mutación (código + mensaje en español). */
export interface ErrorSync {
  code: CodigoError | null;
  message: string;
}

/** Resultado de la última mutación propia resuelta sobre una entidad. */
export interface UltimoResultado {
  resultado: TipoResultadoMutacion;
  seq_local: number;
  error: ErrorSync | null;
  /**
   * Versión del servidor conocida al resolverse. Si el servidor avanza después a una versión mayor,
   * el aviso de `conflicto`/`rechazado_sync` deja de aplicar y manda el estado del servidor.
   */
  version_servidor: number | null;
}

/** Tablas locales que pueden recibir mutaciones propias (se usan en las claves de `outbox.claves`). */
export type TablaMutable =
  | 'consumos'
  | 'novedades'
  | 'evidencias'
  | 'validaciones'
  // Producción por etapas (v2, ADR 0034): entidades que crean las mutaciones de planta.
  | 'reportes_etapa'
  | 'novedades_etapa'
  // v2.2 (ADR 0045): la colada es una mutación de planta más.
  | 'coladas';

// ---------------------------------------------------------------------------------------------
// Outbox
// ---------------------------------------------------------------------------------------------

interface BaseMutacionOutbox {
  mutation_id: string;
  /** Autor de la mutación: solo sale con SU sesión (ADR 0008 punto 8). */
  user_id: string;
  /**
   * Contador local monotónico (único en el navegador). Define el ORDEN de envío aunque dos
   * mutaciones compartan `client_created_at` (mismo milisegundo o reloj que retrocede).
   */
  seq_local: number;
  /** Tabla local de la entidad principal (la que creó o modificó la mutación). */
  tabla: TablaMutable;
  /** Id de la entidad principal. */
  entidad_id: string;
  /** Consumo del que depende la mutación (la clave de dependencias del lote). */
  consumo_id: string;
  /** Claves `user_id|tabla|id` de todas las entidades locales afectadas (índice multiEntry). */
  claves: string[];
  client_created_at: string;
  intentos: number;
  estado: EstadoOutbox;
  error: ErrorSync | null;
  /** No se envía antes de este instante (backoff). `null` = en cuanto haya conexión. */
  siguiente_intento_at: string | null;
  enviada_at: string | null;
  aplicada_at: string | null;
  actualizada_at: string;
}

/** Fila del outbox, discriminada por `tipo` (el `payload` es el del contrato de shared). */
export type MutacionOutbox = {
  [T in TipoMutacion]: BaseMutacionOutbox & { tipo: T; payload: MutacionDe<T>['payload'] };
}[TipoMutacion];

// ---------------------------------------------------------------------------------------------
// Entidades con estado de sincronización
// ---------------------------------------------------------------------------------------------

/** Campos de un consumo que su autor puede editar mientras está pendiente (S4). */
export interface CamposConsumo {
  material_id: string;
  cantidad: number;
  unidad: Unidad;
  lote: string;
}

export interface ConsumoLocal extends CamposConsumo {
  user_id: string;
  id: string;
  order_id: string;
  corrige_a: string | null;
  registrado_por: string;
  client_created_at: string;
  /** Día calendario de Bogotá de `client_created_at` ("registros del día", §4). */
  dia_bogota: string;
  /** Valores de la creación local, base de la vista mientras el servidor no la confirme. */
  base_local: CamposConsumo | null;
  /** Último estado confirmado por el servidor (respuesta del push o pull). */
  servidor: Consumo | null;
  /**
   * Estado del servidor recibido por el pull mientras había mutaciones propias en cola: NO pisa la
   * vista local; se adopta cuando la cola de la entidad se vacía (si es más reciente).
   */
  servidor_diferido: Consumo | null;
  /**
   * `servidor` es de antes de un reinicio o cambio de época y la entidad tenía mutaciones en cola
   * (ADR 0022): se conserva como base de esas mutaciones, pero ya no se compara por versión; el
   * siguiente estado del servidor (respuesta del push o `servidor_diferido`) lo reemplaza.
   * Opcional: las filas anteriores no lo tienen (= `false`). No es índice.
   */
  servidor_obsoleto?: boolean;
  /** Versión del servidor (copia de `servidor.version`), o `null` si nunca llegó al servidor. */
  version: number | null;
  estado_local: EstadoLocal;
  ultimo_resultado: UltimoResultado | null;
  /** `requiere_novedad` del servidor y sin ninguna novedad local válida ("Falta justificar…"). */
  falta_novedad: boolean;
  requiere_novedad: boolean;
  registro_tardio: boolean;
  motivo_rechazo: string | null;
  error_sync: ErrorSync | null;
  /** En `conflicto`: la versión del servidor que devolvió el push. */
  conflicto_servidor: Record<string, unknown> | null;
  actualizado_at: string;
  /**
   * Obsoleto desde la ADR 0022 (el reemplazo del snapshot decide directamente si un consumo propio
   * se perdió). Se conserva por las filas anteriores; el reemplazo lo deja en `false`.
   */
  verificar_en_snapshot?: boolean;
  /**
   * El servidor ya no tiene este consumo propio (restauración más atrás de la retención) y no hay
   * mutación en cola que lo recree. La UI ofrece `reenviarPerdido`; el dato nunca se borra solo.
   */
  perdido_en_restauracion?: boolean;
}

export interface NovedadLocal {
  user_id: string;
  id: string;
  consumption_id: string;
  tipo: TipoNovedad;
  descripcion: string;
  registrado_por: string;
  client_created_at: string;
  servidor: Novedad | null;
  servidor_diferido: Novedad | null;
  /** Como `ConsumoLocal.servidor_obsoleto` (ADR 0022). */
  servidor_obsoleto?: boolean;
  estado_local: EstadoLocalSimple;
  ultimo_resultado: UltimoResultado | null;
  error_sync: ErrorSync | null;
  actualizado_at: string;
}

/**
 * Estado de subida de una foto (§6 punto 5):
 * - `pendiente`: hay bytes locales por subir (cuando la novedad quede `aplicada`).
 * - `subida`: el servidor la marcó como subida.
 * - `bloqueada`: la novedad fue rechazada; los bytes se conservan (dato de planta) y no se suben.
 * - `remota`: metadatos recibidos por el pull, sin bytes locales (foto de otro dispositivo).
 * - `descartada` (v2, AR-15): la mutación de planta que la declaraba fue rechazada o quedó en
 *   conflicto; los bytes se liberan, no se suben y el descarte queda en la trazabilidad.
 */
export const ESTADOS_SUBIDA = ['pendiente', 'subida', 'bloqueada', 'remota', 'descartada'] as const;
export type EstadoSubida = (typeof ESTADOS_SUBIDA)[number];

export interface EvidenciaLocal {
  user_id: string;
  id: string;
  incident_id: string;
  mime: MimeEvidencia;
  tamano_bytes: number;
  sha256: string;
  /**
   * Bytes de la foto ya comprimida. Se guarda `ArrayBuffer` y no `Blob`: Safari tuvo fallos
   * guardando Blobs en IndexedDB y el clonado estructurado de Blob no es portable entre entornos.
   * La subida reconstruye el Blob con `mime`.
   */
  datos: ArrayBuffer | null;
  estado_subida: EstadoSubida;
  intentos_subida: number;
  siguiente_intento_at: string | null;
  error_subida: ErrorSync | null;
  subido_at: string | null;
  servidor: Evidencia | null;
  actualizado_at: string;
  /**
   * `'incidente'`: foto de una novedad de etapa (v2, `PUT /incident-photos/:id`); `incident_id` es el
   * id de la novedad de etapa. Ausente = evidencia de consumo (v1, `PUT /evidences/:id`). Opcional y
   * sin índice: las filas anteriores no lo tienen y no cambia el esquema de Dexie.
   */
  tipo_foto?: 'incidente';
  /** Mutación del outbox que declara la foto (solo `tipo_foto: 'incidente'`). */
  mutation_id?: string;
}

export interface ValidacionLocal {
  user_id: string;
  id: string;
  consumption_id: string;
  decision: Decision;
  motivo: string | null;
  validado_por: string;
  client_created_at: string;
  servidor: Validacion | null;
  servidor_diferido: Validacion | null;
  /** Como `ConsumoLocal.servidor_obsoleto` (ADR 0022). */
  servidor_obsoleto?: boolean;
  estado_local: EstadoLocalSimple;
  ultimo_resultado: UltimoResultado | null;
  error_sync: ErrorSync | null;
  actualizado_at: string;
}

// ---------------------------------------------------------------------------------------------
// Datos que solo llegan del servidor (pull o snapshot)
// ---------------------------------------------------------------------------------------------

export interface OrdenLocal extends Orden {
  user_id: string;
  /**
   * La orden dejó de ser visible (`revocar`), pero se conserva su fila porque quedan consumos
   * propios de ella en el dispositivo (para mostrar el código de la orden).
   */
  revocada: boolean;
}

export interface PlaneadoLocal {
  user_id: string;
  /** Id del cambio de sync (`order_planned_materials`). */
  id: string;
  order_id: string;
  material_id: string;
  cantidad_planeada: number;
  unidad: Unidad;
}

export interface AsignacionLocal {
  user_id: string;
  /** Id del cambio de sync (`order_supervisors`). */
  id: string;
  order_id: string;
  /** `order_supervisors.user_id` (renombrado: `user_id` es la partición local). */
  supervisor_id: string;
  /** Nombre del supervisor (`order_supervisors.nombre`: el supervisor no recibe `users` ajenos).
   * Opcional: las filas anteriores no lo tienen. */
  nombre?: string | null;
  asignado_por: string | null;
  activo: boolean;
}

export interface MaterialLocal {
  user_id: string;
  id: string;
  codigo: string;
  nombre: string;
  unidad: Unidad;
  costo_unitario_cop: number;
  activo: boolean;
}

export interface SettingLocal {
  user_id: string;
  clave: string;
  /** Valor ya parseado si llegó como texto JSON. */
  valor: unknown;
}

/** Datos mínimos de otros usuarios (nombres para la UI). No se guarda el correo (Ley 1581). */
export interface UsuarioLocal {
  user_id: string;
  id: string;
  nombre: string;
  rol: Rol | null;
  activo: boolean;
}

// ---------------------------------------------------------------------------------------------
// Tablero de planta (v2, ADR 0034)
// ---------------------------------------------------------------------------------------------

/** Última foto COMPLETA del tablero de planta de un usuario (una fila por usuario, reemplazo total). */
export interface TableroLocal {
  user_id: string;
  tablero: TableroPlanta;
  /** Hora del dispositivo en que se guardó (ISO). */
  descargado_at: string;
}

// ---------------------------------------------------------------------------------------------
// Estado del dispositivo
// ---------------------------------------------------------------------------------------------

/** Estado de sync por usuario. Las acciones pendientes se persisten para no perderlas al cerrar. */
export interface MetaSync {
  user_id: string;
  /** Último `seq` revisado por el pull (ADR 0005). */
  cursor: number;
  /** Época de sync del servidor (ADR 0009). `null` hasta el primer pull. */
  epoca: string | null;
  ultimo_sync_at: string | null;
  /** Hay que pedir un snapshot completo (`reiniciar` o cambio de época). */
  requiere_snapshot: boolean;
  /** Por qué se pidió el snapshot (informativo para el motor y los registros). */
  motivo_snapshot: 'epoca' | 'reiniciar' | null;
  /** Órdenes con `hidratar` pendiente (snapshot de la orden). */
  hidrataciones: string[];
}

// ---------------------------------------------------------------------------------------------
// Área temporal del snapshot (ADR 0022)
// ---------------------------------------------------------------------------------------------

/** Entidad de una página del snapshot `inicial`, guardada tal como llegó (ya validada por Zod). */
export interface EntidadSnapshotLocal {
  user_id: string;
  entidad: string;
  id: string;
  datos: Record<string, unknown>;
}

/** Progreso de la descarga del snapshot `inicial` de un usuario (uno por usuario). */
export interface ProgresoSnapshot {
  user_id: string;
  alcance: 'inicial';
  /** Época de la PRIMERA página: todas las páginas deben traer la misma. */
  epoca: string;
  /** Cursor de la primera página (ADR 0005 regla 7); se guarda en `meta` solo con el reemplazo. */
  cursor: number;
  /** Token de la siguiente página, o `null` si ya se guardó la última. */
  siguiente_pagina: string | null;
  paginas: number;
  /** Ya se guardó la última página: falta solo el reemplazo (que no necesita red). */
  completo: boolean;
  iniciado_at: string;
  actualizado_at: string;
}

/**
 * Verificador del login offline (ADR 0012 punto 4): PBKDF2-SHA256 con sal propia del dispositivo.
 * Nunca se envía al servidor ni reemplaza la autenticación del servidor.
 */
export interface VerificadorLocal {
  algoritmo: 'pbkdf2-sha256';
  /** Se guarda con el verificador para poder cambiar `ITERACIONES_VERIFICADOR` sin romper nada. */
  iteraciones: number;
  /** Sal aleatoria de 16 bytes, en base64. */
  sal: string;
  /** 32 bytes derivados, en base64. */
  hash: string;
  /** Tiempo que tardó la derivación al crearlo, en ms (diagnóstico para el ADR; sin secretos). */
  ms_derivacion: number | null;
  creado_at: string;
}

/** Perfil cacheado para trabajar offline y verificador del login offline (ADR 0012). */
export interface PerfilLocal {
  user_id: string;
  perfil: Perfil;
  /** `device_id` de la sesión de este usuario en este navegador (ADR 0008 punto 7). */
  device_id: string | null;
  verificador: VerificadorLocal | null;
  actualizado_at: string;
  /**
   * Último uso del perfil en este dispositivo: inicio de sesión (online u offline), confirmación de
   * identidad tras el bloqueo y actividad del usuario (como mucho una escritura por minuto). Decide el
   * bloqueo al restaurar (ADR 0017 §1) y la caducidad del perfil a los 30 días (§5).
   */
  ultimo_acceso_at: string | null;
  /**
   * El usuario cerró sesión sin poder avisar al servidor (sin conexión): su cookie de refresh puede
   * seguir viva. Mientras esté marcado, esa sesión del servidor nunca se adopta sin contraseña y se
   * revoca en cuanto haya conexión (tablet compartida).
   */
  cierre_pendiente: boolean;
  /**
   * Fallos consecutivos contra el verificador local (login offline o confirmación de identidad) en
   * este dispositivo (ADR 0017 §2). Opcional: los perfiles anteriores no lo tienen (= 0). No es un
   * índice de Dexie, así que agregarlo no cambia el esquema.
   */
  intentos_offline?: number;
  /** No se acepta otro intento contra el verificador antes de este instante (ISO), o `null`. */
  espera_hasta?: string | null;
  /**
   * S-09: el servidor revocó una sesión de este perfil en este dispositivo. Hasta el próximo login
   * con conexión, el verificador no sirve (ni login offline ni desbloqueo local). Opcional y sin
   * índice: los perfiles anteriores no lo tienen (= `false`) y no cambia el esquema de Dexie.
   */
  requiere_login_online?: boolean;
}

/** Candado entre pestañas en IndexedDB (alternativa a Web Locks), con expiración. */
export interface CandadoLocal {
  nombre: string;
  /** Id aleatorio de quien lo tiene (por adquisición, no por pestaña). */
  titular: string;
  /** Milisegundos Unix en que vence aunque su titular no lo libere (pestaña cerrada). */
  expira_at: number;
}

export const ACCIONES_TRAZABILIDAD = [
  'consumo.registrado',
  'consumo.registrado_con_novedad',
  'consumo.editado',
  'novedad.registrada',
  'consumo.aprobado',
  'consumo.rechazado',
  'sync.completada',
  'etapa.registrada',
  'novedad_etapa.registrada',
  'novedad_etapa.corregida',
  'colada.registrada',
  'foto.descartada',
] as const;
export type AccionTrazabilidad = (typeof ACCIONES_TRAZABILIDAD)[number];

/** Evento de este dispositivo ("10:24 · Juan S. registró consumo + novedad"). */
export interface EventoTrazabilidad {
  id: string;
  user_id: string;
  ts: string;
  accion: AccionTrazabilidad;
  /** Texto en español sin la hora ni el nombre: "registró consumo + novedad". */
  descripcion: string;
  /** Nombre corto del autor ("Juan S."), tomado del perfil cacheado. */
  actor_nombre: string;
  entidad_id: string;
  order_id: string | null;
}

/** Fila única con el id del navegador, compartido entre usuarios (ADR 0008 punto 7). */
export interface Instalacion {
  clave: 'instalacion';
  instalacion_id: string;
  created_at: string;
}
