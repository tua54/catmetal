// Tarea 1.4 (actualizada en la v2, ADR 0031): cada regla de la matriz de permisos tiene una prueba
// positiva y una negativa (cada permiso, con los roles que no lo tienen, responde 403).
//
// Se monta una app Hono de prueba con los middlewares REALES (`autenticar` + `requierePermiso`),
// una ruta por permiso, contra la D1 local real. Cada rol tiene un usuario real con login real.
//
// Alcance en la Fase 1: aquí se prueba el permiso por ROL (¿puede este rol hacer este tipo de
// acción?). Las restricciones de DATOS de la tabla se prueban en la Fase 2, por endpoint:
//   - "Ver órdenes: solo asignadas" (supervisor) y "Ver auditoría: solo lo propio" (supervisor).
//   - "Registrar consumo: órdenes asignadas en proceso" (supervisor).
//   - "Aprobar / rechazar: nunca uno propio" (admin).
//   - "Editar consumo propio pendiente": solo propio y en estado pendiente.
// Por eso el supervisor aparece denegado en `ordenes.ver_todas` y `auditoria.ver_todo`: no tiene
// el permiso "todas", solo la visibilidad restringida que llega con los endpoints de la Fase 2.
import {
  MENSAJES_ERROR,
  PERMISOS,
  PERMISOS_POR_ROL,
  type Permiso,
  type Rol,
} from '@catmetal/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { crearAppDePrueba, llamar, type SesionDeRol, sesionReal } from './permisos-helpers';

interface FilaTabla {
  /** Texto de la fila en docs/spec.md §3. */
  fila: string;
  permiso: Permiso;
  /** Roles con ✅ para ese permiso (los demás quedan denegados). */
  permitidos: readonly Rol[];
}

const ROLES: readonly Rol[] = ['supervisor', 'coordinador_logistica', 'admin'];
const S = 'supervisor';
const C = 'coordinador_logistica';
const A = 'admin';

// Transcripción literal de la matriz del ADR 0031 (enmendada por el ADR 0038, AR-12), que reemplaza
// la tabla de docs/spec.md §3: solo el permiso por rol.
const TABLA_S3: readonly FilaTabla[] = [
  // Producción por etapas (v2)
  {
    fila: 'Ver producción (tablero, órdenes, detalle)',
    permiso: 'produccion.ver',
    permitidos: [S, C, A],
  },
  {
    fila: 'Reportar producción (inicio, avance, fin, novedades de etapa)',
    permiso: 'produccion.reportar',
    permitidos: [S],
  },
  { fila: 'Gestionar tipos de novedad', permiso: 'tipos_novedad.gestionar', permitidos: [S] },
  {
    fila: 'Crear órdenes de producción con ruta',
    permiso: 'ordenes_produccion.gestionar',
    permitidos: [C],
  },
  {
    fila: 'Indicar o cambiar el supervisor responsable de una orden (informativo, v2.1)',
    permiso: 'ordenes_produccion.asignar_responsable',
    permitidos: [C, A],
  },
  {
    fila: 'Crear, modificar e importar productos',
    permiso: 'productos.gestionar',
    permitidos: [C],
  },
  { fila: 'Registrar recepción', permiso: 'recepcion.registrar', permitidos: [C] },
  {
    fila: 'Registrar órdenes de compra, PDF y asignaciones',
    permiso: 'ordenes_compra.gestionar',
    permitidos: [C],
  },
  { fila: 'Ver órdenes de compra y su PDF', permiso: 'ordenes_compra.ver', permitidos: [C, A] },
  {
    fila: 'Aprobar o rechazar novedades y rechazos',
    permiso: 'novedades.decidir',
    permitidos: [A],
  },
  { fila: 'Registrar correcciones', permiso: 'correcciones.registrar', permitidos: [A] },
  { fila: 'Ver indicadores', permiso: 'indicadores.ver', permitidos: [C, A] },
  { fila: 'Ver auditoría (todo)', permiso: 'auditoria.ver_todo', permitidos: [C, A] },
  {
    fila: 'Gestionar usuarios, materiales, asignaciones y tolerancia',
    permiso: 'admin.gestionar',
    permitidos: [A],
  },
  // Módulo de consumo (remapeado)
  {
    fila: 'Ver órdenes de materia prima (todas)',
    permiso: 'ordenes.ver_todas',
    permitidos: [C, A],
  },
  {
    fila: 'Crear / iniciar / finalizar orden de materia prima',
    permiso: 'ordenes.gestionar',
    permitidos: [C, A],
  },
  { fila: 'Registrar consumo', permiso: 'consumos.registrar', permitidos: [S] },
  {
    fila: 'Editar consumo propio pendiente',
    permiso: 'consumos.editar_propio',
    permitidos: [S],
  },
  {
    fila: 'Registrar novedad de consumo + evidencia',
    permiso: 'novedades.registrar',
    permitidos: [S],
  },
  { fila: 'Aprobar / rechazar consumo', permiso: 'consumos.validar', permitidos: [A] },
];

describe('§3 la tabla de permisos de shared coincide con la spec', () => {
  it('la transcripción cubre cada permiso exactamente una vez', () => {
    expect(TABLA_S3.map((f) => f.permiso).sort()).toEqual([...PERMISOS].sort());
  });

  it.each(ROLES)('PERMISOS_POR_ROL.%s es exactamente el de la tabla', (rol) => {
    const esperado = TABLA_S3.filter((f) => f.permitidos.includes(rol)).map((f) => f.permiso);
    expect([...PERMISOS_POR_ROL[rol]].sort()).toEqual(esperado.sort());
  });
});

describe('§3 matriz de permisos con sesión real', () => {
  const app = crearAppDePrueba();
  const sesiones = {} as Record<Rol, SesionDeRol>;

  beforeAll(async () => {
    for (const rol of ROLES) {
      sesiones[rol] = await sesionReal(rol);
    }
  });

  for (const { fila, permiso, permitidos } of TABLA_S3) {
    describe(`§3 ${fila}`, () => {
      for (const rol of ROLES) {
        if (permitidos.includes(rol)) {
          it(`§3 ${fila} — ${rol} permitido (${permiso})`, async () => {
            const respuesta = await llamar(app, permiso, sesiones[rol].token);
            expect(respuesta.status).toBe(200);
            expect(await respuesta.json()).toEqual({ ok: true, permiso, rol });
          });
        } else {
          it(`§3 ${fila} — ${rol} denegado (${permiso})`, async () => {
            const respuesta = await llamar(app, permiso, sesiones[rol].token);
            expect(respuesta.status).toBe(403);
            expect(await respuesta.json()).toEqual({
              code: 'PERMISO_DENEGADO',
              message: MENSAJES_ERROR.PERMISO_DENEGADO,
            });
          });
        }
      }

      it(`§3 ${fila} — sin sesión responde 401 NO_AUTENTICADO (${permiso})`, async () => {
        const respuesta = await llamar(app, permiso);
        expect(respuesta.status).toBe(401);
        expect(await respuesta.json()).toEqual({
          code: 'NO_AUTENTICADO',
          message: MENSAJES_ERROR.NO_AUTENTICADO,
        });
      });
    });
  }
});
