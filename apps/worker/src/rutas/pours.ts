// Rutas `/api/v1/pours` (v3, ADR 0051–0057). Registrar, editar y cerrar: `produccion.reportar` (el
// supervisor, también sin conexión). Decidir el inventario y devolver: `ordenes_produccion.gestionar`
// (el coordinador). Consultar: `produccion.ver`.

import {
  cerrarPourSchema,
  decidirCorreccionPourSchema,
  decisionPourSchema,
  devolverPourSchema,
  editarRenglonesSchema,
  idParamSchema,
  registrarPourSchema,
  solicitarCorreccionPourSchema,
} from '@catmetal/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { contextoDesdeHono } from '../dominio/contexto';
import {
  cerrarPour,
  decidirPour,
  devolverPour,
  editarRenglones,
  leerPour,
  listarPours,
  registrarPour,
} from '../dominio/pours';
import {
  decidirCorreccion,
  listarCorrecciones,
  reabrirPour,
  solicitarCorreccion,
} from '../dominio/correcciones-pour';
import { ejecutarReporteIdempotente } from '../dominio/etapas';
import { ejecutarPlan } from '../dominio/plan';
import { ErrorApi } from '../errores';
import { autenticar, requierePermiso } from '../middleware/autenticar';
import type { AppEnv } from '../tipos';
import { validar } from '../validacion';

const consultaSchema = z.object({
  fecha: z.iso.date().optional(),
  aprobacion: z.enum(['pendiente', 'aprobada', 'devuelta']).optional(),
  estado: z.enum(['abierta', 'cerrada']).optional(),
});

export function crearRutasPours(): Hono<AppEnv> {
  const rutas = new Hono<AppEnv>();
  rutas.use('*', autenticar);

  rutas.post(
    '/',
    requierePermiso('produccion.reportar'),
    validar('json', registrarPourSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      const entrada = c.req.valid('json');
      const r = await ejecutarReporteIdempotente(ctx, () => registrarPour(ctx, entrada));
      const pour = await leerPour(ctx.db, entrada.id);
      return c.json({ pour, ya_registrada: r.ya_registrada }, r.ya_registrada ? 200 : 201);
    },
  );

  rutas.get('/', requierePermiso('produccion.ver'), validar('query', consultaSchema), async (c) =>
    c.json(await listarPours(c.env.DB, c.req.valid('query'))),
  );

  rutas.get('/corrections/list', requierePermiso('correcciones.registrar'), async (c) =>
    c.json(await listarCorrecciones(c.env.DB, 'pendiente')),
  );

  // v3.4 (H7): la corrección la pide solo el supervisor; el administrador aprueba o rechaza.
  rutas.post(
    '/:id/corrections',
    requierePermiso('produccion.reportar'),
    validar('param', idParamSchema),
    validar('json', solicitarCorreccionPourSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      const { id } = c.req.valid('param');
      await ejecutarPlan(ctx.db, await solicitarCorreccion(ctx, id, c.req.valid('json')));
      return c.json(await leerPour(ctx.db, id), 201);
    },
  );

  rutas.post(
    '/:id/corrections/decide',
    requierePermiso('correcciones.registrar'),
    validar('param', idParamSchema),
    validar('json', decidirCorreccionPourSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      const { id } = c.req.valid('param');
      const cuerpo = c.req.valid('json');
      await ejecutarPlan(ctx.db, await decidirCorreccion(ctx, id, cuerpo.aprobar, cuerpo.motivo));
      return c.json(await leerPour(ctx.db, id));
    },
  );

  // v3.4 (H7): «Reabrir» del administrador (fuera del mes) para que el supervisor pida la corrección.
  rutas.post(
    '/:id/reopen',
    requierePermiso('correcciones.registrar'),
    validar('param', idParamSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      const { id } = c.req.valid('param');
      await ejecutarPlan(ctx.db, await reabrirPour(ctx, id));
      return c.json(await leerPour(ctx.db, id));
    },
  );

  rutas.get(
    '/:id',
    requierePermiso('produccion.ver'),
    validar('param', idParamSchema),
    async (c) => {
      const p = await leerPour(c.env.DB, c.req.valid('param').id);
      if (p === null) {
        throw new ErrorApi('NO_ENCONTRADO');
      }
      return c.json(p);
    },
  );

  rutas.post(
    '/:id/close',
    requierePermiso('produccion.reportar'),
    validar('param', idParamSchema),
    // v3.4 (H9): cuerpo opcional («Colada sin piezas buenas» + observación); sin cuerpo vale {}.
    validar('json', cerrarPourSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      const { id } = c.req.valid('param');
      await ejecutarPlan(ctx.db, await cerrarPour(ctx, id, c.req.valid('json')));
      return c.json(await leerPour(ctx.db, id));
    },
  );

  rutas.put(
    '/:id/items',
    requierePermiso('produccion.reportar'),
    validar('param', idParamSchema),
    validar('json', editarRenglonesSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      const { id } = c.req.valid('param');
      const cuerpo = c.req.valid('json');
      await ejecutarPlan(
        ctx.db,
        await editarRenglones(ctx, id, cuerpo.renglones, cuerpo.observacion),
      );
      return c.json(await leerPour(ctx.db, id));
    },
  );

  rutas.post(
    '/:id/return',
    requierePermiso('ordenes_produccion.gestionar'),
    validar('param', idParamSchema),
    validar('json', devolverPourSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      const { id } = c.req.valid('param');
      await ejecutarPlan(ctx.db, await devolverPour(ctx, id, c.req.valid('json').motivo));
      return c.json(await leerPour(ctx.db, id));
    },
  );

  rutas.post(
    '/:id/decisions',
    requierePermiso('ordenes_produccion.gestionar'),
    validar('param', idParamSchema),
    validar('json', decisionPourSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      const { id } = c.req.valid('param');
      await ejecutarPlan(ctx.db, await decidirPour(ctx, id, c.req.valid('json').decisiones));
      return c.json(await leerPour(ctx.db, id));
    },
  );

  return rutas;
}
