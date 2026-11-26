// `GET /api/v1/plant/board` (ADR 0034): foto completa de la planta para la tablet del supervisor y
// del coordinador. Las órdenes abiertas con el saldo de cada etapa, los tipos de novedad activos y
// las novedades rechazadas del propio usuario que debe corregir. El cliente guarda la foto entera
// en Dexie y la reemplaza en cada actualización; con más de `MAX_ORDENES_TABLERO` órdenes abiertas
// responde las primeras y marca `truncado`.

import { ahoraIso, MAX_ORDENES_TABLERO, type TableroPlanta } from '@catmetal/shared';
import { Hono } from 'hono';
import { contextoDesdeHono } from '../dominio/contexto';
import { novedadesPorCorregir } from '../dominio/novedades-etapa';
import { listarOrdenesProduccion, responsablesDe } from '../dominio/ordenes-produccion';
import { listarTiposNovedad } from '../dominio/tipos-novedad';
import { autenticar, requierePermiso } from '../middleware/autenticar';
import type { AppEnv } from '../tipos';

export function crearRutasTablero(): Hono<AppEnv> {
  const rutas = new Hono<AppEnv>();
  rutas.use('*', autenticar);

  rutas.get('/board', requierePermiso('produccion.ver'), async (c) => {
    const ctx = contextoDesdeHono(c);
    const [ordenes, tipos, porCorregir] = await Promise.all([
      listarOrdenesProduccion(ctx.db, { estado: 'abierta', limite: MAX_ORDENES_TABLERO }),
      listarTiposNovedad(ctx.db, true),
      novedadesPorCorregir(ctx),
    ]);
    const tablero: TableroPlanta = {
      generado_at: ahoraIso(),
      truncado: ordenes.siguiente_cursor !== null,
      ordenes: ordenes.ordenes,
      tipos_novedad: tipos.tipos,
      novedades_por_corregir: porCorregir,
      responsables: await responsablesDe(ctx.db, ordenes.ordenes),
    };
    return c.json(tablero);
  });

  return rutas;
}
