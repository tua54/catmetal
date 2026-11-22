// Pantallas del coordinador de logística (fragmento aparte, carga diferida por rol).
// Producción por etapas (v2, F4.2):
export { CoordinadorLayout } from './CoordinadorLayout';
export { DetalleOrdenProduccionPage } from './produccion/DetalleOrdenProduccionPage';
export { NuevaOrdenProduccionPage } from './produccion/NuevaOrdenProduccionPage';
export { OrdenesProduccionPage } from './produccion/OrdenesProduccionPage';
export { ProductosPage } from './produccion/ProductosPage';
export { TableroEtapasPage } from './produccion/TableroEtapasPage';
export { ImportarProductosPage } from './importacion/ImportarProductosPage';
export { DetalleOrdenCompraPage } from './compras/DetalleOrdenCompraPage';
export { NuevaOrdenCompraPage } from './compras/NuevaOrdenCompraPage';
export { OrdenesCompraPage } from './compras/OrdenesCompraPage';
export { IndicadoresPage } from './indicadores/IndicadoresPage';
// Módulo de consumo de materia prima (v1, fuera del flujo principal; ADR 0031):
export { DetalleOrdenPage } from './ordenes/DetalleOrdenPage';
export { NuevaOrdenPage } from './ordenes/NuevaOrdenPage';
export { OrdenesPage } from './ordenes/OrdenesPage';
