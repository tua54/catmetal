// Importación de productos (v2, ADR 0035, enmendado por AR-04 y AR-13). El navegador del coordinador
// lee el archivo y manda filas JSON; el servidor REVALIDA todo y nunca confía en el cliente.
//
// Flujo: `POST /product-imports` crea un lote `validado` con la clasificación de cada fila (nueva,
// cambia, sin_cambios, error) → `GET /product-imports/:id` es la vista previa →
// `POST /product-imports/:id/aplicar` aplica TODO en un solo `db.batch()` con sentencias por
// conjuntos (atómico, idempotente y de pocas consultas, AR-04): la transición `validado → aplicado`
// es la sentencia principal y todo lo demás se condiciona a su marca (ADR 0028). Una fila cuyo
// producto cambió entre la vista previa y la aplicación queda `conflicto` y no se aplica.
//
// Solo se deduplican los lotes `validado` por huella (AR-13): la huella es el SHA-256 de las filas
// normalizadas, así que el mismo archivo no crea dos vistas previas pendientes.

import {
  type ClaseFilaImportacion,
  type CrearImportacion,
  type DetalleImportacion,
  type ErrorCampoImportacion,
  normalizarFilaProducto,
  type ProductoNormalizado,
  uuidv7,
} from '@catmetal/shared';
import {
  MARCADOR_CONDICION,
  nuevaMarca,
  porMarca,
  sentenciaAuditoriaCondicional,
  sentenciaDependiente,
} from '../auditoria/auditar';
import { ErrorApi } from '../errores';
import type { Contexto } from './contexto';
import { sha256Hex } from './evidencias';
import type { PlanDeEscritura } from './plan';

/** Filas por sentencia al guardar el lote (≈ 50 KB de JSON: lejos del tope de una sentencia de D1). */
const FILAS_POR_SENTENCIA = 250;
/** Códigos por consulta al leer los productos existentes. */
const CODIGOS_POR_CONSULTA = 500;

type FilaClasificada = {
  id: string;
  numero_fila: number;
  codigo: string | null;
  cliente: string | null;
  descripcion: string | null;
  material: string | null;
  peso_kg: number | null;
  clase: ClaseFilaImportacion;
  product_id: string | null;
  version_vista: number | null;
  errores_json: string | null;
  cambios_json: string | null;
};

interface ProductoExistente {
  id: string;
  codigo: string;
  cliente: string;
  descripcion: string;
  material: string;
  peso_kg: number | null;
  version: number;
}

const CAMPOS_COMPARABLES = ['cliente', 'descripcion', 'material', 'peso_kg'] as const;

function trozos<T>(lista: readonly T[], tamano: number): T[][] {
  const resultado: T[][] = [];
  for (let i = 0; i < lista.length; i += tamano) {
    resultado.push(lista.slice(i, i + tamano));
  }
  return resultado;
}

async function productosPorCodigo(
  db: D1Database,
  codigos: readonly string[],
): Promise<Map<string, ProductoExistente>> {
  const encontrados = new Map<string, ProductoExistente>();
  for (const grupo of trozos(codigos, CODIGOS_POR_CONSULTA)) {
    const { results } = await db
      .prepare(
        `SELECT id, codigo, cliente, descripcion, material, peso_kg, version FROM products
         WHERE codigo IN (SELECT value FROM json_each(?))`,
      )
      .bind(JSON.stringify(grupo))
      .all<ProductoExistente>();
    for (const producto of results) {
      encontrados.set(producto.codigo, producto);
    }
  }
  return encontrados;
}

