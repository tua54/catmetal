import type { Permiso } from '@catmetal/shared';
import { Link, Outlet, useLocation } from 'react-router';
import { useSesion } from '../../auth';
import { cx } from '../../components/ui/clases';
import { etapasCompletasActivo, moduloConsumoActivo } from '../../lib/modulos';
import { tienePermisoCacheado } from '../../rutas/acceso';

interface Seccion {
  ruta: string;
  texto: string;
  /** Prefijos de ruta en los que la sección figura como actual. */
  prefijos: readonly string[];
  /** La sección solo se ofrece a quien tiene este permiso. */
  permiso: Permiso;
}

/**
 * v3.4 (G7, ADR 0068): menú del coordinador con la v3. Tablero (inicio: consolidado + indicador del
 * día) · Órdenes de compra · Requerimiento · Aprobar coladas · Devoluciones · Productos. «Productos sin
 * clase» se abre desde Productos. Las pantallas de la v2 quedan tras `VITE_ETAPAS_COMPLETAS`.
 */
const SECCIONES_V34: readonly Seccion[] = [
  {
    ruta: '/coordinador',
    texto: 'Tablero',
    prefijos: [],
    permiso: 'ordenes_produccion.gestionar',
  },
  {
    ruta: '/coordinador/ordenes-compra',
    texto: 'Órdenes de compra',
    prefijos: ['/coordinador/ordenes-compra'],
    permiso: 'ordenes_compra.ver',
  },
  {
    ruta: '/coordinador/requerimiento',
    texto: 'Requerimiento',
    prefijos: ['/coordinador/requerimiento'],
    permiso: 'ordenes_produccion.gestionar',
  },
  {
    ruta: '/coordinador/coladas-por-aprobar',
    texto: 'Aprobar coladas',
    prefijos: ['/coordinador/coladas-por-aprobar'],
    permiso: 'ordenes_produccion.gestionar',
  },
  {
    ruta: '/coordinador/devoluciones',
    texto: 'Devoluciones',
    prefijos: ['/coordinador/devoluciones'],
    permiso: 'ordenes_compra.ver',
  },
  {
    ruta: '/coordinador/productos',
    texto: 'Productos',
    prefijos: ['/coordinador/productos'],
    permiso: 'productos.gestionar',
  },
];

/** Menú completo con las etapas de la v2 (interruptor encendido): el de antes de la v3.4. */
const SECCIONES: readonly Seccion[] = [
  {
    ruta: '/coordinador',
    texto: 'Órdenes de producción',
    prefijos: ['/coordinador/produccion'],
    permiso: 'ordenes_produccion.gestionar',
  },
  {
    ruta: '/coordinador/requerimiento',
    texto: 'Requerimiento',
    prefijos: ['/coordinador/requerimiento'],
    permiso: 'ordenes_produccion.gestionar',
  },
  {
    ruta: '/coordinador/coladas-por-aprobar',
    texto: 'Coladas por aprobar',
    prefijos: ['/coordinador/coladas-por-aprobar'],
    permiso: 'ordenes_produccion.gestionar',
  },
  {
    ruta: '/coordinador/pendientes',
    texto: 'Pendientes',
    prefijos: ['/coordinador/pendientes'],
    permiso: 'ordenes_produccion.gestionar',
  },
  {
    ruta: '/coordinador/tablero',
    texto: 'Tablero de etapas y rechazos',
    prefijos: ['/coordinador/tablero'],
    permiso: 'ordenes_produccion.gestionar',
  },
  {
    ruta: '/coordinador/productos',
    texto: 'Productos',
    prefijos: ['/coordinador/productos'],
    permiso: 'productos.gestionar',
  },
  {
    ruta: '/coordinador/productos/clases',
    texto: 'Productos sin clase',
    prefijos: ['/coordinador/productos/clases'],
    permiso: 'productos.gestionar',
  },
  {
    ruta: '/coordinador/ordenes-compra',
    texto: 'Órdenes de compra',
    prefijos: ['/coordinador/ordenes-compra'],
    permiso: 'ordenes_compra.ver',
  },
  {
    ruta: '/coordinador/devoluciones',
    texto: 'Devoluciones',
    prefijos: ['/coordinador/devoluciones'],
    permiso: 'ordenes_compra.ver',
  },
];

// El módulo de consumo de materia prima está oculto salvo que se reactive (ADR 0044, A4).
const SECCION_CONSUMO: Seccion = {
  ruta: '/coordinador/ordenes',
  texto: 'Consumo de materia prima',
  prefijos: ['/coordinador/ordenes'],
  permiso: 'ordenes.gestionar',
};

/**
 * Estructura de `/coordinador`: navegación entre las órdenes de producción (inicio), el tablero de
 * etapas, los productos y el módulo de consumo de materia prima. Cada sección se ofrece solo a
 * quien tiene su permiso (el admin entra al módulo de consumo desde la cola de validación y no ve
 * las demás). Cada pantalla trae su propio `<h1>`.
 */
export function CoordinadorLayout() {
  const { pathname } = useLocation();
  const usuario = useSesion((estado) => estado.usuario);
  const permisos = useSesion((estado) => estado.permisos);
  const base = etapasCompletasActivo() ? SECCIONES : SECCIONES_V34;
  const secciones = (moduloConsumoActivo() ? [...base, SECCION_CONSUMO] : base).filter((s) =>
    tienePermisoCacheado({ usuario, permisos }, s.permiso),
  );

  return (
    <div className="flex flex-col gap-6">
      {secciones.length > 1 && (
        <nav aria-label="Secciones del coordinador">
          <ul className="flex flex-nowrap gap-2 overflow-x-auto overflow-y-hidden border-b border-line-200">
            {secciones.map((seccion) => {
              const activa =
                pathname === seccion.ruta ||
                seccion.prefijos.some((p) => pathname === p || pathname.startsWith(`${p}/`));
              return (
                <li key={seccion.ruta}>
                  <Link
                    to={seccion.ruta}
                    aria-current={activa ? 'page' : undefined}
                    className={cx(
                      '-mb-px inline-flex min-h-12 items-center whitespace-nowrap border-b-[3px] px-4 text-base font-semibold',
                      activa
                        ? 'border-brand-600 text-brand-600'
                        : 'border-transparent text-ink-700 active:bg-surface-200',
                    )}
                  >
                    {seccion.texto}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
      <Outlet />
    </div>
  );
}
