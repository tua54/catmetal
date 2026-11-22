import { NavLink, Outlet } from 'react-router';
import { cx } from '../../components/ui/clases';

const SECCIONES = [
  { ruta: '/supervisor', texto: 'Tablero de planta', exacta: true },
  { ruta: '/supervisor/tipos-novedad', texto: 'Tipos de novedad', exacta: false },
  // El módulo de consumo de materia prima se conserva, fuera del flujo principal (ADR 0031).
  { ruta: '/supervisor/consumo', texto: 'Consumo de materia prima', exacta: false },
] as const;

/**
 * Estructura de `/supervisor`: navegación entre el tablero de planta (inicio), los tipos de novedad y
 * el módulo de consumo de materia prima. Cada pantalla trae su propio `<h1>`.
 */
export function SupervisorLayout() {
  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Secciones del supervisor">
        <ul className="flex flex-nowrap gap-2 overflow-x-auto overflow-y-hidden border-b border-line-200">
          {SECCIONES.map((seccion) => (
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
