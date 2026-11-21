// Rutas `/api/v1/corrections` (v2, R11). Corregir: solo el admin (`correcciones.registrar`). Ver:
// quien ve la auditoría completa (`auditoria.ver_todo`: coordinador y admin).

import { crearCorreccionSchema, listarCorreccionesQuerySchema } from '@catmetal/shared';
import { Hono } from 'hono';
import { contextoDesdeHono } from '../dominio/contexto';
import { crearCorreccion, listarCorrecciones } from '../dominio/correcciones';
import { ejecutarPlan } from '../dominio/plan';
import { autenticar, requierePermiso } from '../middleware/autenticar';
import type { AppEnv } from '../tipos';
import { validar } from '../validacion';

export function crearRutasCorrecciones(): Hono<AppEnv> {
  const rutas = new Hono<AppEnv>();
  rutas.use('*', autenticar);

  rutas.get(
    '/',
    requierePermiso('auditoria.ver_todo'),
    validar('query', listarCorreccionesQuerySchema),
    async (c) => c.json(await listarCorrecciones(c.env.DB, c.req.valid('query'))),
  );

  rutas.post(
    '/',
    requierePermiso('correcciones.registrar'),
    validar('json', crearCorreccionSchema),
    async (c) => {
      const plan = await crearCorreccion(contextoDesdeHono(c), c.req.valid('json'));
      return c.json(await ejecutarPlan(c.env.DB, plan), 201);
    },
  );

  return rutas;
}
