// Rutas `/api/v1/product-imports` (v2, ADR 0035): solo en línea y solo `productos.gestionar` (el
// coordinador). El navegador lee el archivo y manda filas JSON; el servidor revalida todo.

import { crearImportacionSchema, idParamSchema } from '@catmetal/shared';
import { Hono } from 'hono';
import { contextoDesdeHono } from '../dominio/contexto';
import {
  aplicarImportacion,
  crearImportacion,
  detalleImportacion,
} from '../dominio/importacion-productos';
import { ejecutarPlan } from '../dominio/plan';
import { ErrorApi } from '../errores';
import { autenticar, requierePermiso } from '../middleware/autenticar';
import type { AppEnv } from '../tipos';
import { validar } from '../validacion';

export function crearRutasImportacionProductos(): Hono<AppEnv> {
  const rutas = new Hono<AppEnv>();
  rutas.use('*', autenticar, requierePermiso('productos.gestionar'));

  // 201 con la vista previa de un lote nuevo; 200 si el mismo archivo ya tenía una pendiente.
  rutas.post('/', validar('json', crearImportacionSchema), async (c) => {
    const plan = await crearImportacion(contextoDesdeHono(c), c.req.valid('json'));
    const { lote_id: loteId, ya_existia: yaExistia } = await ejecutarPlan(c.env.DB, plan);
    return c.json(await detalleImportacion(c.env.DB, loteId), yaExistia ? 200 : 201);
  });

  rutas.get('/:id', validar('param', idParamSchema), async (c) =>
    c.json(await detalleImportacion(c.env.DB, c.req.valid('param').id)),
  );

  // Idempotente: aplicar un lote ya aplicado (o que otra petición aplica a la vez) responde 200 con
  // el resultado.
  rutas.post('/:id/aplicar', validar('param', idParamSchema), async (c) => {
    const { id } = c.req.valid('param');
    const plan = await aplicarImportacion(contextoDesdeHono(c), id);
    try {
      await ejecutarPlan(c.env.DB, plan);
    } catch (error) {
      if (!(error instanceof ErrorApi) || error.code !== 'CONFLICTO') {
        throw error;
      }
      const actual = await detalleImportacion(c.env.DB, id);
      if (actual.lote.estado !== 'aplicado') {
        throw error;
      }
    }
    return c.json(await detalleImportacion(c.env.DB, id));
  });

  return rutas;
}
