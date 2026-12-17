// Contratos de la v3 (ADR 0051–0060): colada, decisiones del coordinador, requerimiento, devoluciones
// e interruptores de etapa. Las cantidades de piezas son enteras; los kg, decimales.

import { z } from 'zod';
import { REGEX_UUID_V7 } from './uuid';

// Primitivos propios: `esquemas.ts` importa este archivo (mutaciones del outbox) y no puede haber ciclo.
const uuidV7Schema = z
  .string({ error: 'El identificador es obligatorio.' })
  .regex(REGEX_UUID_V7, { error: 'El identificador no es un UUID v7 válido.' });
const isoFechaSchema = z.iso
  .datetime({ error: 'La fecha debe estar en formato ISO-8601 UTC (terminada en Z).' })
  .transform((valor) => new Date(valor).toISOString());
const diaSchema = z.iso.date({ error: 'La fecha debe tener el formato AAAA-MM-DD.' });

export const FAMILIAS_V3 = ['nodular', 'gris', 'aceros'] as const;
export type FamiliaV3 = (typeof FAMILIAS_V3)[number];

export const ETAPAS_INTERRUPTOR = [
  'ingenieria',
  'fundicion',
  'mecanizado',
  'alistamiento',
] as const;

const textoCorto = (max: number) => z.string().trim().min(1).max(max);
const kgSchema = z.number().positive().max(1_000_000);
const piezasSchema = z.number().int().min(0).max(1_000_000);

export const cargaColadaSchema = z
  .object({
    tipo: z.enum(['material', 'consumible', 'adicional']),
    clave: textoCorto(60),
    nombre: textoCorto(120).optional(),
    cantidad: kgSchema,
    unidad: z.enum(['kg', 'und', 'g', 'l', 'ml', 'm']),
  })
  .superRefine((c, ctx) => {
    // v3.2 (H3): kg con hasta 3 decimales; unidades (und) siempre enteras.
    if (c.unidad === 'und' && !Number.isInteger(c.cantidad)) {
      ctx.addIssue({ code: 'custom', path: ['cantidad'], message: 'Las unidades son enteras.' });
    } else if (Math.abs(c.cantidad * 1000 - Math.round(c.cantidad * 1000)) > 1e-6) {
      ctx.addIssue({ code: 'custom', path: ['cantidad'], message: 'Use hasta 3 decimales.' });
    }
  });
export type CargaColada = z.infer<typeof cargaColadaSchema>;

export const renglonColadaSchema = z.object({
  id: uuidV7Schema,
  product_id: uuidV7Schema,
  buenas: piezasSchema,
  malas: piezasSchema.default(0),
});
export type RenglonColada = z.infer<typeof renglonColadaSchema>;

/** `POST /pours` y mutación `colada3.registrar` (idempotente por `id`). */
export const registrarPourSchema = z
  .object({
    id: uuidV7Schema,
    client_created_at: isoFechaSchema,
    cuba: textoCorto(60),
    familia: z.enum(FAMILIAS_V3),
    clase: textoCorto(60),
    sinterizacion: z.boolean().default(false),
    observacion: z.string().trim().max(1000).optional(),
    cargas: z.array(cargaColadaSchema).min(1).max(60),
    renglones: z.array(renglonColadaSchema).max(60).default([]),
  })
  .superRefine((v, ctx) => {
    const kg = v.cargas.filter((c) => c.tipo === 'material').reduce((a, c) => a + c.cantidad, 0);
    if (kg <= 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['cargas'],
        message: 'La colada necesita carga en kg.',
      });
    }
    const vistos = new Set<string>();
    for (const r of v.renglones) {
      if (vistos.has(r.product_id)) {
        ctx.addIssue({ code: 'custom', path: ['renglones'], message: 'Producto repetido.' });
      }
      vistos.add(r.product_id);
      if (r.buenas + r.malas < 1) {
        ctx.addIssue({
          code: 'custom',
          path: ['renglones'],
          message: 'Un renglón necesita piezas.',
        });
      }
    }
  });
export type RegistrarPour = z.infer<typeof registrarPourSchema>;

/** Edición de los renglones de una colada abierta (o devuelta): reemplaza buenas y malas. */
export const editarRenglonesSchema = z.object({
  renglones: z.array(renglonColadaSchema).min(1).max(60),
  observacion: z.string().trim().max(1000).optional(),
});

/** v3.4 (H9): mutación `colada3.piezas` («Continuar» sin conexión) = edición de renglones + id. */
export const piezasPourMutacionSchema = editarRenglonesSchema.extend({ id: uuidV7Schema });

/**
 * v3.4 (H9): cierre de una colada. Sin piezas se exige «Colada sin piezas buenas» (todo queda como
 * pérdida) con observación. Un cuerpo vacío (tablets anteriores) sigue siendo válido.
 */
