// Constantes del dominio (docs/spec.md §1, §3, §4 y §6) y sus tipos derivados.
// Los valores coinciden con los CHECK de D1 y con los estados de la PWA; no los traduzcas ni los cambies.

// Roles de la v2 (ADR 0031): el rol `jefe` de la v1 pasó a `coordinador_logistica` (migración 0010).
export const ROLES = ['supervisor', 'coordinador_logistica', 'admin'] as const;
export type Rol = (typeof ROLES)[number];

export const ESTADOS_ORDEN = ['planeada', 'en_proceso', 'finalizada', 'cancelada'] as const;
export type EstadoOrden = (typeof ESTADOS_ORDEN)[number];

export const ESTADOS_CONSUMO = ['pendiente', 'aprobado', 'rechazado'] as const;
export type EstadoConsumo = (typeof ESTADOS_CONSUMO)[number];

export const UNIDADES = ['kg', 'g', 'l', 'ml', 'und', 'm'] as const;
export type Unidad = (typeof UNIDADES)[number];

export const TIPOS_NOVEDAD = ['reproceso', 'merma', 'dano', 'error_registro', 'otro'] as const;
export type TipoNovedad = (typeof TIPOS_NOVEDAD)[number];

export const DECISIONES = ['aprobado', 'rechazado'] as const;
export type Decision = (typeof DECISIONES)[number];

/** Resultado de procesar una mutación en `/sync/push` (columna `sync_mutations.resultado`). */
export const RESULTADOS_MUTACION = ['aplicada', 'rechazada', 'conflicto'] as const;
export type TipoResultadoMutacion = (typeof RESULTADOS_MUTACION)[number];

/** Estado de una mutación en el outbox local del dispositivo. */
export const ESTADOS_OUTBOX = [
  'pendiente',
  'enviando',
  'aplicada',
  'rechazada',
  'conflicto',
] as const;
export type EstadoOutbox = (typeof ESTADOS_OUTBOX)[number];

export const TIPOS_MUTACION = [
  'consumo.crear',
  'consumo.editar',
  'novedad.crear',
  'consumo.aprobar',
  'consumo.rechazar',
  // Producción por etapas (ADR 0034): las únicas escrituras de planta que viajan por el outbox.
  'etapa.reportar',
  'novedad_etapa.crear',
  'novedad_etapa.corregir',
  // v2.2 (ADR 0045): la colada se registra sin conexión como los reportes de etapa.
  'colada.registrar',
  // v3 (ADR 0051): colada del supervisor sin conexión.
  'colada3.registrar',
  'colada3.cerrar',
  // v3.4 (H9): piezas de una colada abierta («Continuar»), también sin conexión.
  'colada3.piezas',
] as const;
export type TipoMutacion = (typeof TIPOS_MUTACION)[number];

export const MIMES_EVIDENCIA = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type MimeEvidencia = (typeof MIMES_EVIDENCIA)[number];

/**
 * Entidades que viajan en `/sync/pull` (campo `entidad`): nombres de tabla de D1 tal cual.
 * `audit_log`, `sync_mutations`, `devices` y `refresh_tokens` no se sincronizan.
 */
export const ENTIDADES_SYNC = [
  'users',
  'materials',
  'production_orders',
  'order_supervisors',
  'order_planned_materials',
  'consumptions',
  'incidents',
  'evidences',
  'validations',
  'settings',
] as const;
export type EntidadSync = (typeof ENTIDADES_SYNC)[number];

// ---------------------------------------------------------------------------------------------
// Producción por etapas (v2, ADR 0030 a 0038). Los valores coinciden con los CHECK de las
// migraciones 0011 y 0012; F1.3 agrega los contratos (esquemas Zod, tipos y errores).
// ---------------------------------------------------------------------------------------------

/**
 * Etapas en orden; `recepcion` es el paso final de toda ruta (ADR 0032). v2.2 (B3, ADR 0048):
 * `ingenieria` es la primera de todas y es opcional.
 */
export const ETAPAS = [
  'ingenieria',
  'fundicion',
  'mecanizado',
  'alistamiento',
  'recepcion',
] as const;
export type Etapa = (typeof ETAPAS)[number];

/**
 * Etapas que reporta el supervisor (`produccion.reportar`, ADR 0038 AR-12). `ingenieria` es una etapa
 * común que no cuenta piezas (ADR 0048).
 */
