// Correcciones auditadas del administrador (v2, ADR 0037; AR-06, AR-09; R11). La corrección es una
// fila inmutable con valor anterior, valor nuevo, quién y por qué. El INSERT dispara los triggers
// de la 0012 que validan (admin activo, valor anterior = actual → si no `CORRECCION_DESACTUALIZADA`,
// orden abierta, valor válido) y APLICAN el cambio a la fila corregida, pasando por sus triggers de
// inmutabilidad, conservación y asignación. Aquí solo se arma el batch: la corrección, su
// verificación, dos filas de auditoría (la corrección y el dato corregido) y el intento de cierre
// automático de la orden afectada y sus ancestros.

import {
  type CrearCorreccion,
  LIMITE_PAGINA_DEFECTO,
  type ListarCorreccionesQuery,
  uuidv7,
} from '@catmetal/shared';
import {
  nuevaMarca,
  porMarca,
  sentenciaAuditoriaCondicional,
  type TablaConMarca,
} from '../auditoria/auditar';
import { ErrorApi } from '../errores';
import { sentenciasDeCierre } from './cierre';
import type { Contexto } from './contexto';
import { sentenciasEstadoOrdenCompra } from './ordenes-compra';
import type { PlanDeEscritura } from './plan';

type FilaCorreccion = {
  id: string;
  entidad: string;
  entidad_id: string;
  campo: string;
  valor_anterior: string;
  valor_nuevo: string;
  motivo: string;
  corregido_por: string;
  order_id: string | null;
  created_at: string;
  updated_at: string;
};

const COLUMNAS_CORRECCION =
  'id, entidad, entidad_id, campo, valor_anterior, valor_nuevo, motivo, corregido_por, order_id, created_at, updated_at';

/** Tabla y SQL que dan la orden de la entidad corregida (o `NULL` en las líneas de compra). */
const ORDEN_DE_ENTIDAD: Readonly<Record<string, { tabla: TablaConMarca; sql: string }>> = {
  mfg_orders: {
    tabla: 'mfg_orders',
    sql: 'SELECT id AS order_id, NULL AS po_id FROM mfg_orders WHERE id = ?',
  },
  stage_reports: {
    tabla: 'stage_reports',
    sql: 'SELECT order_id, NULL AS po_id FROM stage_reports WHERE id = ?',
  },
  stage_incidents: {
    tabla: 'stage_incidents',
    sql: 'SELECT order_id, NULL AS po_id FROM stage_incidents WHERE id = ?',
  },
  // v2.2 (ADR 0045): las coladas no son de una sola orden; sus filas por orden sí.
  heats: {
    tabla: 'heats',
    sql: 'SELECT NULL AS order_id, NULL AS po_id FROM heats WHERE id = ?',
  },
  heat_orders: {
    tabla: 'heat_orders',
    sql: 'SELECT order_id, NULL AS po_id FROM heat_orders WHERE id = ?',
  },
  // `po_id` (v2.1, A5): la corrección puede cerrar o reabrir la orden de compra.
  purchase_order_lines: {
    tabla: 'purchase_order_lines',
    sql: 'SELECT NULL AS order_id, purchase_order_id AS po_id FROM purchase_order_lines WHERE id = ?',
  },
  po_allocations: {
    tabla: 'po_allocations',
    sql: `SELECT a.order_id AS order_id, l.purchase_order_id AS po_id
          FROM po_allocations AS a JOIN purchase_order_lines AS l ON l.id = a.line_id
          WHERE a.id = ?`,
  },
};

