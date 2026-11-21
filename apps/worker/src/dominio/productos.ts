// Catálogo de productos (v2, ADR 0030 y 0035). Lo gestiona el coordinador de logística (y el
// admin). Nunca se borra un producto: se desactiva. Concurrencia optimista por `version` (el
// trigger `products_version` exige +1); el código se normaliza en el contrato compartido.

import {
  type CrearProducto,
  type EditarProducto,
  LIMITE_PAGINA_DEFECTO,
  type ListaProductos,
  type ListarProductosQuery,
  type Producto,
  uuidv7,
} from '@catmetal/shared';
import {
  nuevaMarca,
  porMarca,
  sentenciaAuditoria,
  sentenciaAuditoriaCondicional,
} from '../auditoria/auditar';
import { ErrorApi } from '../errores';
import type { Contexto } from './contexto';
import type { PlanDeEscritura } from './plan';

export const COLUMNAS_PRODUCTO =
  'id, codigo, cliente, descripcion, material, peso_kg, ruta_habitual, activo, version, creado_por, created_at, updated_at';

export interface FilaProducto extends Omit<Producto, 'activo'> {
  activo: number;
}

export function productoDe(fila: FilaProducto): Producto {
  return { ...fila, activo: fila.activo === 1 };
}

/** Escapa `%`, `_` y `\` para usar el texto como subcadena en un `LIKE ... ESCAPE '\'`. */
export function escaparLike(texto: string): string {
  return texto.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export async function buscarProducto(db: D1Database, id: string): Promise<FilaProducto | null> {
  return db
    .prepare(`SELECT ${COLUMNAS_PRODUCTO} FROM products WHERE id = ?`)
    .bind(id)
    .first<FilaProducto>();
}

/** `GET /products`: cursor sobre el id, búsqueda `q` por código, cliente o descripción. */
export async function listarProductos(
  db: D1Database,
  query: ListarProductosQuery,
): Promise<ListaProductos> {
  const limite = query.limite ?? LIMITE_PAGINA_DEFECTO;
  const activo = query.activo === undefined ? null : query.activo ? 1 : 0;
  const patron = query.q === undefined ? null : `%${escaparLike(query.q.toUpperCase())}%`;
  const { results } = await db
    .prepare(
      `SELECT ${COLUMNAS_PRODUCTO} FROM products
       WHERE id > ?1 AND (?2 IS NULL OR activo = ?2)
         AND (?3 IS NULL OR upper(codigo) LIKE ?3 ESCAPE '\\' OR upper(cliente) LIKE ?3 ESCAPE '\\'
              OR upper(descripcion) LIKE ?3 ESCAPE '\\')
       ORDER BY id LIMIT ?4`,
    )
    .bind(query.cursor ?? '', activo, patron, limite + 1)
    .all<FilaProducto>();
  const pagina = results.slice(0, limite);
  const ultimo = pagina.at(-1);
  return {
    productos: pagina.map(productoDe),
    siguiente_cursor: results.length > limite && ultimo !== undefined ? ultimo.id : null,
  };
}

/** `POST /products`. El código es único: si se repite, el batch falla y se traduce a 409. */
export function crearProducto(ctx: Contexto, entrada: CrearProducto): PlanDeEscritura<Producto> {
  const fila: FilaProducto = {
    id: uuidv7(),
    codigo: entrada.codigo,
    cliente: entrada.cliente,
    descripcion: entrada.descripcion,
    material: entrada.material,
    peso_kg: entrada.peso_kg,
    ruta_habitual: entrada.ruta_habitual,
    activo: 1,
    version: 1,
    creado_por: ctx.actor.id,
    created_at: ctx.ahora,
    updated_at: ctx.ahora,
  };
  return {
    sentencias: [
      ctx.db
        .prepare(`INSERT INTO products (${COLUMNAS_PRODUCTO}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(
          fila.id,
          fila.codigo,
          fila.cliente,
          fila.descripcion,
          fila.material,
          fila.peso_kg,
          fila.ruta_habitual,
          1,
          1,
          fila.creado_por,
          ctx.ahora,
          ctx.ahora,
        ),
      sentenciaAuditoria(ctx.db, {
        entidad: 'products',
        entidad_id: fila.id,
        accion: 'producto.crear',
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        despues: { ...fila },
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      }),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    respuesta: productoDe(fila),
  };
}

/**
 * `PATCH /products/:id`. Si la `version` enviada no es la vigente → 409 `CONFLICTO` sin escribir.
 * El UPDATE se guarda con la versión y la marca leídas (ADR 0028); la auditoría, con la marca.
 */
export async function editarProducto(
  ctx: Contexto,
  id: string,
  entrada: EditarProducto,
): Promise<PlanDeEscritura<Producto>> {
  const leido = await ctx.db
    .prepare(`SELECT ${COLUMNAS_PRODUCTO}, escritura_id FROM products WHERE id = ?`)
    .bind(id)
    .first<FilaProducto & { escritura_id: string | null }>();
  if (leido === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  const { escritura_id: marcaPrevia, ...actual } = leido;
  if (entrada.version !== actual.version) {
    throw new ErrorApi('CONFLICTO', { version_actual: actual.version });
  }
  const marca = nuevaMarca();
  const aplicada = porMarca('products', { id }, marca);
  const nuevo: FilaProducto = {
    ...actual,
    codigo: entrada.codigo ?? actual.codigo,
    cliente: entrada.cliente ?? actual.cliente,
    descripcion: entrada.descripcion ?? actual.descripcion,
    material: entrada.material ?? actual.material,
    peso_kg: entrada.peso_kg === undefined ? actual.peso_kg : entrada.peso_kg,
    ruta_habitual:
      entrada.ruta_habitual === undefined ? actual.ruta_habitual : entrada.ruta_habitual,
    activo: entrada.activo === undefined ? actual.activo : entrada.activo ? 1 : 0,
    version: actual.version + 1,
    updated_at: ctx.ahora,
  };
  return {
    sentencias: [
      ctx.db
        .prepare(
          `UPDATE products SET codigo = ?, cliente = ?, descripcion = ?, material = ?, peso_kg = ?,
             ruta_habitual = ?, activo = ?, version = ?, updated_at = ?, escritura_id = ?
           WHERE id = ? AND version = ? AND escritura_id IS ?`,
        )
        .bind(
          nuevo.codigo,
          nuevo.cliente,
          nuevo.descripcion,
          nuevo.material,
          nuevo.peso_kg,
          nuevo.ruta_habitual,
          nuevo.activo,
          nuevo.version,
          ctx.ahora,
          marca,
          id,
          actual.version,
          marcaPrevia,
        ),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'products',
          entidad_id: id,
          accion: 'producto.editar',
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          antes: { ...actual },
          despues: { ...nuevo },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        aplicada,
      ),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    aplicada,
    respuesta: productoDe(nuevo),
  };
}
