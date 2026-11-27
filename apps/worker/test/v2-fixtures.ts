// Fixtures de la producción por etapas (v2) para las pruebas de integridad de D1: SQL directo sobre
// la D1 local real (sin mocks). Cada función inserta con ids nuevos, así las pruebas de un mismo
// archivo (que comparten base) no chocan entre sí. Los triggers de la migración 0012 se ejercitan
// tal cual: estos ayudantes NO los rodean.
import {
  type Etapa,
  ID_TIPO_NOVEDAD_DIFERENCIA_RECEPCION,
  type Ruta,
  uuidv7,
} from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { ahora, crearUsuario } from './fixtures-db';

export type Valor = string | number | null;

export async function ejecutar(sql: string, ...parametros: Valor[]): Promise<D1Result> {
  return env.DB.prepare(sql)
    .bind(...parametros)
    .run();
}

export function sentencia(sql: string, ...parametros: Valor[]): D1PreparedStatement {
  return env.DB.prepare(sql).bind(...parametros);
}

export async function fila<T = Record<string, unknown>>(
  sql: string,
  ...parametros: Valor[]
): Promise<T | null> {
  return env.DB.prepare(sql)
    .bind(...parametros)
    .first<T>();
}

export async function todas<T = Record<string, unknown>>(
  sql: string,
  ...parametros: Valor[]
): Promise<T[]> {
  const { results } = await env.DB.prepare(sql)
    .bind(...parametros)
    .all<T>();
  return results;
}

function marcas(): { created_at: string; updated_at: string } {
  const t = ahora();
  return { created_at: t, updated_at: t };
}

function insertSql(tabla: string, valores: Record<string, Valor>): D1PreparedStatement {
  const columnas = Object.keys(valores);
  return env.DB.prepare(
    `INSERT INTO ${tabla} (${columnas.join(', ')}) VALUES (${columnas.map(() => '?').join(', ')})`,
  ).bind(...Object.values(valores));
}

export interface Actores {
  supervisor: string;
  supervisor2: string;
  coordinador: string;
  admin: string;
  admin2: string;
}

export async function crearActores(): Promise<Actores> {
  return {
    supervisor: await crearUsuario('supervisor'),
    supervisor2: await crearUsuario('supervisor'),
    coordinador: await crearUsuario('coordinador_logistica'),
    admin: await crearUsuario('admin'),
    admin2: await crearUsuario('admin'),
  };
}

export interface Producto {
  id: string;
  codigo: string;
  cliente: string;
  descripcion: string;
  material: string;
  peso_kg: number | null;
}

export function valoresProducto(creadoPor: string, extra: Record<string, Valor> = {}) {
  const id = uuidv7();
  return {
    id,
    codigo: `BUJ-${id.slice(-12).toUpperCase()}`,
    cliente: 'CLI1',
    descripcion: 'Buje de bronce',
    material: 'Bronce',
    peso_kg: 0.35,
    creado_por: creadoPor,
    ...marcas(),
    ...extra,
  };
}

export async function crearProducto(creadoPor: string): Promise<Producto> {
  const v = valoresProducto(creadoPor);
  await insertSql('products', v).run();
  return {
    id: v.id,
    codigo: v.codigo,
    cliente: v.cliente,
    descripcion: v.descripcion,
    material: v.material,
    peso_kg: v.peso_kg,
  };
}

export function valoresOrden(
  p: Producto,
  creadaPor: string,
  extra: Record<string, Valor> = {},
): Record<string, Valor> & { id: string } {
  const id = uuidv7();
  return {
    id,
    codigo: `OP-${id.slice(-10)}`,
    product_id: p.id,
    producto_codigo: p.codigo,
    producto_cliente: p.cliente,
    producto_descripcion: p.descripcion,
    producto_material: p.material,
    producto_peso_kg: p.peso_kg,
    cantidad: 1000,
    fecha_entrega: '2026-12-15',
    ruta: 'fundicion,mecanizado,alistamiento',
    parent_id: null,
    raiz_id: id,
    origen_novedad_id: null,
    creada_por: creadaPor,
    ...marcas(),
    ...extra,
  };
}

export function sentenciaOrden(valores: Record<string, Valor>): D1PreparedStatement {
  return insertSql('mfg_orders', valores);
}

export interface Escena {
  a: Actores;
  producto: Producto;
  orden: string;
}

/** Actores, un producto y una orden raíz abierta (1000 piezas por defecto, ruta completa). */
export async function crearEscena(
  opciones: { cantidad?: number; ruta?: Ruta } = {},
): Promise<Escena> {
  const a = await crearActores();
  const producto = await crearProducto(a.coordinador);
  const valores = valoresOrden(producto, a.coordinador, {
    cantidad: opciones.cantidad ?? 1000,
    ruta: opciones.ruta ?? 'fundicion,mecanizado,alistamiento',
  });
  await sentenciaOrden(valores).run();
  return { a, producto, orden: valores.id };
}

