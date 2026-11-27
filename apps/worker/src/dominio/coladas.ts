// Coladas (v2.2, ADR 0045, 0046): carga al horno con chatarra, retorno y aleaciones, y las órdenes
// de producción que se vaciaron en ella (muchos a muchos). La registra el supervisor
// (`produccion.reportar`), también sin conexión por el outbox (`colada.registrar`, idempotente por
// `id`). Una colada es de una sola familia de material y sus órdenes deben ser de esa familia, estar
// abiertas, llevar fundición en la ruta y tener el peso del producto.
//
// Las cifras (bruto, neto, eficiencia, reparto del bruto) son derivadas: no se guardan. Los triggers
// de la migración 0016 son la defensa en profundidad (familia, orden abierta, neto ≤ bruto).

import {
  calcularColada,
  type Colada,
  EFICIENCIA_PLAUSIBLE_MAX_PCT,
  EFICIENCIA_PLAUSIBLE_MIN_PCT,
  type FamiliaMaterial,
  LIMITE_PAGINA_DEFECTO,
  type ListaColadas,
  type ListarColadasQuery,
  type OrdenDeColadaDetalle,
  type RegistrarColada,
  type ResultadoColada,
  tienePermiso,
} from '@catmetal/shared';
import {
  nuevaMarca,
  porMarca,
  sentenciaAuditoriaCondicional,
  sentenciaDependiente,
  MARCADOR_CONDICION,
} from '../auditoria/auditar';
import { ErrorApi } from '../errores';
import type { Contexto } from './contexto';
import { planSinCambios, type PlanDeEscritura } from './plan';

/** Código del aviso de eficiencia fuera del rango plausible (no bloquea el registro). */
export const ADVERTENCIA_EFICIENCIA_FUERA_DE_RANGO = 'EFICIENCIA_FUERA_DE_RANGO';

interface FilaColada {
  id: string;
  fecha_hora: string;
  familia: FamiliaMaterial;
  chatarra_kg: number;
  retorno_kg: number;
  aleaciones_kg: number;
  registrada_por: string;
  version: number;
  created_at: string;
  updated_at: string;
}

interface FilaOrdenDeColada {
  id: string;
  heat_id: string;
  order_id: string;
  piezas: number;
  codigo: string;
  product_id: string;
  producto_codigo: string;
  producto_descripcion: string;
  peso_kg: number | null;
  cliente: string | null;
}

const COLUMNAS_COLADA =
  'h.id, h.fecha_hora, h.familia, h.chatarra_kg, h.retorno_kg, h.aleaciones_kg, h.registrada_por, h.version, h.created_at, h.updated_at';

const SELECT_ORDENES_DE_COLADA = `SELECT x.id, x.heat_id, x.order_id, x.piezas, o.codigo, o.product_id,
    o.producto_codigo, o.producto_descripcion, o.producto_peso_kg AS peso_kg,
    (SELECT po.cliente FROM purchase_orders AS po WHERE po.id = o.purchase_order_id) AS cliente
  FROM heat_orders AS x JOIN mfg_orders AS o ON o.id = x.order_id`;

/** Arma la colada con sus cifras derivadas a partir de las filas guardadas. */
export function coladaDe(fila: FilaColada, ordenes: readonly FilaOrdenDeColada[]): Colada {
  const calculo = calcularColada(
    fila.chatarra_kg,
    fila.retorno_kg,
    fila.aleaciones_kg,
    ordenes.map((o) => ({ order_id: o.order_id, piezas: o.piezas, peso_kg: o.peso_kg ?? 0 })),
  );
  const detalle: OrdenDeColadaDetalle[] = ordenes.map((o, i) => ({
    id: o.id,
    order_id: o.order_id,
    codigo: o.codigo,
    product_id: o.product_id,
    producto_codigo: o.producto_codigo,
    producto_descripcion: o.producto_descripcion,
    cliente: o.cliente,
    piezas: o.piezas,
    peso_kg: o.peso_kg ?? 0,
    neto_kg: calculo.filas[i]?.neto_kg ?? 0,
    bruto_asignado_kg: calculo.filas[i]?.bruto_asignado_kg ?? 0,
  }));
  return {
    id: fila.id,
    fecha_hora: fila.fecha_hora,
    familia: fila.familia,
    chatarra_kg: fila.chatarra_kg,
    retorno_kg: fila.retorno_kg,
    aleaciones_kg: fila.aleaciones_kg,
    bruto_kg: calculo.bruto_kg,
    neto_kg: calculo.neto_kg,
    eficiencia_pct: calculo.eficiencia_pct,
    diferencia_kg: calculo.diferencia_kg,
    fuera_de_rango: calculo.fuera_de_rango,
    registrada_por: fila.registrada_por,
    version: fila.version,
    created_at: fila.created_at,
    updated_at: fila.updated_at,
    ordenes: detalle,
  };
}