export const camposCierrePour = {
  sin_piezas: z.boolean().optional(),
  observacion: z.string().trim().max(1000).optional(),
};
const exigirObservacionSinPiezas = (
  v: { sin_piezas?: boolean | undefined; observacion?: string | undefined },
  ctx: z.RefinementCtx,
) => {
  if (v.sin_piezas === true && (v.observacion ?? '') === '') {
    ctx.addIssue({
      code: 'custom',
      path: ['observacion'],
      message: 'Escriba por qué la colada no tiene piezas buenas.',
    });
  }
};
export const cerrarPourSchema = z.object(camposCierrePour).superRefine(exigirObservacionSinPiezas);
export const cerrarPourMutacionSchema = z
  .object({ id: uuidV7Schema, ...camposCierrePour })
  .superRefine(exigirObservacionSinPiezas);
export type CerrarPour = z.infer<typeof cerrarPourSchema>;

export const TIPOS_DECISION = [
  'aprobar',
  'reproceso',
  'rechazo',
  'recuperar',
  'reproceso_a_rechazo',
] as const;
export const decisionPourSchema = z.object({
  decisiones: z
    .array(
      z.object({
        id: uuidV7Schema,
        item_id: uuidV7Schema,
        tipo: z.enum(TIPOS_DECISION),
        piezas: z.number().int().min(1).max(1_000_000),
        motivo: z.string().trim().min(1).max(500).optional(),
      }),
    )
    .min(1)
    .max(120),
});
export type DecisionPour = z.infer<typeof decisionPourSchema>;

export const devolverPourSchema = z.object({ motivo: textoCorto(500) });

export const lineaRequerimientoSchema = z.object({
  id: uuidV7Schema,
  interno: z.string().trim().max(80).optional(),
  prioridad: z.number().int().min(1).max(3),
  cliente: textoCorto(120),
  product_id: uuidV7Schema,
  unidades: z.number().int().min(1).max(1_000_000),
  fecha_entrega: diaSchema,
  observacion: z.string().trim().max(1000).optional(),
  codigo: textoCorto(60).optional(),
  purchase_order_id: uuidV7Schema.optional(),
  purchase_order_line_id: uuidV7Schema.optional(),
});
export const crearLineasSchema = z.object({
  lineas: z.array(lineaRequerimientoSchema).min(1).max(500),
  /**
   * v3.5 (I1): agrega las líneas a esta orden de producción (OP-0012), del mismo cliente. Sin ella,
   * las líneas forman una orden nueva por cliente y orden de compra.
   */
  orden_codigo: textoCorto(60).optional(),
});
export const ajustarLineaSchema = z
  .object({
    codigo: textoCorto(60).optional(),
    prioridad: z.number().int().min(1).max(3).optional(),
    fecha_entrega: diaSchema.optional(),
    unidades: z.number().int().min(1).max(1_000_000).optional(),
    observacion: z.string().trim().max(1000).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Sin cambios.');
export const anularLineaSchema = z.object({ motivo: textoCorto(500) });

export const lineasQuerySchema = z.object({
  estado: z.enum(['nueva', 'activa', 'anulada']).optional(),
});
export const imprimirLineasSchema = z.object({
  formato: z.enum(['pdf', 'excel']),
  /** Reimpresión a propósito de un lote anterior (marcada COPIA, sin cambiar estados). */
  copia_de_lote: z.number().int().min(1).optional(),
});

export const asignarClienteSchema = z.object({
  id: uuidV7Schema,
  purchase_order_line_id: uuidV7Schema,
  cantidad: z.number().int().min(1).max(1_000_000),
  reposicion: z.boolean().default(false),
});

export const crearDevolucionSchema = z.object({
  id: uuidV7Schema,
  purchase_order_id: uuidV7Schema,
  product_id: uuidV7Schema,
  cantidad: z.number().int().min(1).max(1_000_000),
  motivo: textoCorto(60),
  fecha: diaSchema,
  prioridad: z.number().int().min(1).max(3).default(1),
  fecha_entrega: diaSchema,
  req_line_id: uuidV7Schema,
});
/**
 * v3.5 (I5): una devolución con varios productos (de un mismo cliente), con datos comunes una sola
 * vez. `POST /returns` (un producto) sigue vigente para las tablets y clientes anteriores.
 */
export const crearDevolucionGrupoSchema = z.object({
  id: uuidV7Schema,
  motivo: textoCorto(60),
  fecha: diaSchema,
  observacion: textoCorto(500).optional(),
  prioridad: z.number().int().min(1).max(3).default(1),
  fecha_entrega: diaSchema,
  lineas: z
    .array(
      z.object({
        id: uuidV7Schema,
        purchase_order_id: uuidV7Schema,
        product_id: uuidV7Schema,
        cantidad: z.number().int().min(1).max(1_000_000),
        req_line_id: uuidV7Schema,
      }),
    )
    .min(1)
    .max(50),
});
export type CrearDevolucionGrupo = z.infer<typeof crearDevolucionGrupoSchema>;
/** `completa`: anula todas las líneas de la devolución (si no, solo la línea indicada). */
export const anularDevolucionSchema = z.object({
  motivo: textoCorto(500),
  completa: z.boolean().optional(),
});

export const interruptorEtapaSchema = z.object({ activa: z.boolean() });

/**
 * Solicitud de corrección de una colada cerrada (V4). v3.4 (H7): cubre toda la colada. `renglones` es
 * la lista completa de piezas después del cambio; `cargas` (opcional) la lista completa de carga y
 * consumibles después del cambio; `observacion` (opcional) la nueva observación. Debe cambiar algo.
 */
export const solicitarCorreccionPourSchema = z
  .object({
    id: uuidV7Schema,
    motivo: textoCorto(500),
    renglones: z.array(renglonColadaSchema).max(60).default([]),
    cargas: z.array(cargaColadaSchema).min(1).max(60).optional(),
    observacion: z.string().trim().max(1000).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.renglones.length === 0 && v.cargas === undefined && v.observacion === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['renglones'],
        message: 'La corrección no cambia nada.',
      });
    }
    if (v.cargas !== undefined) {
      const kg = v.cargas.filter((c) => c.tipo === 'material').reduce((a, c) => a + c.cantidad, 0);
      if (kg <= 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['cargas'],
          message: 'La colada necesita carga en kg.',
        });
      }
      const vistas = new Set<string>();
      for (const c of v.cargas) {
        const k = `${c.tipo}|${c.clave}`;
        if (vistas.has(k)) {
          ctx.addIssue({ code: 'custom', path: ['cargas'], message: 'Material repetido.' });
        }
        vistas.add(k);
      }
    }
  });