/** Clasifica cada fila del archivo contra el catálogo y los códigos repetidos del propio archivo. */
async function clasificar(
  db: D1Database,
  entrada: CrearImportacion,
): Promise<{ filas: FilaClasificada[]; huella: string }> {
  const normalizadas = entrada.filas.map((fila) => ({
    fila,
    resultado: normalizarFilaProducto(fila),
  }));
  // Código repetido dentro del archivo: error en TODAS sus filas.
  const filasPorCodigo = new Map<string, number[]>();
  for (const { fila, resultado } of normalizadas) {
    if (resultado.ok) {
      const lista = filasPorCodigo.get(resultado.producto.codigo) ?? [];
      lista.push(fila.numero_fila);
      filasPorCodigo.set(resultado.producto.codigo, lista);
    }
  }
  const existentes = await productosPorCodigo(
    db,
    [...filasPorCodigo.keys()].filter((codigo) => (filasPorCodigo.get(codigo)?.length ?? 0) === 1),
  );

  const filas: FilaClasificada[] = normalizadas.map(({ fila, resultado }) => {
    const base = {
      id: uuidv7(),
      numero_fila: fila.numero_fila,
      product_id: null,
      version_vista: null,
      errores_json: null,
      cambios_json: null,
    };
    const conError = (errores: ErrorCampoImportacion[]): FilaClasificada => ({
      ...base,
      codigo: textoCrudo(fila.codigo),
      cliente: textoCrudo(fila.cliente),
      descripcion: textoCrudo(fila.descripcion),
      material: textoCrudo(fila.material),
      peso_kg: null,
      clase: 'error',
      errores_json: JSON.stringify(errores),
    });
    if (!resultado.ok) {
      return conError(resultado.errores);
    }
    const p: ProductoNormalizado = resultado.producto;
    const repetidas = filasPorCodigo.get(p.codigo) ?? [];
    if (repetidas.length > 1) {
      return {
        ...conError([
          {
            campo: 'codigo',
            mensaje: `El código está repetido en el archivo (filas ${repetidas.join(', ')}).`,
          },
        ]),
        codigo: p.codigo,
      };
    }
    const datos = {
      ...base,
      codigo: p.codigo,
      cliente: p.cliente,
      descripcion: p.descripcion,
      material: p.material,
      peso_kg: p.peso_kg,
    };
    const actual = existentes.get(p.codigo);
    if (actual === undefined) {
      return { ...datos, clase: 'nueva' };
    }
    const cambios: Record<string, { antes: unknown; despues: unknown }> = {};
    for (const campo of CAMPOS_COMPARABLES) {
      if (actual[campo] !== p[campo]) {
        cambios[campo] = { antes: actual[campo], despues: p[campo] };
      }
    }
    return Object.keys(cambios).length === 0
      ? { ...datos, clase: 'sin_cambios', product_id: actual.id, version_vista: actual.version }
      : {
          ...datos,
          clase: 'cambia',
          product_id: actual.id,
          version_vista: actual.version,
          cambios_json: JSON.stringify(cambios),
        };
  });

  const huella = await sha256Hex(
    new TextEncoder().encode(
      JSON.stringify(
        normalizadas.map(({ fila, resultado }) =>
          resultado.ok
            ? [
                resultado.producto.codigo,
                resultado.producto.cliente,
                resultado.producto.descripcion,
                resultado.producto.material,
                resultado.producto.peso_kg,
              ]
            : ['error', fila.numero_fila],
        ),
      ),
    ),
  );
  return { filas, huella };
}

/** Texto de una celda para mostrarlo en una fila con error (sin interpretarlo). */
function textoCrudo(celda: string | null): string | null {
  return celda === null ? null : celda.slice(0, 300);
}

const COLUMNAS_LOTE =
  'id, nombre_archivo, huella, estado, total_filas, nuevas, cambian, sin_cambios, errores, creado_por, aplicado_por, aplicado_at, created_at, updated_at';

