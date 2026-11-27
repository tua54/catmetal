// Contratos de las coladas y de los informes del administrador (v2.2, ADR 0045, 0047, 0049): salidas
// de `/heats`, `/efficiency` y `/rejections` y sus consultas. Los informes solo los ve el admin
// (`indicadores.ver`). Las cifras son derivadas (nunca se guardan totales) y salen en kilogramos; los
// porcentajes son `null` cuando no hay denominador ("sin datos", no 0 %).

import { z } from 'zod';
import { FAMILIAS_MATERIAL } from './dominio';
import { paginacionQuerySchema } from './consultas';
import { diaSchema } from './esquemas-produccion';

const familiaNullableSchema = z.enum(FAMILIAS_MATERIAL).nullable();
const kgSalidaSchema = z.number();
const pctSalidaSchema = z.number().nullable();

// ---------------------------------------------------------------------------------------------
// Coladas
// ---------------------------------------------------------------------------------------------

/** Una orden vaciada en una colada, con su neto y el bruto que le toca (reparto proporcional). */
export const ordenDeColadaDetalleSchema = z.object({
  id: z.string(),
  order_id: z.string(),
  codigo: z.string(),
  product_id: z.string(),
  producto_codigo: z.string(),
  producto_descripcion: z.string(),
  /** Cliente de la orden de compra a la que se vincula la orden; `null` = sin cliente. */
  cliente: z.string().nullable(),
  piezas: z.number().int(),
  peso_kg: kgSalidaSchema,
  neto_kg: kgSalidaSchema,
  bruto_asignado_kg: kgSalidaSchema,
});

export const coladaSchema = z.object({
  id: z.string(),
  fecha_hora: z.string(),
  familia: z.enum(FAMILIAS_MATERIAL),
  chatarra_kg: kgSalidaSchema,
  retorno_kg: kgSalidaSchema,
  aleaciones_kg: kgSalidaSchema,
  /** Derivados: bruto = chatarra + retorno + aleaciones; neto = Σ piezas × peso. */
  bruto_kg: kgSalidaSchema,
  neto_kg: kgSalidaSchema,
  eficiencia_pct: pctSalidaSchema,
  diferencia_kg: kgSalidaSchema,
  /** Aviso (no bloqueo): eficiencia fuera del rango plausible. */
  fuera_de_rango: z.boolean(),
  registrada_por: z.string(),
  version: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
  ordenes: z.array(ordenDeColadaDetalleSchema),
});

/** `POST /heats`: la colada registrada, con los avisos que el servidor calculó. */
export const resultadoColadaSchema = z.object({
  colada: coladaSchema,
  /** Códigos de aviso, p. ej. `EFICIENCIA_FUERA_DE_RANGO`. */
  advertencias: z.array(z.string()),
  /** `true` si ya estaba registrada (reintento idempotente). */
  ya_registrada: z.boolean(),
});

/** `GET /heats?desde=&hasta=&familia=&cursor=&limite=` (solo admin). */
export const listarColadasQuerySchema = paginacionQuerySchema.extend({
  desde: diaSchema.optional(),
  hasta: diaSchema.optional(),
  familia: z.enum(FAMILIAS_MATERIAL).optional(),
});

export const listaColadasSchema = z.object({
  coladas: z.array(coladaSchema),
  siguiente_cursor: z.string().nullable(),
});

// ---------------------------------------------------------------------------------------------
// Informes del administrador
// ---------------------------------------------------------------------------------------------

/** Periodo en días de Bogotá; por defecto el mes en curso (lo resuelve el servidor). */
export const informeQuerySchema = z
  .object({
    desde: diaSchema.optional(),
    hasta: diaSchema.optional(),
  })
  .refine((q) => q.desde === undefined || q.hasta === undefined || q.desde <= q.hasta, {
    error: 'La fecha inicial no puede ser posterior a la final.',
    path: ['desde'],
  });

export const periodoInformeSchema = z.object({ desde: z.string(), hasta: z.string() });

const acumuladoEficienciaSchema = z.object({
  coladas: z.number().int(),
  piezas: z.number().int(),
  neto_kg: kgSalidaSchema,
  bruto_kg: kgSalidaSchema,
  eficiencia_pct: pctSalidaSchema,
  /** Bruto − neto: retorno y alimentaciones. */
  diferencia_kg: kgSalidaSchema,
});

export const filaEficienciaFamiliaSchema = acumuladoEficienciaSchema.extend({
  familia: familiaNullableSchema,
});

export const filaEficienciaReferenciaSchema = acumuladoEficienciaSchema.extend({
  product_id: z.string(),
  codigo: z.string(),
  descripcion: z.string(),
  familia: familiaNullableSchema,
});

export const filaEficienciaClienteSchema = acumuladoEficienciaSchema.extend({
  /** `null` = órdenes sin orden de compra ("Sin cliente"). */
  cliente: z.string().nullable(),
});

