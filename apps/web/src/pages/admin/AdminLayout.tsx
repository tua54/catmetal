import { NavLink, Outlet } from 'react-router';
import { Aviso } from '../../components/ui';
import { cx } from '../../components/ui/clases';
import { useEnLinea } from '../../features/admin/formularios';
import { moduloConsumoActivo } from '../../lib/modulos';

const SECCIONES = [
  { ruta: '/admin', texto: 'Tablero general', exacta: true },
  { ruta: '/admin/novedades', texto: 'Aprobaciones', exacta: false },
  { ruta: '/admin/correcciones', texto: 'Correcciones', exacta: false },
  { ruta: '/admin/historial', texto: 'Historial', exacta: false },
  { ruta: '/admin/usuarios', texto: 'Usuarios', exacta: false },
  // Pantallas del coordinador que el admin ve en solo lectura: se enlazan, no se duplican.
  { ruta: '/coordinador/ordenes-compra', texto: 'Órdenes de compra', exacta: false },
  { ruta: '/coordinador/devoluciones', texto: 'Devoluciones', exacta: false },
  // v2.2 (ADR 0049): informes de eficiencia, rechazos y coladas, solo del administrador.
  { ruta: '/admin/informes', texto: 'Informes', exacta: false },
  { ruta: '/coordinador/correcciones-coladas', texto: 'Correcciones de coladas', exacta: false },
  { ruta: '/coordinador/coladas-cerradas', texto: 'Coladas cerradas', exacta: false },
  { ruta: '/coordinador/informes-v3', texto: 'Informes de coladas', exacta: false },
] as const;

// Módulo de consumo de materia prima (v1): oculto salvo que se reactive (ADR 0044, A4).
const SECCIONES_CONSUMO = [
  { ruta: '/admin/materiales', texto: 'Materiales', exacta: false },
  { ruta: '/admin/asignaciones', texto: 'Asignaciones', exacta: false },
  { ruta: '/admin/tolerancia', texto: 'Tolerancia', exacta: false },
  // La cola de validación de consumos es del admin desde la v2 (ADR 0031). Va fuera de este layout
  // (tolera cortes con la copia local), así que la pestaña lleva a otra pantalla.
  { ruta: '/admin/validacion', texto: 'Validación de consumos', exacta: false },
] as const;

/**
 * Estructura de `/admin`: encabezado "Administración" y navegación entre secciones (enlaces con
 * `aria-current="page"` en la sección abierta; ≥ 44 px). Las pantallas trabajan contra el servidor.
 */
export function AdminLayout() {
  const enLinea = useEnLinea();
  const secciones = moduloConsumoActivo() ? [...SECCIONES, ...SECCIONES_CONSUMO] : SECCIONES;
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">Administración</h1>
      <nav aria-label="Secciones de administración">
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
      {!enLinea && (
        <Aviso tono="advertencia" anunciar titulo="Sin conexión con el servidor">
          Puede revisar lo que ya se cargó, pero los cambios no se pueden guardar hasta que vuelva
          la conexión.
        </Aviso>
      )}
      <Outlet />
    </div>
  );
}
