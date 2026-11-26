// Rutas `/api/v1/mfg-orders` (v2). Leer: `produccion.ver`. Crear: `ordenes_produccion.gestionar`.
// Los reportes, la recepción y las decisiones cuelgan de este prefijo (F2.3 en adelante).

import {
  asignarResponsableSchema,
  crearNovedadEtapaSchema,
  crearOrdenProduccionSchema,
  idParamSchema,
  listarOrdenesProduccionQuerySchema,
  registrarRecepcionSchema,
  reportarEtapaSchema,
} from '@catmetal/shared';
import { Hono } from 'hono';
import { contextoDesdeHono } from '../dominio/contexto';
import {
  crearNovedadEtapa,
  ejecutarReporteIdempotente,
  registrarRecepcion,
  registrarReporteEtapa,
} from '../dominio/etapas';
import {
  asignarResponsable,
  crearOrdenProduccion,
  detalleOrdenProduccion,
  listarOrdenesProduccion,
  listarSupervisoresResponsables,
  responsablesDe,
} from '../dominio/ordenes-produccion';
import { ejecutarPlan } from '../dominio/plan';
import { autenticar, requierePermiso } from '../middleware/autenticar';
import type { AppEnv } from '../tipos';
import { validar } from '../validacion';

export function crearRutasOrdenesProduccion(): Hono<AppEnv> {
  const rutas = new Hono<AppEnv>();
  rutas.use('*', autenticar);

  rutas.get(
    '/',
    requierePermiso('produccion.ver'),
    validar('query', listarOrdenesProduccionQuerySchema),
    async (c) => {
      const lista = await listarOrdenesProduccion(c.env.DB, c.req.valid('query'));
      return c.json({ ...lista, responsables: await responsablesDe(c.env.DB, lista.ordenes) });
    },
  );

  // Supervisores activos que se pueden elegir como responsables (A3). Antes de `/:id`.
  rutas.get('/supervisors', requierePermiso('ordenes_produccion.asignar_responsable'), async (c) =>
    c.json({ supervisores: await listarSupervisoresResponsables(c.env.DB) }),
  );

  rutas.get(
    '/:id',
    requierePermiso('produccion.ver'),
    validar('param', idParamSchema),
    async (c) => {
      const { actor } = contextoDesdeHono(c);
      return c.json(
        await detalleOrdenProduccion(
          c.env.DB,
          c.req.valid('param').id,
          actor.rol === 'supervisor' ? actor.id : null,
        ),
      );
    },
  );

  rutas.post(
    '/',
    requierePermiso('ordenes_produccion.gestionar'),
    validar('json', crearOrdenProduccionSchema),
    async (c) => {
      const plan = await crearOrdenProduccion(contextoDesdeHono(c), c.req.valid('json'));
      return c.json(await ejecutarPlan(c.env.DB, plan), 201);
    },
  );

  // Responsable informativo de la orden (A3): coordinador y administrador.
  rutas.post(
    '/:id/responsible',
    requierePermiso('ordenes_produccion.asignar_responsable'),
    validar('param', idParamSchema),
    validar('json', asignarResponsableSchema),
    async (c) => {
      const plan = await asignarResponsable(
        contextoDesdeHono(c),
        c.req.valid('param').id,
        c.req.valid('json'),
      );
      return c.json(await ejecutarPlan(c.env.DB, plan));
    },
  );

  // Reporte de etapa: 201 si se escribió, 200 si ya estaba (reintento idempotente, ADR 0034).
  rutas.post(
    '/:id/reports',
    requierePermiso('produccion.reportar'),
    validar('param', idParamSchema),
    validar('json', reportarEtapaSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      const { id } = c.req.valid('param');
      const entrada = c.req.valid('json');
      const resultado = await ejecutarReporteIdempotente(ctx, () =>
        registrarReporteEtapa(ctx, id, entrada),
      );
      return c.json(resultado, resultado.ya_registrado ? 200 : 201);
    },
  );

  // Recepción del coordinador: forma de `avance` en `recepcion` (AR-01); 201 o 200 si ya estaba.
  rutas.post(
    '/:id/receptions',
    requierePermiso('recepcion.registrar'),
    validar('param', idParamSchema),
    validar('json', registrarRecepcionSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      const { id } = c.req.valid('param');
      const entrada = c.req.valid('json');
      const resultado = await ejecutarReporteIdempotente(ctx, () =>
        registrarRecepcion(ctx, id, entrada),
      );
      return c.json(resultado, resultado.ya_registrado ? 200 : 201);
    },
  );

  // Novedad suelta: el permiso depende de la etapa (AR-12) y lo exige el dominio.
  rutas.post(
    '/:id/incidents',
    validar('param', idParamSchema),
    validar('json', crearNovedadEtapaSchema),
    async (c) => {
      const plan = await crearNovedadEtapa(
        contextoDesdeHono(c),
        c.req.valid('param').id,
        c.req.valid('json'),
      );
      return c.json(await ejecutarPlan(c.env.DB, plan), 201);
    },
  );

  return rutas;
}