export const filaEficienciaOrdenSchema = acumuladoEficienciaSchema.extend({
  order_id: z.string(),
  codigo: z.string(),
  producto_codigo: z.string(),
  cliente: z.string().nullable(),
});

export const filaEficienciaMesSchema = acumuladoEficienciaSchema.extend({
  /** `AAAA-MM` (hora de Bogotá). */
  mes: z.string(),
});

/** `GET /efficiency`: tablero de eficiencia del periodo (ADR 0045). */
export const informeEficienciaSchema = z.object({
  periodo: periodoInformeSchema,
  generado_at: z.string(),
  resumen: acumuladoEficienciaSchema.extend({
    /** Coladas con eficiencia fuera del rango plausible (aviso). */
    fuera_de_rango: z.number().int(),
  }),
  por_familia: z.array(filaEficienciaFamiliaSchema),
  por_referencia: z.array(filaEficienciaReferenciaSchema),
  por_cliente: z.array(filaEficienciaClienteSchema),
  por_orden: z.array(filaEficienciaOrdenSchema),
  por_mes: z.array(filaEficienciaMesSchema),
});

const acumuladoRechazoSchema = z.object({
  /** Metal fundido atribuido al grupo: bruto de las coladas repartido entre sus órdenes. */
  fundido_kg: kgSalidaSchema,
  rechazado_piezas: z.number().int(),
  rechazado_kg: kgSalidaSchema,
  rechazado_pct: pctSalidaSchema,
  perdido_piezas: z.number().int(),
  perdido_kg: kgSalidaSchema,
  perdido_pct: pctSalidaSchema,
});

export const filaRechazoClienteSchema = acumuladoRechazoSchema.extend({
  cliente: z.string().nullable(),
});

export const filaRechazoProductoSchema = acumuladoRechazoSchema.extend({
  product_id: z.string(),
  codigo: z.string(),
  descripcion: z.string(),
  familia: familiaNullableSchema,
});

export const filaRechazoFamiliaSchema = acumuladoRechazoSchema.extend({
  familia: familiaNullableSchema,
});

/** `GET /rejections`: rechazos en kg y % por cliente, producto, familia y periodo (ADR 0047). */
export const informeRechazosSchema = z.object({
  periodo: periodoInformeSchema,
  generado_at: z.string(),
  resumen: acumuladoRechazoSchema,
  por_cliente: z.array(filaRechazoClienteSchema),
  por_producto: z.array(filaRechazoProductoSchema),
  por_familia: z.array(filaRechazoFamiliaSchema),
  /** Los 10 productos donde más se pierde (kg perdidos), de mayor a menor. */
  ranking: z.array(filaRechazoProductoSchema),
});

/** Secciones exportables a CSV de los informes de la v2.2. */
export const SECCIONES_CSV_INFORMES = [
  'eficiencia_familia',
  'eficiencia_referencia',
  'eficiencia_cliente',
  'eficiencia_orden',
  'eficiencia_mes',
  'rechazos_cliente',
  'rechazos_producto',
  'rechazos_familia',
  'coladas',
] as const;
export type SeccionCsvInforme = (typeof SECCIONES_CSV_INFORMES)[number];

export const exportarInformeQuerySchema = z
  .object({
    seccion: z.enum(SECCIONES_CSV_INFORMES, { error: 'La sección no es válida.' }),
    desde: diaSchema.optional(),
    hasta: diaSchema.optional(),
  })
  .refine((q) => q.desde === undefined || q.hasta === undefined || q.desde <= q.hasta, {
    error: 'La fecha inicial no puede ser posterior a la final.',
    path: ['desde'],
  });

export type OrdenDeColadaDetalle = z.infer<typeof ordenDeColadaDetalleSchema>;
export type Colada = z.infer<typeof coladaSchema>;
export type ResultadoColada = z.infer<typeof resultadoColadaSchema>;
export type ListarColadasQuery = z.infer<typeof listarColadasQuerySchema>;
export type ListaColadas = z.infer<typeof listaColadasSchema>;
export type InformeQuery = z.infer<typeof informeQuerySchema>;
export type InformeEficiencia = z.infer<typeof informeEficienciaSchema>;
export type InformeRechazos = z.infer<typeof informeRechazosSchema>;
export type FilaEficienciaFamilia = z.infer<typeof filaEficienciaFamiliaSchema>;
export type FilaEficienciaReferencia = z.infer<typeof filaEficienciaReferenciaSchema>;
export type FilaEficienciaCliente = z.infer<typeof filaEficienciaClienteSchema>;
export type FilaEficienciaOrden = z.infer<typeof filaEficienciaOrdenSchema>;
export type FilaEficienciaMes = z.infer<typeof filaEficienciaMesSchema>;
export type FilaRechazoCliente = z.infer<typeof filaRechazoClienteSchema>;
export type FilaRechazoProducto = z.infer<typeof filaRechazoProductoSchema>;
export type FilaRechazoFamilia = z.infer<typeof filaRechazoFamiliaSchema>;
export type ExportarInformeQuery = z.infer<typeof exportarInformeQuerySchema>;
