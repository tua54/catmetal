# ADR 0051 — La colada como centro del software (v3)

Estado: aceptado · v3

## Contexto
La v2.2 modela la colada (`heats`) como carga de chatarra ligada a órdenes de producción por etapas. El cliente pide que el software gire alrededor de la colada: el supervisor registra la carga y las piezas producidas por producto; el requerimiento (líneas de producción) se cumple solo.

## Opciones consideradas
1) Reescribir `heats`/`mfg_orders` (rompe pruebas y triggers de la v2). 2) Tablas nuevas en paralelo, dejando lo de la v2 intacto y oculto.

## Decisión
Opción 2. Tablas nuevas: `pours` (colada), `pour_charges`, `pour_items`, `pour_decisions`, `pour_corrections`, `req_lines` (líneas del requerimiento = órdenes de producción v3), catálogos, devoluciones y asignaciones a orden de compra. `heats`, `mfg_orders` y sus pruebas se conservan sin borrar nada; sus pantallas salen del flujo principal. API v3 bajo `/api/v1` con prefijos nuevos.

## Consecuencias
Dos modelos conviven en la base. Las pantallas v2 de órdenes por etapas quedan detrás del interruptor de etapas (ADR 0053).

## Cómo revertir
Apagar las rutas v3 y volver a montar las pantallas v2; las tablas v3 no se borran.
