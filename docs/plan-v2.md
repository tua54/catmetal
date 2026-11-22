# Plan de la sesión v2 — Seguimiento de producción por etapas

- Rama: `feat/v2-produccion-etapas` (desde `main` `78f59d3`).
- Misión: `docs/referencia/v2/PROMPT-V2.md`. Diseño: ADR 0030–0037.
- Límite de uso pedido por el humano: **un subagente a la vez**. Cada subagente trabaja tarea por tarea; el orquestador revisa el diff, escribe la autoauditoría en `docs/progreso.md` y hace un commit por tarea (`SendMessage` para continuar con el mismo subagente).
- Subagentes: solo hay `general-purpose` (con brief de rol), `Plan`, `Explore` y `web-fetch` (ver `docs/progreso.md`, "Sesión v2").
- Estados: ⏳ pendiente · 🔄 en curso · ✅ hecho (commit) · ⚠️ parcial · ❌ no resuelto.

## Contratos comunes (fuente: `packages/shared`)

- Constantes: `ROLES` (`supervisor`, `coordinador_logistica`, `admin`), `ETAPAS`, `ETAPAS_PRODUCTIVAS`, `RUTAS` (7), `ESTADOS_ORDEN_PRODUCCION` (`abierta`, `cerrada`), `ESTADOS_NOVEDAD_ETAPA` (`pendiente`, `aprobada`, `rechazada`, `corregida`), `TIPOS_REPORTE_ETAPA` (`inicio`, `avance`), límites de importación y de PDF.
- Permisos v2 (ADR 0031) y remapeo del módulo de consumo.
- Errores nuevos (estado HTTP fijo): `CONSERVACION_ETAPA` 409, `ETAPA_NO_INICIADA` 409, `ETAPA_YA_INICIADA` 409, `ETAPA_ANTERIOR_NO_TERMINADA` 409, `ETAPA_FUERA_DE_RUTA` 422, `ETAPA_SIN_ENTRADAS` 409, `ORDEN_CERRADA` 409, `NOVEDAD_NO_PENDIENTE` 409, `NOVEDAD_NO_RECHAZADA` 409, `FOTO_OBLIGATORIA` 422, `ASIGNACION_EXCEDE_RECIBIDO` 409, `ASIGNACION_EXCEDE_LINEA` 409, `PRODUCTO_NO_COINCIDE` 422, `CORRECCION_DESACTUALIZADA` 409, `CORRECCION_INVALIDA` (ya existe; se reutiliza), `CODIGO_DUPLICADO` 409, `IMPORTACION_YA_APLICADA` 409, `ARCHIVO_INVALIDO` 422. El subagente puede ajustar nombres si choca con uno existente; el orquestador lo revisa.
- Endpoints nuevos (`/api/v1`): `GET/POST /products`, `PATCH /products/:id`; `GET/POST /incident-types`, `PATCH /incident-types/:id`; `GET/POST /mfg-orders`, `GET /mfg-orders/:id` (con saldos, eventos, novedades, subórdenes y correcciones); `POST /mfg-orders/:id/reports` (inicio/avance/fin, con novedad opcional); `POST /mfg-orders/:id/incidents`; `POST /stage-incidents/:id/correct`; `GET /stage-incidents?estado=pendiente` (cola); `POST /stage-incidents/:id/approve` y `/reject`; `PUT/GET /incident-photos/:id`; `POST /mfg-orders/:id/receptions`; `GET/POST /purchase-orders`, `GET /purchase-orders/:id`, `PUT/GET /purchase-orders/:id/pdf`; `POST /allocations`; `POST /corrections`, `GET /corrections`; `POST /product-imports`, `GET /product-imports/:id`, `POST /product-imports/:id/aplicar`; `GET /plant/board`; `GET /indicators/*` y `GET /indicators/export.csv`.

## Tareas

