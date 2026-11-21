// Rutas `/api/v1/stage-incidents` (v2): novedades de etapa. Corrección del autor (F2.3), cola y
// decisiones del administrador (F2.4).

import {
  aprobarNovedadEtapaSchema,
  corregirNovedadEtapaSchema,
  idParamSchema,
  listarNovedadesEtapaQuerySchema,
  rechazarNovedadEtapaSchema,
} from '@catmetal/shared';
import { Hono } from 'hono';
import { contextoDesdeHono } from '../dominio/contexto';
import { aprobarNovedadEtapa, rechazarNovedadEtapa } from '../dominio/decisiones';
import { corregirNovedadEtapa } from '../dominio/etapas';
import { listarNovedadesEtapa } from '../dominio/novedades-etapa';
import { ejecutarPlan } from '../dominio/plan';
import { autenticar, requierePermiso } from '../middleware/autenticar';
import type { AppEnv } from '../tipos';
import { validar } from '../validacion';

export function crearRutasNovedadesEtapa(): Hono<AppEnv> {
  const rutas = new Hono<AppEnv>();
  rutas.use('*', autenticar);

  rutas.get(
    '/',
    requierePermiso('produccion.ver'),
    validar('query', listarNovedadesEtapaQuerySchema),
    async (c) => c.json(await listarNovedadesEtapa(contextoDesdeHono(c), c.req.valid('query'))),
  );

  // Decisiones del administrador (R7, R8).
  rutas.post(
    '/:id/approve',
    requierePermiso('novedades.decidir'),
    validar('param', idParamSchema),
    validar('json', aprobarNovedadEtapaSchema),
    async (c) => {
      const plan = await aprobarNovedadEtapa(
        contextoDesdeHono(c),
        c.req.valid('param').id,
        c.req.valid('json'),
      );
      return c.json(await ejecutarPlan(c.env.DB, plan));
    },
  );
  rutas.post(
    '/:id/reject',
    requierePermiso('novedades.decidir'),
    validar('param', idParamSchema),
    validar('json', rechazarNovedadEtapaSchema),
    async (c) => {
      const plan = await rechazarNovedadEtapa(
        contextoDesdeHono(c),
        c.req.valid('param').id,
        c.req.valid('json'),
      );
      return c.json(await ejecutarPlan(c.env.DB, plan));
    },
  );

  // El permiso depende de la etapa de la novedad (AR-12): lo exige el dominio.
  rutas.post(
    '/:id/correct',
    validar('param', idParamSchema),
    validar('json', corregirNovedadEtapaSchema),
    async (c) => {
      const plan = await corregirNovedadEtapa(
        contextoDesdeHono(c),
        c.req.valid('param').id,
        c.req.valid('json'),
      );
      return c.json(await ejecutarPlan(c.env.DB, plan), 201);
    },
  );

  return rutas;
}
