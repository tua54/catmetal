// v3.1 · D1 (ADR 0062): importación del requerimiento desde Excel y consolidado diario.
// La planilla se lee en el navegador; aquí se revalida cada fila, se detectan duplicados (reimportar el
// mismo archivo no duplica) y, al confirmar, se crean las líneas por `crearLineas` (código automático,
// auditoría en el mismo batch).

import {
  cascada,
  diaBogota,
  netoKg,
  tienePermiso,
  uuidv7,
  type FilaImportRequerimiento,
} from '@catmetal/shared';
import { ErrorApi } from '../errores';
import type { Contexto } from './contexto';
import { planSinCambios, type PlanDeEscritura } from './plan';
import { contablesPorProducto, crearLineas, type EntradaLinea } from './requerimiento';

export interface FilaVistaPrevia {
  numero_fila: number;
  estado: 'nueva' | 'duplicada' | 'error';
  errores: string[];
  codigo_producto: string | null;
  cliente: string | null;
  unidades: number | null;
  fecha_entrega: string | null;
}
export interface ResultadoImportacion {
  filas: FilaVistaPrevia[];
  resumen: { nuevas: number; duplicadas: number; errores: number };
  confirmada: boolean;
  creadas: number;
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const texto = (v: string | null | undefined): string => (v ?? '').trim();

function entero(v: string | number | null): number | null {
  if (v === null) {
    return null;
  }
  const n = typeof v === 'number' ? v : Number(v.trim().replace(',', '.'));
  return Number.isInteger(n) ? n : null;
}

const clave = (
  interno: string,
  productId: string,
  prioridad: number,
  unidades: number,
  fecha: string,
  cliente: string,
) =>
  [interno.toLowerCase(), productId, prioridad, unidades, fecha, cliente.toLowerCase()].join('|');

/** Valida la planilla; con `confirmar` crea las filas nuevas y válidas (las demás se informan). */
export async function importarRequerimiento(
  ctx: Contexto,
  filas: readonly FilaImportRequerimiento[],
  confirmar: boolean,
): Promise<PlanDeEscritura<ResultadoImportacion>> {
  if (!tienePermiso(ctx.actor.rol, 'ordenes_produccion.gestionar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  const codigos = [
    ...new Set(filas.map((f) => texto(f.codigo_producto).toLowerCase()).filter((c) => c !== '')),
  ];
  const { results: productos } = await ctx.db
    .prepare(
      'SELECT id, lower(codigo) AS codigo FROM products WHERE activo = 1 AND lower(codigo) IN (SELECT value FROM json_each(?))',
    )
    .bind(JSON.stringify(codigos))
    .all<{ id: string; codigo: string }>();
  const porCodigo = new Map(productos.map((p) => [p.codigo, p.id]));
  const { results: existentes } = await ctx.db
    .prepare(
      `SELECT COALESCE(interno, '') AS interno, product_id, prioridad, unidades, fecha_entrega, cliente
       FROM req_lines WHERE estado <> 'anulada' AND tipo = 'normal'`,
    )
    .all<{
      interno: string;
      product_id: string;
      prioridad: number;
      unidades: number;
      fecha_entrega: string;
      cliente: string;
    }>();
  const vistas = new Set(
    existentes.map((e) =>
      clave(e.interno, e.product_id, e.prioridad, e.unidades, e.fecha_entrega, e.cliente),
    ),
  );

  const salida: FilaVistaPrevia[] = [];
  const validas: EntradaLinea[] = [];
  for (const f of filas) {
    const errores: string[] = [];
    const codigo = texto(f.codigo_producto);
    const cliente = texto(f.cliente);
    const prioridad = entero(f.prioridad);
    const unidades = entero(f.unidades);
    const fecha = texto(f.fecha_entrega);
    const productId = porCodigo.get(codigo.toLowerCase());
    if (codigo === '') {
      errores.push('Falta el código del producto.');
    } else if (productId === undefined) {
      errores.push(`El producto «${codigo}» no existe o está inactivo.`);
    }
    if (cliente === '') {
      errores.push('Falta el cliente.');
    } else if (cliente.length > 120) {
      errores.push('El cliente supera 120 caracteres.');
    }
    if (prioridad === null || prioridad < 1 || prioridad > 3) {
      errores.push('La prioridad debe ser 1, 2 o 3.');
    }
    if (unidades === null || unidades < 1 || unidades > 1_000_000) {
      errores.push('Las unidades deben ser un entero entre 1 y 1.000.000.');
    }
    if (!FECHA.test(fecha) || diaBogotaValido(fecha) === false) {
      errores.push('La fecha de entrega debe ser una fecha válida (AAAA-MM-DD).');
    }
    if (texto(f.interno).length > 80) {
      errores.push('El N° interno supera 80 caracteres.');
    }
    if (texto(f.observacion).length > 1000) {
      errores.push('La observación supera 1000 caracteres.');
    }
    let estado: FilaVistaPrevia['estado'] = errores.length > 0 ? 'error' : 'nueva';
    if (estado === 'nueva' && productId !== undefined && prioridad !== null && unidades !== null) {
      const k = clave(texto(f.interno), productId, prioridad, unidades, fecha, cliente);
      if (vistas.has(k)) {
        estado = 'duplicada';
        errores.push('Ya existe una línea igual (o está repetida en el archivo).');
      } else {
        vistas.add(k);
        validas.push({
          id: uuidv7(),
          ...(texto(f.interno) === '' ? {} : { interno: texto(f.interno) }),
          prioridad,
          cliente,
          product_id: productId,
          unidades,
          fecha_entrega: fecha,
          ...(texto(f.observacion) === '' ? {} : { observacion: texto(f.observacion) }),
        });
      }
    }
    salida.push({
      numero_fila: f.numero_fila,
      estado,
      errores,
      codigo_producto: codigo === '' ? null : codigo,
      cliente: cliente === '' ? null : cliente,
      unidades,
      fecha_entrega: fecha === '' ? null : fecha,
    });
  }
  const resumen = {
    nuevas: salida.filter((s) => s.estado === 'nueva').length,
    duplicadas: salida.filter((s) => s.estado === 'duplicada').length,
    errores: salida.filter((s) => s.estado === 'error').length,
  };
  if (!confirmar || validas.length === 0) {
    return planSinCambios({
      filas: salida,
      resumen: confirmar ? resumen : resumen,
      confirmada: confirmar,
      creadas: 0,
    });
  }
  const plan = await crearLineas(ctx, validas);
  return {
    ...plan,
    respuesta: { filas: salida, resumen, confirmada: true, creadas: validas.length },
  };
}

function diaBogotaValido(fecha: string): boolean {
  const d = new Date(`${fecha}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === fecha;
}

export interface FilaConsolidadoDiario {
  codigo: string;
  interno: string | null;
  prioridad: number;
  cliente: string;
  codigo_producto: string;
  descripcion: string;
  material: string | null;
  familia: string | null;
  clase: string | null;
  peso_kg: number | null;
  unidades: number;
  peso_total_kg: number;
  fecha_entrega: string;
  observacion: string | null;
  /** Lo que la línea recibió ese día por la cascada. */
  buenas_dia: number;
  kg_dia: number;
  /** Del producto ese día (se repiten en las líneas del mismo producto). */
  malas_dia: number;
  coladas_dia: number;
}

function diaAnterior(dia: string): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Mismo formato de la planilla más el código de orden y lo producido ese día; solo líneas con producción. */
export async function consolidadoDiario(
  db: D1Database,
  dia: string,
): Promise<FilaConsolidadoDiario[]> {
  const { results: lineas } = await db
    .prepare(
      `SELECT l.id, l.codigo, l.interno, l.prioridad, l.cliente, l.product_id, l.unidades, l.fecha_entrega,
         l.observacion, l.created_at, p.codigo AS codigo_producto, p.descripcion, p.material,
         p.familia3 AS familia, p.clase, p.peso_kg
       FROM req_lines AS l JOIN products AS p ON p.id = l.product_id
       WHERE l.estado <> 'anulada' ORDER BY l.created_at, l.id`,
    )
    .all<{
      id: string;
      codigo: string;
      interno: string | null;
      prioridad: number;
      cliente: string;
      product_id: string;
      unidades: number;
      fecha_entrega: string;
      observacion: string | null;
      created_at: string;
      codigo_producto: string;
      descripcion: string;
      material: string | null;
      familia: string | null;
      clase: string | null;
      peso_kg: number | null;
    }>();
  const { results: dia_ } = await db
    .prepare(
      `SELECT i.product_id, SUM(i.malas) AS malas, COUNT(DISTINCT i.pour_id) AS coladas
       FROM pour_items AS i JOIN pours AS po ON po.id = i.pour_id WHERE po.fecha = ? GROUP BY i.product_id`,
    )
    .bind(dia)
    .all<{ product_id: string; malas: number; coladas: number }>();
  const delDia = new Map(dia_.map((r) => [r.product_id, r]));
  const [hoy, ayer] = await Promise.all([
    contablesPorProducto(db, dia),
    contablesPorProducto(db, diaAnterior(dia)),
  ]);
  const grupos = new Map<string, typeof lineas>();
  for (const l of lineas) {
    if (diaBogota(l.created_at) <= dia) {
      grupos.set(l.product_id, [...(grupos.get(l.product_id) ?? []), l]);
    }
  }
  const filas: FilaConsolidadoDiario[] = [];
  for (const [productId, ls] of grupos) {
    const entrada = ls.map((l) => ({
      id: l.id,
      prioridad: l.prioridad,
      fecha_entrega: l.fecha_entrega,
      created_at: l.created_at,
      pedidas: l.unidades,
    }));
    const h = hoy.get(productId) ?? { aprobadas: 0, por_aprobar: 0 };
    const a = ayer.get(productId) ?? { aprobadas: 0, por_aprobar: 0 };
    const cumplidasHoy = cascada(entrada, h.aprobadas + h.por_aprobar).cumplidas;
    const cumplidasAyer = cascada(entrada, a.aprobadas + a.por_aprobar).cumplidas;
    for (const l of ls) {
      const buenas = (cumplidasHoy.get(l.id) ?? 0) - (cumplidasAyer.get(l.id) ?? 0);
      if (buenas <= 0) {
        continue;
      }
      const prod = delDia.get(productId);
      filas.push({
        codigo: l.codigo,
        interno: l.interno,
        prioridad: l.prioridad,
        cliente: l.cliente,
        codigo_producto: l.codigo_producto,
        descripcion: l.descripcion,
        material: l.material,
        familia: l.familia,
        clase: l.clase,
        peso_kg: l.peso_kg,
        unidades: l.unidades,
        peso_total_kg: netoKg(l.unidades, l.peso_kg ?? 0),
        fecha_entrega: l.fecha_entrega,
        observacion: l.observacion,
        buenas_dia: buenas,
        kg_dia: netoKg(buenas, l.peso_kg ?? 0),
        malas_dia: prod?.malas ?? 0,
        coladas_dia: prod?.coladas ?? 0,
      });
    }
  }
  return filas.sort((x, y) => x.codigo.localeCompare(y.codigo));
}
