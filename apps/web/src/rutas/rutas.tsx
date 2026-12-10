import type { ComponentType } from 'react';
import { Navigate, type RouteObject } from 'react-router';
import { AppLayout, type HandleRuta } from '../components/layout/AppLayout';
import { NotFoundPage } from '../pages/NotFoundPage';
import { PantallaCarga } from '../pages/comunes/PantallaCarga';
import { RouteErrorPage } from '../pages/RouteErrorPage';
import { LoginPage } from '../pages/comunes/LoginPage';
import { InicioPorRol, RequiereArea, RequierePermiso, RequiereSesion } from './guardas';
import { etapasCompletasActivo, moduloConsumoActivo } from '../lib/modulos';
import { RaizApp } from './RaizApp';

/** Carga diferida de la página `/diseno`. */
export type CargarDiseno = () => Promise<{ DisenoPage: ComponentType }>;

export interface OpcionesRutas {
  /**
   * Si se pasa, registra `/diseno` (muestra del sistema visual) con carga diferida. La app la pasa
   * solo si `import.meta.env.DEV`: en producción el `import()` desaparece del bundle (y del precache).
   */
  diseno: CargarDiseno | null;
}

/**
 * Árbol de rutas (React Router 7, modo data). Se comparte entre `createBrowserRouter` (main.tsx) y
 * `createMemoryRouter` (pruebas).
 *
 * - `/login`: pública.
 * - Con sesión (`online` u `offline`): `/` redirige por rol; `/supervisor`, `/coordinador` y
 *   `/admin` exigen el permiso de su área (`/admin/validacion` es la cola de validación de
 *   consumos, ADR 0031); `/sincronizacion` es de todos.
 * - `/diseno`: solo en desarrollo, sin sesión (usa datos de ejemplo, nunca la API).
 */
