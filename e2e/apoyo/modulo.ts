// Interruptor del módulo de consumo de materia prima de la v1 en las pruebas E2E (v2.1, A4, ADR 0044).
//
// El servidor E2E lo deja APAGADO (como el producto). Los archivos que prueban ese módulo se saltan
// con una razón visible en el reporte y se ejecutan con `E2E_MODULO_CONSUMO=true` (reactivación).

import { test } from '@playwright/test';

export const MODULO_CONSUMO_ACTIVO: boolean = process.env.E2E_MODULO_CONSUMO === 'true';

/** Salta el archivo entero si el módulo está apagado. Llamar al inicio del archivo. */
export function requiereModuloConsumo(): void {
  test.skip(
    !MODULO_CONSUMO_ACTIVO,
    'Módulo de consumo apagado por defecto (ADR 0044): ejecutar con E2E_MODULO_CONSUMO=true',
  );
}

// v3.3 (H4): menú completo de las etapas del supervisor (tablero de planta, registrar colada v2.2, tipos de novedad).
export const ETAPAS_COMPLETAS_ACTIVO: boolean = process.env.E2E_ETAPAS_COMPLETAS === 'true';

/** Salta el archivo entero si el menú completo está apagado. Llamar al inicio del archivo. */
export function requiereEtapasCompletas(): void {
  test.skip(
    !ETAPAS_COMPLETAS_ACTIVO,
    'Menú simple del supervisor por defecto (v3.3): ejecutar con E2E_ETAPAS_COMPLETAS=true',
  );
}
