// Rutas `/api/v1/stage-incidents` (v2): novedades de etapa. Aquí: corrección del autor (F2.3);
// la cola y las decisiones del administrador se agregan en F2.4.

import { corregirNovedadEtapaSchema, idParamSchema } from '@catmetal/shared';
import { Hono } from 'hono';
import { contextoDesdeHono } from '../dominio/contexto';
import { corregirNovedadEtapa } from '../dominio/etapas';
import { ejecutarPlan } from '../dominio/plan';
import { autenticar } from '../middleware/autenticar';
import type { AppEnv } from '../tipos';
import { validar } from '../validacion';

export function crearRutasNovedadesEtapa(): Hono<AppEnv> {
  const rutas = new Hono<AppEnv>();
  rutas.use('*', autenticar);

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