export const ETAPAS_PRODUCTIVAS = [
  'ingenieria',
  'fundicion',
  'mecanizado',
  'alistamiento',
] as const;
export type EtapaProductiva = (typeof ETAPAS_PRODUCTIVAS)[number];

/** Etapas que procesan piezas (todas las reportables menos Ingeniería). */
export const ETAPAS_DE_PIEZAS = ['fundicion', 'mecanizado', 'alistamiento'] as const;
export type EtapaDePiezas = (typeof ETAPAS_DE_PIEZAS)[number];

/** Las 7 rutas sin Ingeniería: subconjuntos ordenados no vacíos de las etapas de piezas (ADR 0032). */
export const RUTAS_BASE = [
  'fundicion',
  'mecanizado',
  'alistamiento',
  'fundicion,mecanizado',
  'fundicion,alistamiento',
  'mecanizado,alistamiento',
  'fundicion,mecanizado,alistamiento',
] as const;
export type RutaBase = (typeof RUTAS_BASE)[number];

/**
 * Las 14 rutas posibles (v2.2, ADR 0048): las 7 base y las mismas 7 precedidas de `ingenieria`. No
 * existe una ruta solo de Ingeniería. Las subórdenes nunca llevan Ingeniería.
 */
export const RUTAS = [
  ...RUTAS_BASE,
  'ingenieria,fundicion',
  'ingenieria,mecanizado',
  'ingenieria,alistamiento',
  'ingenieria,fundicion,mecanizado',
  'ingenieria,fundicion,alistamiento',
  'ingenieria,mecanizado,alistamiento',
  'ingenieria,fundicion,mecanizado,alistamiento',
] as const;
export type Ruta = (typeof RUTAS)[number];

/** Familias de material (v2.2, ADR 0046). `NULL` en la base = "sin familia". */
export const FAMILIAS_MATERIAL = [
  'acero',
  'hierro_gris',
  'nodular',
  'inoxidable',
  'acero_manganeso',
  'alto_cromo',
] as const;
export type FamiliaMaterial = (typeof FAMILIAS_MATERIAL)[number];

/** Rango plausible de la eficiencia de una colada, en porcentaje (aviso, no bloqueo; ADR 0045). */
export const EFICIENCIA_PLAUSIBLE_MIN_PCT = 30;
export const EFICIENCIA_PLAUSIBLE_MAX_PCT = 95;
/** Tope de kg de una carga (chatarra, retorno o aleaciones) de una colada. */
export const MAX_KG_COLADA = 1_000_000;
/** Máximo de órdenes por colada. */
export const MAX_ORDENES_POR_COLADA = 50;

/**
 * Estados visibles de una orden de compra (v2.1, A5): `abierta` (sin asignaciones), `parcial` (con
 * asignaciones, pero falta cantidad en alguna línea) y `cerrada`. Solo `abierta` y `cerrada` se guardan.
 */
export const ESTADOS_ORDEN_COMPRA = ['abierta', 'parcial', 'cerrada'] as const;
export type EstadoOrdenCompra = (typeof ESTADOS_ORDEN_COMPRA)[number];

export const ESTADOS_ORDEN_PRODUCCION = ['abierta', 'cerrada'] as const;
export type EstadoOrdenProduccion = (typeof ESTADOS_ORDEN_PRODUCCION)[number];

export const ESTADOS_NOVEDAD_ETAPA = ['pendiente', 'aprobada', 'rechazada', 'corregida'] as const;
export type EstadoNovedadEtapa = (typeof ESTADOS_NOVEDAD_ETAPA)[number];

/** `fin` es un `avance` con `fin = 1` (declarativo, ADR 0038 AR-03). */
export const TIPOS_REPORTE_ETAPA = ['inicio', 'avance'] as const;
export type TipoReporteEtapa = (typeof TIPOS_REPORTE_ETAPA)[number];

/** Estados de un lote de importación de productos (ADR 0035, enmendado por AR-04 y AR-13). */
export const ESTADOS_IMPORTACION = ['validado', 'aplicado'] as const;
export type EstadoImportacion = (typeof ESTADOS_IMPORTACION)[number];

