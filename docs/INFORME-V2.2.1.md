# Informe de la v2.2.1 — Cierre antes de producción

Fecha: 2026-11-29 · Rama `feat/v2-produccion-etapas` · Tag local `v2.2.1-rc1` · **Sin push**.

## 1. Resumen

Ronda corta sin funcionalidades nuevas (`docs/referencia/v2/PROMPT-V2.2.1.md`): E2E propios de la v2.2, pantalla guiada de correcciones con los campos de la v2.2 y mediciones finales (Lighthouse y 20 repeticiones de concurrencia). Sin subagentes (modo eficiente). Restricción de memoria respetada: una sola cosa a la vez, `--workers=1`, solo los archivos tocados (las suites completas las verifica el CI de GitHub). Sin cambios de servidor, esquema ni permisos.

## 2. Tareas

| Tarea | Estado | Commit | Prueba |
|---|---|---|---|
| C0 iniciar cierre (CLAUDE.md y sesión) | Hecha | `586d89c` | — |
| K1 E2E de colada sin conexión, Ingeniería e informes del administrador, con axe | Hecha | `2442eda` | `e2e/v22-colada-ingenieria-informes.spec.ts` (Chromium): colada offline por outbox con bruto 170 kg, neto 150 kg y eficiencia 88,2 %; Ingeniería no termina sin plano, modelo y molde y pasa la cantidad completa a fundición; el administrador ve eficiencia, rechazos (cliente, referencia, familia) y coladas y exporta CSV; coordinador y supervisor sin enlace, pantalla «No tiene acceso» y 403 en `/analytics/*` y `/heats`; axe sin violaciones serias en colada, Ingeniería y los tres informes |
| K2 correcciones del administrador con vínculo a orden de compra y datos de colada | Hecha | `19f9227` | `correcciones-v22.test.tsx` (8) y E2E «correcciones del administrador» (más axe) |
| K3 Lighthouse y 20 repeticiones | Hecha | commit de cierre | `docs/evidencia/v2.2.1.md` |
| Informe y tag | Hecha | este commit | — |

**K2, detalle.** La pantalla `/admin/correcciones` ofrece ahora: (a) en una orden de producción, «Orden de compra (cliente) de la orden», con selector de órdenes de compra o «Sin orden de compra» (envía vacío; se muestra el número, no el id); (b) tipo «Colada (carga al horno)»: kg de chatarra, retorno y aleaciones (acepta coma, hasta 3 decimales) y piezas de cada orden de la colada. El servidor sigue siendo quien valida, audita y rechaza si el neto superaría el bruto. Manual de usuario actualizado.

## 3. Mediciones finales (`docs/evidencia/v2.2.1.md`)

- **Lighthouse**: 19 pantallas (incluidas Registrar colada y los informes), mediana de 3 corridas, umbral 90 cumplido en todas. Mínimos: Performance 90 (Login), Accessibility 100, Best Practices 96. Pantallas nuevas de la v2.2: Performance 92–98. Se corrigió `scripts/lighthouse.mjs` (enviaba la versión de cliente 3 y el servidor respondía 426; además dependía del módulo de consumo, oculto desde la v2.1) y ahora cubre colada, informes e indicadores como administrador.
- **20 repeticiones de concurrencia**: 20 de 20 sin fallos sobre 6 archivos (`v2-concurrencia-api`, `fase3-push-concurrencia`, `correcciones-b4-…`, `correcciones-n1-…`, `v21-a5-a6-ordenes-de-compra`, `v22-api-coladas`), 54 pruebas por corrida, una corrida a la vez.
- Lint, `tsc` y Prettier de los archivos tocados sin errores. E2E nuevos 4/4 en Chromium con `--workers=1`; no hubo procesos muertos por memoria.

## 4. Para verificar en el CI de GitHub (no se corrió aquí)

1. `pnpm test` completo con cobertura (≥ 80 % en `apps/worker/src` y `packages/shared`) y la suite web completa.
2. `pnpm test:e2e` completo (Chromium y WebKit). Aquí solo se corrió el archivo nuevo en Chromium; los E2E de WebKit de los archivos nuevos no se ejecutaron.
3. `pnpm audit --prod` y `pnpm format:check` global.

## 5. Pendientes humanos

Los de `docs/INFORME-V2.2.md` §6 que siguen vigentes: auditar, push y PR; staging → tablet → producción (`docs/despliegue.md`: aplicar 0015/0016, subir la versión mínima a 4 y «Clasificar automáticamente» las familias).

## 6. Mapa de commits

`git log --oneline v2.2.0-rc1..feat/v2-produccion-etapas`
- `cdd5e3b` test: Lighthouse y 20 repeticiones de concurrencia de la v2.2.1
- `19f9227` feat(web): correcciones del administrador con vínculo a orden de compra y datos de colada
- `2442eda` test(e2e): E2E de colada sin conexión, Ingeniería e informes del administrador con axe
- `586d89c` chore: iniciar cierre v2.2.1
- `b7b6878` test(e2e): ajustar las E2E a la v2.2 (familia de material e informes solo admin)
- `91b8abc` fix(test): quitar tipos sin uso en la prueba de Ingeniería
- `(este)` docs: informe de la v2.2.1
