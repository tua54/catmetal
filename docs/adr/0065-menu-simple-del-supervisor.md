# ADR 0065 · Menú simple del supervisor (v3.3, H4)

## Contexto
Hoy hay un solo supervisor y solo se registra fundición. Su menú mezclaba pantallas de la v2 y de la v3 (tablero de planta, registrar colada v2.2, tipos de novedad, consumo).

## Opciones consideradas
1. Borrar las pantallas viejas. Rechazada: se pierden código y pruebas, y las demás etapas volverán.
2. Interruptor en el Worker (como `MODULO_CONSUMO`). Rechazada: no cambia permisos ni API, solo navegación.
3. Interruptor de compilación de la PWA `VITE_ETAPAS_COMPLETAS` (como el del consumo, ADR 0044).

## Decisión
Opción 3, apagado por defecto. Apagado: menú Qué producir (inicio, el consolidado con filtro de familia), Nueva colada y Mis coladas (abiertas de hoy con Continuar/Cerrar; cerradas con Solicitar corrección). Las rutas ocultas no se registran y sus direcciones viejas redirigen a Qué producir (`coladas/cerradas` a Mis coladas). Encendido: todo como en la v3.2. Sin cambios de permisos ni de API.

## Consecuencias
Las pruebas de las pantallas ocultas corren con el interruptor encendido (`vitest.config.ts`). Los E2E del supervisor usan el menú nuevo.

## Cómo revertir
Compilar con `VITE_ETAPAS_COMPLETAS=true`, o borrar el interruptor y volver a las listas completas de `SupervisorLayout` y `rutas.tsx`.
