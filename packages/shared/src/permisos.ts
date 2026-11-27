// Permisos por rol según el ADR 0031 (enmendado por el ADR 0038, AR-12), que reemplaza la tabla de
// docs/spec.md §3. Roles de la v2: `supervisor`, `coordinador_logistica` y `admin` (el rol `jefe`
// desaparece; la migración 0010 lo convierte en `coordinador_logistica`).
//
// v2.2 (ADR 0049, B4): `indicadores.ver` (informes, indicadores y exportaciones CSV) es solo del admin.
//
// Estos permisos responden "¿este rol puede hacer este tipo de acción?". Hay restricciones que NO
// son permisos sino reglas de datos, y las aplica siempre el Worker sobre cada registro:
//   - Nadie decide lo que reportó (`AUTOAPROBACION`, también por trigger). En el módulo de consumo,
//     `consumos.validar` nunca aplica a un consumo registrado por el mismo usuario (S9), ni a uno con
//     `requiere_novedad = 1` sin novedad (REQUIERE_NOVEDAD).
//   - El supervisor, en el módulo de consumo, solo ve y registra en las órdenes que tiene asignadas
//     (y en proceso), y solo ve su propia auditoría. En producción por etapas ve todas las órdenes
//     abiertas (R3).
//   - `consumos.editar_propio` solo aplica a consumos propios en estado `pendiente` (S4).
//   - `produccion.reportar` solo sobre las etapas productivas y `recepcion.registrar` solo sobre la
//     etapa `recepcion` (ADR 0038, AR-12).
// El cliente usa estos permisos solo para ocultar botones; el Worker los revalida en cada petición.

import type { Rol } from './dominio';

export const PERMISOS = [
  // Producción por etapas (v2)
  'produccion.ver',
  'produccion.reportar',
  'tipos_novedad.gestionar',
  'ordenes_produccion.gestionar',
  'ordenes_produccion.asignar_responsable',
  'productos.gestionar',
  'recepcion.registrar',
  'ordenes_compra.gestionar',
  'ordenes_compra.ver',
  'novedades.decidir',
  'correcciones.registrar',
  'indicadores.ver',
  'auditoria.ver_todo',
  'admin.gestionar',
  // Módulo de consumo de materia prima (v1, remapeado a los roles de la v2)
  'ordenes.ver_todas',
  'ordenes.gestionar',
  'consumos.registrar',
  'consumos.editar_propio',
  'novedades.registrar',
  'consumos.validar',
] as const;
export type Permiso = (typeof PERMISOS)[number];

export const PERMISOS_POR_ROL: Readonly<Record<Rol, readonly Permiso[]>> = {
  supervisor: [
    'produccion.ver',
    'produccion.reportar',
    'tipos_novedad.gestionar',
    'consumos.registrar',
    'consumos.editar_propio',
    'novedades.registrar',
  ],
  coordinador_logistica: [
    'produccion.ver',
    'ordenes_produccion.gestionar',
    'ordenes_produccion.asignar_responsable',
    'productos.gestionar',
    'recepcion.registrar',
    'ordenes_compra.gestionar',
    'ordenes_compra.ver',
    'auditoria.ver_todo',
    'ordenes.ver_todas',
    'ordenes.gestionar',
  ],
  admin: [
    'produccion.ver',
    'ordenes_produccion.asignar_responsable',
    'ordenes_compra.ver',
    'novedades.decidir',
    'correcciones.registrar',
    'indicadores.ver',
    'auditoria.ver_todo',
    'admin.gestionar',
    'ordenes.ver_todas',
    'ordenes.gestionar',
    'consumos.validar',
  ],
};

/** Permisos del rol; vacío si el rol no es válido (por ejemplo, datos locales corruptos). */
function permisosInternos(rol: Rol): readonly Permiso[] {
  return Object.hasOwn(PERMISOS_POR_ROL, rol) ? PERMISOS_POR_ROL[rol] : [];
}

/** Indica si el rol tiene el permiso. Un rol desconocido no tiene ninguno. */
export function tienePermiso(rol: Rol, permiso: Permiso): boolean {
  return permisosInternos(rol).includes(permiso);
}

/** Lista de permisos del rol (copia), por ejemplo para `GET /auth/me`. */
export function permisosDeRol(rol: Rol): Permiso[] {
  return [...permisosInternos(rol)];
}
