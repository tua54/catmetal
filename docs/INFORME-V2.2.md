# Informe de la v2.2 — Eficiencia de material, rechazos por cliente, Ingeniería e informes del administrador

Fecha: 2026-11-27 · Rama `feat/v2-produccion-etapas` · Tag local `v2.2.0-rc1` · **Sin push**.

## 1. Resumen
Misión `docs/referencia/v2/PROMPT-V2.2.md` (B1–B6). Sin subagentes (modo eficiente). Migraciones solo hacia adelante (0015, 0016); triggers de inmutabilidad intactos (se recrean al reconstruir tablas) y sin `DELETE` nuevos.

## 2. Requisitos
| Ítem | Estado | Pruebas | ADR |
|---|---|---|---|
| B1 Coladas, bruto/neto/eficiencia, familias | Hecho | `v22-api-coladas`, `v22-push-coladas-ingenieria`, `v22-migracion-0015`, shared `eficiencia`/`material` | 0045, 0046 |
| B2 Orden → orden de compra (cliente), rechazos rechazado/perdido | Hecho | `v22-api-clientes-familias`, `v22-api-informes` | 0047 |
| B3 Etapa Ingeniería | Hecho | `v22-api-ingenieria`, shared `produccion`, web `planta-v22` | 0048 |
| B4 Informes solo admin | Hecho | matriz de rutas, `v2-api-indicadores`, `informes.test` | 0049 |
| B5 PDF subido de verdad | Hecho (API, trigger y pantalla) | `v21-a5-a6` (B5), web compras | 0050 |
| B6 Pantallas de informes y CSV | Hecho | `informes.test.tsx`, `v22-api-informes` (CSV) | 0049 |

Commits principales: `7243857` (C0), `4ec7d04` (B4), `dd5d291` (B1–B6), más los de pruebas web y documentación.

## 3. Migraciones y contratos
- `0015_ingenieria_clientes_familias`: reconstruye `route_steps`, `mfg_orders`, `stage_reports`, `stage_incidents`, `corrections` (procedimiento ADR 0010), recrea vista y 43 triggers; `purchase_order_id`, `plano/modelo/molde`, `products.familia`; trigger de asignación con `pdf_subido`.
- `0016_coladas`: `heats`, `heat_orders`, sus triggers y correcciones.
- Contrato: 14 rutas, etapa `ingenieria`, mutación `colada.registrar`, errores `INGENIERIA_*`, `FAMILIA_NO_COINCIDE`, `PESO_PRODUCTO_NO_DEFINIDO`, `COLADA_ORDEN_SIN_FUNDICION`, `NETO_EXCEDE_BRUTO`; `/heats`, `/analytics/*`, `/products/classify-families`. `VERSION_CLIENTE` y mínima = 4.

## 4. Gates (números reales)
- worker: 107 archivos, 1904 pruebas, 97,67 % de líneas (corrida completa con cobertura antes de los últimos ajustes web).
- shared: 18 archivos, 412 pruebas, 100 % de líneas.
- web: suite completa 98 archivos; tras corregir 4 expectativas de contrato, los archivos afectados pasan; el último ajuste (reorganización de `informes/`) se re-verificó con su suite (11/11).
- `eslint`, `tsc` (shared, worker, web, tests) y `format:check` sin errores; `pnpm audit --prod` sin vulnerabilidades.
- E2E (Chromium): `v2-permisos` y `v21-ajustes` (A5/A6) ajustados y en verdes.

## 5. Supuestos nuevos
P44–P49 en `docs/preguntas-abiertas.md`; desviaciones D23–D28.

## 6. Pendientes humanos
1. **E2E nuevos no escritos** (coladas sin conexión, Ingeniería por UI, informes del admin): cubiertos solo por pruebas de API/web. Correr `pnpm test:e2e` completo antes de producción.
2. Interfaz de correcciones del administrador: los campos nuevos (colada, vínculo con la orden de compra) funcionan por API y las etiquetas existen, pero la pantalla guiada no los ofrece aún.
3. Lighthouse y las 20 repeticiones de concurrencia (omitidos por la misión), y `pnpm test` completo con cobertura una vez más.
4. Auditar, push y PR; staging → tablet → producción (`docs/despliegue.md`, sección v2.2: aplicar 0015/0016, subir mínima a 4, "Clasificar automáticamente").
