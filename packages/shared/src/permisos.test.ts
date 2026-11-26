import { describe, expect, it } from 'vitest';
import { ROLES, type Rol } from './dominio';
import { PERMISOS, PERMISOS_POR_ROL, type Permiso, permisosDeRol, tienePermiso } from './permisos';

// Matriz esperada (ADR 0031, enmendada por ADR 0038 AR-12). Cada celda genera una prueba positiva
// o negativa, así que ningún permiso queda cruzado entre roles.
const S = 'supervisor';
const C = 'coordinador_logistica';
const A = 'admin';
const MATRIZ: Record<Permiso, readonly Rol[]> = {
  // v2: producción por etapas
  'produccion.ver': [S, C, A],
  'produccion.reportar': [S],
  'tipos_novedad.gestionar': [S],
  'ordenes_produccion.gestionar': [C],
  // v2.1 (A3): el responsable es informativo; lo indican el coordinador y el administrador.
  'ordenes_produccion.asignar_responsable': [C, A],
  'productos.gestionar': [C],
  'recepcion.registrar': [C],
  'ordenes_compra.gestionar': [C],
  'ordenes_compra.ver': [C, A],
  'novedades.decidir': [A],
  'correcciones.registrar': [A],
  'indicadores.ver': [C, A],
  'auditoria.ver_todo': [C, A],
  'admin.gestionar': [A],
  // Módulo de consumo (remapeado)
  'ordenes.ver_todas': [C, A],
  'ordenes.gestionar': [C, A],
  'consumos.registrar': [S],
  'consumos.editar_propio': [S],
  'novedades.registrar': [S],
  'consumos.validar': [A],
};

describe('permisos', () => {
  it('los roles son los tres de la v2 (el rol jefe desaparece)', () => {
    expect([...ROLES]).toEqual(['supervisor', 'coordinador_logistica', 'admin']);
    expect(Object.keys(PERMISOS_POR_ROL).sort()).toEqual([...ROLES].sort());
  });

  it('la matriz de la prueba cubre todos los permisos', () => {
    expect(Object.keys(MATRIZ).sort()).toEqual([...PERMISOS].sort());
  });

  it('cada rol tiene exactamente la lista de permisos de la matriz', () => {
    for (const rol of ROLES) {
      const esperados = PERMISOS.filter((p) => MATRIZ[p].includes(rol));
      expect([...PERMISOS_POR_ROL[rol]].sort(), rol).toEqual([...esperados].sort());
    }
  });

  for (const permiso of PERMISOS) {
    for (const rol of ROLES) {
      const esperado = MATRIZ[permiso].includes(rol);
      it(`${rol} ${esperado ? 'tiene' : 'NO tiene'} ${permiso}`, () => {
        expect(tienePermiso(rol, permiso)).toBe(esperado);
      });
    }
  }

  it('PERMISOS_POR_ROL no tiene permisos repetidos ni desconocidos', () => {
    for (const rol of ROLES) {
      const lista = PERMISOS_POR_ROL[rol];
      expect(new Set(lista).size).toBe(lista.length);
      for (const permiso of lista) {
        expect(PERMISOS).toContain(permiso);
      }
    }
  });

  it('permisosDeRol devuelve una copia que no altera la tabla', () => {
    const lista = permisosDeRol('supervisor');
    expect([...lista].sort()).toEqual(
      [
        'produccion.ver',
        'produccion.reportar',
        'tipos_novedad.gestionar',
        'consumos.registrar',
        'consumos.editar_propio',
        'novedades.registrar',
      ].sort(),
    );
    lista.push('admin.gestionar');
    expect(tienePermiso('supervisor', 'admin.gestionar')).toBe(false);
  });

  it('un rol desconocido o el antiguo jefe (por ejemplo, datos locales viejos) no tiene permisos', () => {
    const rolInvalido = 'constructor' as Rol;
    expect(tienePermiso(rolInvalido, 'admin.gestionar')).toBe(false);
    expect(permisosDeRol(rolInvalido)).toEqual([]);
    expect(permisosDeRol('superadmin' as Rol)).toEqual([]);
    expect(permisosDeRol('jefe' as Rol)).toEqual([]);
    expect(tienePermiso('jefe' as Rol, 'consumos.validar')).toBe(false);
  });
});