export function valoresReporte(
  orden: string,
  etapa: Etapa,
  tipo: 'inicio' | 'avance',
  buenas: number,
  reportadoPor: string,
  extra: Record<string, Valor> = {},
): Record<string, Valor> & { id: string } {
  const t = ahora();
  return {
    id: uuidv7(),
    order_id: orden,
    etapa,
    tipo,
    buenas,
    fin: 0,
    reportado_por: reportadoPor,
    client_created_at: t,
    server_received_at: t,
    ...marcas(),
    ...extra,
  };
}

export function sentenciaReporte(valores: Record<string, Valor>): D1PreparedStatement {
  return insertSql('stage_reports', valores);
}

export async function reportar(
  orden: string,
  etapa: Etapa,
  tipo: 'inicio' | 'avance',
  buenas: number,
  reportadoPor: string,
  extra: Record<string, Valor> = {},
): Promise<string> {
  const v = valoresReporte(orden, etapa, tipo, buenas, reportadoPor, extra);
  await sentenciaReporte(v).run();
  return v.id;
}

/** `inicio` y un `avance` con `buenas` en una etapa productiva. */
export async function producir(
  orden: string,
  etapa: Etapa,
  buenas: number,
  reportadoPor: string,
): Promise<string> {
  const ya = await fila(
    "SELECT 1 AS x FROM stage_reports WHERE order_id = ? AND etapa = ? AND tipo = 'inicio'",
    orden,
    etapa,
  );
  if (ya === null) {
    await reportar(orden, etapa, 'inicio', 0, reportadoPor);
  }
  return reportar(orden, etapa, 'avance', buenas, reportadoPor);
}

let contadorTipos = 0;

/** Tipo de novedad nuevo (no de sistema). */
export async function crearTipo(creadoPor: string, exigeFoto = false): Promise<string> {
  const id = uuidv7();
  contadorTipos += 1;
  const nombre = `Rebaba ${String(contadorTipos)} ${id.slice(-6)}`;
  await insertSql('incident_types', {
    id,
    nombre,
    nombre_normalizado: nombre.toLowerCase(),
    exige_foto: exigeFoto ? 1 : 0,
    creado_por: creadoPor,
    ...marcas(),
  }).run();
  return id;
}

export const TIPO_SISTEMA = ID_TIPO_NOVEDAD_DIFERENCIA_RECEPCION;

export function valoresNovedad(
  orden: string,
  etapa: Etapa,
  tipoId: string,
  cantidad: number,
  reportadoPor: string,
  extra: Record<string, Valor> = {},
): Record<string, Valor> & { id: string } {
  const t = ahora();
  return {
    id: uuidv7(),
    order_id: orden,
    etapa,
    tipo_id: tipoId,
    cantidad,
    descripcion: 'Piezas con rebaba en el diámetro interior',
    reportado_por: reportadoPor,
    client_created_at: t,
    server_received_at: t,
    ...marcas(),
    ...extra,
  };
}

export function sentenciaNovedad(valores: Record<string, Valor>): D1PreparedStatement {
  return insertSql('stage_incidents', valores);
}

export async function crearNovedad(
  orden: string,
  etapa: Etapa,
  tipoId: string,
  cantidad: number,
  reportadoPor: string,
  extra: Record<string, Valor> = {},
): Promise<string> {
  const v = valoresNovedad(orden, etapa, tipoId, cantidad, reportadoPor, extra);
  await sentenciaNovedad(v).run();
  return v.id;
}

/** UPDATE de la decisión (sin suborden): lo que hará el dominio como sentencia principal. */
export function sentenciaDecidirNovedad(
  id: string,
  decision: 'aprobada' | 'rechazada',
  decididaPor: string,
  opciones: { reponer?: boolean; motivo?: string } = {},
): D1PreparedStatement {
  const t = ahora();
  return env.DB.prepare(
    `UPDATE stage_incidents
     SET estado = ?, decidida_por = ?, decidida_at = ?, motivo_decision = ?,
         reponer_desde_inicio = ?, version = version + 1, updated_at = ?
     WHERE id = ? AND estado = 'pendiente'`,
  ).bind(
    decision,
    decididaPor,
    t,
    decision === 'rechazada'
      ? (opciones.motivo ?? 'Las piezas están bien')
      : (opciones.motivo ?? null),
    opciones.reponer === true ? 1 : 0,
    t,
    id,
  );
}

/**
 * Suborden de una novedad aprobada, como `INSERT … SELECT` (ADR 0033): cantidad de la novedad, copia
 * del producto y fecha de entrega del padre, raíz del padre, código `<padre>-S<n>`.
 */
