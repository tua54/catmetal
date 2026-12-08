import { NavLink, Outlet } from 'react-router';
import { cx } from '../../components/ui/clases';
import { moduloConsumoActivo } from '../../lib/modulos';

const SECCIONES = [
  { ruta: '/supervisor', texto: 'Tablero de planta', exacta: true },
  // v2.2 (ADR 0045): la carga al horno y las órdenes vaciadas; funciona sin conexión.
  { ruta: '/supervisor/coladas/nueva', texto: 'Registrar colada', exacta: false },
  { ruta: '/supervisor/coladas/v3', texto: 'Nueva colada', exacta: false },
  { ruta: '/supervisor/coladas/cerradas', texto: 'Coladas cerradas', exacta: false },
  { ruta: '/supervisor/pendientes', texto: 'Pendientes', exacta: false },
  { ruta: '/supervisor/tipos-novedad', texto: 'Tipos de novedad', exacta: false },
] as const;

// El módulo de consumo de materia prima está oculto salvo que se reactive (ADR 0044, A4).
const SECCION_CONSUMO = {
  ruta: '/supervisor/consumo',
  texto: 'Consumo de materia prima',
  exacta: false,
} as const;

/**
 * Estructura de `/supervisor`: navegación entre el tablero de planta (inicio), los tipos de novedad y
 * el módulo de consumo de materia prima. Cada pantalla trae su propio `<h1>`.
 */
export function SupervisorLayout() {
  const secciones = moduloConsumoActivo() ? [...SECCIONES, SECCION_CONSUMO] : SECCIONES;
  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Secciones del supervisor">
        <ul className="flex flex-nowrap gap-2 overflow-x-auto overflow-y-hidden border-b border-line-200">
          {secciones.map((seccion) => (
            <li key={seccion.ruta}>
              <NavLink
                to={seccion.ruta}
                end={seccion.exacta}
                className={({ isActive }) =>
                  cx(
                    '-mb-px inline-flex min-h-12 items-center whitespace-nowrap border-b-[3px] px-4 text-base font-semibold',
                    isActive
                      ? 'border-brand-600 text-brand-600'
                      : 'border-transparent text-ink-700 active:bg-surface-200',
                  )
                }
              >
                {seccion.texto}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <Outlet />
    </div>
  );
}
