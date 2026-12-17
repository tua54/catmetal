// Contratos de la API de producción por etapas (v2, docs/plan-v2.md "Contratos comunes"): esquemas
// Zod de las entradas (cuerpos y queries) y de las salidas de los endpoints de `/api/v1`, con sus
// tipos. Las escrituras de planta que también viajan por el outbox (reportes de etapa y novedades)
// están en esquemas.ts, junto a `mutacionSchema`.
//
// Las salidas se describen con Zod para que el cliente pueda validarlas; nunca exponen
// `storage_key`, `escritura_id` ni `correccion_id` (columnas técnicas).

import { z } from 'zod';
import {
  CAMPOS_CORREGIBLES,
  CLASES_FILA_IMPORTACION,
  ESTADOS_IMPORTACION,
  ESTADOS_NOVEDAD_ETAPA,
  ESTADOS_ORDEN_COMPRA,
  ESTADOS_ORDEN_PRODUCCION,
  FAMILIAS_MATERIAL,
  MAX_CLIENTE,
  MAX_CODIGO_ORDEN_PRODUCCION,
  MAX_CODIGO_PRODUCTO,
  MAX_DESCRIPCION_LINEA_ORDEN_COMPRA,
  MAX_DESCRIPCION_PRODUCTO,
  MAX_FILAS_IMPORTACION,
  MAX_MATERIAL_PRODUCTO,
  MAX_MOTIVO_V2,
  MAX_NOMBRE_ARCHIVO_IMPORTACION,
  MAX_NOMBRE_TIPO_NOVEDAD,
  MAX_NUMERO_ORDEN_COMPRA,
  MAX_OBSERVACIONES_ORDEN_COMPRA,
  MAX_PDF_ORDEN_COMPRA_BYTES,
  MIMES_EVIDENCIA,
  MIN_MOTIVO_V2,
  RUTAS,
  RUTAS_BASE,
  TIPOS_REPORTE_ETAPA,
  UNIDADES,
  type CampoCorregible,
} from './dominio';
import { paginacionQuerySchema } from './consultas';
import {
  etapaSchema,
  isoFechaSchema,
  novedadDeReporteSchema,
  piezasSchema,
  sinRepetidos,
  textoSchema,
  uuidV7Schema,
} from './esquemas';
import { normalizarCodigoProducto } from './importacion';
import { ESTADOS_ETAPA, esCodigoReservado } from './produccion';

// ---------------------------------------------------------------------------------------------
// Primitivos
// ---------------------------------------------------------------------------------------------

/** Día de calendario `AAAA-MM-DD` (fecha de entrega, fecha de la orden de compra). */
export const diaSchema = z.iso.date({ error: 'La fecha debe tener el formato AAAA-MM-DD.' });

export const rutaSchema = z.enum(RUTAS, { error: 'La ruta no es válida.' });
/** Ruta habitual de un producto: nunca lleva Ingeniería (se elige por orden, ADR 0048). */
export const rutaBaseSchema = z.enum(RUTAS_BASE, { error: 'La ruta no es válida.' });

/** Familia de material de un producto (ADR 0046). */
export const familiaMaterialSchema = z.enum(FAMILIAS_MATERIAL, {
  error: 'La familia de material no es válida.',
});

const versionSchema = z
  .number({ error: 'La versión es obligatoria.' })
  .int({ error: 'La versión debe ser un entero.' })
  .min(1, { error: 'La versión debe ser mayor que cero.' });

const motivoSchema = (campo: string) => textoSchema(campo, MIN_MOTIVO_V2, MAX_MOTIVO_V2, true);

/** Código de producto: se normaliza (mayúsculas, espacios) igual que en la importación. */
const codigoProductoSchema = textoSchema('El código', 1, MAX_CODIGO_PRODUCTO).transform(
  normalizarCodigoProducto,
);

/** Peso en kg: número > 0 o `null` (sin peso). */
const pesoKgSchema = z
  .number({ error: 'El peso debe ser un número.' })
  .positive({ error: 'El peso debe ser mayor que cero.' })
  .max(1e6, { error: 'El peso es demasiado grande.' })
  .nullable();

const booleanoQuerySchema = z
  .enum(['true', 'false'], { error: 'El valor debe ser true o false.' })
  .transform((valor) => valor === 'true');

/** Texto de búsqueda en la query (`q`). */
const busquedaQuerySchema = textoSchema('La búsqueda', 1, 60);

// ---------------------------------------------------------------------------------------------
// Productos (`/products`)
// ---------------------------------------------------------------------------------------------

