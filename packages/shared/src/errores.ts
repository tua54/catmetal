// Códigos de error de la API (docs/spec.md §7: formato único `{ code, message, details }`).
// Los mensajes están en español de Colombia y van dirigidos a un operario de planta: claros, sin
// jerga técnica y sin revelar información sensible (por ejemplo, si un correo existe).

const LISTA_CODIGOS_ERROR = [
  'NO_AUTENTICADO',
  'PERMISO_DENEGADO',
  'VALIDACION',
  'NO_ENCONTRADO',
  'CONFLICTO',
  'CREDENCIALES_INVALIDAS',
  'CUENTA_BLOQUEADA',
  'DEMASIADOS_INTENTOS',
  'ORIGEN_INVALIDO',
  'TOKEN_INVALIDO',
  'SESION_REVOCADA',
  'UNIDAD_INCOMPATIBLE',
  'ORDEN_NO_EN_PROCESO',
  'ESTADO_ORDEN_INVALIDO',
  'ORDEN_CON_PENDIENTES',
  'CONSUMO_NO_PENDIENTE',
  'AUTOAPROBACION',
  'REQUIERE_NOVEDAD',
  'DEPENDENCIA_RECHAZADA',
  'EVIDENCIA_DESCONOCIDA',
  'EVIDENCIA_TIPO_INVALIDO',
  'EVIDENCIA_DEMASIADO_GRANDE',
  'EVIDENCIA_YA_SUBIDA',
  'CORRECCION_INVALIDA',
  'MATERIAL_INACTIVO',
  'USUARIO_INACTIVO',
  'ID_INVALIDO',
  'ID_DUPLICADO',
  'LOTE_DEMASIADO_GRANDE',
  'AUTOR_NO_COINCIDE',
  'EPOCA_CAMBIADA',
  'ULTIMO_ADMIN',
  'CLIENTE_DESACTUALIZADO',
  // Producción por etapas (v2, ADR 0030 a 0038). Los triggers de la migración 0012 lanzan estos
  // mismos textos en su RAISE y el Worker los traduce a sí mismos (dominio/errores-d1.ts).
  'CONSERVACION_ETAPA',
  'ETAPA_SIN_ENTRADAS',
  'ETAPA_NO_INICIADA',
  'ETAPA_FUERA_DE_RUTA',
  'ORDEN_CERRADA',
  'ORDEN_INCOMPLETA',
  'SUBORDEN_INVALIDA',
  'PROFUNDIDAD_MAXIMA',
  'NOVEDAD_NO_PENDIENTE',
  'NOVEDAD_NO_RECHAZADA',
  'FOTO_OBLIGATORIA',
  'ASIGNACION_EXCEDE_RECIBIDO',
  'ASIGNACION_EXCEDE_LINEA',
  'PRODUCTO_NO_COINCIDE',
  'CORRECCION_DESACTUALIZADA',
  'CODIGO_DUPLICADO',
  'CODIGO_RESERVADO',
  'IMPORTACION_YA_APLICADA',
  'ARCHIVO_INVALIDO',
  // v2.1 (ADR 0041 a 0043).
  'RESPONSABLE_INVALIDO',
  'ORDEN_COMPRA_SIN_PDF',
  'ORDEN_COMPRA_CERRADA',
  'ORDEN_COMPRA_INCOMPLETA',
  'ORDEN_COMPRA_COMPLETA',
  'MODULO_NO_DISPONIBLE',
  // v2.2 (ADR 0045 a 0048): coladas e Ingeniería. Los triggers de la 0015 y la 0016 lanzan estos textos.
  'INGENIERIA_INCOMPLETA',
  'INGENIERIA_SIN_PIEZAS',
  'FAMILIA_NO_COINCIDE',
  'PESO_PRODUCTO_NO_DEFINIDO',
  'COLADA_ORDEN_SIN_FUNDICION',
  'NETO_EXCEDE_BRUTO',
  'COLADA_CERRADA',
  'COLADA_SIN_PIEZAS',
  'COLADA_NO_CERRADA',
  'COLADA_YA_APROBADA',
  'CLASE_NO_ES_DE_FAMILIA',
  'CUBA_NO_VALIDA',
  'CARGA_NO_VALIDA',
  'PIEZAS_PENDIENTES_INSUFICIENTES',
  'PIEZAS_EN_REPROCESO_INSUFICIENTES',
  'PIEZAS_POR_DEBAJO_DE_DECISIONES',
  'INVENTARIO_INSUFICIENTE',
  'PRODUCTO_NO_ES_DE_LA_LINEA',
  'REPOSICION_EXCEDE_DEVUELTO',
  'DEVOLUCION_EXCEDE_ENTREGADO',
  'LINEA_DE_OTRO_CLIENTE',
  'DEVOLUCION_PRODUCTO_NO_ES_DE_LA_ORDEN',
  'MOTIVO_NO_VALIDO',
  'IMPRESION_SIN_LOTE',
  'ETAPA_APAGADA',
  'CORRECCION_PENDIENTE',
  'FUERA_DE_MES',
  'ERROR_INTERNO',
] as const;