export type SolicitarCorreccionPour = z.infer<typeof solicitarCorreccionPourSchema>;
export const decidirCorreccionPourSchema = z.object({
  aprobar: z.boolean(),
  motivo: z.string().trim().max(500).optional(),
});

export const catalogoItemSchema = z.object({
  tipo: z.enum(['familia', 'clase', 'material', 'consumible', 'cuba', 'motivo_devolucion']),
  clave: textoCorto(60),
  nombre: textoCorto(120),
  familia: z.enum(FAMILIAS_V3).optional(),
  unidad: z.enum(['kg', 'und']).optional(),
  valor: z.number().positive().max(100).optional(),
  activo: z.boolean().default(true),
  /**
   * v3.5 (I7): clases de la familia a las que aplica un material o consumible (`null` = todas).
   * Si se omite, no cambia lo que ya tiene.
   */
  clases: z.array(textoCorto(60)).max(40).nullable().optional(),
  /** v3.5 (I7): posición en la carga de la colada (menor = primero). */
  orden: z.number().int().min(0).max(10_000).optional(),
});
export const costoProduccionSchema = z.object({
  id: uuidV7Schema,
  familia: z.enum(FAMILIAS_V3),
  clase: textoCorto(60),
  costo_kg: z.number().min(0).max(1_000_000),
  vigente_desde: diaSchema,
});

export const diaQuerySchema = z.object({ fecha: diaSchema.optional() });

export const salidaEtapaSchema = z.object({
  id: uuidV7Schema,
  etapa: z.enum(['mecanizado', 'alistamiento']),
  product_id: uuidV7Schema,
  piezas: z.number().int().min(1).max(1_000_000),
});

export const clasificarProductoSchema = z.object({
  familia: z.enum(['nodular', 'gris', 'aceros']),
  clase: z.string().trim().min(1).max(60),
});

/** Fila de la planilla del requerimiento leída en el navegador (el servidor revalida todo). */
export const filaImportRequerimientoSchema = z.object({
  numero_fila: z.number().int().min(1).max(100_000),
  interno: z.string().max(200).nullable().optional(),
  prioridad: z.union([z.string().max(20), z.number()]).nullable(),
  cliente: z.string().max(300).nullable(),
  codigo_producto: z.string().max(120).nullable(),
  unidades: z.union([z.string().max(30), z.number()]).nullable(),
  fecha_entrega: z.string().max(30).nullable(),
  observacion: z.string().max(3000).nullable().optional(),
});
export type FilaImportRequerimiento = z.infer<typeof filaImportRequerimientoSchema>;
export const MAX_FILAS_REQUERIMIENTO = 500;
export const importarRequerimientoSchema = z.object({
  filas: z.array(filaImportRequerimientoSchema).min(1).max(MAX_FILAS_REQUERIMIENTO),
  confirmar: z.boolean(),
});
export const consolidadoDiarioQuerySchema = z.object({ fecha: diaSchema.optional() });

/** v3.5 (J10, I9): evento de uso de pantalla (Imprimir Pantalla, impresión, descarga). Idempotente por id. */
export const eventoUsoSchema = z.object({
  id: uuidV7Schema,
  tipo: z.enum(['captura_pantalla', 'impresion', 'descarga']),
  pantalla: textoCorto(160),
  detalle: z.string().trim().max(200).optional(),
  /** Hora en el dispositivo; sirve para los eventos que se encolaron sin conexión. */
  ocurrido_at: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
});
