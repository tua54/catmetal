// Aplicación Hono del Worker. Atiende todas las rutas (ADR 0004):
//   /api/v1/*  → API (Hono)
//   /api/*     → 404 JSON con el formato único (nunca el shell de la SPA)
//   el resto   → PWA compilada vía `env.ASSETS` (aplica `not_found_handling = single-page-application`)

import { Hono } from 'hono';
import { cabecerasSeguridad } from './cabeceras';
import { manejarError, manejarNoEncontrado } from './errores';
import { limitarCuerpo } from './middleware/limite-cuerpo';
import { exigirModuloConsumo, PREFIJOS_MODULO_CONSUMO } from './middleware/modulo-consumo';
import { verificarOrigen } from './middleware/origen';
import { verificarSecretos } from './middleware/secretos';
import { verificarVersionCliente } from './middleware/version-cliente';
import { crearRutasAuditoria } from './rutas/auditoria';
import { crearRutasAuth } from './rutas/auth';
import { crearRutasConsumos } from './rutas/consumos';
import { crearRutasColadas } from './rutas/coladas';
import { crearRutasPours } from './rutas/pours';
import { crearRutasV3 } from './rutas/v3';
import { crearRutasCorrecciones } from './rutas/correcciones';
import { crearRutasEvidencias } from './rutas/evidencias';
import { crearRutasFotosNovedadEtapa } from './rutas/fotos-novedad-etapa';
import { crearRutasImportacionProductos } from './rutas/importacion-productos';
import { crearRutasIndicadores } from './rutas/indicadores';
import { crearRutasInformes } from './rutas/informes';
import { crearRutasMateriales } from './rutas/materiales';
import { crearRutasNovedadesEtapa } from './rutas/novedades-etapa';
import { crearRutasOrdenes } from './rutas/ordenes';
import { crearRutasAsignaciones, crearRutasOrdenesCompra } from './rutas/ordenes-compra';
import { crearRutasOrdenesProduccion } from './rutas/ordenes-produccion';
import { crearRutasProductos } from './rutas/productos';
import { crearRutasTiposNovedad } from './rutas/tipos-novedad';
import { crearRutasReportes } from './rutas/reportes';
import { crearRutasSettings } from './rutas/settings';
import { crearRutasSync } from './rutas/sync';
import { crearRutasTablero } from './rutas/tablero';
import { crearRutasUsuarios } from './rutas/usuarios';
import { crearRutasValidaciones } from './rutas/validaciones';
import type { AppEnv } from './tipos';

/** Rutas de la API bajo `/api/v1`. */
function crearApi(): Hono<AppEnv> {
  const api = new Hono<AppEnv>();

  api.get('/health', (c) =>
    c.json({ ok: true, entorno: c.env.ENTORNO, hora_servidor: new Date().toISOString() }),
  );
  // Módulo de consumo de la v1: apagado por defecto (A4, ADR 0044).
  for (const prefijo of PREFIJOS_MODULO_CONSUMO) {
    api.use(prefijo, exigirModuloConsumo);
    api.use(`${prefijo}/*`, exigirModuloConsumo);
  }
  api.route('/auth', crearRutasAuth());
  api.route('/users', crearRutasUsuarios());
  api.route('/materials', crearRutasMateriales());
  api.route('/products', crearRutasProductos());
  api.route('/mfg-orders', crearRutasOrdenesProduccion());
  api.route('/stage-incidents', crearRutasNovedadesEtapa());
  api.route('/incident-photos', crearRutasFotosNovedadEtapa());
  api.route('/purchase-orders', crearRutasOrdenesCompra());
  api.route('/allocations', crearRutasAsignaciones());
  api.route('/corrections', crearRutasCorrecciones());
  api.route('/plant', crearRutasTablero());
  api.route('/product-imports', crearRutasImportacionProductos());
  api.route('/indicators', crearRutasIndicadores());
  // v2.2: coladas (las registra el supervisor) e informes de eficiencia y rechazos (solo el admin).
  api.route('/heats', crearRutasColadas());
  // v3: la colada como centro (ADR 0051).
  api.route('/pours', crearRutasPours());
  api.route('/', crearRutasV3());
  api.route('/analytics', crearRutasInformes());
  api.route('/incident-types', crearRutasTiposNovedad());
  api.route('/settings', crearRutasSettings());
  api.route('/orders', crearRutasOrdenes());
  api.route('/sync', crearRutasSync());
  // Sub-apps de las tareas 2.2–2.4: se montan en la raíz y declaran sus rutas completas, porque
  // comparten prefijos (`/orders/:id/consumptions`, `/consumptions/:id/approve`). Así cada tarea
  // edita solo su archivo de rutas.
  api.route('/', crearRutasConsumos());
  api.route('/', crearRutasEvidencias());
  api.route('/', crearRutasValidaciones());
  api.route('/', crearRutasAuditoria());
  api.route('/', crearRutasReportes());

  return api;
}

/**
 * Sirve un asset estático. La respuesta de `env.ASSETS.fetch` tiene cabeceras inmutables: se copia
 * en una `Response` nueva para que el middleware pueda añadir las cabeceras de seguridad.
 */
async function servirAsset(request: Request, assets: Fetcher): Promise<Response> {
  const respuesta = await assets.fetch(request);
  return new Response(respuesta.body, respuesta);
}

export function crearApp(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use('*', cabecerasSeguridad);
  app.onError(manejarError);
  app.notFound(manejarNoEncontrado);
  // Secretos fuertes y distintos (H-07): si no, toda la API responde 500 sin firmar nada.
  app.use('/api', verificarSecretos);
  app.use('/api/*', verificarSecretos);
  // CSRF por Origin en toda la API, antes de cualquier ruta (también en /auth/login y /auth/refresh).
  app.use('/api', verificarOrigen);
  app.use('/api/*', verificarOrigen);
  // Versión mínima del cliente (B5, ADR 0026): 426 antes de leer el cuerpo, autenticar o tocar D1.
  app.use('/api/v1/*', verificarVersionCliente);
  // Tamaño máximo del cuerpo (H-05), antes de autenticar, validar o tocar D1.
  app.use('/api/v1/*', limitarCuerpo);

  app.route('/api/v1', crearApi());
  app.all('/api', manejarNoEncontrado);
  app.all('/api/*', manejarNoEncontrado);

  app.all('*', (c) => servirAsset(c.req.raw, c.env.ASSETS));

  return app;
}

export const app = crearApp();
