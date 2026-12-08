# Informe de la v3 — la colada como centro

Rama `feat/v3-coladas` (desde `feat/v2-produccion-etapas`, base v2.2.1). Sin push. Tag local `v3.0.0-rc1`.

## Resumen
El software gira alrededor de la colada: las piezas buenas aprobadas por el coordinador cumplen solas las líneas del requerimiento (prioridad → fecha → antigüedad). Las demás etapas quedan detrás de un interruptor por etapa del administrador (sin borrar código, datos ni pruebas). Unidades en kg, salvo termocuplas y cápsulas.

## Requisitos
| Requisito | Estado | Prueba | ADR |
|---|---|---|---|
| V1 Requerimiento: líneas, código automático, cascada, línea desde la OC, impresión sin duplicados, semáforo | Hecho por API y pantalla (alta manual y desde la OC) | `v3-api-requerimiento`, `coladas-v3.test` | 0052, 0059 |
| V1 Importación Excel del requerimiento y Excel del consolidado | **No hecho** (ver pendientes) | — | P55 |
| V1b Consolidado de pendientes (supervisor sin órdenes; coordinador con desglose) e indicador del día | Hecho | `v3-api-requerimiento`, `v3-api-informes` | 0051 |
| V2 Colada: datos, carga, catálogos configurables | Hecho | `v3-api-pours`, `v3-seed` | 0054, 0055 |
| V3 Qué se produjo (renglones buenas/malas) | Hecho, también sin conexión | `v3-push-colada`, E2E `v3-colada` | 0051, 0061 |
| V3b Aprobación por el coordinador (aprobar, reproceso, rechazo, devolver) | Hecho | `v3-api-pours`, E2E | 0056 |
| V3c Devoluciones con reposición | Hecho por API (sin pantalla propia) | `v3-api-requerimiento` | 0058 |
| V4 Cierre automático y correcciones con aprobación del admin | Hecho por API (sin pantalla propia) | `v3-api-correcciones`, `v3-api-pours` | 0057, 0061 |
| V5 Informes solo admin | Hecho (pantalla muestra el resultado en bruto) | `v3-api-informes` | 0060 |
| Datos de productos (familia y clase) | Hecho (API, lista de faltantes y pantalla) | `v3-api-requerimiento` | 0054 |
| Interruptores de etapa | Hecho (mecanizado y alistamiento) | `v3-api-etapas` | 0053, 0061 |
| Seed (3 familias, sinterización, otra clase, reproceso/rechazo, devolución con reposición) | Hecho | `v3-seed` | — |
| Sync offline idempotente | Hecho (`colada3.registrar`, `colada3.cerrar`) | `v3-push-colada` | 0061 |
| E2E nuevos | 1 flujo completo | `e2e/v3-colada.spec.ts` | — |

## Migraciones (solo hacia adelante)
- 0017: catálogos con semilla, interruptores, costos, `pours`, cargas, renglones, decisiones, correcciones, `req_lines`, lotes de impresión, devoluciones, asignaciones; `products.familia3` y `clase`; triggers.
- 0018: vista `po_line_entregado` y cierre/reapertura de la orden de compra.
- 0019: `stage_outputs` con su trigger de conservación.

## Supuestos para el cliente
P50–P56 en `docs/preguntas-abiertas.md` (fecha y prioridad desde la OC, «en reposición», el admin aprueba su propia corrección, devuelta edita solo renglones, costo de reposición, Excel en el cliente, cierre automático).

## Pendientes para el CI
Suite completa (`pnpm test`), E2E completos, `pnpm format:check`, `pnpm audit --prod`, Lighthouse ≥ 90 y 20 repeticiones de concurrencia; cobertura ≥ 80 % (no se midió con los archivos sueltos). Evidencia parcial en `docs/evidencia/v3.md`.

## Pendientes de producto
Importación Excel del requerimiento y exportación Excel del consolidado; pantallas de devoluciones y de correcciones de coladas (hoy por API); el informe de V5 se muestra en bruto (JSON) y falta darle formato; prueba determinista de concurrencia de dos coladas sobre la misma línea (el cumplimiento es derivado, no hay escritura que compita).

## Pendientes humanos
Auditar la rama; push y PR; plan Paid; staging → prueba en tablet → producción (`docs/despliegue.md` §15).

## Mapa de commits
```
2342ee7 feat(web): clase de productos, E2E de la colada v3, manual y despliegue
78c7516 feat(web): pantallas v3, outbox de coladas, seed v3 y cron de cierre
a314e83 feat(api): correcciones con aprobación, sync de coladas, etapas por interruptor y cierre automático
a6252eb feat(api): indicador del día e informes v3 con reparto por clase
a61fc7e feat(api): requerimiento, cascada, consolidado, impresión, entregas, devoluciones y catálogos v3
1126a7b docs: corregir sección v3 de progreso
d983c63 feat(db): migración 0017 de la colada v3 y API de coladas con aprobación del coordinador
a3c6530 feat(shared): cálculos puros de la colada v3 y plan de tareas
45d4b6a docs(adr): 0060 reparto del bruto por clase del producto
f3798f9 docs(adr): 0059 impresión y descarga que activan las órdenes
c3eaa9c docs(adr): 0058 devoluciones del cliente y órdenes de reposición
8673ecc docs(adr): 0057 corrección de colada con aprobación del administrador
8809191 docs(adr): 0056 aprobación del inventario por el coordinador
973d599 docs(adr): 0055 campañas por cuba
e459bc6 docs(adr): 0054 catálogos configurables de la colada
38d9de7 docs(adr): 0053 interruptor por etapa del administrador
afbb4fc docs(adr): 0052 asignación automática derivada (cascada) de piezas a líneas
b6a0056 docs(adr): 0051 la colada como centro del software (v3)
96f1070 docs: actualizar CLAUDE.md a la misión v3
85a0055 chore: iniciar v3 de coladas
```
