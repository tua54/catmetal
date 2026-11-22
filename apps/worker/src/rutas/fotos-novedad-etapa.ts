// Rutas `/api/v1/incident-photos` (v2): subida y lectura de las fotos de novedades de etapa. El
// bucket es privado: las fotos solo salen por aquí. Reglas en `dominio/fotos-novedad-etapa.ts`.

import { idParamSchema, MAX_EVIDENCIA_BYTES } from '@catmetal/shared';
import { Hono } from 'hono';
import { contextoDesdeHono } from '../dominio/contexto';
import {
  leerCuerpoLimitado,
  sha256Hex,
  tipoDeContenido,
  validarArchivo,
} from '../dominio/evidencias';
import {
  buscarFotoNovedadEtapa,
  fotoPublica,
  planMarcarFotoSubida,
} from '../dominio/fotos-novedad-etapa';
import { ejecutarPlan } from '../dominio/plan';
import { ErrorApi } from '../errores';
import { registrar } from '../log';
import { autenticar, requierePermiso } from '../middleware/autenticar';
import type { AppEnv } from '../tipos';
import { validar } from '../validacion';

export function crearRutasFotosNovedadEtapa(): Hono<AppEnv> {
  const rutas = new Hono<AppEnv>();
  rutas.use('*', autenticar);

  // Sube la foto el autor de la novedad: reportó la etapa (supervisor) o la recepción (coordinador).
  rutas.put('/:id', validar('param', idParamSchema), async (c) => {
    const anunciado = Number(c.req.header('Content-Length') ?? '0');
    if (anunciado > MAX_EVIDENCIA_BYTES) {
      throw new ErrorApi('EVIDENCIA_DEMASIADO_GRANDE');
    }
    const ctx = contextoDesdeHono(c);
    const foto = await buscarFotoNovedadEtapa(ctx.db, c.req.valid('param').id);
    if (foto === null) {
      throw new ErrorApi('EVIDENCIA_DESCONOCIDA');
    }
    if (foto.novedad_reportada_por !== ctx.actor.id) {
      throw new ErrorApi('PERMISO_DENEGADO');
    }
    const bytes = await leerCuerpoLimitado(c.req.raw.body);
    if (bytes === null) {
      throw new ErrorApi('EVIDENCIA_DEMASIADO_GRANDE');
    }
    if (foto.subido === 1) {
      // Idempotente: la misma foto otra vez responde 200 sin reescribir R2; otra distinta, 409.
      if ((await sha256Hex(bytes)) === foto.sha256) {
        return c.json(fotoPublica(foto));
      }
      throw new ErrorApi('EVIDENCIA_YA_SUBIDA');
    }
    const sha256 = await validarArchivo(foto, bytes, tipoDeContenido(c.req.header('Content-Type')));
    await c.env.EVIDENCE.put(foto.storage_key, bytes, {
      sha256,
      httpMetadata: { contentType: foto.mime },
      customMetadata: { sha256 },
    });
    const plan = planMarcarFotoSubida(ctx, foto);
    try {
      return c.json(await ejecutarPlan(ctx.db, plan));
    } catch (error) {
      if (error === plan.siNoAplica) {
        const actual = await buscarFotoNovedadEtapa(ctx.db, foto.id).catch(() => null);
        if (actual?.subido === 1) {
          return c.json(fotoPublica(actual));
        }
      } else {
        registrar('aviso', 'foto_novedad_etapa_no_confirmada', { foto_id: foto.id });
      }
      throw error;
    }
  });

  rutas.get(
    '/:id',
    requierePermiso('produccion.ver'),
    validar('param', idParamSchema),
    async (c) => {
      const foto = await buscarFotoNovedadEtapa(c.env.DB, c.req.valid('param').id);
      const objeto =
        foto !== null && foto.subido === 1 ? await c.env.EVIDENCE.get(foto.storage_key) : null;
      // Un supervisor solo ve las fotos de sus propias novedades (S-v2-02): las ajenas, como si no
      // existieran.
      const { userId, rol } = c.get('sesion');
      const ajena = foto !== null && rol === 'supervisor' && foto.novedad_reportada_por !== userId;
      if (foto === null || objeto === null || ajena) {
        throw new ErrorApi('NO_ENCONTRADO');
      }
      return new Response(objeto.body, {
        headers: {
          'Content-Type': foto.mime,
          'Content-Length': String(objeto.size),
          'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': 'inline',
          'Cache-Control': 'private, no-store',
        },
      });
    },
  );

  return rutas;
}
