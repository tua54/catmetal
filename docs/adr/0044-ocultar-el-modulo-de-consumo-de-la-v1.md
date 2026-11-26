# ADR 0044 — Ocultar el módulo de consumo de materia prima de la v1

- Estado: aceptado
- Fecha: 2026-11-26
- Fase: v2.1 (A4)
- Relacionadas: ADR 0031 (el módulo se conserva fuera del flujo principal; esta ADR lo oculta).

## Contexto

El módulo de consumo de materia prima de la v1 se conservaba funcionando fuera del flujo principal. Tras probar la v2 el usuario decidió ocultarlo para todos los roles.

## Opciones consideradas

1. Borrar código, tablas y pruebas: pierde datos y trabajo; prohibido por las reglas del proyecto.
2. Ocultarlo solo en los menús: las rutas y la API seguirían accesibles.
3. **Interruptor de configuración apagado por defecto**, en el Worker y en la PWA.

## Decisión

Opción 3. Worker: variable `MODULO_CONSUMO` (`"false"` en wrangler.jsonc, repetida en staging y producción); con valor distinto de `"true"`, `/materials`, `/orders`, `/consumptions`, `/evidences`, `/validations` y `/reports` responden 404 `MODULO_NO_DISPONIBLE` (middleware `modulo-consumo.ts`). PWA: `VITE_MODULO_CONSUMO` (variable de compilación); apagada, los menús de supervisor, coordinador y administrador no ofrecen el módulo y sus rutas no se registran. Las pruebas del módulo lo activan (`MODULO_CONSUMO: "true"` en la configuración de Vitest del Worker y `VITE_MODULO_CONSUMO=true` en la de la PWA); pruebas nuevas verifican el estado apagado (menús, árbol de rutas y API). No se tocaron datos, tablas ni lógica.

## Consecuencias

- Reactivar el módulo es poner las dos variables en `true` y compilar de nuevo.
- Los dos interruptores deben coincidir; si el Worker está apagado y la PWA encendida, las pantallas muestran el error de servicio no disponible.
- La sync (`/sync/*`) y `/audit` no se tocan; con el módulo apagado no se generan mutaciones de consumo desde la PWA.

## Cómo revertir

Poner `MODULO_CONSUMO="true"` en wrangler.jsonc y `VITE_MODULO_CONSUMO=true` al compilar la PWA.
