// Pantallas del admin (tarea 5.3). Se cargan de forma diferida desde src/rutas/rutas.tsx.
export { AdminLayout } from './AdminLayout';
export { AsignacionesPage } from './AsignacionesPage';
export { MaterialesPage } from './MaterialesPage';
export { ToleranciaPage } from './ToleranciaPage';
export { UsuariosPage } from './UsuariosPage';
// Producción por etapas (v2, F4.3):
export { ColaAprobacionPage } from './produccion/ColaAprobacionPage';
export { CorreccionesPage } from './produccion/CorreccionesPage';
export { HistorialPage } from './produccion/HistorialPage';
export { TableroGeneralPage } from './produccion/TableroGeneralPage';
// v2.2 (ADR 0049): informes solo del administrador.
export { ColadasPage } from './informes/ColadasPage';
export { EficienciaPage } from './informes/EficienciaPage';
export { InformesLayout } from './informes/InformesLayout';
export { RechazosPage } from './informes/RechazosPage';
