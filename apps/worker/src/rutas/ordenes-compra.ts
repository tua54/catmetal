// Rutas `/api/v1/purchase-orders` y `/api/v1/allocations` (v2, ADR 0037). Crear, subir el PDF y
// asignar: `ordenes_compra.gestionar` (coordinador). Leer y descargar el PDF: `ordenes_compra.ver`
// (coordinador y admin, AR-12). El bucket es privado: el PDF solo sale por aquí.

import {
  adjuntarPdfOrdenCompraSchema,
  crearAsignacionSchema,
  crearOrdenCompraSchema,
  idParamSchema,
  listarOrdenesCompraQuerySchema,
  MAX_PDF_ORDEN_COMPRA_BYTES,
} from '@catmetal/shared';
import { Hono } from 'hono';
import { contextoDesdeHono } from '../dominio/contexto';
import { leerCuerpoLimitado, sha256Hex, tipoDeContenido } from '../dominio/evidencias';
import {
  adjuntarPdfOrdenCompra,
  buscarOrdenCompra,
  ordenCompraDe,
  crearAsignacion,
  crearOrdenCompra,
  detalleOrdenCompra,
  listarOrdenesCompra,
} from '../dominio/ordenes-compra';
import { planMarcarPdfSubido, validarPdf } from '../dominio/pdf-orden-compra';
import { ejecutarPlan } from '../dominio/plan';
import { ErrorApi } from '../errores';
import { registrar } from '../log';
import { autenticar, requierePermiso } from '../middleware/autenticar';
import type { AppEnv } from '../tipos';
import { validar } from '../validacion';

export function crearRutasOrdenesCompra(): Hono<AppEnv> {
  const rutas = new Hono<AppEnv>();
  rutas.use('*', autenticar);

  rutas.get(
    '/',
    requierePermiso('ordenes_compra.ver'),
    validar('query', listarOrdenesCompraQuerySchema),
    async (c) => c.json(await listarOrdenesCompra(c.env.DB, c.req.valid('query'))),
  );

  rutas.post(
    '/',
    requierePermiso('ordenes_compra.gestionar'),
    validar('json', crearOrdenCompraSchema),
    async (c) => {
      const plan = await crearOrdenCompra(contextoDesdeHono(c), c.req.valid('json'));
      return c.json(await ejecutarPlan(c.env.DB, plan), 201);
    },
  );

  rutas.get(
    '/:id',
    requierePermiso('ordenes_compra.ver'),
    validar('param', idParamSchema),
    async (c) => c.json(await detalleOrdenCompra(c.env.DB, c.req.valid('param').id)),
  );

  // Adjuntar el PDF a una orden de compra que no lo tiene (A6); los bytes se suben con el PUT.
  rutas.post(
    '/:id/pdf',
    requierePermiso('ordenes_compra.gestionar'),
    validar('param', idParamSchema),
    validar('json', adjuntarPdfOrdenCompraSchema),
    async (c) => {
      const plan = await adjuntarPdfOrdenCompra(
        contextoDesdeHono(c),
        c.req.valid('param').id,
        c.req.valid('json'),
      );
      return c.json(await ejecutarPlan(c.env.DB, plan), 201);
    },
  );

  // Subida del PDF declarado al crear la orden: tipo por magic bytes, tamaño y sha256 declarados.
  rutas.put(
    '/:id/pdf',
    requierePermiso('ordenes_compra.gestionar'),
    validar('param', idParamSchema),
    async (c) => {
      const anunciado = Number(c.req.header('Content-Length') ?? '0');
      if (anunciado > MAX_PDF_ORDEN_COMPRA_BYTES) {
        throw new ErrorApi('EVIDENCIA_DEMASIADO_GRANDE');
      }
      const ctx = contextoDesdeHono(c);
      const orden = await buscarOrdenCompra(ctx.db, c.req.valid('param').id);
      if (orden === null || orden.pdf_storage_key === null) {
        throw new ErrorApi('NO_ENCONTRADO');
      }
      const bytes = await leerCuerpoLimitado(c.req.raw.body, MAX_PDF_ORDEN_COMPRA_BYTES);
      if (bytes === null) {
        throw new ErrorApi('EVIDENCIA_DEMASIADO_GRANDE');
      }
      if (orden.pdf_subido === 1) {
        if ((await sha256Hex(bytes)) === orden.pdf_sha256) {
          const { pdf_storage_key: _clave, ...publica } = orden;
          void _clave;
          return c.json(ordenCompraDe({ ...publica, pdf_subido: 1 }));
        }
        throw new ErrorApi('EVIDENCIA_YA_SUBIDA');
      }
      const sha256 = await validarPdf(
        { sha256: orden.pdf_sha256 ?? '', tamano_bytes: orden.pdf_tamano_bytes ?? 0 },
        bytes,
        tipoDeContenido(c.req.header('Content-Type')),
      );
      await c.env.EVIDENCE.put(orden.pdf_storage_key, bytes, {
        sha256,
        httpMetadata: { contentType: 'application/pdf' },
        customMetadata: { sha256 },
      });
      const plan = planMarcarPdfSubido(ctx, orden);
      try {
        return c.json(await ejecutarPlan(ctx.db, plan));
      } catch (error) {
        if (error === plan.siNoAplica) {
          const actual = await detalleOrdenCompra(ctx.db, orden.id).catch(() => null);
          if (actual?.orden_compra.pdf_subido === true) {
            return c.json(actual.orden_compra);
          }
        } else {
          registrar('aviso', 'pdf_orden_compra_no_confirmado', { orden_compra_id: orden.id });
        }
        throw error;
      }
    },
  );

  rutas.get(
    '/:id/pdf',
    requierePermiso('ordenes_compra.ver'),
    validar('param', idParamSchema),
    async (c) => {
      const orden = await buscarOrdenCompra(c.env.DB, c.req.valid('param').id);
      const objeto =
        orden !== null && orden.pdf_subido === 1 && orden.pdf_storage_key !== null
          ? await c.env.EVIDENCE.get(orden.pdf_storage_key)
          : null;
      if (objeto === null) {
        throw new ErrorApi('NO_ENCONTRADO');
      }
      return new Response(objeto.body, {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Length': String(objeto.size),
          'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': 'attachment; filename="orden-de-compra.pdf"',
          'Cache-Control': 'private, no-store',
        },
      });
    },
  );

  return rutas;
}

export function crearRutasAsignaciones(): Hono<AppEnv> {
  const rutas = new Hono<AppEnv>();
  rutas.use('*', autenticar);

  rutas.post(
    '/',
    requierePermiso('ordenes_compra.gestionar'),
    validar('json', crearAsignacionSchema),
    async (c) => {
      const plan = await crearAsignacion(contextoDesdeHono(c), c.req.valid('json'));
      return c.json(await ejecutarPlan(c.env.DB, plan), 201);
    },
  );

  return rutas;
}
