// Rutas de la v3 montadas en la raíz de `/api/v1` (ADR 0051–0060): requerimiento, consolidado,
// inventario, asignación al cliente, devoluciones, catálogos, costos e interruptores de etapa.

import {
  ajustarLineaSchema,
  anularDevolucionSchema,
  anularLineaSchema,
  asignarClienteSchema,
  catalogoItemSchema,
  costoProduccionSchema,
  crearDevolucionGrupoSchema,
  crearDevolucionSchema,
  crearLineasSchema,
  eventoUsoSchema,
  consolidadoDiarioQuerySchema,
  MAX_EVIDENCIA_BYTES,
  uuidV7Schema,
  diaBogota,
  importarRequerimientoSchema,
  diaQuerySchema,
  idParamSchema,
  imprimirLineasSchema,
  interruptorEtapaSchema,
  lineasQuerySchema,
  salidaEtapaSchema,
  clasificarProductoSchema,
  tienePermiso,
} from '@catmetal/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import {
  cambiarInterruptor,
  crearCosto,
  guardarItemCatalogo,
  listarCatalogos,
  listarCostos,
  listarInterruptores,
  clasificarProducto,
} from '../dominio/catalogos-v3';
import {
  anularDevolucion,
  asignarCliente,
  crearDevolucion,
  inventario,
  anularDevolucionCompleta,
  clientesConEntregas,
  crearDevolucionGrupo,
  disponiblesParaDevolver,
  disponiblesPorCliente,
  listarDevoluciones,
  planEvidenciaDevolucion,
  tipoEvidenciaDevolucion,
} from '../dominio/cliente';
import { contextoDesdeHono } from '../dominio/contexto';
import { leerCuerpoLimitado, tipoDeContenido } from '../dominio/evidencias';
import { ErrorApi } from '../errores';
import { indicadorDelDia, indicadorDevoluciones, informeV3 } from '../dominio/informes-v3';
import { consolidadoDiario, importarRequerimiento } from '../dominio/requerimiento-excel';
import { flujoDeEtapas, registrarSalidaEtapa } from '../dominio/etapas-v3';
import { ejecutarPlan } from '../dominio/plan';
import {
  ajustarLinea,
  anularLinea,
  consolidado,
  crearLineas,
  imprimirLineas,
  listarLineas,
} from '../dominio/requerimiento';
import { sentenciaAuditoriaDeUso } from '../auditoria/auditar';
import { autenticar, requierePermiso } from '../middleware/autenticar';
import type { AppEnv } from '../tipos';
import { validar } from '../validacion';

const rangoQuery = z.object({ desde: z.iso.date().optional(), hasta: z.iso.date().optional() });
const informeQuery = rangoQuery.extend({
  familia: z.enum(['nodular', 'gris', 'aceros']).optional(),
  clase: z.string().trim().min(1).max(60).optional(),
  cuba: z.string().trim().min(1).max(60).optional(),
  producto: z.string().trim().min(1).max(80).optional(),
});
const devolucionesQuery = rangoQuery.extend({
  cliente: z.string().trim().min(1).max(120).optional(),
});
const etapaParam = z.object({
  etapa: z.enum(['ingenieria', 'fundicion', 'mecanizado', 'alistamiento']),
});
const consolidadoQuery = z.object({
  familia: z.enum(['nodular', 'gris', 'aceros']).optional(),
  clase: z.string().max(60).optional(),
});

