// Rutas `/api/v1/analytics` (v2.2, ADR 0045, 0047, 0049): informes de eficiencia de material y de
// rechazos. Solo lectura y solo para el administrador (`indicadores.ver`, en el servidor). Periodo en
// días de Bogotá (por defecto, el mes en curso).

import { ahoraIso, exportarInformeQuerySchema, informeQuerySchema } from '@catmetal/shared';
import { Hono } from 'hono';
import {
  csvDeColadas,
  csvDeInforme,
  informeEficiencia,
  informeRechazos,
  resolverPeriodo,
} from '../dominio/informes';
import { autenticar, requierePermiso } from '../middleware/autenticar';
import type { AppEnv } from '../tipos';
import { validar } from '../validacion';

export function crearRutasInformes(): Hono<AppEnv> {
  const rutas = new Hono<AppEnv>();
  rutas.use('*', autenticar, requierePermiso('indicadores.ver'));

  rutas.get('/efficiency', validar('query', informeQuerySchema), async (c) => {
    const ahora = ahoraIso();
    const { desde, hasta } = c.req.valid('query');
    return c.json(await informeEficiencia(c.env.DB, resolverPeriodo(desde, hasta, ahora), ahora));
  });

  rutas.get('/rejections', validar('query', informeQuerySchema), async (c) => {
    const ahora = ahoraIso();
    const { desde, hasta } = c.req.valid('query');
    return c.json(await informeRechazos(c.env.DB, resolverPeriodo(desde, hasta, ahora), ahora));
  });

  // CSV seguro (UTF-8 con BOM, `;`, CRLF y fórmulas neutralizadas) de cada tabla. El nombre del
  // archivo sale de la lista cerrada de secciones: no rompe la cabecera.
  rutas.get('/export.csv', validar('query', exportarInformeQuerySchema), async (c) => {
    const ahora = ahoraIso();
    const { seccion, desde, hasta } = c.req.valid('query');
    const periodo = resolverPeriodo(desde, hasta, ahora);
    const { nombreArchivo, cuerpo } =
      seccion === 'coladas'
        ? await csvDeColadas(c.env.DB, periodo)
        : csvDeInforme(
            seccion,
            seccion.startsWith('eficiencia')
              ? await informeEficiencia(c.env.DB, periodo, ahora)
              : null,
            seccion.startsWith('rechazos') ? await informeRechazos(c.env.DB, periodo, ahora) : null,
          );
    return c.body(cuerpo, 200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${nombreArchivo}"`,
    });
  });

  return rutas;
}