/** Clasificación de cada fila importada; `conflicto` la fija la aplicación (AR-04). */
export const CLASES_FILA_IMPORTACION = [
  'nueva',
  'cambia',
  'sin_cambios',
  'error',
  'conflicto',
] as const;
export type ClaseFilaImportacion = (typeof CLASES_FILA_IMPORTACION)[number];

/**
 * Campos que corrige el administrador (ADR 0037, enmendado por AR-06 y AR-09), como
 * `entidad.campo`. `stage_incidents.estado` solo admite `rechazada → corregida` (con cantidad 0).
 */
export const CAMPOS_CORREGIBLES = [
  'mfg_orders.cantidad',
  'mfg_orders.fecha_entrega',
  'stage_reports.buenas',
  'stage_incidents.cantidad',
  'stage_incidents.estado',
  'purchase_order_lines.cantidad',
  'po_allocations.cantidad',
  // v2.2: vínculo con la orden de compra ('' = sin cliente) y coladas (ADR 0045, 0047).
  'mfg_orders.purchase_order_id',
  'heats.chatarra_kg',
  'heats.retorno_kg',
  'heats.aleaciones_kg',
  'heat_orders.piezas',
] as const;
export type CampoCorregible = (typeof CAMPOS_CORREGIBLES)[number];

/** Nombre del tipo de novedad de sistema que siembra la migración 0011 (ADR 0038 AR-01). */
export const TIPO_NOVEDAD_DIFERENCIA_RECEPCION = 'Diferencia en recepción';
/** Id fijo del tipo de sistema (migración 0011). */
export const ID_TIPO_NOVEDAD_DIFERENCIA_RECEPCION = '019a3000-0011-7000-8000-000000000001';

/** Tamaño máximo del PDF de una orden de compra (10 MiB, ADR 0037). */
export const MAX_PDF_ORDEN_COMPRA_BYTES = 10 * 1024 * 1024;

/** Profundidad máxima del árbol de subórdenes (ADR 0038 AR-16, error `PROFUNDIDAD_MAXIMA`). */
export const MAX_PROFUNDIDAD_SUBORDENES = 10;
/** Máximo de fotos por novedad de etapa (mismo tope que las evidencias de la v1, ADR 0034). */
export const MAX_FOTOS_POR_NOVEDAD_ETAPA = 5;
/** Tope de órdenes abiertas en el tablero de planta; si hay más, `truncado = true` (ADR 0034). */
export const MAX_ORDENES_TABLERO = 500;

// Límites de la importación de productos (ADR 0035, enmendado por AR-13). Cambiarlos es barato.

/** Tamaño máximo del archivo XLSX o CSV que lee el cliente: 5 MiB. */
export const MAX_ARCHIVO_IMPORTACION_BYTES = 5 * 1024 * 1024;
/** Máximo de entradas del ZIP de un XLSX. */
export const MAX_ENTRADAS_ZIP_IMPORTACION = 64;
/** Tamaño máximo descomprimido (real) de una entrada del ZIP: 20 MiB. */
export const MAX_ENTRADA_ZIP_DESCOMPRIMIDA_BYTES = 20 * 1024 * 1024;
/** Razón de compresión máxima de una entrada del ZIP (bomba ZIP). */
export const MAX_RAZON_COMPRESION_ZIP = 100;
/** Total descomprimido (real) máximo del ZIP: 40 MiB. */
export const MAX_TOTAL_ZIP_DESCOMPRIMIDO_BYTES = 40 * 1024 * 1024;
/** Máximo de filas de datos de una importación. */
export const MAX_FILAS_IMPORTACION = 5000;
/** Tamaño máximo del cuerpo de `POST /product-imports`: 2 MiB. */
export const MAX_CUERPO_IMPORTACION_BYTES = 2 * 1024 * 1024;
/** Filas iniciales en las que se busca el encabezado del archivo. */
export const FILAS_BUSQUEDA_ENCABEZADO_IMPORTACION = 10;
/** Encabezados obligatorios (sin tildes ni mayúsculas al comparar). */
export const ENCABEZADOS_IMPORTACION = [
  'CODIGO',
  'CLIENTE',
  'DESCRIPCION',
  'MATERIAL',
  'PESO',
] as const;

// Longitudes máximas de los textos de la v2 (iguales a los CHECK de la migración 0011).