export type CodigoError = (typeof LISTA_CODIGOS_ERROR)[number];

/**
 * Códigos de error como objeto (`CODIGOS_ERROR.VALIDACION === 'VALIDACION'`).
 * Sirve también como enum de Zod: `z.enum(CODIGOS_ERROR)`.
 */
export const CODIGOS_ERROR = Object.freeze(
  Object.fromEntries(LISTA_CODIGOS_ERROR.map((codigo) => [codigo, codigo])),
) as { readonly [K in CodigoError]: K };

/** Todos los códigos de error, en orden. */
export const CODIGOS_ERROR_LISTA: readonly CodigoError[] = LISTA_CODIGOS_ERROR;

export const MENSAJES_ERROR: Readonly<Record<CodigoError, string>> = {
  NO_AUTENTICADO: 'Su sesión no está activa. Inicie sesión de nuevo.',
  PERMISO_DENEGADO: 'No tiene permiso para realizar esta acción.',
  VALIDACION: 'Hay datos incompletos o no válidos. Revise los campos marcados.',
  NO_ENCONTRADO: 'No se encontró el registro solicitado.',
  CONFLICTO:
    'Este registro cambió en el servidor mientras usted trabajaba. Revise la versión actual antes de continuar.',
  // No revela si el correo existe ni si la cuenta está bloqueada (docs/spec.md §5).
  CREDENCIALES_INVALIDAS:
    'Correo o contraseña incorrectos, o la cuenta está bloqueada temporalmente. Intente de nuevo en unos minutos.',
  // Para uso administrativo. En el login el Worker responde CREDENCIALES_INVALIDAS.
  CUENTA_BLOQUEADA:
    'La cuenta está bloqueada temporalmente por intentos fallidos. Intente de nuevo en unos minutos.',
  DEMASIADOS_INTENTOS: 'Demasiados intentos seguidos. Espere un momento e intente de nuevo.',
  ORIGEN_INVALIDO: 'La solicitud no viene de la aplicación autorizada.',
  TOKEN_INVALIDO: 'Su sesión no es válida o ya venció. Inicie sesión de nuevo.',
  SESION_REVOCADA: 'Su sesión fue cerrada por seguridad. Inicie sesión de nuevo.',
  UNIDAD_INCOMPATIBLE:
    'La unidad no se puede convertir a la unidad planeada para este material. Use una unidad equivalente.',
  ORDEN_NO_EN_PROCESO: 'La orden de producción no está en proceso.',
  ESTADO_ORDEN_INVALIDO: 'Esta acción no se puede hacer con la orden en su estado actual.',
  ORDEN_CON_PENDIENTES:
    'La orden tiene consumos pendientes de validar. Valídelos o confirme que desea finalizarla de todas formas.',
  CONSUMO_NO_PENDIENTE: 'El consumo ya fue validado o rechazado y no se puede modificar.',
  AUTOAPROBACION:
    'No puede validar un consumo registrado por usted. Debe validarlo otro administrador.',
  REQUIERE_NOVEDAD:
    'Este consumo supera lo planeado más la tolerancia. Falta justificar la novedad antes de validarlo.',
  DEPENDENCIA_RECHAZADA: 'No se aplicó porque el registro del que depende fue rechazado.',
  EVIDENCIA_DESCONOCIDA:
    'El servidor aún no tiene registrada esta foto. Se intentará subir de nuevo más tarde.',
  EVIDENCIA_TIPO_INVALIDO: 'La foto debe ser una imagen JPG, PNG o WEBP.',
  EVIDENCIA_DEMASIADO_GRANDE: 'La foto es demasiado grande. El máximo es 5 MB.',
  EVIDENCIA_YA_SUBIDA: 'Esta foto ya fue subida.',
  CORRECCION_INVALIDA:
    'Solo se puede crear una corrección de un consumo rechazado de la misma orden.',
  MATERIAL_INACTIVO: 'El material está inactivo y no se puede usar.',
  USUARIO_INACTIVO: 'El usuario está inactivo.',
  ID_INVALIDO: 'El identificador del registro no es válido.',
  ID_DUPLICADO: 'Ya existe un registro con este identificador.',
  LOTE_DEMASIADO_GRANDE: 'Se enviaron demasiados registros a la vez. Intente con menos.',
  // /sync/push con un user_id distinto del de la sesión (tablet compartida, ADR 0008 punto 8).
  AUTOR_NO_COINCIDE:
    'Estas mutaciones pertenecen a otro usuario. Inicie sesión con su propio usuario para enviarlas.',
  // /sync/push con una época distinta de la del servidor (restauración, ADR 0009): no se procesa nada.
  EPOCA_CAMBIADA: 'El servidor fue restaurado. Se están sincronizando de nuevo sus registros.',
  ULTIMO_ADMIN: 'No se puede desactivar ni cambiar el rol del último administrador activo.',
  // Versión del cliente menor que la mínima del servidor (B5, ADR 0026): no se procesó nada y la
  // app se actualiza sola, sin perder lo pendiente. El aviso bloqueante de la PWA tiene su propio texto.
  CLIENTE_DESACTUALIZADO:
    'Hay una versión nueva de la app. Se actualizará sin perder sus registros pendientes.',
  // FOTO_OBLIGATORIA solo la usa la interfaz: el servidor acepta la novedad sin foto y la marca
  // `falta_foto` en la cola del administrador (ADR 0038, AR-10).
  CONSERVACION_ETAPA:
    'Las piezas no cuadran con el saldo de la etapa: ya no hay tantas piezas en proceso. Actualice el tablero y registre con el saldo vigente.',
  ETAPA_SIN_ENTRADAS:
    'La etapa no puede iniciar: la etapa anterior todavía no ha entregado piezas.',
  ETAPA_NO_INICIADA: 'La etapa no ha iniciado. Registre primero el inicio de la etapa.',
  ETAPA_FUERA_DE_RUTA: 'Esta etapa no hace parte de la ruta de la orden.',
  ORDEN_CERRADA: 'La orden de producción está cerrada y ya no admite registros ni cambios.',
  ORDEN_INCOMPLETA:
    'La orden no se puede cerrar: faltan piezas por recibir o hay novedades sin resolver.',
  SUBORDEN_INVALIDA: 'La suborden no es coherente con la orden y la novedad de la que nace.',
  PROFUNDIDAD_MAXIMA:
    'Se alcanzó el máximo de subórdenes encadenadas. Comuníquese con el administrador.',
  NOVEDAD_NO_PENDIENTE: 'La novedad ya fue aprobada o rechazada.',
  NOVEDAD_NO_RECHAZADA: 'Solo se puede corregir una novedad rechazada que aún no tenga corrección.',
  FOTO_OBLIGATORIA: 'Este tipo de novedad exige al menos una foto.',
  ASIGNACION_EXCEDE_RECIBIDO: 'No se pueden asignar más piezas de las recibidas de esta orden.',
  ASIGNACION_EXCEDE_LINEA:
    'No se pueden asignar más piezas de las pedidas en la línea de la orden de compra.',
  PRODUCTO_NO_COINCIDE:
    'El producto de la orden de producción no es el de la línea de la orden de compra.',
  CORRECCION_DESACTUALIZADA:
    'El dato cambió mientras usted lo corregía. Revise el valor actual y vuelva a intentarlo.',
  CODIGO_DUPLICADO: 'Ya existe un registro con este código.',
  CODIGO_RESERVADO:
    'El código no puede terminar en -S seguido de números: ese formato es exclusivo de las subórdenes.',
  IMPORTACION_YA_APLICADA: 'Esta importación ya fue aplicada.',
  ARCHIVO_INVALIDO:
    'El archivo no es válido o está dañado. Revise el formato y vuelva a intentarlo.',
  RESPONSABLE_INVALIDO: 'El responsable debe ser un supervisor activo.',
  ORDEN_COMPRA_SIN_PDF:
    'El PDF de la orden de compra aún no está subido. Adjúntelo antes de asignar piezas.',
  ORDEN_COMPRA_CERRADA:
    'La orden de compra está cerrada: ya tiene asignado todo lo que pidió el cliente.',
  ORDEN_COMPRA_INCOMPLETA:
    'La orden de compra no se puede cerrar: faltan piezas por asignar en alguna línea.',
  ORDEN_COMPRA_COMPLETA:
    'La orden de compra no se puede reabrir: todas sus líneas tienen asignada la cantidad pedida.',
  MODULO_NO_DISPONIBLE: 'Este módulo no está disponible.',
  INGENIERIA_INCOMPLETA: 'Para terminar Ingeniería marque el plano, el modelo y el molde.',
  INGENIERIA_SIN_PIEZAS:
    'Ingeniería no cuenta piezas: las piezas buenas y las de una novedad deben ser 0.',
  FAMILIA_NO_COINCIDE:
    'Una de las órdenes no es de la familia de material de la colada. Revise la familia del producto.',
  PESO_PRODUCTO_NO_DEFINIDO:
    'El producto de una de las órdenes no tiene peso. El coordinador debe completar el peso del producto.',
  COLADA_ORDEN_SIN_FUNDICION: 'Una de las órdenes no tiene fundición en su ruta.',
  NETO_EXCEDE_BRUTO:
    'El peso neto de las piezas supera el peso bruto de la colada. Revise las cantidades y los pesos.',
  COLADA_CERRADA: 'La colada está cerrada: ya no admite cambios.',
  COLADA_SIN_PIEZAS:
    'Para cerrar la colada registre las piezas de al menos un producto o marque «Colada sin piezas buenas» con una observación.',
  COLADA_NO_CERRADA: 'La colada debe estar cerrada para aprobar o decidir su inventario.',
  COLADA_YA_APROBADA: 'La colada ya fue aprobada.',
  CLASE_NO_ES_DE_FAMILIA: 'La clase elegida no pertenece a la familia de la colada.',
  CUBA_NO_VALIDA: 'La cuba elegida no existe en el catálogo.',
  CARGA_NO_VALIDA: 'Un material o consumible no corresponde a la familia de la colada.',
  PIEZAS_PENDIENTES_INSUFICIENTES: 'No quedan tantas piezas pendientes de decidir en ese renglón.',
  PIEZAS_EN_REPROCESO_INSUFICIENTES: 'No hay tantas piezas en reproceso en ese renglón.',
  PIEZAS_POR_DEBAJO_DE_DECISIONES:
    'Las piezas no pueden quedar por debajo de lo ya decidido por el coordinador.',
  INVENTARIO_INSUFICIENTE:
    'No hay tantas piezas aprobadas disponibles de ese producto. Lo pendiente de aprobar no se puede asignar.',
  PRODUCTO_NO_ES_DE_LA_LINEA: 'El producto no corresponde a la línea de la orden de compra.',
  REPOSICION_EXCEDE_DEVUELTO: 'La reposición supera lo devuelto por el cliente.',
  DEVOLUCION_EXCEDE_ENTREGADO:
    'La devolución supera lo entregado al cliente en esa orden de compra.',
  LINEA_DE_OTRO_CLIENTE: 'Todas las líneas de una orden de producción deben ser del mismo cliente.',
  DEVOLUCION_PRODUCTO_NO_ES_DE_LA_ORDEN:
    'El producto no está en las líneas de esa orden de compra.',
  MOTIVO_NO_VALIDO: 'El motivo no existe en el catálogo.',
  IMPRESION_SIN_LOTE: 'Una orden activa debe llevar su lote de impresión.',
  ETAPA_APAGADA: 'Esa etapa está apagada por el administrador.',
  CORRECCION_PENDIENTE: 'La colada ya tiene una corrección pendiente de aprobación.',
  FUERA_DE_MES:
    'La corrección solo se puede pedir dentro del mismo mes; fuera del mes la reabre el administrador.',
  ERROR_INTERNO: 'Ocurrió un error inesperado en el servidor. Intente de nuevo más tarde.',
};

