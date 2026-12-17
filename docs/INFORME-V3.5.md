# Informe v3.5 — hallazgos I1 a I10 de la prueba con el usuario

Rama `feat/v3-coladas` (sin push). Unidades en kg, salvo termocuplas y cápsulas. Cada tarea: prueba de regresión primero y un commit con `Fase: v3.5`.

## Resumen
Se resolvieron nueve de los diez hallazgos. **J9 (I10, acceso solo desde Catmetal) quedó aplazado por decisión del usuario (2026-12-15)**: no se tocó código ni documentación por él.

## Tareas

| Tarea | Hallazgo | Estado | Commit | Pruebas |
|---|---|---|---|---|
| J1 | I8 código de producto no editable | Hecho | 46576f5 | `v2-api-catalogos`, `productos.test.tsx` |
| J2 | I4 aprobar coladas (formulario con piezas y motivo; reproceso aparte, recuperar o pasar a rechazo) | Hecho | 63b9280 | `AprobacionColadasPage.test.tsx`, `v3-api-pours` (llamadas separadas), E2E `v35-aprobar-coladas` y `v3-colada` |
| J3 | I5 devoluciones por cliente con varios productos | Hecho | bb5915c | `v3-api-devoluciones` (incl. concurrencia), `DevolucionesPage.test.tsx` |
| J4 | I6 % de buenas y malas por producto | Hecho | ae5c3c3 | `v3-api-informes-filtros`, web informes |
| J5 | I3 «Agregar producto» de la familia | Hecho | 99765d0 | `v3-api-pours`, `ColadaNuevaPage.test.tsx` |
| J6 | I7 materiales y consumibles por familia y clase, con orden | Hecho | 11410b5 | `v3-api-catalogo-clases`, `configuracion-i7.test.tsx` |
| J7 | I1 orden de producción con varias líneas (ADR 0069, migración 0023) | Hecho | bc30bdb | `v35-api-ordenes-lineas`, `RequerimientoPage.test.tsx`, E2E `v35-requerimiento` |
| J8 | I2 producido contra solicitado | Hecho | 3eb7d06 | `v35-api-ordenes-lineas` (reparto de malas), `RequerimientoPage.test.tsx` |
| J9 | I10 acceso solo desde Catmetal | **Aplazado por el usuario** | — | — |
| J10 | I9 capturas, marca de agua y auditoría de impresiones y descargas | Hecho (con límite técnico) | 941ab08 | `v35-api-uso-pantalla`, `uso-pantalla.test.tsx`, guardianes |

## Límite técnico de I9
Una aplicación web **no puede detectar de forma confiable los pantallazos del sistema operativo** (recortes de Windows, botones de la tablet, fotos con el celular). Se implementó lo posible: registro de la tecla Imprimir Pantalla (solo con la ventana enfocada en un computador), registro de cada impresión y de cada descarga de Excel/PDF/CSV (`POST /usage-events`, idempotente, con cola sin conexión), y una marca de agua tenue con usuario y hora en informes, indicadores, órdenes de compra, devoluciones y requerimiento. La marca va como imagen de fondo (no entra en la revisión de contraste ni la leen los lectores de pantalla).

## Cambios de esquema y contrato
- Migraciones 0021 (devoluciones por grupo), 0022 (clases por material), 0023 (`req_lines.orden_codigo` y `linea`, triggers de orden y relleno de lo existente). Solo hacia adelante.
- Contratos aditivos: `POST /returns/group`, `GET /returns/customers`, `GET /pour-products`, `POST /usage-events`, `orden_codigo` opcional en `POST /req-lines`, campos nuevos en `GET /req-lines` (`orden_codigo`, `linea`, `ruta`, `malas`) y en `/catalogs` (`clases`, `orden`). El PATCH de producto con `codigo` ahora da 400. Código de error nuevo `LINEA_DE_OTRO_CLIENTE`. Las tablets no necesitan cambios.
- Backup, restauración y lista blanca de auditoría completadas con columnas de 0020–0023 que faltaban (`pour_charges`, `pours.reabierta_at`, `customer_returns`, `catalog_items.clases`, `req_lines`).

## Supuestos nuevos
- P59 (J3): una devolución por grupo es todo-o-nada y comparte evidencia y motivo.
- P60 (J4): los porcentajes son por piezas (buenas y malas sobre lo producido).
- P61 (J6): el servidor no rechaza cargas de materiales no aplicables a la clase (el filtro es de la pantalla).
- P62 (J8): las malas son del producto y se reparten entre sus líneas vigentes en proporción a lo solicitado (el resto, a la mayor fracción).
- P63 (J7): una línea con código manual forma su propia orden; el estado nueva/activa sigue por línea; las líneas anteriores se agrupan por orden de compra y conservan su código como referencia.
- Marca de agua solo en las pantallas indicadas; la cola de uso va en localStorage (mejor esfuerzo), no en el outbox de las tablets.

## Verificación hecha en este PC (solo archivos tocados, un proceso a la vez)
- Worker: pruebas de J1–J8 y J10, matriz de permisos (622), CSRF y errores (205), backup y restauración (39), excel, seed, informes, concurrencia, etapas: todas verdes; `typecheck` 0 errores; ESLint limpio en lo tocado.
- Web: pantallas tocadas, layout, rutas y `app`: verdes; `typecheck` sin errores.
- E2E Chromium (`--workers=1`) con axe: `v3-colada`, `v35-aprobar-coladas` (aprobar parte, reproceso parte, rechazo parte, recuperar), `v35-requerimiento`, `v34-menus` (administrador), `v2-accesibilidad`, `v33-menu-supervisor`, `v31-flujos`, `v2-recepcion-compras`: verdes. Los E2E `v3-colada` y `v2-recepcion-compras`, pendientes del CI en la v3.4, pasaron aquí.
- Antes de cerrar no quedaron procesos `node`, `wrangler`, `workerd`, `vitest` ni `playwright` abiertos.

## Para el CI
`pnpm test` y `pnpm test:e2e` completos, `pnpm format:check`, `pnpm audit --prod`, Lighthouse ≥ 90 y 20 repeticiones de concurrencia (no se corrieron aquí por la restricción de memoria).

## Para el equipo humano
- Push de la rama y PR a `main` (no se hizo push).
- Revisar en el CI que `v2-recepcion-compras` y `v3-colada` sigan verdes con una base limpia.
- J9 (I10): entregar la IP pública fija de Catmetal cuando se decida (regla de WAF más `IPS_PERMITIDAS` en el Worker).
- Probar en tablet: marca de agua legible pero discreta, y la cola de uso al volver la conexión.

## Mapa de commits
`git log --oneline 2655038..HEAD` (J0 `bd69ace`, misión `f706100`, J1–J8 y J10 arriba, ADR 0069 en el commit de J7, informe).
