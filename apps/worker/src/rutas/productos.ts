// Rutas `/api/v1/products` (v2). Leer: `produccion.ver`. Crear y editar: `productos.gestionar`.

import {
  crearProductoSchema,
  editarProductoSchema,
  idParamSchema,
  listarProductosQuerySchema,
} from '@catmetal/shared';
import { Hono } from 'hono';
import { contextoDesdeHono } from '../dominio/contexto';
import { ejecutarPlan } from '../dominio/plan';
import {
  clasificarFamiliasProductos,
  crearProducto,
  editarProducto,
  listarProductos,
} from '../dominio/productos';
import { autenticar, requierePermiso } from '../middleware/autenticar';
import type { AppEnv } from '../tipos';
import { validar } from '../validacion';

export function crearRutasProductos(): Hono<AppEnv> {
  const rutas = new Hono<AppEnv>();
  rutas.use('*', autenticar);

  rutas.get(
    '/',
    requierePermiso('produccion.ver'),
    validar('query', listarProductosQuerySchema),
    async (c) => c.json(await listarProductos(c.env.DB, c.req.valid('query'))),
  );

  rutas.post(
    '/',
    requierePermiso('productos.gestionar'),
    validar('json', crearProductoSchema),
    async (c) => {
      const plan = crearProducto(contextoDesdeHono(c), c.req.valid('json'));
      return c.json(await ejecutarPlan(c.env.DB, plan), 201);
    },
  );

  // v2.2 (ADR 0046): completa la familia de los productos sin familia con la regla automática.
  rutas.post('/classify-families', requierePermiso('productos.gestionar'), async (c) => {
    const plan = await clasificarFamiliasProductos(contextoDesdeHono(c));
    const { clasificados } = await ejecutarPlan(c.env.DB, plan);
    const pendiente = await c.env.DB.prepare(
      'SELECT count(*) AS n FROM products WHERE familia IS NULL',
    ).first<{ n: number }>();
    return c.json({ clasificados, sin_familia: pendiente?.n ?? 0 });
  });

  rutas.patch(
    '/:id',
    requierePermiso('productos.gestionar'),
    validar('param', idParamSchema),
    validar('json', editarProductoSchema),
    async (c) => {
      const plan = await editarProducto(
        contextoDesdeHono(c),
        c.req.valid('param').id,
        c.req.valid('json'),
      );
      return c.json(await ejecutarPlan(c.env.DB, plan));
    },
  );

  return rutas;
}
