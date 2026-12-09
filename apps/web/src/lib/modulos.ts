// Interruptores de módulos de la PWA (v2.1, A4, ADR 0044).
//
// El módulo de consumo de materia prima de la v1 está OCULTO por defecto: no aparece en los menús
// ni en las rutas de ningún rol. No se borró nada (código, datos, tablas ni pruebas); se reactiva
// compilando la PWA con `VITE_MODULO_CONSUMO=true` y poniendo `MODULO_CONSUMO = "true"` en las
// variables del Worker (docs/despliegue.md). Se lee en cada llamada (no al cargar el módulo) para
// que las pruebas puedan cambiarlo con `vi.stubEnv`.

/** `true` si el módulo de consumo de materia prima de la v1 está activo (apagado por defecto). */
export function moduloConsumoActivo(): boolean {
  return import.meta.env.VITE_MODULO_CONSUMO === 'true';
}

/**
 * `true` si el supervisor ve el menú completo de las etapas (v3.3, H4). Apagado por defecto: hoy solo hay
 * un supervisor y solo se registra fundición, así que su menú es Qué producir, Nueva colada y Mis coladas.
 * No se borró nada: se reactiva compilando con `VITE_ETAPAS_COMPLETAS=true` (docs/despliegue.md).
 */
export function etapasCompletasActivo(): boolean {
  return import.meta.env.VITE_ETAPAS_COMPLETAS === 'true';
}
