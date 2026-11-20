// F1.3: cada `RAISE(ABORT, …)` de la migración 0012 (producción por etapas) se traduce a un código de
// negocio conocido. Los mensajes que son códigos (`ORDEN_CERRADA`…) se traducen a sí mismos; los
// descriptivos de inmutabilidad o de `DELETE` prohibido son `CONFLICTO` a propósito (la sentencia
// del Worker nunca los provoca en un flujo normal: son la última línea de defensa).
//
// La prueba lee los textos reales de la migración aplicada (`env.TEST_MIGRATIONS`), así que un RAISE
// nuevo sin traducción la hace fallar.
import { CODIGOS_ERROR_LISTA, esCodigoError } from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { traducirErrorD1 } from '../src/dominio/errores-d1';

/** Mensajes descriptivos de 0012 que se traducen a un código distinto de `CONFLICTO`. */
const DESCRIPTIVOS_CON_CODIGO: Readonly<Record<string, string>> = {
  'id de reporte de etapa no es un UUID en minúsculas': 'ID_INVALIDO',
  'id de novedad de etapa no es un UUID en minúsculas': 'ID_INVALIDO',
  'el tipo de novedad del sistema solo se usa en la recepción': 'VALIDACION',
};

/** Error con el formato real de D1 para un RAISE (docs/notas-plataforma.md). */
function errorDeTrigger(regla: string): Error {
  return new Error(`D1_ERROR: ${regla}: SQLITE_CONSTRAINT (extended: SQLITE_CONSTRAINT_TRIGGER)`);
}

function raisesDe0012(): string[] {
  const migracion = env.TEST_MIGRATIONS.find((m) => m.name.startsWith('0012_'));
  expect(migracion, 'migración 0012').toBeDefined();
  const texto = (migracion?.queries ?? []).join('\n');
  const reglas = [...texto.matchAll(/RAISE\s*\(\s*ABORT\s*,\s*'([^']+)'\s*\)/g)].map(
    (m) => m[1] ?? '',
  );
  return [...new Set(reglas)].sort();
}

describe('F1.3: traducción de los RAISE de la migración 0012', () => {
  const reglas = raisesDe0012();

  it('la migración 0012 tiene RAISE que traducir', () => {
    expect(reglas.length).toBeGreaterThan(20);
  });

  it('cada RAISE con forma de código es un código de error conocido de shared', () => {
    const conFormaDeCodigo = reglas.filter((regla) => /^[A-Z][A-Z_]+$/.test(regla));
    const desconocidos = conFormaDeCodigo.filter((regla) => !esCodigoError(regla));
    expect(desconocidos).toEqual([]);
    for (const regla of conFormaDeCodigo) {
      expect(traducirErrorD1(errorDeTrigger(regla))?.code, regla).toBe(regla);
    }
  });

  it('los códigos de la v2 que lanzan los triggers están todos en shared', () => {
    const esperados = [
      'CONSERVACION_ETAPA',
      'ETAPA_SIN_ENTRADAS',
      'ETAPA_NO_INICIADA',
      'ETAPA_FUERA_DE_RUTA',
      'ORDEN_CERRADA',
      'ORDEN_INCOMPLETA',
      'SUBORDEN_INVALIDA',
      'NOVEDAD_NO_PENDIENTE',
      'NOVEDAD_NO_RECHAZADA',
      'ASIGNACION_EXCEDE_RECIBIDO',
      'ASIGNACION_EXCEDE_LINEA',
      'PRODUCTO_NO_COINCIDE',
      'CORRECCION_DESACTUALIZADA',
      'IMPORTACION_YA_APLICADA',
    ];
    for (const codigo of esperados) {
      expect(reglas, codigo).toContain(codigo);
      expect(CODIGOS_ERROR_LISTA, codigo).toContain(codigo);
    }
  });

  it('los RAISE descriptivos son CONFLICTO salvo los que tienen un código propio', () => {
    const descriptivos = reglas.filter((regla) => !/^[A-Z][A-Z_]+$/.test(regla));
    expect(descriptivos.length).toBeGreaterThan(0);
    for (const regla of descriptivos) {
      const esperado = DESCRIPTIVOS_CON_CODIGO[regla] ?? 'CONFLICTO';
      expect(traducirErrorD1(errorDeTrigger(regla))?.code, regla).toBe(esperado);
    }
    // Los mapeos propios corresponden a RAISE que existen en la 0012.
    for (const regla of Object.keys(DESCRIPTIVOS_CON_CODIGO)) {
      expect(descriptivos, regla).toContain(regla);
    }
  });
});