export function crearRutas({ diseno }: OpcionesRutas): RouteObject[] {
  // Módulo de consumo de materia prima de la v1: sus rutas solo existen si se reactiva (ADR 0044, A4).
  const consumo = moduloConsumoActivo();
  const si = (activo: boolean, ruta: RouteObject): RouteObject[] => (activo ? [ruta] : []);
  // v3.3 (H4): el supervisor ve solo Qué producir, Nueva colada y Mis coladas. Lo demás se registra solo con
  // el interruptor de etapas completas; las direcciones viejas redirigen (no se borró nada).
  const etapas = etapasCompletasActivo();
  const ir = (path: string, to: string): RouteObject => ({
    path,
    element: <Navigate to={to} replace />,
  });
  const alInicio = (...paths: string[]): RouteObject[] =>
    etapas ? [] : paths.map((p) => ir(p, '/supervisor'));
  const rutasDev: RouteObject[] = diseno
    ? [
        {
          element: <AppLayout />,
          children: [
            {
              path: 'diseno',
              lazy: async () => ({ Component: (await diseno()).DisenoPage }),
              handle: {
                titulo: 'Sistema visual',
                subtitulo: 'Componentes base · Catmetal',
              } satisfies HandleRuta,
            },
          ],
        },
      ]
    : [];

  return [
    {
      path: '/',
      element: <RaizApp />,
      errorElement: <RouteErrorPage />,
      // Mientras se carga una ruta diferida en la primera navegación.
      hydrateFallbackElement: <PantallaCarga />,
      children: [
        { path: 'login', element: <LoginPage /> },
        ...rutasDev,
        {
          element: <RequiereSesion />,
          children: [
            {
              element: <AppLayout />,
              children: [
                {
                  // Límite de errores de las pantallas con sesión: el error se muestra dentro del
                  // layout (conserva la barra superior, la píldora de sync y el menú de la cuenta).
                  errorElement: <RouteErrorPage variante="seccion" />,
                  children: [
                    { index: true, element: <InicioPorRol /> },
                    {
                      path: 'supervisor',
                      element: <RequiereArea area="supervisor" />,
                      handle: {
                        titulo: 'Tablero de planta',
                        subtitulo: 'Supervisor · Producción por etapas',
                      } satisfies HandleRuta,
                      // Pantallas del supervisor en un fragmento aparte (carga diferida por rol): el
                      // coordinador y el admin no descargan los formularios ni el compresor de fotos. Los
                      // fragmentos igual quedan en el precache del Service Worker (funcionan offline). El
                      // inicio es el tablero de planta (v2); el consumo de materia prima se conserva en
                      // /supervisor/consumo, fuera del flujo principal (ADR 0031).
                      children: [
                        {
                          lazy: async () => ({
                            Component: (await import('../pages/supervisor')).SupervisorLayout,
                          }),
                          children: [
                            {
                              index: true,
                              ...(etapas
                                ? {}
                                : {
                                    handle: {
                                      titulo: 'Qué producir',
                                      subtitulo: 'Supervisor · La colada',
                                    } satisfies HandleRuta,
                                  }),
                              lazy: async () => ({
                                Component: etapas
                                  ? (await import('../pages/supervisor')).TableroPlantaPage
                                  : (await import('../pages/v3')).ConsolidadoPage,
                              }),
                            },
                            ...alInicio(
                              'planta/*',
                              'novedades/*',
                              'coladas/nueva',
                              'tipos-novedad',
                              'pendientes',
                            ),
                            ...(consumo ? [] : alInicio('consumo/*')),
                            ...si(etapas, {
                              path: 'planta/:ordenId/:etapa',
                              handle: {
                                titulo: 'Registrar etapa',
                                subtitulo: 'Supervisor · Producción por etapas',
                              } satisfies HandleRuta,
                              lazy: async () => ({
                                Component: (await import('../pages/supervisor')).RegistrarEtapaPage,
                              }),
                            }),
                            ...si(etapas, {
                              path: 'coladas/nueva',
                              handle: {
                                titulo: 'Registrar colada',
                                subtitulo: 'Supervisor · Producción por etapas',
                              } satisfies HandleRuta,
                              lazy: async () => ({
                                Component: (await import('../pages/supervisor'))
                                  .RegistrarColadaPage,
                              }),
                            }),
                            ...si(etapas, {
                              path: 'planta/:ordenId/:etapa/novedad',
                              handle: {
                                titulo: 'Novedad de etapa',
                                subtitulo: 'Supervisor · Producción por etapas',
                              } satisfies HandleRuta,
                              lazy: async () => ({
                                Component: (await import('../pages/supervisor')).NovedadEtapaPage,
                              }),
                            }),
                            ...si(etapas, {
                              path: 'novedades/:id/corregir',
                              handle: {
                                titulo: 'Corregir novedad',
                                subtitulo: 'Supervisor · Producción por etapas',
                              } satisfies HandleRuta,
                              lazy: async () => ({
                                Component: (await import('../pages/supervisor'))
                                  .CorregirNovedadPage,
                              }),
                            }),
                            {
                              path: 'coladas/v3',
                              handle: {
                                titulo: 'Nueva colada',
                                subtitulo: 'Supervisor · La colada',
                              } satisfies HandleRuta,
                              lazy: async () => ({
                                Component: (await import('../pages/v3')).ColadaNuevaPage,
                              }),
                            },
                            ...si(etapas, {
                              path: 'coladas/cerradas',
                              handle: {
                                titulo: 'Coladas cerradas',
                                subtitulo: 'Supervisor · La colada',
                              } satisfies HandleRuta,
                              lazy: async () => ({
                                Component: (await import('../pages/v3')).ColadasPage,
                              }),
                            }),
                            ...(etapas ? [] : [ir('coladas/cerradas', '/supervisor/coladas')]),
                            {
                              path: 'coladas',
                              handle: {
                                titulo: 'Mis coladas',
                                subtitulo: 'Supervisor · La colada',
                              } satisfies HandleRuta,
                              lazy: async () => ({
                                Component: (await import('../pages/v3')).MisColadasPage,
                              }),
                            },
                            ...si(etapas, {
                              path: 'pendientes',
                              handle: {
                                titulo: 'Pendientes por producir',
                                subtitulo: 'Supervisor · La colada',
                              } satisfies HandleRuta,
                              lazy: async () => ({
                                Component: (await import('../pages/v3')).ConsolidadoPage,
                              }),
                            }),
                            ...si(etapas, {
                              path: 'tipos-novedad',
                              handle: {
                                titulo: 'Tipos de novedad',
                                subtitulo: 'Supervisor · Requiere conexión',
                              } satisfies HandleRuta,
                              lazy: async () => ({
                                Component: (await import('../pages/supervisor')).TiposNovedadPage,
                              }),
                            }),
                            ...si(consumo, {
                              path: 'consumo',
                              handle: {
                                titulo: 'Mis órdenes en proceso',
                                subtitulo: 'Supervisor · Consumo de materia prima',
                              } satisfies HandleRuta,
                              children: [
                                {
                                  index: true,
                                  lazy: async () => ({
                                    Component: (await import('../pages/supervisor')).MisOrdenesPage,
                                  }),
                                },
                                {
                                  path: 'ordenes/:id',
                                  handle: { titulo: 'Detalle de orden' } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/supervisor'))
                                      .DetalleOrdenPage,
                                  }),
                                },
                                {
                                  path: 'ordenes/:id/registrar',
                                  handle: { titulo: 'Registro de Consumo' } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/supervisor'))
                                      .RegistroConsumoPage,
                                  }),
                                },
                              ],
                            }),
                          ],
                        },
                      ],
                    },
                    {
                      path: 'coordinador',
                      element: <RequiereArea area="coordinador" />,
                      handle: {
                        titulo: 'Órdenes de producción',
                        subtitulo: 'Coordinación de logística · Gestión de órdenes',
                      } satisfies HandleRuta,
                      // Pantallas del coordinador en su propio fragmento (carga diferida por rol), como
                      // las del supervisor: también quedan en el precache del Service Worker. El inicio
                      // son las órdenes de producción (v2, F4.2); la gestión de órdenes de materia
                      // prima (v1, ADR 0031) se conserva en /coordinador/ordenes. Las pantallas de
                      // producción exigen su permiso propio: el admin comparte el del área por el
                      // módulo de consumo pero no gestiona órdenes ni productos.
                      children: [
                        {
                          lazy: async () => ({
                            Component: (await import('../pages/coordinador')).CoordinadorLayout,
                          }),
                          children: [
                            {
                              element: <RequierePermiso permiso="ordenes_produccion.gestionar" />,
                              children: [
                                // v3.4 (G7, ADR 0068): sin el interruptor de etapas, el inicio del
                                // coordinador es el Tablero (consolidado + indicador del día); las
                                // órdenes de producción y el tablero de etapas de la v2 quedan ocultos
                                // (no se borró nada) y sus direcciones llevan al Tablero.
                                etapas
                                  ? {
                                      index: true,
                                      lazy: async () => ({
                                        Component: (await import('../pages/coordinador'))
                                          .OrdenesProduccionPage,
                                      }),
                                    }
                                  : {
                                      index: true,
                                      handle: {
                                        titulo: 'Tablero',
                                        subtitulo: 'Coordinación · Consolidado e indicador del día',
                                      } satisfies HandleRuta,
                                      lazy: async () => ({
                                        Component: (await import('../pages/v3'))
                                          .TableroCoordinadorPage,
                                      }),
                                    },
                                ...(etapas
                                  ? []
                                  : [
                                      ir('produccion/nueva', '/coordinador'),
                                      ir('produccion/:id', '/coordinador'),
                                      ir('tablero', '/coordinador'),
                                      ir('pendientes', '/coordinador'),
                                    ]),
                                ...si(etapas, {
                                  path: 'produccion/nueva',
                                  handle: {
                                    titulo: 'Nueva orden de producción',
                                    subtitulo: 'Coordinación de logística · Requiere conexión',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/coordinador'))
                                      .NuevaOrdenProduccionPage,
                                  }),
                                }),
                                ...si(etapas, {
                                  path: 'produccion/:id',
                                  handle: {
                                    titulo: 'Detalle de orden',
                                    subtitulo: 'Coordinación de logística · Producción por etapas',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/coordinador'))
                                      .DetalleOrdenProduccionPage,
                                  }),
                                }),
                                ...si(etapas, {
                                  path: 'tablero',
                                  handle: {
                                    titulo: 'Tablero de etapas y rechazos',
                                    subtitulo: 'Coordinación de logística · Producción por etapas',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/coordinador'))
                                      .TableroEtapasPage,
                                  }),
                                }),
                              ],
                            },
                            {
                              element: <RequierePermiso permiso="ordenes_produccion.gestionar" />,
                              children: [
                                {
                                  path: 'requerimiento',
                                  handle: {
                                    titulo: 'Requerimiento de producción',
                                    subtitulo: 'Coordinación · La colada',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/v3')).RequerimientoPage,
                                  }),
                                },
                                {
                                  path: 'coladas-por-aprobar',
                                  handle: {
                                    titulo: 'Coladas por aprobar',
                                    subtitulo: 'Coordinación · La colada',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/v3')).AprobacionColadasPage,
                                  }),
                                },
                                ...si(etapas, {
                                  path: 'pendientes',
                                  handle: {
                                    titulo: 'Pendientes por producir',
                                    subtitulo: 'Coordinación · La colada',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/v3')).ConsolidadoPage,
                                  }),
                                }),
                              ],
                            },
                            {
                              element: <RequierePermiso permiso="productos.gestionar" />,
                              children: [
                                {
                                  path: 'productos',
                                  handle: {
                                    titulo: 'Productos',
                                    subtitulo: 'Coordinación de logística · Requiere conexión',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/coordinador')).ProductosPage,
                                  }),
                                },
                              ],
                            },
                            {
                              element: <RequierePermiso permiso="productos.gestionar" />,
                              children: [
                                {
                                  path: 'productos/clases',
                                  handle: {
                                    titulo: 'Productos sin clase',
                                    subtitulo: 'Coordinación de logística · Requiere conexión',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/v3'))
                                      .ClasificarProductosPage,
                                  }),
                                },
                                {
                                  path: 'productos/importar',
                                  handle: {
                                    titulo: 'Importar productos',
                                    subtitulo: 'Coordinación de logística · Requiere conexión',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/coordinador'))
                                      .ImportarProductosPage,
                                  }),
                                },
                              ],
                            },
                            {
                              element: <RequierePermiso permiso="ordenes_compra.gestionar" />,
                              children: [
                                {
                                  path: 'ordenes-compra/nueva',
                                  handle: {
                                    titulo: 'Nueva orden de compra',
                                    subtitulo: 'Coordinación de logística · Requiere conexión',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/coordinador'))
                                      .NuevaOrdenCompraPage,
                                  }),
                                },
                              ],
                            },
                            {
                              element: <RequierePermiso permiso="ordenes_compra.ver" />,
                              children: [
                                {
                                  path: 'ordenes-compra',
                                  handle: {
                                    titulo: 'Órdenes de compra',
                                    subtitulo: 'Coordinación de logística · Requiere conexión',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/coordinador'))
                                      .OrdenesCompraPage,
                                  }),
                                },
                                {
                                  path: 'devoluciones',
                                  handle: {
                                    titulo: 'Devoluciones',
                                    subtitulo: 'Coordinación de logística · Requiere conexión',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/v3')).DevolucionesPage,
                                  }),
                                },
                                {
                                  path: 'ordenes-compra/:id',
                                  handle: {
                                    titulo: 'Detalle de orden de compra',
                                    subtitulo: 'Coordinación de logística · Requiere conexión',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/coordinador'))
                                      .DetalleOrdenCompraPage,
                                  }),
                                },
                              ],
                            },
                            {
                              element: <RequierePermiso permiso="indicadores.ver" />,
                              children: [
                                {
                                  path: 'coladas-cerradas',
                                  handle: {
                                    titulo: 'Coladas cerradas',
                                    subtitulo: 'Administración · La colada',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/v3')).ColadasPage,
                                  }),
                                },
                                {
                                  path: 'correcciones-coladas',
                                  handle: {
                                    titulo: 'Correcciones de coladas',
                                    subtitulo: 'Administración · La colada',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/v3'))
                                      .CorreccionesColadasPage,
                                  }),
                                },
                                {
                                  path: 'informes-v3',
                                  handle: {
                                    titulo: 'Informes de coladas',
                                    subtitulo: 'Administración · La colada',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/v3')).InformeV3Page,
                                  }),
                                },
                                {
                                  path: 'indicadores',
                                  handle: {
                                    titulo: 'Indicadores de producción',
                                    subtitulo: 'Coordinación de logística · Solo lectura',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/coordinador'))
                                      .IndicadoresPage,
                                  }),
                                },
                              ],
                            },
                            ...si(consumo, {
                              path: 'ordenes',
                              children: [
                                {
                                  index: true,
                                  lazy: async () => ({
                                    Component: (await import('../pages/coordinador')).OrdenesPage,
                                  }),
                                },
                                {
                                  path: 'nueva',
                                  lazy: async () => ({
                                    Component: (await import('../pages/coordinador'))
                                      .NuevaOrdenPage,
                                  }),
                                },
                                {
                                  path: ':id',
                                  lazy: async () => ({
                                    Component: (await import('../pages/coordinador'))
                                      .DetalleOrdenPage,
                                  }),
                                },
                              ],
                            }),
                          ],
                        },
                      ],
                    },
                    {
                      path: 'admin',
                      element: <RequiereArea area="admin" />,
                      handle: {
                        titulo: 'Administración',
                        subtitulo: 'Producción, aprobaciones, correcciones y usuarios',
                      } satisfies HandleRuta,
                      // Pantallas del admin en su propio fragmento (carga diferida por rol). Trabajan
                      // contra el servidor: sin conexión explican que la necesitan.
                      children: [
                        {
                          lazy: async () => ({
                            Component: (await import('../pages/admin')).AdminLayout,
                          }),
                          children: [
                            // v3.4 (H6, ADR 0068): sin el interruptor de etapas, el inicio del
                            // administrador es Informes; el Tablero general queda oculto (no se borró).
                            etapas
                              ? {
                                  index: true,
                                  handle: {
                                    titulo: 'Administración',
                                    subtitulo: 'Tablero general de producción',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/admin')).TableroGeneralPage,
                                  }),
                                }
                              : {
                                  // v3.4 (H6): un solo «Informes», con el contenido de la v3, como inicio.
                                  index: true,
                                  handle: {
                                    titulo: 'Informes',
                                    subtitulo: 'Administración · Coladas, consumo y devoluciones',
                                  } satisfies HandleRuta,
                                  lazy: async () => {
                                    const { InformeV3Page } = await import('../pages/v3');
                                    return { Component: () => <InformeV3Page incrustado /> };
                                  },
                                },
                            ...(etapas
                              ? []
                              : [
                                  ir('novedades', '/admin'),
                                  ir('correcciones', '/admin'),
                                  ir('informes', '/admin'),
                                  ir('informes/rechazos', '/admin'),
                                  ir('informes/coladas', '/admin'),
                                ]),
                            {
                              // v2.2 (ADR 0049): los informes los ve solo el administrador.
                              element: <RequierePermiso permiso="indicadores.ver" />,
                              children: [
                                ...si(etapas, {
                                  path: 'informes',
                                  handle: {
                                    titulo: 'Informes',
                                    subtitulo: 'Eficiencia, rechazos y coladas · Requiere conexión',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/admin')).InformesLayout,
                                  }),
                                  children: [
                                    {
                                      index: true,
                                      lazy: async () => ({
                                        Component: (await import('../pages/admin')).EficienciaPage,
                                      }),
                                    },
                                    {
                                      path: 'rechazos',
                                      lazy: async () => ({
                                        Component: (await import('../pages/admin')).RechazosPage,
                                      }),
                                    },
                                    {
                                      path: 'coladas',
                                      lazy: async () => ({
                                        Component: (await import('../pages/admin')).ColadasPage,
                                      }),
                                    },
                                  ],
                                }),
                              ],
                            },
                            // v3.4 (H6): pantallas de la colada y de consulta dentro de la Administración.
                            {
                              element: <RequierePermiso permiso="correcciones.registrar" />,
                              children: [
                                {
                                  path: 'correcciones-coladas',
                                  handle: {
                                    titulo: 'Correcciones de coladas',
                                    subtitulo: 'Administración · Aprobar o rechazar',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/v3'))
                                      .CorreccionesColadasPage,
                                  }),
                                },
                              ],
                            },
                            {
                              element: <RequierePermiso permiso="produccion.ver" />,
                              children: [
                                {
                                  path: 'coladas',
                                  handle: {
                                    titulo: 'Coladas',
                                    subtitulo: 'Administración · Solo lectura',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/v3')).ConsultaColadasPage,
                                  }),
                                },
                              ],
                            },
                            {
                              element: <RequierePermiso permiso="ordenes_compra.ver" />,
                              children: [
                                {
                                  path: 'devoluciones',
                                  handle: {
                                    titulo: 'Devoluciones',
                                    subtitulo: 'Administración · Indicador',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/v3')).DevolucionesPage,
                                  }),
                                },
                                {
                                  path: 'ordenes-compra',
                                  handle: {
                                    titulo: 'Órdenes de compra',
                                    subtitulo: 'Administración · Solo consulta',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/coordinador'))
                                      .OrdenesCompraPage,
                                  }),
                                },
                              ],
                            },
                            {
                              element: <RequierePermiso permiso="admin.gestionar" />,
                              children: [
                                {
                                  path: 'configuracion',
                                  handle: {
                                    titulo: 'Configuración',
                                    subtitulo: 'Administración · Catálogos, costos y etapas',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/v3')).ConfiguracionPage,
                                  }),
                                },
                              ],
                            },
                            // v3.4 (H6): Aprobaciones y Correcciones de órdenes de la v2, solo con el interruptor.
                            ...si(etapas, {
                              element: <RequierePermiso permiso="novedades.decidir" />,
                              children: [
                                {
                                  path: 'novedades',
                                  handle: {
                                    titulo: 'Administración',
                                    subtitulo: 'Aprobación de novedades',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/admin')).ColaAprobacionPage,
                                  }),
                                },
                              ],
                            }),
                            ...si(etapas, {
                              element: <RequierePermiso permiso="correcciones.registrar" />,
                              children: [
                                {
                                  path: 'correcciones',
                                  handle: {
                                    titulo: 'Administración',
                                    subtitulo: 'Correcciones',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/admin')).CorreccionesPage,
                                  }),
                                },
                              ],
                            }),
                            {
                              element: <RequierePermiso permiso="auditoria.ver_todo" />,
                              children: [
                                {
                                  path: 'historial',
                                  handle: {
                                    titulo: 'Administración',
                                    subtitulo: 'Historial',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/admin')).HistorialPage,
                                  }),
                                },
                              ],
                            },
                            {
                              path: 'usuarios',
                              handle: {
                                titulo: 'Administración',
                                subtitulo: 'Usuarios',
                              } satisfies HandleRuta,
                              lazy: async () => ({
                                Component: (await import('../pages/admin')).UsuariosPage,
                              }),
                            },
                            {
                              // Detalle de una orden de producción en solo lectura (GET /mfg-orders/:id):
                              // la misma pantalla del coordinador, sin su permiso de gestión.
                              element: <RequierePermiso permiso="produccion.ver" />,
                              children: [
                                {
                                  path: 'ordenes/:id',
                                  handle: {
                                    titulo: 'Detalle de orden',
                                    subtitulo: 'Administración · Solo lectura',
                                  } satisfies HandleRuta,
                                  lazy: async () => ({
                                    Component: (await import('../pages/coordinador'))
                                      .DetalleOrdenProduccionPage,
                                  }),
                                },
                              ],
                            },
                            ...si(consumo, {
                              path: 'materiales',
                              handle: {
                                titulo: 'Administración',
                                subtitulo: 'Materiales',
                              } satisfies HandleRuta,
                              lazy: async () => ({
                                Component: (await import('../pages/admin')).MaterialesPage,
                              }),
                            }),
                            ...si(consumo, {
                              path: 'asignaciones',
                              handle: {
                                titulo: 'Administración',
                                subtitulo: 'Asignación de supervisores',
                              } satisfies HandleRuta,
                              lazy: async () => ({
                                Component: (await import('../pages/admin')).AsignacionesPage,
                              }),
                            }),
                            ...si(consumo, {
                              path: 'tolerancia',
                              handle: {
                                titulo: 'Administración',
                                subtitulo: 'Tolerancia',
                              } satisfies HandleRuta,
                              lazy: async () => ({
                                Component: (await import('../pages/admin')).ToleranciaPage,
                              }),
                            }),
                          ],
                        },
                        ...si(consumo, {
                          // Cola de validación de consumos (antes, del jefe; ADR 0031). Fuera del
                          // AdminLayout: tolera cortes con la copia local (S5), a diferencia de las
                          // secciones de administración, que trabajan contra el servidor.
                          path: 'validacion',
                          handle: {
                            titulo: 'Validación de Consumos',
                            subtitulo: 'Administración · Rol: Aprobador',
                          } satisfies HandleRuta,
                          lazy: async () => ({
                            // Fragmento propio: las secciones de administración no lo descargan.
                            Component: (await import('../pages/admin/ValidacionPage'))
                              .ValidacionPage,
                          }),
                        }),
                      ],
                    },
                    {
                      path: 'sincronizacion',
                      handle: {
                        titulo: 'Estado de sincronización',
                        subtitulo: 'Registros guardados en esta tablet',
                      } satisfies HandleRuta,
                      // Fragmento aparte (no hace falta para el login ni para la primera pantalla); queda
                      // en el precache del Service Worker como los demás.
                      lazy: async () => ({
                        Component: (await import('../pages/comunes/EstadoSincronizacionPage'))
                          .EstadoSincronizacionPage,
                      }),
                    },
                    { path: '*', element: <NotFoundPage /> },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ];
}
