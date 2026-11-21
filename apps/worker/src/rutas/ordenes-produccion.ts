// Rutas `/api/v1/mfg-orders` (v2). Leer: `produccion.ver`. Crear: `ordenes_produccion.gestionar`.
// Los reportes, la recepción y las decisiones cuelgan de este prefijo (F2.3 en adelante).

import {
  crearOrdenProduccionSchema,
  idParamSchema,
  listarOrdenesProduccionQuerySchema,
} from '@catmetal/shared';
import { Hono } from 'hono';
import { contextoDesdeHono } from '../dominio/contexto';
import {
  crearOrdenProduccion,
  detalleOrdenProduccion,
  listarOrdenesProduccion,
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
    async (c) => c.json(await listarOrdenesProduccion(c.env.DB, c.req.valid('query'))),
  );

  rutas.get('/:id', requierePermiso('produccion.ver'), validar('param', idParamSchema), async (c) =>
    c.json(await detalleOrdenProduccion(c.env.DB, c.req.valid('param').id)),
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

  return rutas;
}