export const MAX_CODIGO_PRODUCTO = 60;
export const MAX_CLIENTE = 120;
export const MAX_DESCRIPCION_PRODUCTO = 300;
export const MAX_MATERIAL_PRODUCTO = 120;
export const MAX_NOMBRE_TIPO_NOVEDAD = 80;
export const MAX_CODIGO_ORDEN_PRODUCCION = 60;
export const MAX_DESCRIPCION_NOVEDAD_ETAPA = 500;
export const MAX_NUMERO_ORDEN_COMPRA = 60;
export const MAX_OBSERVACIONES_ORDEN_COMPRA = 1000;
export const MAX_DESCRIPCION_LINEA_ORDEN_COMPRA = 300;
export const MAX_NOMBRE_ARCHIVO_IMPORTACION = 255;
/** Motivo de una corrección o de un rechazo de novedad: de 5 a 500 caracteres. */
export const MIN_MOTIVO_V2 = 5;
export const MAX_MOTIVO_V2 = 500;
/** Tope de piezas de una cantidad (entero seguro y holgado para una planta). */
export const MAX_PIEZAS = 1_000_000_000;

// Límites y parámetros del sistema.

/** Tolerancia por defecto sobre la cantidad planeada, en porcentaje (S7). */
export const TOLERANCIA_PCT_DEFECTO = 5;
/** Máximo de mutaciones por petición a `/sync/push`. */
export const MAX_MUTACIONES_POR_LOTE = 25;
/** Máximo de cambios devueltos por `/sync/pull`. */
export const MAX_CAMBIOS_PULL = 200;
/** Máximo de filas de `audit_log` revisadas por cada `/sync/pull`. */
export const MAX_FILAS_REVISADAS_PULL = 1000;
/** Tamaño máximo de una evidencia (foto ya comprimida), en bytes. */
export const MAX_EVIDENCIA_BYTES = 5 * 1024 * 1024;
export const MAX_EVIDENCIAS_POR_NOVEDAD = 5;
/** El runtime de Workers rechaza más de 100.000 iteraciones de PBKDF2. No subir este valor. */
export const PBKDF2_ITERACIONES_SERVIDOR = 100_000;
/** Vida del access token (JWT), en segundos: 15 min. */
export const ACCESS_TOKEN_TTL_S = 900;
/** Vida del refresh token, en segundos: 30 días. */
export const REFRESH_TOKEN_TTL_S = 2_592_000;
/**
 * Fallos de login por (cuenta, origen) en la ventana antes de bloquear ESE origen (ADR 0018): el
 * dispositivo conocido (cookie `mp_dispositivo`) o un origen desconocido (IP normalizada).
 */
export const MAX_INTENTOS_LOGIN = 5;
/**
 * Tope global de fallos por cuenta entre TODOS los orígenes desconocidos en la ventana (ADR 0018).
 * No afecta al dispositivo conocido.
 */
export const MAX_INTENTOS_LOGIN_GLOBAL = 20;
/** Ventana fija de los cupos de login, en minutos, contada desde el primer fallo (ADR 0018). */
export const VENTANA_INTENTOS_LOGIN_MINUTOS = 15;
/** Duración del bloqueo de un cupo de login, en minutos, desde el fallo que lo agota (ADR 0018). */
export const BLOQUEO_MINUTOS = 15;
/** Diferencia entre reloj del dispositivo y del servidor que activa `alerta_reloj`, en ms: 10 min. */
export const ALERTA_RELOJ_MS = 600_000;
/**
 * Ventana en la que reutilizar un refresh token ya rotado se trata como reintento por respuesta
 * perdida y no como robo (ADR 0008 punto 3), en ms: 30 s.
 */
export const VENTANA_GRACIA_REFRESH_MS = 30_000;
/**
 * Días mínimos que el cliente conserva las mutaciones `aplicada` (y los bytes de sus fotos) antes de
 * purgarlas (ADR 0009 y 0016): igual al horizonte de Time Travel de D1 (30 días), para poder
 * reenviarlas tras una restauración.
 */
export const RETENCION_MUTACIONES_APLICADAS_DIAS = 30;
/** Tamaño máximo de una mutación serializada en JSON, en bytes: 64 KiB (ADR 0009). */
export const MAX_PAYLOAD_MUTACION_BYTES = 65_536;
export const ZONA_HORARIA = 'America/Bogota';
