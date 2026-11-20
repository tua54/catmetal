# Pausa de la sesión v2

- Fecha: 2026-11-19. Motivo: el humano pidió una pausa ordenada.
- Rama: `feat/v2-produccion-etapas`. Tags locales: `v2-fase-0`.

## Estado

| Tarea | Estado | Commit |
|---|---|---|
| C0 arranque, H1 pruebas web en Node 25+ | ✅ | `afd0ae9`, `4e5fa4d` |
| F0 plan, ADR 0030–0038, revisión de arquitectura | ✅ (tag `v2-fase-0`) | `558237c` … `80365fd` |
| F1.1 roles v2 y remapeo del módulo de consumo | ✅ | `4ba4d87` |
| F1.2 esquema v2 (migraciones 0011 y 0012) | ✅ | `eac4ea3` |
| F1.3 contratos en `packages/shared` | ⚠️ hecha y verificada en parte, **sin commit** (en el árbol de trabajo) | — |
| F1.4 a F8 e informe final | ⏳ | — |

### F1.3 sin commit

En el árbol de trabajo quedan 14 archivos modificados y 9 nuevos: esquemas y funciones de producción e importación, errores nuevos, parseo tolerante del cliente (AR-11), rechazo provisional de las mutaciones v2 en el push hasta F3.1 y sus pruebas.

- Pasan: typecheck, lint, format, shared (339, 100 % de líneas), las pruebas v2 del worker y las de sync de la web.
- No pasa de forma estable la **suite web completa**: fallos intermitentes que cambian de una corrida a otra (2 y luego 6), en pruebas que pasan solas. Parece carga del pool de jsdom; el detalle está en `docs/progreso.md`.
- No se hizo commit porque el gate no está en verde.

## Siguiente paso

1. Estabilizar la suite web completa sin tocar aserciones: limitar `maxWorkers` en `apps/web/vitest.config.ts` o subir `asyncUtilTimeout` de Testing Library en `apps/web/src/test/setup.ts`. Correr `pnpm --filter @catmetal/web test` dos veces seguidas en verde.
2. Correr la suite del worker completa y hacer el commit de F1.3 (`feat(shared): …`, `Tarea: F1.3`).
3. Seguir con F1.4 (seed y muestras anonimizadas) y F1.5 (revisión de esquema), según `docs/plan-v2.md` y el brief de F1.
4. Borrar este archivo al retomar.
