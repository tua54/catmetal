# Informe de la v2.1 — Ajustes tras las pruebas del usuario · Catmetal S.A.S.

Fecha: 2026-11-26 · Rama `feat/v2-produccion-etapas` · Tag local `v2.1.0-rc1` · **Sin push** (lo hace el equipo humano).

## 1. Resumen

Seis ajustes pedidos tras probar la v2 en local (misión `docs/referencia/v2/PROMPT-V2.1.md`). Regla reafirmada: las piezas buenas siempre siguen a la siguiente etapa. El orquestador implementó todo sin subagentes (modo eficiente). Las migraciones son solo hacia adelante (0013 y 0014); no se tocó ningún trigger de inmutabilidad ni se agregó ningún `DELETE`.

## 2. Ajustes A1–A6

| Ajuste | Estado | Commit | Pruebas | ADR |
|---|---|---|---|---|
| A1 Cerrar una etapa sin piezas en proceso; "En suborden" | Hecho | `5ffddac`, `57d9708` | API `v21-a1-cierre-de-etapa` (novedad en la última y en la primera etapa, escritas primero y falló con el código anterior); `produccion.test` (shared); `planta.test` (PWA); E2E `v21-ajustes` (última y primera etapa) | — (P42, P43) |
| A2 Etapa de inicio de la suborden | **Confirmado por el usuario**, sin cambios | — | — | 0033 |
| A3 Supervisor responsable (solo informativo) | Hecho | `557cf55`, `8d472e4` | API `v21-a3-a4-…`; PWA `responsable.test`; E2E `v21-ajustes` | 0041 |
| A4 Ocultar el módulo de consumo de la v1 | Hecho | `557cf55`, `8d472e4`, `21300d4` | API (con el interruptor apagado/encendido); PWA `modulos.test` (menús, rutas); E2E `v21-ajustes` y `v2-permisos` | 0044 |
| A5 Cierre automático de la orden de compra | Hecho | `557cf55`, `8d472e4` | API `v21-a5-a6-…` (incluye concurrencia determinista y triggers); PWA `ordenes-compra.test`; E2E `v21-ajustes` | 0042 |
| A6 PDF obligatorio en la orden de compra | Hecho | `557cf55`, `8d472e4` | API `v21-a5-a6-…`; shared; PWA; E2E `v2-recepcion-compras` y `v21-ajustes` | 0043 |

Detalle de lo que cambió:

- **A1.** La API ya admitía una entrega de 0 piezas con fin; el defecto era de la interfaz y del estado. Ahora `SaldoEtapa.en_suborden` separa las piezas de novedades aprobadas de las detenidas; el estado derivado propaga "terminada" hacia atrás (`saldosConEstado`); la PWA ofrece **Terminar etapa**, ofrece marcar el fin cuando un reporte deja 0 en proceso y explica dónde están las piezas ("Las 900 buenas ya pasaron a Recepción"). La orden original muestra "+ N en suborden" con enlace y "Espera a su suborden".
- **A3.** Columna `mfg_orders.responsable_id`, permiso `ordenes_produccion.asignar_responsable` (coordinador y admin), `POST /mfg-orders/:id/responsible` auditado, `GET /mfg-orders/supervisors`, filtros en lista e indicadores, y "Mis órdenes / Todas" en el tablero. R3 no cambia.
- **A4.** `MODULO_CONSUMO` (Worker) y `VITE_MODULO_CONSUMO` (PWA), apagados por defecto; las rutas de API responden 404 `MODULO_NO_DISPONIBLE`. No se borró nada.
- **A5.** `purchase_orders.estado` y `cerrada_at`; cierre y reapertura en el mismo batch de la asignación o de la corrección, con auditoría; triggers de respaldo; estado visible Abierta/Parcial/Cerrada, filtro e indicadores.
- **A6.** `pdf` obligatorio al crear; `POST /purchase-orders/:id/pdf` ("Adjuntar PDF") para las existentes; "Falta PDF" y sin asignaciones hasta adjuntarlo.

## 3. Migraciones

- `0013_responsable_y_cierre_de_compra.sql`: `ADD COLUMN` de `mfg_orders.responsable_id`, `purchase_orders.estado` y `cerrada_at`, más un índice. Sin reconstruir tablas.
- `0014_triggers_v2_1.sql`: responsable válido, estado de la orden de compra y asignación con PDF y orden abierta.
- Se actualizaron las listas de backup, de restauración y de columnas auditables, y las pruebas de la lista exacta de triggers e índices (cambio de contrato esperado, sin debilitar aserciones).

