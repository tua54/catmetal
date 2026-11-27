// Rutas `/api/v1/indicators` (v2, ADR 0039; ADR 0049): solo lectura, `indicadores.ver` (solo el
// administrador). `GET /indicators` devuelve todos los indicadores del período; `GET
// /indicators/export.csv?seccion=…` exporta una sección en CSV seguro.

import { ahoraIso, indicadoresQuerySchema } from '@catmetal/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { calcularIndicadores, csvDeSeccion, exigirSeccion } from '../dominio/indicadores';
import { autenticar, requierePermiso } from '../middleware/autenticar';
import type { AppEnv } from '../tipos';
import { validar } from '../validacion';

const exportarQuerySchema = z
  .object({ seccion: z.string().optional() })
  .and(indicadoresQuerySchema);

export function crearRutasIndicadores(): Hono<AppEnv> {
  const rutas = new Hono<AppEnv>();
  rutas.use('*', autenticar, requierePermiso('indicadores.ver'));

  rutas.get('/', validar('query', indicadoresQuerySchema), async (c) => {
    const { desde, hasta, orden, responsable } = c.req.valid('query');
    return c.json(
      await calcularIndicadores(
        c.env.DB,
        { desde: desde ?? null, hasta: hasta ?? null },
        ahoraIso(),
        orden ?? null,
        responsable ?? null,
      ),
    );
  });

  rutas.get('/export.csv', validar('query', exportarQuerySchema), async (c) => {
    const { desde, hasta, orden, responsable, seccion } = c.req.valid('query');
    const clave = exigirSeccion(seccion);
    const indicadores = await calcularIndicadores(
      c.env.DB,
      { desde: desde ?? null, hasta: hasta ?? null },
      ahoraIso(),
      orden ?? null,
      responsable ?? null,
    );
    const { nombreArchivo, cuerpo } = csvDeSeccion(indicadores, clave);
    // `nombreArchivo` sale de la lista cerrada de secciones: no rompe la cabecera.
    return c.body(cuerpo, 200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${nombreArchivo}"`,
    });
  });

  return rutas;
}