/** `POST /products`. */
export const crearProductoSchema = z.object({
  codigo: codigoProductoSchema,
  cliente: textoSchema('El cliente', 1, MAX_CLIENTE),
  descripcion: textoSchema('La descripción', 1, MAX_DESCRIPCION_PRODUCTO),
  material: textoSchema('El material', 1, MAX_MATERIAL_PRODUCTO),
  peso_kg: pesoKgSchema.default(null),
  ruta_habitual: rutaBaseSchema.nullable().default(null),
  /**
   * v2.2 (ADR 0046): familia de material. Si se omite, el servidor la deduce del texto del material
   * (regla automática); `null` la deja "sin familia".
   */
  familia: familiaMaterialSchema.nullable().optional(),
});

/** `PATCH /products/:id`: concurrencia optimista por `version`. */
export const editarProductoSchema = z
  .object({
    version: versionSchema,
    /** v3.5 (I8): el código no se edita; si está mal, se desactiva el producto y se crea otro. */
    codigo: z
      .undefined({
        error: 'El código de un producto no se puede cambiar: desactívelo y cree otro.',
      })
      .optional(),
    cliente: textoSchema('El cliente', 1, MAX_CLIENTE).optional(),
    descripcion: textoSchema('La descripción', 1, MAX_DESCRIPCION_PRODUCTO).optional(),
    material: textoSchema('El material', 1, MAX_MATERIAL_PRODUCTO).optional(),
    peso_kg: pesoKgSchema.optional(),
    ruta_habitual: rutaBaseSchema.nullable().optional(),
    /** v2.2 (ADR 0046): el coordinador corrige la familia (auditado). */
    familia: familiaMaterialSchema.nullable().optional(),
    activo: z.boolean({ error: 'Activo debe ser verdadero o falso.' }).optional(),
  })
  .refine(
    (datos) =>
      Object.entries(datos).some(([campo, valor]) => campo !== 'version' && valor !== undefined),
    { error: 'Indique al menos un campo para modificar.' },
  );

/** `GET /products?q=&activo=&cursor=&limite=`. */
export const listarProductosQuerySchema = paginacionQuerySchema.extend({
  q: busquedaQuerySchema.optional(),
  activo: booleanoQuerySchema.optional(),
  /** v2.2: solo los productos sin familia de material (para que el coordinador los complete). */
  sin_familia: booleanoQuerySchema.optional(),
});

export const productoSchema = z.object({
  id: z.string(),
  codigo: z.string(),
  cliente: z.string(),
  descripcion: z.string(),
  material: z.string(),
  peso_kg: z.number().nullable(),
  ruta_habitual: rutaBaseSchema.nullable(),
  /** v2.2 (ADR 0046): `null` = sin familia. */
  familia: familiaMaterialSchema.nullable().default(null),
  activo: z.boolean(),
  version: z.number().int(),
  creado_por: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});

/** `POST /products/classify-families`: completa la familia de los productos sin familia. */
export const clasificarFamiliasResultadoSchema = z.object({
  clasificados: z.number().int(),
  sin_familia: z.number().int(),
});

export const listaProductosSchema = z.object({
  productos: z.array(productoSchema),
  siguiente_cursor: z.string().nullable(),
});

// ---------------------------------------------------------------------------------------------
// Tipos de novedad (`/incident-types`)
// ---------------------------------------------------------------------------------------------

/** `POST /incident-types`. El nombre se compara normalizado (sin tildes ni mayúsculas). */
export const crearTipoNovedadSchema = z.object({
  nombre: textoSchema('El nombre', 1, MAX_NOMBRE_TIPO_NOVEDAD),
  exige_foto: z.boolean({ error: 'Exige foto debe ser verdadero o falso.' }).default(false),
});

/** `PATCH /incident-types/:id`. El tipo de sistema no se modifica (trigger). */
export const editarTipoNovedadSchema = z
  .object({
    version: versionSchema,
    nombre: textoSchema('El nombre', 1, MAX_NOMBRE_TIPO_NOVEDAD).optional(),
    exige_foto: z.boolean({ error: 'Exige foto debe ser verdadero o falso.' }).optional(),
    activo: z.boolean({ error: 'Activo debe ser verdadero o falso.' }).optional(),
  })
  .refine(
    (datos) =>
      datos.nombre !== undefined || datos.exige_foto !== undefined || datos.activo !== undefined,
    { error: 'Indique al menos un campo para modificar.' },
  );

/** `GET /incident-types?activo=`. */
export const listarTiposNovedadQuerySchema = z.object({
  activo: booleanoQuerySchema.optional(),
});