/** Lee una colada con sus órdenes, o `null` si no existe. */
export async function leerColada(db: D1Database, id: string): Promise<Colada | null> {
  const fila = await db
    .prepare(`SELECT ${COLUMNAS_COLADA} FROM heats AS h WHERE h.id = ?`)
    .bind(id)
    .first<FilaColada>();
  if (fila === null) {
    return null;
  }
  const { results } = await db
    .prepare(`${SELECT_ORDENES_DE_COLADA} WHERE x.heat_id = ? ORDER BY x.id`)
    .bind(id)
    .all<FilaOrdenDeColada>();
  return coladaDe(fila, results);
}

function advertenciasDe(colada: Colada): string[] {
  return colada.fuera_de_rango ? [ADVERTENCIA_EFICIENCIA_FUERA_DE_RANGO] : [];
}

interface OrdenValidada {
  id: string;
  codigo: string;
  estado: string;
  ruta: string;
  peso_kg: number | null;
  familia: FamiliaMaterial | null;
  product_id: string;
  producto_codigo: string;
  producto_descripcion: string;
  cliente: string | null;
}

/** `POST /heats` y mutación `colada.registrar`. */
export async function registrarColada(
  ctx: Contexto,
  entrada: RegistrarColada,
): Promise<PlanDeEscritura<ResultadoColada>> {
  if (!tienePermiso(ctx.actor.rol, 'produccion.reportar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }

  // Idempotencia por `id` (ADR 0034): la misma colada del mismo autor y con los mismos datos
  // responde sin escribir; si los datos difieren, es un id repetido.
  const previa = await leerColada(ctx.db, entrada.id);
  if (previa !== null) {
    const mismasOrdenes =
      previa.ordenes.length === entrada.ordenes.length &&
      entrada.ordenes.every((o) =>
        previa.ordenes.some(
          (p) => p.id === o.id && p.order_id === o.order_id && p.piezas === o.piezas,
        ),
      );
    const igual =
      previa.registrada_por === ctx.actor.id &&
      previa.fecha_hora === entrada.fecha_hora &&
      previa.familia === entrada.familia &&
      previa.chatarra_kg === entrada.chatarra_kg &&
      previa.retorno_kg === entrada.retorno_kg &&
      previa.aleaciones_kg === entrada.aleaciones_kg &&
      mismasOrdenes;
    if (!igual) {
      throw new ErrorApi('ID_DUPLICADO', { entidad: 'heats', campos: ['id'] });
    }
    return planSinCambios({
      colada: previa,
      advertencias: advertenciasDe(previa),
      ya_registrada: true,
    });
  }
  const repetido = await ctx.db
    .prepare('SELECT 1 AS x FROM heat_orders WHERE id IN (SELECT value FROM json_each(?)) LIMIT 1')
    .bind(JSON.stringify(entrada.ordenes.map((o) => o.id)))
    .first();
  if (repetido !== null) {
    throw new ErrorApi('ID_DUPLICADO', { entidad: 'heat_orders', campos: ['id'] });
  }

  // Las órdenes: existen, están abiertas, llevan fundición, tienen peso y son de la familia.
  const { results: ordenes } = await ctx.db
    .prepare(
      `SELECT o.id, o.codigo, o.estado, o.ruta, o.producto_peso_kg AS peso_kg, p.familia, o.product_id,
         o.producto_codigo, o.producto_descripcion,
         (SELECT po.cliente FROM purchase_orders AS po WHERE po.id = o.purchase_order_id) AS cliente
       FROM mfg_orders AS o JOIN products AS p ON p.id = o.product_id
       WHERE o.id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(entrada.ordenes.map((o) => o.order_id)))
    .all<OrdenValidada>();
  const porId = new Map(ordenes.map((o) => [o.id, o]));
  for (const pedida of entrada.ordenes) {
    const orden = porId.get(pedida.order_id);
    if (orden === undefined) {
      throw new ErrorApi('NO_ENCONTRADO', { campo: 'order_id', order_id: pedida.order_id });
    }
    if (orden.estado !== 'abierta') {
      throw new ErrorApi('ORDEN_CERRADA', { codigo: orden.codigo });
    }
    if (!orden.ruta.split(',').includes('fundicion')) {
      throw new ErrorApi('COLADA_ORDEN_SIN_FUNDICION', { codigo: orden.codigo });
    }
    if (orden.peso_kg === null) {
      throw new ErrorApi('PESO_PRODUCTO_NO_DEFINIDO', { codigo: orden.codigo });
    }
    if (orden.familia !== entrada.familia) {
      throw new ErrorApi('FAMILIA_NO_COINCIDE', {
        codigo: orden.codigo,
        familia_orden: orden.familia,
        familia_colada: entrada.familia,
      });
    }
  }

  const calculo = calcularColada(
    entrada.chatarra_kg,
    entrada.retorno_kg,
    entrada.aleaciones_kg,
    entrada.ordenes.map((o) => ({
      order_id: o.order_id,
      piezas: o.piezas,
      peso_kg: porId.get(o.order_id)?.peso_kg ?? 0,
    })),
  );
  if (calculo.excede) {
    throw new ErrorApi('NETO_EXCEDE_BRUTO', {
      bruto_kg: calculo.bruto_kg,
      neto_kg: calculo.neto_kg,
    });
  }

  const marca = nuevaMarca();
  const aplicada = porMarca('heats', { id: entrada.id }, marca);
  const sentencias: D1PreparedStatement[] = [
    ctx.db
      .prepare(
        `INSERT INTO heats (id, fecha_hora, familia, chatarra_kg, retorno_kg, aleaciones_kg,
           registrada_por, client_created_at, server_received_at, version, created_at, updated_at,
           escritura_id)
         VALUES (?,?,?,?,?,?,?,?,?,1,?,?,?)`,
      )
      .bind(
        entrada.id,
        entrada.fecha_hora,
        entrada.familia,
        entrada.chatarra_kg,
        entrada.retorno_kg,
        entrada.aleaciones_kg,
        ctx.actor.id,
        entrada.client_created_at,
        ctx.ahora,
        ctx.ahora,
        ctx.ahora,
        marca,
      ),
    sentenciaAuditoriaCondicional(
      ctx.db,
      {
        entidad: 'heats',
        entidad_id: entrada.id,
        accion: 'colada.registrar',
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        despues: {
          id: entrada.id,
          fecha_hora: entrada.fecha_hora,
          familia: entrada.familia,
          chatarra_kg: entrada.chatarra_kg,
          retorno_kg: entrada.retorno_kg,
          aleaciones_kg: entrada.aleaciones_kg,
          registrada_por: ctx.actor.id,
          client_created_at: entrada.client_created_at,
          server_received_at: ctx.ahora,
          version: 1,
          created_at: ctx.ahora,
          updated_at: ctx.ahora,
        },
        client_at: entrada.client_created_at,
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      },
      aplicada,
    ),
  ];
  for (const o of entrada.ordenes) {
    sentencias.push(
      sentenciaDependiente(
        ctx.db,
        `INSERT INTO heat_orders (id, heat_id, order_id, piezas, created_at, updated_at)
         SELECT ?, ?, ?, ?, ?, ? WHERE ${MARCADOR_CONDICION}`,
        [o.id, entrada.id, o.order_id, o.piezas, ctx.ahora, ctx.ahora],
        aplicada,
      ),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'heat_orders',
          entidad_id: o.id,
          accion: 'colada.orden',
          order_id: o.order_id,
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          despues: {
            id: o.id,
            heat_id: entrada.id,
            order_id: o.order_id,
            piezas: o.piezas,
            created_at: ctx.ahora,
            updated_at: ctx.ahora,
          },
          client_at: entrada.client_created_at,
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        aplicada,
      ),
    );
  }

  const colada = coladaDe(
    {
      id: entrada.id,
      fecha_hora: entrada.fecha_hora,
      familia: entrada.familia,
      chatarra_kg: entrada.chatarra_kg,
      retorno_kg: entrada.retorno_kg,
      aleaciones_kg: entrada.aleaciones_kg,
      registrada_por: ctx.actor.id,
      version: 1,
      created_at: ctx.ahora,
      updated_at: ctx.ahora,
    },
    entrada.ordenes.map((o) => {
      const orden = porId.get(o.order_id);
      return {
        id: o.id,
        heat_id: entrada.id,
        order_id: o.order_id,
        piezas: o.piezas,
        codigo: orden?.codigo ?? '',
        product_id: orden?.product_id ?? '',
        producto_codigo: orden?.producto_codigo ?? '',
        producto_descripcion: orden?.producto_descripcion ?? '',
        peso_kg: orden?.peso_kg ?? null,
        cliente: orden?.cliente ?? null,
      };
    }),
  );
  return {
    sentencias,
    principal: { indice: 0, cambiosEsperados: 1 },
    aplicada,
    respuesta: { colada, advertencias: advertenciasDe(colada), ya_registrada: false },
  };
}

/** Rango plausible, para los textos de ayuda de las pantallas. */
export const RANGO_PLAUSIBLE_PCT = {
  min: EFICIENCIA_PLAUSIBLE_MIN_PCT,
  max: EFICIENCIA_PLAUSIBLE_MAX_PCT,
} as const;

/** `GET /heats`: coladas del periodo (fecha de la colada, hora de Bogotá), de la más reciente a la más antigua. */
export async function listarColadas(
  db: D1Database,
  query: ListarColadasQuery,
): Promise<ListaColadas> {
  const limite = query.limite ?? LIMITE_PAGINA_DEFECTO;
  const { results } = await db
    .prepare(
      `SELECT ${COLUMNAS_COLADA} FROM heats AS h
       WHERE (?1 IS NULL OR h.id < ?1)
         AND (?2 IS NULL OR date(h.fecha_hora, '-5 hours') >= ?2)
         AND (?3 IS NULL OR date(h.fecha_hora, '-5 hours') <= ?3)
         AND (?4 IS NULL OR h.familia = ?4)
       ORDER BY h.id DESC LIMIT ?5`,
    )
    .bind(
      query.cursor ?? null,
      query.desde ?? null,
      query.hasta ?? null,
      query.familia ?? null,
      limite + 1,
    )
    .all<FilaColada>();
  const pagina = results.slice(0, limite);
  const coladas: Colada[] = [];
  if (pagina.length > 0) {
    const ids = JSON.stringify(pagina.map((h) => h.id));
    const { results: filas } = await db
      .prepare(
        `${SELECT_ORDENES_DE_COLADA} WHERE x.heat_id IN (SELECT value FROM json_each(?)) ORDER BY x.id`,
      )
      .bind(ids)
      .all<FilaOrdenDeColada>();
    for (const h of pagina) {
      coladas.push(
        coladaDe(
          h,
          filas.filter((f) => f.heat_id === h.id),
        ),
      );
    }
  }
  const ultimo = pagina.at(-1);
  return {
    coladas,
    siguiente_cursor: results.length > limite && ultimo !== undefined ? ultimo.id : null,
  };
}