## 4. Cambios de contrato

Códigos nuevos: `RESPONSABLE_INVALIDO`, `ORDEN_COMPRA_SIN_PDF`, `ORDEN_COMPRA_CERRADA`, `ORDEN_COMPRA_INCOMPLETA`, `ORDEN_COMPRA_COMPLETA`, `MODULO_NO_DISPONIBLE`. `OrdenProduccion.responsable_id`, `SaldoEtapa.en_suborden`, `OrdenCompra.{estado, cerrada_at, falta_pdf}`; `pdf` obligatorio en `POST /purchase-orders`; tablero con `responsables`; filas de indicadores con responsable y estado.

## 5. Gates (con números reales)

| Gate | Resultado |
|---|---|
| `eslint .` | sin errores (re-verificado sobre los archivos tocados al final) |
| `tsc` shared, worker (src y test), web y raíz (e2e) | sin errores |
| shared | 347 pruebas en verde |
| web | 96 archivos, 907 pruebas en verde (suite completa) |
| worker | suite completa: 1.801 en verde y 9 fallas; las 9 eran listas exactas que dependen del esquema y del contrato (triggers, índices, permisos, columnas de backup y auditables) y una expectativa nueva; se corrigieron y los archivos afectados (233 pruebas) pasan. No se volvió a correr la suite entera ni su cobertura tras esa corrección (a pedido de ahorrar uso): correr `pnpm test` una vez antes de producción |
| E2E afectados (Chromium) | `v21-ajustes` (4), `v2-permisos` (3), `v2-recepcion-compras` (3), `v2-rutas-novedades` (3), `v2-flujo-completo` (1): todos en verde; `v2-rutas-novedades` tuvo un escenario que se ajustó (ver §6) y se repitió en verde |
| `pnpm audit --prod` | "No known vulnerabilities found" |
| Procesos | sin `wrangler`, `workerd`, `vitest` ni `playwright` corriendo al cerrar |

## 6. Decisiones y desviaciones

- D19–D22 en `docs/desviaciones.md`; supuestos nuevos P40–P43 en `docs/preguntas-abiertas.md`.
- El E2E `v2-rutas-novedades` ("entregas parciales") esperaba el error "Las piezas no cuadran" al escribir una pieza más con 0 en proceso. Con A1 esa pantalla ya no ofrece el formulario (explica y ofrece Terminar etapa): se cambió la aserción de la UI a ese comportamiento y se conservó la del servidor (409 `CONSERVACION_ETAPA`).
- Los E2E del módulo de consumo de la v1 (`accesibilidad`, `fase5-*`, `registro-*`, `tablet-compartida`) se saltan con razón visible cuando el módulo está apagado y corren con `E2E_MODULO_CONSUMO=true`. No se corrieron en esta ronda.
- Los interruptores del módulo de consumo son dos (Worker y PWA) y deben coincidir (ADR 0044).

## 7. Pendientes humanos

1. **Lighthouse** (`pnpm test:lighthouse`, ≥ 90) y las **20 repeticiones de las pruebas de concurrencia**: omitidos a pedido en esta ronda; correrlos una vez antes de producción.
2. `pnpm test` completo del Worker con cobertura (≥ 80 %) y `pnpm test:e2e` completo (incluida la corrida de los specs del módulo de consumo con `E2E_MODULO_CONSUMO=true`) antes de producción.
3. Auditar la rama, hacer el push y abrir el PR a `main`; staging → prueba en tablet → producción (`docs/despliegue.md` §14: migraciones 0013 y 0014, verificación y revisión de los datos de prueba sin PDF).
4. Confirmar con el cliente P40 (¿PDF declarado o subido para asignar?) y P41 (órdenes de compra ya completas antes de la v2.1).

## 8. Mapa de commits

```
57d9708 test(e2e): ajustar el escenario de entregas parciales al nuevo 'Terminar etapa'
21300d4 test(e2e): E2E de la v2.1 y documentación (manual, despliegue, desviaciones, progreso)
8d472e4 feat(web): responsable, estado y PDF de la orden de compra, y módulo de consumo oculto
557cf55 feat(api): responsable informativo, cierre automático de la orden de compra, PDF obligatorio y módulo de consumo apagado
ee03bd3 docs(adr): ADR 0041 a 0044 de la v2.1
5ffddac fix(web): permitir terminar una etapa sin piezas en proceso y mostrar las piezas en suborden
d9601ee chore: actualizar la misión de CLAUDE.md para la v2.1
9074713 chore: iniciar ajustes v2.1
```
