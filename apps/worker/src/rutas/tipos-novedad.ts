// Rutas `/api/v1/incident-types` (v2). Leer: `produccion.ver`. Crear y editar:
// `tipos_novedad.gestionar` (supervisor y admin).

import {
  crearTipoNovedadSchema,
  editarTipoNovedadSchema,
  idParamSchema,
  listarTiposNovedadQuerySchema,
} from '@catmetal/shared';
import { Hono } from 'hono';
import { contextoDesdeHono } from '../dominio/contexto';
import { ejecutarPlan } from '../dominio/plan';
import { crearTipoNovedad, editarTipoNovedad, listarTiposNovedad } from '../dominio/tipos-novedad';
import { autenticar, requierePermiso } from '../middleware/autenticar';
import type { AppEnv } from '../tipos';
import { validar } from '../validacion';

export function crearRutasTiposNovedad(): Hono<AppEnv> {
  const rutas = new Hono<AppEnv>();
  rutas.use('*', autenticar);

  rutas.get(
    '/',
    requierePermiso('produccion.ver'),
    validar('query', listarTiposNovedadQuerySchema),
    async (c) => c.json(await listarTiposNovedad(c.env.DB, c.req.valid('query').activo)),
  );

  rutas.post(
    '/',
    requierePermiso('tipos_novedad.gestionar'),
    validar('json', crearTipoNovedadSchema),
    async (c) => {
      const plan = crearTipoNovedad(contextoDesdeHono(c), c.req.valid('json'));
      return c.json(await ejecutarPlan(c.env.DB, plan), 201);
    },
  );

  rutas.patch(
    '/:id',
    requierePermiso('tipos_novedad.gestionar'),
    validar('param', idParamSchema),
    validar('json', editarTipoNovedadSchema),
    async (c) => {
      const plan = await editarTipoNovedad(
        contextoDesdeHono(c),
        c.req.valid('param').id,
        c.req.valid('json'),
      );
      return c.json(await ejecutarPlan(c.env.DB, plan));
    },
  );

  return rutas;
}