export function crearRutasV3(): Hono<AppEnv> {
  const r = new Hono<AppEnv>();
  // Montada en la raíz: la autenticación va por prefijo para no tocar las rutas de otros módulos.
  for (const prefijo of ['req-lines', 'returns', 'stage-switches']) {
    r.use(`/${prefijo}`, autenticar);
    r.use(`/${prefijo}/*`, autenticar);
  }
  for (const ruta of [
    '/consolidated',
    '/pour-products',
    '/usage-events',
    '/inventory',
    '/po-assignments',
    '/catalogs',
    '/costs',
  ]) {
    r.use(ruta, autenticar);
  }

  // Requerimiento (coordinador; el administrador lo lee).
  r.post(
    '/req-lines',
    requierePermiso('ordenes_produccion.gestionar'),
    validar('json', crearLineasSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      const cuerpo = c.req.valid('json');
      const res = await ejecutarPlan(
        ctx.db,
        await crearLineas(ctx, cuerpo.lineas, 'normal', null, cuerpo.orden_codigo),
      );
      return c.json(res, res.ya_registradas ? 200 : 201);
    },
  );
  r.get(
    '/req-lines',
    requierePermiso('ordenes_compra.ver'),
    validar('query', lineasQuerySchema),
    async (c) =>
      c.json(await listarLineas(c.env.DB, contextoDesdeHono(c).ahora, c.req.valid('query'))),
  );
  r.patch(
    '/req-lines/:id',
    requierePermiso('ordenes_produccion.gestionar'),
    validar('param', idParamSchema),
    validar('json', ajustarLineaSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      await ejecutarPlan(
        ctx.db,
        await ajustarLinea(ctx, c.req.valid('param').id, c.req.valid('json')),
      );
      return c.json({ ok: true });
    },
  );
  r.post(
    '/req-lines/:id/cancel',
    requierePermiso('ordenes_produccion.gestionar'),
    validar('param', idParamSchema),
    validar('json', anularLineaSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      await ejecutarPlan(
        ctx.db,
        await anularLinea(ctx, c.req.valid('param').id, c.req.valid('json').motivo),
      );
      return c.json({ ok: true });
    },
  );
  r.post(
    '/req-lines/import',
    requierePermiso('ordenes_produccion.gestionar'),
    validar('json', importarRequerimientoSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      const cuerpo = c.req.valid('json');
      const res = await ejecutarPlan(
        ctx.db,
        await importarRequerimiento(ctx, cuerpo.filas, cuerpo.confirmar),
      );
      return c.json(res, res.creadas > 0 ? 201 : 200);
    },
  );
  r.post(
    '/req-lines/print',
    requierePermiso('ordenes_produccion.gestionar'),
    validar('json', imprimirLineasSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      const cuerpo = c.req.valid('json');
      return c.json(await imprimirLineas(ctx, cuerpo.formato, cuerpo.copia_de_lote));
    },
  );

  // v3.5 (J10, I9): cualquier usuario autenticado registra su Imprimir Pantalla, impresión o descarga.
  r.post('/usage-events', validar('json', eventoUsoSchema), async (c) => {
    const ctx = contextoDesdeHono(c);
    const e = c.req.valid('json');
    await ctx.db.batch([
      sentenciaAuditoriaDeUso(ctx.db, {
        ...e,
        detalle: e.detalle ?? null,
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      }),
    ]);
    return c.json({ registrado: true }, 201);
  });

  // v3.5 (I3): productos activos de una familia (cualquier clase) para «Agregar producto» en la colada.
  r.get(
    '/pour-products',
    requierePermiso('produccion.ver'),
    validar('query', z.object({ familia: z.enum(['nodular', 'gris', 'aceros']) })),
    async (c) => {
      const { results } = await c.env.DB.prepare(
        `SELECT id AS product_id, codigo, descripcion, familia3 AS familia, clase, peso_kg
         FROM products WHERE activo = 1 AND familia3 = ? AND peso_kg IS NOT NULL ORDER BY codigo`,
      )
        .bind(c.req.valid('query').familia)
        .all();
      return c.json(results);
    },
  );

  // Consolidado: el supervisor lo recibe sin órdenes ni clientes.
  r.get(
    '/consolidated',
    requierePermiso('produccion.ver'),
    validar('query', consolidadoQuery),
    async (c) => {
      const rol = c.get('sesion').rol;
      const conLineas = tienePermiso(rol, 'ordenes_compra.ver');
      return c.json(
        await consolidado(c.env.DB, contextoDesdeHono(c).ahora, conLineas, c.req.valid('query')),
      );
    },
  );

  r.use('/daily-consolidated', autenticar);
  r.get(
    '/daily-consolidated',
    requierePermiso('ordenes_compra.ver'),
    validar('query', consolidadoDiarioQuerySchema),
    async (c) =>
      c.json(
        await consolidadoDiario(
          c.env.DB,
          c.req.valid('query').fecha ?? diaBogota(contextoDesdeHono(c).ahora),
        ),
      ),
  );

  // Indicador del día (coordinador y administrador; el supervisor no lo ve).
  r.use('/day-indicator', autenticar);
  r.use('/reports/*', autenticar);
  r.get(
    '/day-indicator',
    requierePermiso('ordenes_compra.ver'),
    validar('query', diaQuerySchema),
    async (c) =>
      c.json(
        await indicadorDelDia(c.env.DB, contextoDesdeHono(c).ahora, c.req.valid('query').fecha),
      ),
  );
  // Informes (solo el administrador, ADR 0049) e indicador de devoluciones.
  r.get(
    '/reports/v3',
    requierePermiso('indicadores.ver'),
    validar('query', informeQuery),
    async (c) => {
      const hoy = diaBogota(contextoDesdeHono(c).ahora);
      const { desde, hasta, ...filtros } = c.req.valid('query');
      return c.json(
        await informeV3(c.env.DB, desde ?? `${hoy.slice(0, 8)}01`, hasta ?? hoy, filtros),
      );
    },
  );
  r.get(
    '/reports/returns',
    requierePermiso('ordenes_compra.ver'),
    validar('query', devolucionesQuery),
    async (c) => {
      const hoy = diaBogota(contextoDesdeHono(c).ahora);
      const q = c.req.valid('query');
      return c.json(
        await indicadorDevoluciones(
          c.env.DB,
          q.desde ?? `${hoy.slice(0, 8)}01`,
          q.hasta ?? hoy,
          q.cliente,
        ),
      );
    },
  );

  // Etapas posteriores a la fundición (detrás de su interruptor).
  r.use('/stage-outputs', autenticar);
  r.use('/stage-flow', autenticar);
  r.post(
    '/stage-outputs',
    requierePermiso('produccion.reportar'),
    validar('json', salidaEtapaSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      const res = await ejecutarPlan(ctx.db, await registrarSalidaEtapa(ctx, c.req.valid('json')));
      return c.json(res, res.ya_registrada ? 200 : 201);
    },
  );
  r.get('/stage-flow', requierePermiso('produccion.ver'), async (c) =>
    c.json(await flujoDeEtapas(c.env.DB)),
  );

  // Datos de productos: familia y clase (coordinador); los que faltan, para completarlos.
  r.use('/product-classes', autenticar);
  r.use('/product-classes/*', autenticar);
  r.get('/product-classes/missing', requierePermiso('productos.gestionar'), async (c) => {
    const { results } = await c.env.DB.prepare(
      'SELECT id, codigo, descripcion, material FROM products WHERE activo = 1 AND clase IS NULL ORDER BY codigo LIMIT 500',
    ).all();
    return c.json(results);
  });
  r.put(
    '/product-classes/:id',
    requierePermiso('productos.gestionar'),
    validar('json', clasificarProductoSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      const cuerpo = c.req.valid('json');
      await ejecutarPlan(ctx.db, await clasificarProducto(ctx, c.req.param('id'), cuerpo));
      return c.json({ id: c.req.param('id'), ...cuerpo });
    },
  );

  // Inventario y entrega al cliente.
  r.get('/inventory', requierePermiso('ordenes_compra.ver'), async (c) =>
    c.json(await inventario(c.env.DB)),
  );
  r.post(
    '/po-assignments',
    requierePermiso('ordenes_compra.gestionar'),
    validar('json', asignarClienteSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      const res = await ejecutarPlan(ctx.db, await asignarCliente(ctx, c.req.valid('json')));
      return c.json(res, res.ya_registrada ? 200 : 201);
    },
  );

  // Devoluciones.
  r.get('/returns', requierePermiso('ordenes_compra.ver'), async (c) =>
    c.json(await listarDevoluciones(c.env.DB)),
  );
  r.get(
    '/returns/available',
    requierePermiso('ordenes_compra.ver'),
    validar(
      'query',
      z
        .object({
          purchase_order_id: uuidV7Schema.optional(),
          cliente: z.string().trim().min(1).max(120).optional(),
        })
        .refine((q) => (q.purchase_order_id === undefined) !== (q.cliente === undefined), {
          error: 'Indique la orden de compra o el cliente.',
        }),
    ),
    async (c) => {
      const q = c.req.valid('query');
      return c.json(
        q.purchase_order_id !== undefined
          ? await disponiblesParaDevolver(c.env.DB, q.purchase_order_id)
          : await disponiblesPorCliente(c.env.DB, q.cliente ?? ''),
      );
    },
  );
  // v3.5 (I5): clientes con órdenes de compra, para elegir en la devolución.
  r.get('/returns/customers', requierePermiso('ordenes_compra.ver'), async (c) =>
    c.json(await clientesConEntregas(c.env.DB)),
  );
  r.put(
    '/returns/:id/evidence',
    requierePermiso('ordenes_compra.gestionar'),
    validar('param', idParamSchema),
    async (c) => {
      if (Number(c.req.header('Content-Length') ?? '0') > MAX_EVIDENCIA_BYTES) {
        throw new ErrorApi('EVIDENCIA_DEMASIADO_GRANDE');
      }
      const ctx = contextoDesdeHono(c);
      const { id } = c.req.valid('param');
      const existe = await ctx.db
        .prepare('SELECT 1 AS x FROM customer_returns WHERE id = ?')
        .bind(id)
        .first();
      if (existe === null) {
        throw new ErrorApi('NO_ENCONTRADO');
      }
      const bytes = await leerCuerpoLimitado(c.req.raw.body, MAX_EVIDENCIA_BYTES);
      if (bytes === null) {
        throw new ErrorApi('EVIDENCIA_DEMASIADO_GRANDE');
      }
      const mime = tipoEvidenciaDevolucion(bytes, tipoDeContenido(c.req.header('Content-Type')));
      const clave = `devoluciones/${id}`;
      const plan = await planEvidenciaDevolucion(ctx, id, clave);
      await c.env.EVIDENCE.put(clave, bytes, { httpMetadata: { contentType: mime } });
      await ejecutarPlan(ctx.db, plan);
      return c.json({ ok: true });
    },
  );
  r.get(
    '/returns/:id/evidence',
    requierePermiso('ordenes_compra.ver'),
    validar('param', idParamSchema),
    async (c) => {
      // v3.5 (I5): la evidencia puede estar en otra línea de la misma devolución.
      const fila = await c.env.DB.prepare(
        `SELECT COALESCE(evidencia_key, (SELECT g.evidencia_key FROM customer_returns g
           WHERE g.group_id = customer_returns.group_id AND g.evidencia_key IS NOT NULL LIMIT 1)) AS evidencia_key
         FROM customer_returns WHERE id = ?`,
      )
        .bind(c.req.valid('param').id)
        .first<{ evidencia_key: string | null }>();
      const objeto = fila?.evidencia_key ? await c.env.EVIDENCE.get(fila.evidencia_key) : null;
      if (objeto === null) {
        throw new ErrorApi('NO_ENCONTRADO');
      }
      return new Response(objeto.body, {
        headers: {
          'Content-Type': objeto.httpMetadata?.contentType ?? 'application/octet-stream',
          'Content-Disposition': 'attachment; filename="evidencia-devolucion"',
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    },
  );
  r.post(
    '/returns',
    requierePermiso('ordenes_compra.gestionar'),
    validar('json', crearDevolucionSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      const res = await ejecutarPlan(ctx.db, await crearDevolucion(ctx, c.req.valid('json')));
      return c.json(res, res.ya_registrada ? 200 : 201);
    },
  );
  r.post(
    '/returns/group',
    requierePermiso('ordenes_compra.gestionar'),
    validar('json', crearDevolucionGrupoSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      const res = await ejecutarPlan(ctx.db, await crearDevolucionGrupo(ctx, c.req.valid('json')));
      return c.json(res, res.ya_registrada ? 200 : 201);
    },
  );
  r.post(
    '/returns/:id/cancel',
    requierePermiso('ordenes_compra.gestionar'),
    validar('param', idParamSchema),
    validar('json', anularDevolucionSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      const { motivo, completa } = c.req.valid('json');
      const id = c.req.valid('param').id;
      await ejecutarPlan(
        ctx.db,
        completa
          ? await anularDevolucionCompleta(ctx, id, motivo)
          : await anularDevolucion(ctx, id, motivo),
      );
      return c.json({ ok: true });
    },
  );

  // Catálogos, costos e interruptores (lee cualquier rol; edita el administrador).
  r.get('/catalogs', async (c) => c.json(await listarCatalogos(c.env.DB)));
  r.post(
    '/catalogs',
    requierePermiso('admin.gestionar'),
    validar('json', catalogoItemSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      return c.json(
        await ejecutarPlan(ctx.db, await guardarItemCatalogo(ctx, c.req.valid('json'))),
        201,
      );
    },
  );
  r.get('/costs', requierePermiso('produccion.ver'), async (c) =>
    c.json(await listarCostos(c.env.DB)),
  );
  r.post(
    '/costs',
    requierePermiso('admin.gestionar'),
    validar('json', costoProduccionSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      await ejecutarPlan(ctx.db, await crearCosto(ctx, c.req.valid('json')));
      return c.json({ ok: true }, 201);
    },
  );
  r.get('/stage-switches', async (c) => c.json(await listarInterruptores(c.env.DB)));
  r.put(
    '/stage-switches/:etapa',
    requierePermiso('admin.gestionar'),
    validar('param', etapaParam),
    validar('json', interruptorEtapaSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      await ejecutarPlan(
        ctx.db,
        await cambiarInterruptor(ctx, c.req.valid('param').etapa, c.req.valid('json').activa),
      );
      return c.json(await listarInterruptores(ctx.db));
    },
  );
  return r;
}