| Id | Tarea | Subagente | Archivos | Depende de | Prueba que falla primero | Criterio de aceptación | Estado |
|---|---|---|---|---|---|---|---|
| C0 | Arranque | orquestador | `CLAUDE.md`, `.gitignore`, `docs/progreso.md` | — | — | Rama creada, misión v2, insumos ignorados | ✅ `afd0ae9` |
| H1 | Higiene: pruebas web en Node 25+ | orquestador | `apps/web/vitest.config.ts` | — | `sesion.test.ts` falla con Node 26 (32) | 32/32 pasan con Node 26 | ✅ `4e5fa4d` |
| F0.1 | Plan | orquestador | `docs/plan-v2.md` | C0 | — | Este archivo | ✅ |
| F0.2 | ADR 0030–0037 | orquestador | `docs/adr/` | F0.1 | — | Modelo, roles, rutas, novedad, sync, importación, cierre, correcciones/OC | ✅ |
| F0.3 | Segunda opinión de arquitectura | `general-purpose` (rol `software-architect`), solo lectura | `docs/auditoria/arquitectura-v2.md` | F0.2 | — | Hallazgos altos y críticos incorporados a los ADR | ✅ |
| F1.1 | Migración de roles (0010) y permisos v2 | `general-purpose` (backend) | `migrations/0010*`, `packages/shared/src/{dominio,permisos}.ts`, `apps/worker/src/**` (remapeo `jefe`), pruebas | F0.3 | `permisos-matriz` con la matriz v2 falla; prueba de migración `jefe → coordinador_logistica` falla | Matriz exacta, sin cruces; módulo de consumo funcionando con los roles nuevos; `VERSION_CLIENTE` 3 | ✅ |
| F1.2 | Esquema v2 (0011 tablas, 0012 triggers y vista) + Drizzle + auditoría + backup | `general-purpose` (backend) | `migrations/0011*`, `0012*`, `apps/worker/src/db/schema.ts`, `auditoria/auditar.ts`, `cron/tablas.ts`, `scripts/restauracion-nucleo.mjs`, pruebas | F1.1 | Pruebas de triggers: conservación, inicio sin entradas, cierre incompleto, asignación excedida, corrección desactualizada, no autoaprobación, inmutabilidad | Todas las invariantes de ADR 0030 en SQL con prueba; `esquema-vs-migraciones` y `integridad-esquema` actualizadas | ✅ |
| F1.3 | Contratos en `packages/shared` (tipos, Zod, errores) | `general-purpose` (backend) | `packages/shared/src/*` | F1.2 | Pruebas de esquemas Zod nuevas | 100 % de líneas de shared se mantiene ≥ 80 % | ✅ |
| F1.4 | Seed local realista y muestras anonimizadas | `general-purpose` (backend) | `scripts/seed*.mjs`, `docs/referencia/v2/muestras/` | F1.3 | Prueba del generador de muestras | Seed con 1000 bujes (100 rechazadas y su suborden), ruta completa y ruta corta; muestras XLSX/CSV sin datos reales | ✅ |
| F1.5 | Revisión de esquema | `general-purpose` (rol `database-specialist`), solo lectura | `docs/auditoria/esquema-v2.md` | F1.4 | — | Altos y críticos corregidos | ✅ |
| F2.1 | API productos y tipos de novedad | backend | `apps/worker/src/{dominio,rutas}/productos*`, `tipos-novedad*` | F1 | Pruebas de permisos y auditoría | CRUD auditado, concurrencia optimista por `version` | ✅ `45466dd` |
| F2.2 | API órdenes de producción | backend | `dominio/ordenes-produccion.ts`, `rutas/…` | F2.1 | Crear con ruta y copia del producto | R1, R2, copia del producto inmutable | ✅ |
| F2.3 | API reportes de etapa, novedades y fotos | backend | `dominio/etapas.ts`, `novedades-etapa.ts`, `rutas/…` | F2.2 | R3, R4, R5, conservación, entregas parciales | Invariantes con código claro | ✅ |
| F2.4 | API decisiones, suborden automática y cierre | backend | `dominio/decisiones.ts`, `cierre.ts` | F2.3 | R7, R8, R9 | Suborden única, cierre en cascada | ✅ |
| F2.5 | API recepción, órdenes de compra con PDF y asignaciones | backend | `dominio/recepcion.ts`, `ordenes-compra.ts`, `asignaciones-oc.ts` | F2.4 | R10, supuestos 5 y 6 | Diferencia como novedad; asignado ≤ recibido | ✅ |
| F2.6 | API correcciones auditadas | backend | `dominio/correcciones.ts` | F2.5 | R11 | Valor anterior/nuevo/quién/por qué; conflicto si desactualizada | ✅ |
| F2.7 | Concurrencia determinista | backend | `apps/worker/test/v2-concurrencia-*.test.ts` | F2.6 | Dos reportes misma etapa; dos asignaciones mismo lote; doble aprobación | Una sola suborden; ninguna invariante rota | ✅ |
| F3.1 | Sync servidor: mutaciones de planta y tablero | backend | `apps/worker/src/sync/push.ts`, `rutas/tablero.ts` | F2 | Push idempotente de `etapa.reportar` | ADR 0034 | ✅ |
| F3.2 | Sync cliente: Dexie, outbox, fotos | `general-purpose` (rol `react-developer`, sync) | `apps/web/src/{datos,sync}` | F3.1 | Outbox de `etapa.reportar` offline | Registro offline y envío al volver | ✅ |
| F4.1 | Pantallas del supervisor | frontend | `apps/web/src/pages/supervisor`, `features/produccion` | F3.2 | Testing Library | Tablero, registrar etapa, novedades con foto, tipos | ✅ |
| F4.2 | Pantallas del coordinador | frontend | `pages/logistica` | F4.1 | Testing Library | Órdenes, tablero de etapas, rechazos, productos, OC, recepción, asignación | 🔄 parte a `hecha` |
| F4.3 | Pantallas del administrador | frontend | `pages/admin` | F4.2 | Testing Library | Tablero general, cola de aprobación, correcciones, usuarios, historial | ✅ `eed3c00` + parte b |
| F5.1 | Importación de productos (servidor y cliente) | backend + frontend | `dominio/importacion-productos.ts`, `features/importacion` | F4.2 | Bomba ZIP, fórmulas, idempotencia | ADR 0035 | ⚠️ servidor `c0c7138`; falta cliente |
| F5.2 | Órdenes de compra con PDF (pantalla) | frontend | `pages/logistica/ordenes-compra` | F2.5 | PDF inválido rechazado | Formulario con los campos del ejemplo | ✅ |
| F6.1 | Indicadores y reportes + CSV | backend + frontend | `dominio/indicadores.ts`, `pages/*/indicadores` | F5 | Cálculo de % buenas con datos conocidos | Supuesto 10 + avance por orden y OC; CSV seguro | ⚠️ servidor `5db82ac`; falta pantalla |
| F7.1 | Revisión de seguridad | `general-purpose` (rol `security-reviewer`) | `docs/auditoria/seguridad-v2.md` | F6 | — | Altos y críticos corregidos | ✅ |
| F7.2 | E2E completos | `general-purpose` (rol `test-engineer`) | `e2e/v2-*.spec.ts` | F7.1 | — | Los 10 escenarios del prompt | ✅ |
| F8.1 | Preparación de producción | orquestador | `docs/despliegue.md`, `scripts/verificar-despliegue.mjs`, `docs/manual-usuario.md` | F7 | — | Checklist, Paid vs Free, verificación posdespliegue | ✅ |
| F8.2 | Informe final | orquestador | `docs/INFORME-V2.md`, `docs/evidencia/v2.md` | F8.1 | — | Gates finales, 20 repeticiones, tag `v2.0.0-rc1` | ✅ |

## Gates por fase

Siempre `pnpm lint`, `pnpm typecheck`, `pnpm test`. Al cerrar cada fase, además `pnpm test:e2e` y `pnpm format:check`, y tag `v2-fase-N`. Para no repetir pruebas largas, durante una fase se corren solo las suites del paquete tocado; la suite completa se corre al cerrar la fase.