export function sentenciaSuborden(
  novedad: string,
  ruta: Ruta,
  creadaPor: string,
  id: string = uuidv7(),
): D1PreparedStatement {
  const t = ahora();
  return env.DB.prepare(
    `INSERT INTO mfg_orders (id, codigo, product_id, producto_codigo, producto_cliente,
       producto_descripcion, producto_material, producto_peso_kg, cantidad, fecha_entrega, ruta,
       parent_id, raiz_id, origen_novedad_id, creada_por, created_at, updated_at)
     SELECT ?, p.codigo || '-S' || (1 + (SELECT count(*) FROM mfg_orders AS h WHERE h.parent_id = p.id)),
       p.product_id, p.producto_codigo, p.producto_cliente, p.producto_descripcion,
       p.producto_material, p.producto_peso_kg, i.cantidad, p.fecha_entrega, ?, p.id, p.raiz_id,
       i.id, ?, ?, ?
     FROM stage_incidents AS i JOIN mfg_orders AS p ON p.id = i.order_id
     WHERE i.id = ? AND i.estado = 'aprobada'`,
  ).bind(id, ruta, creadaPor, t, t, novedad);
}

/** Corrección del administrador (la aplica el trigger AFTER INSERT de la 0012). */
export function sentenciaCorreccion(
  valores: {
    entidad: string;
    entidad_id: string;
    campo: string;
    valor_anterior: string;
    valor_nuevo: string;
    corregido_por: string;
    order_id: string | null;
  },
  id: string = uuidv7(),
): D1PreparedStatement {
  return insertSql('corrections', {
    id,
    ...valores,
    motivo: 'Error de digitación en planta',
    ...marcas(),
  });
}

export async function corregir(
  valores: Parameters<typeof sentenciaCorreccion>[0],
): Promise<string> {
  const id = uuidv7();
  await sentenciaCorreccion(valores, id).run();
  return id;
}

export interface Compra {
  ordenCompra: string;
  linea: string;
}

/** Orden de compra con una línea del producto. */
export async function crearCompra(
  producto: string,
  creadaPor: string,
  cantidad = 500,
  conPdf = true,
  /** v2.2 (B5): el PDF debe estar subido (no solo declarado) para admitir asignaciones. */
  subido = true,
): Promise<Compra> {
  const ordenCompra = uuidv7();
  const linea = uuidv7();
  await env.DB.batch([
    insertSql('purchase_orders', {
      id: ordenCompra,
      numero: `OC-${ordenCompra.slice(-8)}`,
      cliente: 'CLI1',
      fecha: '2026-11-15',
      creada_por: creadaPor,
      // v2.1 (A6): una orden de compra con PDF declarado admite asignaciones.
      ...(conPdf
        ? {
            pdf_storage_key: `ordenes-compra/${ordenCompra}.pdf`,
            pdf_tamano_bytes: 1000,
            pdf_sha256: 'a'.repeat(64),
          }
        : {}),
      ...marcas(),
    }),
    insertSql('purchase_order_lines', {
      id: linea,
      purchase_order_id: ordenCompra,
      product_id: producto,
      descripcion: 'BUJE BRONCE 1"',
      cantidad,
      ...marcas(),
    }),
    // Una orden de compra nace con el PDF sin subir (trigger); se marca subido después.
    ...(conPdf && subido
      ? [
          env.DB.prepare(
            'UPDATE purchase_orders SET pdf_subido = 1, pdf_subido_at = ? WHERE id = ?',
          ).bind(new Date().toISOString(), ordenCompra),
        ]
      : []),
  ]);
  return { ordenCompra, linea };
}

export function sentenciaAsignacion(
  linea: string,
  orden: string,
  cantidad: number,
  asignadaPor: string,
  id: string = uuidv7(),
): D1PreparedStatement {
  return insertSql('po_allocations', {
    id,
    line_id: linea,
    order_id: orden,
    cantidad,
    asignada_por: asignadaPor,
    ...marcas(),
  });
}

/** Saldo de una etapa (vista `stage_balance`). */
export async function saldo(orden: string, etapa: Etapa) {
  return fila<{ entradas: number; buenas: number; detenidas: number; en_proceso: number }>(
    'SELECT entradas, buenas, detenidas, en_proceso FROM stage_balance WHERE order_id = ? AND etapa = ?',
    orden,
    etapa,
  );
}

/** Lleva la orden por toda su ruta hasta recibir `recibidas` (sin novedades). */
export async function completarRuta(
  orden: string,
  ruta: Ruta,
  recibidas: number,
  supervisor: string,
  coordinador: string,
): Promise<void> {
  for (const etapa of ruta.split(',') as Etapa[]) {
    await producir(orden, etapa, recibidas, supervisor);
  }
  await reportar(orden, 'recepcion', 'avance', recibidas, coordinador);
}

/** UPDATE de cierre condicionado (ADR 0036): lo hace el dominio; el trigger lo verifica. */
export function sentenciaCerrar(orden: string): D1PreparedStatement {
  const t = ahora();
  return env.DB.prepare(
    `UPDATE mfg_orders SET estado = 'cerrada', cerrada_at = ?, version = version + 1, updated_at = ?
     WHERE id = ? AND estado = 'abierta'`,
  ).bind(t, t, orden);
}