/** Estado HTTP de cada código. Las reglas de negocio responden 422. */
export const ESTADO_HTTP_POR_CODIGO: Readonly<Record<CodigoError, number>> = {
  NO_AUTENTICADO: 401,
  PERMISO_DENEGADO: 403,
  VALIDACION: 400,
  NO_ENCONTRADO: 404,
  CONFLICTO: 409,
  CREDENCIALES_INVALIDAS: 401,
  CUENTA_BLOQUEADA: 423,
  DEMASIADOS_INTENTOS: 429,
  ORIGEN_INVALIDO: 403,
  TOKEN_INVALIDO: 401,
  SESION_REVOCADA: 401,
  UNIDAD_INCOMPATIBLE: 422,
  ORDEN_NO_EN_PROCESO: 422,
  ESTADO_ORDEN_INVALIDO: 422,
  ORDEN_CON_PENDIENTES: 409,
  CONSUMO_NO_PENDIENTE: 409,
  AUTOAPROBACION: 403,
  REQUIERE_NOVEDAD: 422,
  DEPENDENCIA_RECHAZADA: 422,
  EVIDENCIA_DESCONOCIDA: 404,
  EVIDENCIA_TIPO_INVALIDO: 415,
  EVIDENCIA_DEMASIADO_GRANDE: 413,
  EVIDENCIA_YA_SUBIDA: 409,
  CORRECCION_INVALIDA: 422,
  MATERIAL_INACTIVO: 422,
  USUARIO_INACTIVO: 422,
  ID_INVALIDO: 400,
  ID_DUPLICADO: 409,
  LOTE_DEMASIADO_GRANDE: 413,
  AUTOR_NO_COINCIDE: 403,
  EPOCA_CAMBIADA: 409,
  ULTIMO_ADMIN: 422,
  // 426 Upgrade Required: la petición entera se rechaza antes de procesarla (ADR 0026).
  CLIENTE_DESACTUALIZADO: 426,
  // v2: un conflicto con el estado actual (saldo, estado de la orden o de la novedad) es 409; una
  // regla de negocio sobre los datos enviados es 422 (docs/plan-v2.md, Contratos comunes).
  CONSERVACION_ETAPA: 409,
  ETAPA_SIN_ENTRADAS: 409,
  ETAPA_NO_INICIADA: 409,
  ETAPA_FUERA_DE_RUTA: 422,
  ORDEN_CERRADA: 409,
  ORDEN_INCOMPLETA: 409,
  SUBORDEN_INVALIDA: 422,
  PROFUNDIDAD_MAXIMA: 422,
  NOVEDAD_NO_PENDIENTE: 409,
  NOVEDAD_NO_RECHAZADA: 409,
  FOTO_OBLIGATORIA: 422,
  ASIGNACION_EXCEDE_RECIBIDO: 409,
  ASIGNACION_EXCEDE_LINEA: 409,
  PRODUCTO_NO_COINCIDE: 422,
  CORRECCION_DESACTUALIZADA: 409,
  CODIGO_DUPLICADO: 409,
  CODIGO_RESERVADO: 422,
  IMPORTACION_YA_APLICADA: 409,
  ARCHIVO_INVALIDO: 422,
  RESPONSABLE_INVALIDO: 422,
  ORDEN_COMPRA_SIN_PDF: 409,
  ORDEN_COMPRA_CERRADA: 409,
  ORDEN_COMPRA_INCOMPLETA: 409,
  ORDEN_COMPRA_COMPLETA: 409,
  MODULO_NO_DISPONIBLE: 404,
  INGENIERIA_INCOMPLETA: 422,
  INGENIERIA_SIN_PIEZAS: 422,
  FAMILIA_NO_COINCIDE: 422,
  PESO_PRODUCTO_NO_DEFINIDO: 422,
  COLADA_ORDEN_SIN_FUNDICION: 422,
  NETO_EXCEDE_BRUTO: 422,
  COLADA_CERRADA: 409,
  COLADA_SIN_PIEZAS: 422,
  COLADA_NO_CERRADA: 422,
  COLADA_YA_APROBADA: 409,
  CLASE_NO_ES_DE_FAMILIA: 422,
  CUBA_NO_VALIDA: 422,
  CARGA_NO_VALIDA: 422,
  PIEZAS_PENDIENTES_INSUFICIENTES: 422,
  PIEZAS_EN_REPROCESO_INSUFICIENTES: 422,
  PIEZAS_POR_DEBAJO_DE_DECISIONES: 422,
  INVENTARIO_INSUFICIENTE: 422,
  PRODUCTO_NO_ES_DE_LA_LINEA: 422,
  REPOSICION_EXCEDE_DEVUELTO: 422,
  DEVOLUCION_EXCEDE_ENTREGADO: 422,
  LINEA_DE_OTRO_CLIENTE: 422,
  DEVOLUCION_PRODUCTO_NO_ES_DE_LA_ORDEN: 422,
  MOTIVO_NO_VALIDO: 422,
  IMPRESION_SIN_LOTE: 422,
  ETAPA_APAGADA: 422,
  CORRECCION_PENDIENTE: 409,
  FUERA_DE_MES: 422,
  ERROR_INTERNO: 500,
};

/** Cuerpo único de error de la API. */
export interface ApiError {
  code: CodigoError;
  message: string;
  details?: unknown;
}

/** Indica si un valor es un código de error conocido. */
export function esCodigoError(valor: unknown): valor is CodigoError {
  return typeof valor === 'string' && Object.hasOwn(CODIGOS_ERROR, valor);
}

/** Crea el cuerpo de error con el mensaje estándar del código. `details` solo se incluye si se pasa. */
export function crearError(code: CodigoError, details?: unknown): ApiError {
  const error: ApiError = { code, message: MENSAJES_ERROR[code] };
  if (details !== undefined) {
    error.details = details;
  }
  return error;
}