export const tipoNovedadSchema = z.object({
  id: z.string(),
  nombre: z.string(),
  exige_foto: z.boolean(),
  activo: z.boolean(),
  sistema: z.boolean(),
  version: z.number().int(),
  creado_por: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const listaTiposNovedadSchema = z.object({ tipos: z.array(tipoNovedadSchema) });

// ---------------------------------------------------------------------------------------------
// Órdenes de producción (`/mfg-orders`)
// ---------------------------------------------------------------------------------------------

/** `POST /mfg-orders`. La ruta la define el coordinador; el producto sugiere la habitual. */
export const crearOrdenProduccionSchema = z.object({
  codigo: textoSchema('El código de la orden', 1, MAX_CODIGO_ORDEN_PRODUCCION).refine(
    (codigo) => !esCodigoReservado(codigo),
    {
      error:
        'El código no puede terminar en -S seguido de números: es exclusivo de las subórdenes.',
    },
  ),
  product_id: uuidV7Schema,
  cantidad: piezasSchema('La cantidad', 1),
  fecha_entrega: diaSchema,
  ruta: rutaSchema,
  /** v2.1 (A3): supervisor responsable, opcional y solo informativo. */
  responsable_id: uuidV7Schema.nullable().default(null),
  /**
   * v2.2 (ADR 0047): orden de compra (cliente) para la que se fabrica; `null` = sin cliente
   * (inventario o varios clientes).
   */
  purchase_order_id: uuidV7Schema.nullable().default(null),
});

/**
 * `POST /mfg-orders/:id/responsible` (v2.1, A3): asigna, cambia o quita el supervisor responsable.
 * Solo informativo: cualquier supervisor sigue pudiendo reportar cualquier etapa (R3).
 */
export const asignarResponsableSchema = z.object({
  responsable_id: uuidV7Schema.nullable(),
  version: versionSchema,
});

/** Supervisor activo que puede ser responsable de una orden (`GET /mfg-orders/supervisors`). */
export const supervisorResponsableSchema = z.object({ id: z.string(), nombre: z.string() });
export const listaSupervisoresSchema = z.object({
  supervisores: z.array(supervisorResponsableSchema),
});

/** `GET /mfg-orders?estado=&q=&raiz=&cursor=&limite=`. */
export const listarOrdenesProduccionQuerySchema = paginacionQuerySchema.extend({
  estado: z
    .enum(ESTADOS_ORDEN_PRODUCCION, { error: 'El estado de la orden no es válido.' })
    .optional(),
  q: busquedaQuerySchema.optional(),
  /** Solo órdenes raíz (`true`) o solo subórdenes (`false`). */
  raiz: booleanoQuerySchema.optional(),
  /** v2.1 (A3): órdenes de un supervisor responsable. */
  responsable: uuidV7Schema.optional(),
});

export const ordenProduccionSchema = z.object({
  id: z.string(),
  codigo: z.string(),
  product_id: z.string(),
  producto_codigo: z.string(),
  producto_cliente: z.string(),
  producto_descripcion: z.string(),
  producto_material: z.string(),
  producto_peso_kg: z.number().nullable(),
  cantidad: z.number().int(),
  fecha_entrega: z.string(),
  ruta: rutaSchema,
  /** v2.1 (A3): supervisor responsable (solo informativo). */
  responsable_id: z.string().nullable().default(null),
  /** v2.2 (ADR 0047): orden de compra vinculada; el cliente de los informes sale de ella. */
  purchase_order_id: z.string().nullable().default(null),
  orden_compra_numero: z.string().nullable().default(null),
  /** Cliente de la orden de compra vinculada (no el del producto); `null` = sin cliente. */
  cliente: z.string().nullable().default(null),
  /** Familia de material del producto (ADR 0046), derivada del producto. */
  producto_familia: familiaMaterialSchema.nullable().default(null),
  parent_id: z.string().nullable(),
  raiz_id: z.string(),
  origen_novedad_id: z.string().nullable(),
  estado: z.enum(ESTADOS_ORDEN_PRODUCCION),
  cerrada_at: z.string().nullable(),
  creada_por: z.string(),
  version: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
});

/** Saldo de un paso de la ruta (vista `stage_balance`) con su estado derivado. */
export const saldoEtapaSchema = z.object({
  etapa: etapaSchema,
  posicion: z.number().int(),
  entradas: z.number().int(),
  buenas: z.number().int(),
  detenidas: z.number().int(),
  /** v2.1 (A1): parte de `detenidas` ya aprobada (pasó a una suborden). */
  en_suborden: z.number().int().default(0),
  en_proceso: z.number().int(),
  estado: z.enum(ESTADOS_ETAPA),
});

export const reporteEtapaSchema = z.object({
  id: z.string(),
  order_id: z.string(),
  etapa: etapaSchema,
  tipo: z.enum(TIPOS_REPORTE_ETAPA),
  buenas: z.number().int(),
  fin: z.boolean(),
  /** v2.2 (ADR 0048): elementos de Ingeniería; `null` en las demás etapas y en el inicio. */
  plano: z.boolean().nullable().default(null),
  modelo: z.boolean().nullable().default(null),
  molde: z.boolean().nullable().default(null),
  reportado_por: z.string(),
  client_created_at: z.string(),
  server_received_at: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});

/** Foto de una novedad de etapa, sin `storage_key`. */
export const fotoNovedadEtapaSchema = z.object({
  id: z.string(),
  incident_id: z.string(),
  mime: z.enum(MIMES_EVIDENCIA),
  tamano_bytes: z.number().int(),
  sha256: z.string(),
  subido: z.boolean(),
  subido_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const novedadEtapaSchema = z.object({
  id: z.string(),
  order_id: z.string(),
  etapa: etapaSchema,
  tipo_id: z.string(),
  cantidad: z.number().int(),
  descripcion: z.string(),
  estado: z.enum(ESTADOS_NOVEDAD_ETAPA),
  corrige_a: z.string().nullable(),
  reponer_desde_inicio: z.boolean(),
  decidida_por: z.string().nullable(),
  decidida_at: z.string().nullable(),
  motivo_decision: z.string().nullable(),
  reportado_por: z.string(),
  client_created_at: z.string(),
  server_received_at: z.string(),
  version: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
  fotos: z.array(fotoNovedadEtapaSchema),
  /** Derivado (AR-10): el tipo exige foto y la novedad no declaró ninguna. */
  falta_foto: z.boolean(),
});

export const correccionSchema = z.object({
  id: z.string(),
  entidad: z.string(),
  entidad_id: z.string(),
  campo: z.string(),
  valor_anterior: z.string(),
  valor_nuevo: z.string(),
  motivo: z.string(),
  corregido_por: z.string(),
  order_id: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const listaOrdenesProduccionSchema = z.object({
  ordenes: z.array(ordenProduccionSchema.extend({ saldos: z.array(saldoEtapaSchema) })),
  siguiente_cursor: z.string().nullable(),
  /** v2.1 (A3): nombre de los responsables de las órdenes de la página. */
  responsables: z.array(supervisorResponsableSchema).optional(),
});

/** `GET /mfg-orders/:id`: saldos, eventos, novedades, subórdenes y correcciones. */
export const detalleOrdenProduccionSchema = z.object({
  orden: ordenProduccionSchema,
  saldos: z.array(saldoEtapaSchema),
  reportes: z.array(reporteEtapaSchema),
  novedades: z.array(novedadEtapaSchema),
  subordenes: z.array(ordenProduccionSchema),
  correcciones: z.array(correccionSchema),
  /** v2.1 (A3): el supervisor responsable de la orden (solo informativo) o `null`. */
  responsable: supervisorResponsableSchema.nullable().optional(),
});

// ---------------------------------------------------------------------------------------------
// Recepción, decisiones y cola de novedades
// ---------------------------------------------------------------------------------------------

/**
 * `POST /mfg-orders/:id/receptions` (ADR 0038, AR-01): la recepción tiene la forma de un `avance`
 * en la etapa `recepcion`. `recibidas` son las piezas buenas recibidas; la diferencia u otra novedad
 * se **declara** (`novedad`, con su `cantidad`): nada se calcula a escondidas. `fin` marca la última
 * entrega (declarativo).
 */
export const registrarRecepcionSchema = z
  .object({
    id: uuidV7Schema,
    recibidas: piezasSchema('Las piezas recibidas'),
    fin: z.boolean({ error: 'El fin debe ser verdadero o falso.' }).default(false),
    novedad: novedadDeReporteSchema.optional(),
    client_created_at: isoFechaSchema,
  })
  .refine((datos) => datos.recibidas > 0 || datos.novedad !== undefined, {
    error: 'Registre piezas recibidas o una novedad.',
    path: ['recibidas'],
  })
  .refine((datos) => datos.novedad?.id !== datos.id, {
    error: 'La novedad debe tener un identificador distinto de la recepción.',
    path: ['novedad', 'id'],
  });

/** `POST /stage-incidents/:id/approve`. `version` es la de la novedad que vio el administrador. */
export const aprobarNovedadEtapaSchema = z.object({
  version: versionSchema,
  /** Supuesto 2: la suborden arranca en la primera etapa de la ruta de la raíz. */
  reponer_desde_inicio: z
    .boolean({ error: 'Reponer desde el inicio debe ser verdadero o falso.' })
    .default(false),
  motivo: motivoSchema('El comentario').optional(),
});

/** `POST /stage-incidents/:id/reject`: el motivo es obligatorio (ADR 0033). */
export const rechazarNovedadEtapaSchema = z.object({
  version: versionSchema,
  motivo: motivoSchema('El motivo del rechazo'),
});

/** `GET /stage-incidents?estado=&orden=&cursor=&limite=` (cola del administrador). */
export const listarNovedadesEtapaQuerySchema = paginacionQuerySchema.extend({
  estado: z.enum(ESTADOS_NOVEDAD_ETAPA, { error: 'El estado no es válido.' }).optional(),
  orden: uuidV7Schema.optional(),
});

export const listaNovedadesEtapaSchema = z.object({
  novedades: z.array(
    novedadEtapaSchema.extend({
      orden_codigo: z.string(),
      tipo_nombre: z.string(),
    }),
  ),
  siguiente_cursor: z.string().nullable(),
});

// ---------------------------------------------------------------------------------------------
// Órdenes de compra y asignaciones
// ---------------------------------------------------------------------------------------------

export const lineaOrdenCompraEntradaSchema = z.object({
  product_id: uuidV7Schema,
  descripcion: textoSchema('La descripción', 1, MAX_DESCRIPCION_LINEA_ORDEN_COMPRA),
  cantidad: piezasSchema('La cantidad', 1),
  unidad: z.enum(UNIDADES, { error: 'La unidad no es válida.' }).default('und'),
  precio_unitario: z
    .number({ error: 'El precio debe ser un número.' })
    .min(0, { error: 'El precio no puede ser negativo.' })
    .max(1e12, { error: 'El precio es demasiado grande.' })
    .nullable()
    .default(null),
  /** v3 (V1): fecha de entrega y prioridad de la línea del requerimiento que nace de esta línea. */
  fecha_entrega: diaSchema.optional(),
  prioridad: z.number().int().min(1).max(3).optional(),
});

/** Metadatos del PDF declarados al crear la orden de compra (se sube después con `PUT …/pdf`). */
export const pdfOrdenCompraMetaSchema = z.object(
  {
    tamano_bytes: z
      .number({ error: 'El tamaño del PDF es obligatorio.' })
      .int({ error: 'El tamaño del PDF debe ser un entero.' })
      .min(1, { error: 'El PDF está vacío.' })
      .max(MAX_PDF_ORDEN_COMPRA_BYTES, {
        error: 'El PDF es demasiado grande. El máximo es 10 MB.',
      }),
    sha256: z.string({ error: 'El sha256 del PDF es obligatorio.' }).regex(/^[0-9a-f]{64}$/, {
      error: 'El sha256 debe tener 64 caracteres hexadecimales en minúscula.',
    }),
  },
  { error: 'Adjunte el PDF de la orden de compra.' },
);

/** `POST /purchase-orders/:id/pdf`: adjunta el PDF a una orden de compra que aún no lo tiene (A6). */
export const adjuntarPdfOrdenCompraSchema = pdfOrdenCompraMetaSchema;

/** `POST /purchase-orders`: la orden y sus líneas en un solo batch (ADR 0037). */
export const crearOrdenCompraSchema = z
  .object({
    numero: textoSchema('El número', 1, MAX_NUMERO_ORDEN_COMPRA),
    cliente: textoSchema('El cliente', 1, MAX_CLIENTE),
    fecha: diaSchema,
    fecha_envio: diaSchema.nullable().default(null),
    observaciones: textoSchema('Las observaciones', 1, MAX_OBSERVACIONES_ORDEN_COMPRA, true)
      .nullable()
      .default(null),
    lineas: z
      .array(lineaOrdenCompraEntradaSchema, { error: 'Las líneas son obligatorias.' })
      .min(1, { error: 'Agregue al menos una línea.' })
      .max(100, { error: 'Máximo 100 líneas por orden de compra.' }),
    /** v2.1 (A6): el PDF es obligatorio; los bytes se suben después con `PUT …/pdf`. */
    pdf: pdfOrdenCompraMetaSchema,
  })
  .refine((datos) => datos.fecha_envio === null || datos.fecha_envio >= datos.fecha, {
    error: 'La fecha de envío no puede ser anterior a la fecha de la orden.',
    path: ['fecha_envio'],
  });

/** `GET /purchase-orders?cliente=&q=&cursor=&limite=`. */
export const listarOrdenesCompraQuerySchema = paginacionQuerySchema.extend({
  cliente: textoSchema('El cliente', 1, MAX_CLIENTE).optional(),
  q: busquedaQuerySchema.optional(),
  /** v2.1 (A5): filtro por estado visible. */
  estado: z.enum(ESTADOS_ORDEN_COMPRA, { error: 'El estado no es válido.' }).optional(),
  /** v2.1 (A6): solo las que no tienen PDF (`true`) o solo las que sí (`false`). */
  falta_pdf: booleanoQuerySchema.optional(),
});

/** `POST /allocations`: asigna piezas recibidas de una orden a una línea (ADR 0037). */
export const crearAsignacionSchema = z.object({
  line_id: uuidV7Schema,
  order_id: uuidV7Schema,
  cantidad: piezasSchema('La cantidad', 1),
});

export const ordenCompraSchema = z.object({
  id: z.string(),
  numero: z.string(),
  cliente: z.string(),
  fecha: z.string(),
  fecha_envio: z.string().nullable(),
  observaciones: z.string().nullable(),
  creada_por: z.string(),
  pdf_tamano_bytes: z.number().int().nullable(),
  pdf_sha256: z.string().nullable(),
  pdf_subido: z.boolean(),
  pdf_subido_at: z.string().nullable(),
  /** v2.1 (A5): estado visible (`parcial` se deriva de las asignaciones). */
  estado: z.enum(ESTADOS_ORDEN_COMPRA),
  cerrada_at: z.string().nullable(),
  /** v2.1 (A6): derivado; la orden no tiene PDF adjunto y no admite asignaciones. */
  falta_pdf: z.boolean(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const lineaOrdenCompraSchema = z.object({
  id: z.string(),
  purchase_order_id: z.string(),
  product_id: z.string(),
  descripcion: z.string(),
  cantidad: z.number().int(),
  unidad: z.enum(UNIDADES),
  precio_unitario: z.number().nullable(),
  /** Derivado: suma de las asignaciones de la línea (avance por orden de compra). */
  asignado: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const asignacionSchema = z.object({
  id: z.string(),
  line_id: z.string(),
  order_id: z.string(),
  cantidad: z.number().int(),
  asignada_por: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const listaOrdenesCompraSchema = z.object({
  ordenes_compra: z.array(ordenCompraSchema),
  siguiente_cursor: z.string().nullable(),
});

/** `GET /purchase-orders/:id`. */
export const detalleOrdenCompraSchema = z.object({
  orden_compra: ordenCompraSchema,
  lineas: z.array(lineaOrdenCompraSchema),
  asignaciones: z.array(asignacionSchema),
});

// ---------------------------------------------------------------------------------------------
// Correcciones (`/corrections`)
// ---------------------------------------------------------------------------------------------

const ENTERO_NO_NEGATIVO = /^(0|[1-9]\d{0,9})$/;

/** Mínimo de piezas del valor nuevo según el campo (CHECK de cada tabla, ADR 0037). */
const MINIMO_POR_CAMPO: Partial<Record<CampoCorregible, number>> = {
  'mfg_orders.cantidad': 1,
  'purchase_order_lines.cantidad': 1,
  'heat_orders.piezas': 1,
};

/** Kilogramos de una colada: decimal sin signo (hasta 3 decimales) de hasta 1.000.000 kg. */
const KG_COLADA = /^(0|[1-9]\d{0,6})(\.\d{1,3})?$/;
const UUID_O_VACIO = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function valorValido(campo: CampoCorregible, valor: string, esNuevo: boolean): boolean {
  if (campo === 'mfg_orders.fecha_entrega') {
    return diaSchema.safeParse(valor).success;
  }
  if (campo.startsWith('heats.')) {
    return KG_COLADA.test(valor) && Number(valor) <= 1_000_000;
  }
  if (campo === 'mfg_orders.purchase_order_id') {
    // '' = sin cliente; si no, el id de una orden de compra.
    return valor === '' || UUID_O_VACIO.test(valor);
  }
  if (campo === 'stage_incidents.estado') {
    // AR-09: la única transición corregible es rechazada → corregida.
    return valor === (esNuevo ? 'corregida' : 'rechazada');
  }
  if (!ENTERO_NO_NEGATIVO.test(valor)) {
    return false;
  }
  return !esNuevo || Number(valor) >= (MINIMO_POR_CAMPO[campo] ?? 0);
}

/**
 * `POST /corrections` (ADR 0037, enmendado por AR-06 y AR-09). `valor_anterior` es el valor que vio
 * el administrador: si ya cambió, el trigger responde `CORRECCION_DESACTUALIZADA`.
 */
export const crearCorreccionSchema = z
  .object({
    entidad: z.string({ error: 'La entidad es obligatoria.' }),
    entidad_id: uuidV7Schema,
    campo: z.string({ error: 'El campo es obligatorio.' }),
    valor_anterior: z.string({ error: 'El valor anterior es obligatorio.' }).max(64),
    valor_nuevo: z.string({ error: 'El valor nuevo es obligatorio.' }).max(64),
    motivo: motivoSchema('El motivo'),
  })
  .superRefine((datos, ctx) => {
    const campo = `${datos.entidad}.${datos.campo}`;
    if (!(CAMPOS_CORREGIBLES as readonly string[]).includes(campo)) {
      ctx.addIssue({ code: 'custom', path: ['campo'], message: 'Ese dato no se puede corregir.' });
      return;
    }
    const corregible = campo as CampoCorregible;
    if (!valorValido(corregible, datos.valor_anterior, false)) {
      ctx.addIssue({
        code: 'custom',
        path: ['valor_anterior'],
        message: 'El valor anterior no es válido para este dato.',
      });
    }
    if (!valorValido(corregible, datos.valor_nuevo, true)) {
      ctx.addIssue({
        code: 'custom',
        path: ['valor_nuevo'],
        message: 'El valor nuevo no es válido para este dato.',
      });
    }
    if (datos.valor_anterior === datos.valor_nuevo) {
      ctx.addIssue({
        code: 'custom',
        path: ['valor_nuevo'],
        message: 'El valor nuevo debe ser distinto del anterior.',
      });
    }
  });

/** `GET /corrections?orden=&cursor=&limite=`. */
export const listarCorreccionesQuerySchema = paginacionQuerySchema.extend({
  orden: uuidV7Schema.optional(),
});

export const listaCorreccionesSchema = z.object({
  correcciones: z.array(correccionSchema),
  siguiente_cursor: z.string().nullable(),
});

// ---------------------------------------------------------------------------------------------
// Importación de productos (`/product-imports`, ADR 0035)
// ---------------------------------------------------------------------------------------------

/** Celda cruda: el servidor normaliza y clasifica (una celda mala es un error de fila, no un 400). */
const celdaTextoSchema = z.string().max(1000, { error: 'La celda es demasiado larga.' }).nullable();

export const filaImportacionEntradaSchema = z.object({
  numero_fila: z.number().int().min(1),
  codigo: celdaTextoSchema,
  cliente: celdaTextoSchema,
  descripcion: celdaTextoSchema,
  material: celdaTextoSchema,
  peso: z.union([z.number(), z.string().max(64)]).nullable(),
});

/** `POST /product-imports`. */
export const crearImportacionSchema = z.object({
  nombre_archivo: textoSchema('El nombre del archivo', 1, MAX_NOMBRE_ARCHIVO_IMPORTACION),
  filas: z
    .array(filaImportacionEntradaSchema, { error: 'Las filas son obligatorias.' })
    .min(1, { error: 'El archivo no tiene filas de datos.' })
    .max(MAX_FILAS_IMPORTACION, {
      error: `Máximo ${MAX_FILAS_IMPORTACION} filas por importación.`,
    })
    .refine((filas) => sinRepetidos(filas.map((f) => f.numero_fila)), {
      error: 'Hay números de fila repetidos.',
    }),
});

export const loteImportacionSchema = z.object({
  id: z.string(),
  nombre_archivo: z.string(),
  huella: z.string(),
  estado: z.enum(ESTADOS_IMPORTACION),
  total_filas: z.number().int(),
  nuevas: z.number().int(),
  cambian: z.number().int(),
  sin_cambios: z.number().int(),
  errores: z.number().int(),
  creado_por: z.string(),
  aplicado_por: z.string().nullable(),
  aplicado_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const filaImportacionSchema = z.object({
  id: z.string(),
  batch_id: z.string(),
  numero_fila: z.number().int(),
  codigo: z.string().nullable(),
  cliente: z.string().nullable(),
  descripcion: z.string().nullable(),
  material: z.string().nullable(),
  peso_kg: z.number().nullable(),
  clase: z.enum(CLASES_FILA_IMPORTACION),
  product_id: z.string().nullable(),
  version_vista: z.number().int().nullable(),
  errores: z.array(z.object({ campo: z.string(), mensaje: z.string() })).nullable(),
  /** Campos que cambian: `{ campo: { antes, despues } }`. */
  cambios: z.record(z.string(), z.object({ antes: z.unknown(), despues: z.unknown() })).nullable(),
});

/** `POST /product-imports`, `GET /product-imports/:id` y `POST …/aplicar`. */
export const detalleImportacionSchema = z.object({
  lote: loteImportacionSchema,
  filas: z.array(filaImportacionSchema),
});

// ---------------------------------------------------------------------------------------------
// Tablero de planta (`GET /plant/board`, ADR 0034) e indicadores
// ---------------------------------------------------------------------------------------------

export const tableroPlantaSchema = z.object({
  generado_at: z.string(),
  /** Hay más órdenes abiertas que `MAX_ORDENES_TABLERO`: la pantalla avisa. */
  truncado: z.boolean(),
  ordenes: z.array(ordenProduccionSchema.extend({ saldos: z.array(saldoEtapaSchema) })),
  tipos_novedad: z.array(tipoNovedadSchema),
  /** Novedades rechazadas del propio usuario que debe corregir. */
  novedades_por_corregir: z.array(novedadEtapaSchema),
  /** v2.1 (A3): nombre de los responsables de las órdenes del tablero. */
  responsables: z.array(supervisorResponsableSchema).default([]),
});

/** `GET /indicators/*?desde=&hasta=` (días en America/Bogota, ambos incluidos). */
export const indicadoresQuerySchema = z
  .object({
    desde: diaSchema.optional(),
    hasta: diaSchema.optional(),
    orden: uuidV7Schema.optional(),
    /** v2.1 (A3): solo las órdenes de este supervisor responsable. */
    responsable: uuidV7Schema.optional(),
  })
  .refine(
    (datos) => datos.desde === undefined || datos.hasta === undefined || datos.desde <= datos.hasta,
    { error: 'La fecha inicial no puede ser posterior a la final.', path: ['desde'] },
  );

// ---------------------------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------------------------

export type CrearProducto = z.infer<typeof crearProductoSchema>;
export type EditarProducto = z.infer<typeof editarProductoSchema>;
export type ListarProductosQuery = z.infer<typeof listarProductosQuerySchema>;
export type Producto = z.infer<typeof productoSchema>;
export type ClasificarFamiliasResultado = z.infer<typeof clasificarFamiliasResultadoSchema>;
export type ListaProductos = z.infer<typeof listaProductosSchema>;
export type CrearTipoNovedad = z.infer<typeof crearTipoNovedadSchema>;
export type EditarTipoNovedad = z.infer<typeof editarTipoNovedadSchema>;
export type TipoNovedadEtapa = z.infer<typeof tipoNovedadSchema>;
export type ListaTiposNovedad = z.infer<typeof listaTiposNovedadSchema>;
export type AsignarResponsable = z.infer<typeof asignarResponsableSchema>;
export type SupervisorResponsable = z.infer<typeof supervisorResponsableSchema>;
export type ListaSupervisores = z.infer<typeof listaSupervisoresSchema>;
export type CrearOrdenProduccion = z.infer<typeof crearOrdenProduccionSchema>;
export type ListarOrdenesProduccionQuery = z.infer<typeof listarOrdenesProduccionQuerySchema>;
export type OrdenProduccion = z.infer<typeof ordenProduccionSchema>;
export type SaldoEtapaApi = z.infer<typeof saldoEtapaSchema>;
export type ReporteEtapa = z.infer<typeof reporteEtapaSchema>;
export type FotoNovedadEtapa = z.infer<typeof fotoNovedadEtapaSchema>;
export type NovedadEtapa = z.infer<typeof novedadEtapaSchema>;
export type Correccion = z.infer<typeof correccionSchema>;
export type ListaOrdenesProduccion = z.infer<typeof listaOrdenesProduccionSchema>;
export type DetalleOrdenProduccion = z.infer<typeof detalleOrdenProduccionSchema>;
export type RegistrarRecepcion = z.infer<typeof registrarRecepcionSchema>;
export type AprobarNovedadEtapa = z.infer<typeof aprobarNovedadEtapaSchema>;
export type RechazarNovedadEtapa = z.infer<typeof rechazarNovedadEtapaSchema>;
export type ListarNovedadesEtapaQuery = z.infer<typeof listarNovedadesEtapaQuerySchema>;
export type ListaNovedadesEtapa = z.infer<typeof listaNovedadesEtapaSchema>;
export type LineaOrdenCompraEntrada = z.infer<typeof lineaOrdenCompraEntradaSchema>;
export type PdfOrdenCompraMeta = z.infer<typeof pdfOrdenCompraMetaSchema>;
export type CrearOrdenCompra = z.infer<typeof crearOrdenCompraSchema>;
export type ListarOrdenesCompraQuery = z.infer<typeof listarOrdenesCompraQuerySchema>;
export type CrearAsignacion = z.infer<typeof crearAsignacionSchema>;
export type OrdenCompra = z.infer<typeof ordenCompraSchema>;
export type LineaOrdenCompra = z.infer<typeof lineaOrdenCompraSchema>;
export type AsignacionOrdenCompra = z.infer<typeof asignacionSchema>;
export type ListaOrdenesCompra = z.infer<typeof listaOrdenesCompraSchema>;
export type DetalleOrdenCompra = z.infer<typeof detalleOrdenCompraSchema>;
export type CrearCorreccion = z.infer<typeof crearCorreccionSchema>;
export type ListarCorreccionesQuery = z.infer<typeof listarCorreccionesQuerySchema>;
export type ListaCorrecciones = z.infer<typeof listaCorreccionesSchema>;
export type FilaImportacionEntrada = z.infer<typeof filaImportacionEntradaSchema>;
export type CrearImportacion = z.infer<typeof crearImportacionSchema>;
export type LoteImportacion = z.infer<typeof loteImportacionSchema>;
export type FilaImportacion = z.infer<typeof filaImportacionSchema>;
export type DetalleImportacion = z.infer<typeof detalleImportacionSchema>;
export type TableroPlanta = z.infer<typeof tableroPlantaSchema>;
export type IndicadoresQuery = z.infer<typeof indicadoresQuerySchema>;
