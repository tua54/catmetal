// Rutas `/api/v1/heats` (v2.2, ADR 0045). Registrar: `produccion.reportar` (el supervisor, también por
// `/sync/push` con `colada.registrar`). Consultar: `indicadores.ver` (solo el administrador, ADR 0049):
// el listado de coladas es un informe. Las correcciones van por `POST /corrections`.

import { idParamSchema, listarColadasQuerySchema, registrarColadaSchema } from '@catmetal/shared';
import { Hono } from 'hono';
import { leerColada, listarColadas, registrarColada } from '../dominio/coladas';
import { contextoDesdeHono } from '../dominio/contexto';
import { ejecutarReporteIdempotente } from '../dominio/etapas';
import { ErrorApi } from '../errores';
import { autenticar, requierePermiso } from '../middleware/autenticar';
import type { AppEnv } from '../tipos';
import { validar } from '../validacion';

export function crearRutasColadas(): Hono<AppEnv> {
  const rutas = new Hono<AppEnv>();
  rutas.use('*', autenticar);

  // 201 si se escribió, 200 si ya estaba (reintento idempotente por id, ADR 0034).
  rutas.post(
    '/',
    requierePermiso('produccion.reportar'),
    validar('json', registrarColadaSchema),
    async (c) => {
      const ctx = contextoDesdeHono(c);
      const entrada = c.req.valid('json');
      const resultado = await ejecutarReporteIdempotente(ctx, () => registrarColada(ctx, entrada));
      return c.json(resultado, resultado.ya_registrada ? 200 : 201);
    },
  );

  rutas.get(
    '/',
    requierePermiso('indicadores.ver'),
    validar('query', listarColadasQuerySchema),
    async (c) => c.json(await listarColadas(c.env.DB, c.req.valid('query'))),
  );

  rutas.get(
    '/:id',
    requierePermiso('indicadores.ver'),
    validar('param', idParamSchema),
    async (c) => {
      const colada = await leerColada(c.env.DB, c.req.valid('param').id);
      if (colada === null) {
        throw new ErrorApi('NO_ENCONTRADO');
      }
      return c.json(colada);
    },
  );

  return rutas;
}