/** Lote y filas de la vista previa (o del resultado de la aplicación). */
export async function detalleImportacion(db: D1Database, id: string): Promise<DetalleImportacion> {
  const lote = await db
    .prepare(`SELECT ${COLUMNAS_LOTE} FROM import_batches WHERE id = ?`)
    .bind(id)
    .first<DetalleImportacion['lote']>();
  if (lote === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  const { results } = await db
    .prepare(
      `SELECT id, batch_id, numero_fila, codigo, cliente, descripcion, material, peso_kg, clase,
              product_id, version_vista, errores_json, cambios_json
       FROM import_rows WHERE batch_id = ? ORDER BY numero_fila`,
    )
    .bind(id)
    .all<
      Omit<DetalleImportacion['filas'][number], 'errores' | 'cambios'> & {
        errores_json: string | null;
        cambios_json: string | null;
      }
    >();
  return {
    lote,
    filas: results.map(({ errores_json, cambios_json, ...fila }) => ({
      ...fila,
      errores:
        errores_json === null
          ? null
          : (JSON.parse(errores_json) as { campo: string; mensaje: string }[]),
      cambios:
        cambios_json === null
          ? null
          : (JSON.parse(cambios_json) as Record<string, { antes: unknown; despues: unknown }>),
    })),
  };
}

/**
 * `POST /product-imports`. Devuelve el lote `validado` ya existente si la huella coincide (no crea
 * otro); si no, crea el lote con la clasificación de cada fila.
 */
export async function crearImportacion(
  ctx: Contexto,
  entrada: CrearImportacion,
): Promise<PlanDeEscritura<{ lote_id: string; ya_existia: boolean }>> {
  const { filas, huella } = await clasificar(ctx.db, entrada);
  const previo = await ctx.db
    .prepare("SELECT id FROM import_batches WHERE huella = ? AND estado = 'validado'")
    .bind(huella)
    .first<{ id: string }>();
  if (previo !== null) {
    return { sentencias: [], principal: null, respuesta: { lote_id: previo.id, ya_existia: true } };
  }

  const conteo = (clase: ClaseFilaImportacion) => filas.filter((f) => f.clase === clase).length;
  const id = uuidv7();
  const marca = nuevaMarca();
  const aplicada = porMarca('import_batches', { id }, marca);
  const lote = {
    id,
    nombre_archivo: entrada.nombre_archivo,
    huella,
    estado: 'validado',
    total_filas: filas.length,
    nuevas: conteo('nueva'),
    cambian: conteo('cambia'),
    sin_cambios: conteo('sin_cambios'),
    errores: conteo('error'),
    creado_por: ctx.actor.id,
    aplicado_por: null,
    aplicado_at: null,
    created_at: ctx.ahora,
    updated_at: ctx.ahora,
  };
  const sentencias: D1PreparedStatement[] = [
    ctx.db
      .prepare(
        `INSERT INTO import_batches (${COLUMNAS_LOTE}, escritura_id)
         VALUES (?,?,?,'validado',?,?,?,?,?,?,NULL,NULL,?,?,?)`,
      )
      .bind(
        id,
        lote.nombre_archivo,
        huella,
        lote.total_filas,
        lote.nuevas,
        lote.cambian,
        lote.sin_cambios,
        lote.errores,
        lote.creado_por,
        ctx.ahora,
        ctx.ahora,
        marca,
      ),
    sentenciaAuditoriaCondicional(
      ctx.db,
      {
        entidad: 'import_batches',
        entidad_id: id,
        accion: 'importacion.validar',
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        despues: { ...lote },
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      },
      aplicada,
    ),
  ];
  // Las filas entran por conjuntos: pocas sentencias aunque el archivo tenga 5000 filas.
  for (const grupo of trozos(filas, FILAS_POR_SENTENCIA)) {
    sentencias.push(
      sentenciaDependiente(
        ctx.db,
        `INSERT INTO import_rows (id, batch_id, numero_fila, codigo, cliente, descripcion, material,
           peso_kg, clase, product_id, version_vista, errores_json, cambios_json, created_at,
           updated_at)
         SELECT json_extract(f.value, '$.id'), ?, json_extract(f.value, '$.numero_fila'),
           json_extract(f.value, '$.codigo'), json_extract(f.value, '$.cliente'),
           json_extract(f.value, '$.descripcion'), json_extract(f.value, '$.material'),
           json_extract(f.value, '$.peso_kg'), json_extract(f.value, '$.clase'),
           json_extract(f.value, '$.product_id'), json_extract(f.value, '$.version_vista'),
           json_extract(f.value, '$.errores_json'), json_extract(f.value, '$.cambios_json'), ?, ?
         FROM json_each(?) AS f WHERE ${MARCADOR_CONDICION}`,
        [id, ctx.ahora, ctx.ahora, JSON.stringify(grupo)],
        aplicada,
      ),
    );
  }
  return {
    sentencias,
    principal: { indice: 0, cambiosEsperados: 1 },
    aplicada,
    respuesta: { lote_id: id, ya_existia: false },
  };
}

const JSON_PRODUCTO = `json_object('id', p.id, 'codigo', p.codigo, 'cliente', p.cliente,
  'descripcion', p.descripcion, 'material', p.material, 'peso_kg', p.peso_kg,
  'ruta_habitual', p.ruta_habitual, 'activo', json(CASE WHEN p.activo = 1 THEN 'true' ELSE 'false' END),
  'version', p.version, 'creado_por', p.creado_por, 'created_at', p.created_at,
  'updated_at', p.updated_at)`;

/** UUID con forma de v4 generado en SQL (las filas de auditoría por conjuntos no pasan por JS). */
const UUID_SQL = `lower(substr(hex(randomblob(4)),1,8) || '-' || substr(hex(randomblob(2)),1,4) || '-4' ||
  substr(hex(randomblob(2)),2,3) || '-a' || substr(hex(randomblob(2)),2,3) || '-' || hex(randomblob(6)))`;

/** `POST /product-imports/:id/aplicar`. Ya aplicado → sin cambios (idempotente). */
export async function aplicarImportacion(
  ctx: Contexto,
  id: string,
): Promise<PlanDeEscritura<{ lote_id: string; ya_aplicado: boolean }>> {
  const lote = await ctx.db
    .prepare('SELECT estado, nuevas, cambian FROM import_batches WHERE id = ?')
    .bind(id)
    .first<{ estado: string; nuevas: number; cambian: number }>();
  if (lote === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  if (lote.estado === 'aplicado') {
    return { sentencias: [], principal: null, respuesta: { lote_id: id, ya_aplicado: true } };
  }
  const { results: nuevas } = await ctx.db
    .prepare(
      "SELECT id FROM import_rows WHERE batch_id = ? AND clase = 'nueva' ORDER BY numero_fila",
    )
    .bind(id)
    .all<{ id: string }>();

  const marcaLote = nuevaMarca();
  const aplicadaLote = porMarca('import_batches', { id }, marcaLote);
  const marcaNuevos = nuevaMarca();
  const marcaCambios = nuevaMarca();
  const auditar = (accion: string, marcaProductos: string, sqlProductos: string) =>
    sentenciaDependiente(
      ctx.db,
      `INSERT INTO audit_log (id, entidad, entidad_id, accion, order_id, actor_id, device_id,
         datos_antes, datos_despues, client_at, server_at, alerta_reloj, created_at, updated_at)
       SELECT ${UUID_SQL}, 'products', p.id, ?, NULL, ?, ?, ${sqlProductos}, ${JSON_PRODUCTO}, NULL,
         ?, ?, ?, ?
       FROM products AS p ${accion === 'producto.importar_editar' ? 'JOIN import_rows AS r ON r.product_id = p.id AND r.batch_id = ?' : ''}
       WHERE p.escritura_id = ? AND ${MARCADOR_CONDICION}`,
      [
        accion,
        ctx.actor.id,
        ctx.deviceId,
        ctx.ahora,
        ctx.alertaReloj ? 1 : 0,
        ctx.ahora,
        ctx.ahora,
        ...(accion === 'producto.importar_editar' ? [id] : []),
        marcaProductos,
      ],
      aplicadaLote,
    );

  const sentencias: D1PreparedStatement[] = [
    // 0. Principal: el lote pasa a aplicado una sola vez.
    ctx.db
      .prepare(
        `UPDATE import_batches
         SET estado = 'aplicado', aplicado_por = ?, aplicado_at = ?, updated_at = ?, escritura_id = ?
         WHERE id = ? AND estado = 'validado'`,
      )
      .bind(ctx.actor.id, ctx.ahora, ctx.ahora, marcaLote, id),
    sentenciaAuditoriaCondicional(
      ctx.db,
      {
        entidad: 'import_batches',
        entidad_id: id,
        accion: 'importacion.aplicar',
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        antes: { estado: 'validado' },
        despues: { estado: 'aplicado', aplicado_por: ctx.actor.id, aplicado_at: ctx.ahora },
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      },
      aplicadaLote,
    ),
    // 1. Conflictos (AR-04): el producto cambió, o apareció uno con el mismo código, desde la vista
    //    previa. Van ANTES de escribir: las filas en conflicto no se aplican.
    sentenciaDependiente(
      ctx.db,
      `UPDATE import_rows SET clase = 'conflicto', updated_at = ?
       WHERE batch_id = ?
         AND ((clase = 'cambia' AND NOT EXISTS (
                SELECT 1 FROM products AS p
                WHERE p.id = import_rows.product_id AND p.version = import_rows.version_vista))
              OR (clase = 'nueva' AND EXISTS (
                SELECT 1 FROM products AS p WHERE p.codigo = import_rows.codigo)))
         AND ${MARCADOR_CONDICION}`,
      [ctx.ahora, id],
      aplicadaLote,
    ),
  ];
  // 2. Productos nuevos: los ids los genera JS (UUID v7) y SQL los une con sus filas.
  for (const grupo of trozos(nuevas, FILAS_POR_SENTENCIA)) {
    const pares = grupo.map((fila) => ({ rid: fila.id, pid: uuidv7() }));
    sentencias.push(
      sentenciaDependiente(
        ctx.db,
        `INSERT INTO products (id, codigo, cliente, descripcion, material, peso_kg, ruta_habitual,
           activo, version, creado_por, created_at, updated_at, escritura_id)
         SELECT json_extract(m.value, '$.pid'), r.codigo, r.cliente, r.descripcion, r.material,
           r.peso_kg, NULL, 1, 1, ?, ?, ?, ?
         FROM json_each(?) AS m JOIN import_rows AS r ON r.id = json_extract(m.value, '$.rid')
         WHERE r.batch_id = ? AND r.clase = 'nueva' AND ${MARCADOR_CONDICION}`,
        [ctx.actor.id, ctx.ahora, ctx.ahora, marcaNuevos, JSON.stringify(pares), id],
        aplicadaLote,
      ),
    );
  }
  sentencias.push(
    auditar('producto.importar_crear', marcaNuevos, 'NULL'),
    // 3. Productos que cambian, solo si siguen en la versión de la vista previa.
    sentenciaDependiente(
      ctx.db,
      `UPDATE products
       SET cliente = r.cliente, descripcion = r.descripcion, material = r.material,
           peso_kg = r.peso_kg, version = products.version + 1, updated_at = ?, escritura_id = ?
       FROM import_rows AS r
       WHERE r.batch_id = ? AND r.clase = 'cambia' AND r.product_id = products.id
         AND products.version = r.version_vista AND ${MARCADOR_CONDICION}`,
      [ctx.ahora, marcaCambios, id],
      aplicadaLote,
    ),
    // Antes = los valores que cambiaron (de la vista previa) y la versión anterior.
    auditar(
      'producto.importar_editar',
      marcaCambios,
      `json_patch(json_object('version', p.version - 1),
         COALESCE((SELECT json_group_object(c.key, json_extract(c.value, '$.antes'))
                   FROM json_each(r.cambios_json) AS c), '{}'))`,
    ),
  );
  return {
    sentencias,
    principal: { indice: 0, cambiosEsperados: 1 },
    aplicada: aplicadaLote,
    respuesta: { lote_id: id, ya_aplicado: false },
  };
}