/** `POST /corrections`. */
export async function crearCorreccion(
  ctx: Contexto,
  entrada: CrearCorreccion,
): Promise<PlanDeEscritura<FilaCorreccion>> {
  const origen = ORDEN_DE_ENTIDAD[entrada.entidad];
  if (origen === undefined) {
    throw new ErrorApi('CORRECCION_INVALIDA');
  }
  const fila = await ctx.db
    .prepare(origen.sql)
    .bind(entrada.entidad_id)
    .first<{ order_id: string | null; po_id: string | null }>();
  if (fila === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  const orderId = fila.order_id;

  const id = uuidv7();
  const marca = nuevaMarca();
  const aplicada = porMarca('corrections', { id }, marca);
  const correccion: FilaCorreccion = {
    id,
    entidad: entrada.entidad,
    entidad_id: entrada.entidad_id,
    campo: entrada.campo,
    valor_anterior: entrada.valor_anterior,
    valor_nuevo: entrada.valor_nuevo,
    motivo: entrada.motivo,
    corregido_por: ctx.actor.id,
    order_id: orderId,
    created_at: ctx.ahora,
    updated_at: ctx.ahora,
  };
  const auditoriaBase = {
    actor_id: ctx.actor.id,
    device_id: ctx.deviceId,
    order_id: orderId,
    server_at: ctx.ahora,
    alerta_reloj: ctx.alertaReloj,
  };
  const sentencias: D1PreparedStatement[] = [
    ctx.db
      .prepare(
        `INSERT INTO corrections (${COLUMNAS_CORRECCION}, escritura_id)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .bind(
        correccion.id,
        correccion.entidad,
        correccion.entidad_id,
        correccion.campo,
        correccion.valor_anterior,
        correccion.valor_nuevo,
        correccion.motivo,
        correccion.corregido_por,
        correccion.order_id,
        ctx.ahora,
        ctx.ahora,
        marca,
      ),
    // Verificación (B11): `meta.changes` del INSERT incluye lo que escriben los triggers que aplican.
    ctx.db.prepare('SELECT 1 FROM corrections WHERE id = ? AND escritura_id = ?').bind(id, marca),
    sentenciaAuditoriaCondicional(
      ctx.db,
      {
        ...auditoriaBase,
        entidad: 'corrections',
        entidad_id: id,
        accion: 'correccion.crear',
        despues: { ...correccion },
      },
      aplicada,
    ),
    sentenciaAuditoriaCondicional(
      ctx.db,
      {
        ...auditoriaBase,
        entidad: origen.tabla,
        entidad_id: entrada.entidad_id,
        accion: 'correccion.aplicada',
        antes: { [entrada.campo]: soloValor(entrada.campo, entrada.valor_anterior) },
        despues: { [entrada.campo]: soloValor(entrada.campo, entrada.valor_nuevo) },
      },
      aplicada,
    ),
  ];
  if (orderId !== null) {
    sentencias.push(...(await sentenciasDeCierre(ctx, orderId)));
  }
  if (fila.po_id !== null) {
    // Una corrección que reduce una asignación (o cambia una línea) puede reabrir o cerrar la OC.
    sentencias.push(...sentenciasEstadoOrdenCompra(ctx, fila.po_id));
  }
  return {
    sentencias,
    principal: { indice: 1, filasEsperadas: 1 },
    aplicada,
    respuesta: correccion,
  };
}

/** Piezas como número en la auditoría; fechas y estados como texto. */
function soloValor(campo: string, valor: string): string | number {
  return ['cantidad', 'buenas', 'piezas', 'chatarra_kg', 'retorno_kg', 'aleaciones_kg'].includes(
    campo,
  )
    ? Number(valor)
    : valor;
}

/** `GET /corrections?orden=&cursor=&limite=`. */
export async function listarCorrecciones(
  db: D1Database,
  query: ListarCorreccionesQuery,
): Promise<{ correcciones: FilaCorreccion[]; siguiente_cursor: string | null }> {
  const limite = query.limite ?? LIMITE_PAGINA_DEFECTO;
  const { results } = await db
    .prepare(
      `SELECT ${COLUMNAS_CORRECCION} FROM corrections
       WHERE id > ?1 AND (?2 IS NULL OR order_id = ?2) ORDER BY id LIMIT ?3`,
    )
    .bind(query.cursor ?? '', query.orden ?? null, limite + 1)
    .all<FilaCorreccion>();
  const pagina = results.slice(0, limite);
  const ultimo = pagina.at(-1);
  return {
    correcciones: pagina,
    siguiente_cursor: results.length > limite && ultimo !== undefined ? ultimo.id : null,
  };
}
