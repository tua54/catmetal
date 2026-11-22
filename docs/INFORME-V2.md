# Informe de la v2 — Seguimiento de producción por etapas · Catmetal S.A.S.

Fecha: 2026-11-22 · Rama `feat/v2-produccion-etapas` (desde `main`, tag `correcciones-v1.2`) · Tag local `v2.0.0-rc1` · **Sin push** (lo hace el equipo humano).

## 1. Resumen

El sistema pasó de controlar el consumo de materia prima a **seguir órdenes de producción por etapas** (fundición, mecanizado y alistamiento, más la recepción del coordinador), con tres roles: `supervisor`, `coordinador_logistica` y `admin` (el rol `jefe` desapareció, con su migración y la prueba de que ningún permiso quedó cruzado). El coordinador crea la orden con su ruta (puede saltar etapas); los supervisores reportan inicio, avances, piezas buenas y novedades, también **sin conexión**; el administrador aprueba o rechaza todas las novedades (nadie aprueba lo propio); una novedad aprobada crea sola una **suborden** ligada (encadenable) y la orden se **cierra sola** cuando ella y todas sus subórdenes terminan. Hay recepción con diferencias, órdenes de compra con PDF, asignaciones, correcciones auditadas, importación de productos (CSV y XLSX), indicadores y exportación CSV. El módulo de consumo de materias primas se conserva funcionando, fuera del flujo principal.

Las invariantes (conservación por etapa, ninguna etapa usa más de lo entregado, asignaciones ≤ recibido, cierre solo completo y sin novedades pendientes) se hacen cumplir en el servidor y en SQL (65 triggers y la vista `stage_balance`). Cantidades en piezas enteras. Todo cambio de negocio escribe su fila de auditoría en el mismo `db.batch()`.

Las fases F0 a F8 están cerradas (tags `v2-fase-0` a `v2-fase-8`). Los gates finales están en verde (sección 6). La última etapa (F7 y F8) retomó tras un reinicio del PC: no había procesos colgados; se revisaron, completaron y verificaron los 10 archivos E2E v2 que estaban sin commit.

## 2. Requisitos

Fuente: `docs/referencia/v2/PROMPT-V2.md` §1. Los commits están en el mapa de la sección 9; las pruebas están en `apps/worker/test/` (`v2-*.test.ts`), `apps/web/src` y `e2e/v2-*.spec.ts`.

| Req. | Estado | Commit | Prueba | ADR |
|---|---|---|---|---|
| R1 El coordinador crea la orden (producto, cantidad, fecha, ruta) | Hecho | `c40de51`, `eed3c00` | `v2-api-ordenes`; E2E `v2-flujo-completo` | 0030, 0032 |
| R2 La ruta puede saltar etapas | Hecho | `c40de51` | `v2-api-ordenes`; E2E `v2-rutas-novedades` (ruta corta) | 0032 |
| R3 Cualquier supervisor reporta cualquier etapa | Hecho | `1c69a26`, `0963264` | `v2-api-etapas`, `v2-matriz-rutas` | 0031, 0032 |
| R4 Las buenas siguen; las rechazadas quedan detenidas | Hecho | `eac4ea3`, `1c69a26` | `v2-integridad-esquema`, `v2-integridad-flujo` | 0030 |
| R5 Una etapa no inicia sin piezas de la anterior | Hecho | `1c69a26`, `b6d8696` | `v2-api-etapas`, `v2-concurrencia-api` | 0032 |
| R6 Novedades de supervisores y del coordinador (recepción) | Hecho | `1c69a26`, `dd73c6b` | `v2-api-etapas`, `v2-api-recepcion-oc` | 0033 |
| R7 El admin aprueba o rechaza todo; nadie aprueba lo propio | Hecho | `69434bc`, `cd1a56a` | `v2-api-decisiones`; E2E `v2-permisos` | 0031, 0033 |
| R8 Rechazo aprobado crea suborden automática (encadenable) | Hecho | `69434bc` | `v2-api-decisiones`; E2E `v2-flujo-completo` | 0033 |
| R9 La orden se cierra con todas sus subórdenes | Hecho | `69434bc`, `891d914` | `v2-integridad-flujo`; E2E `v2-flujo-completo` | 0036 |
| R10 Recepción y asignación a órdenes de compra | Hecho | `dd73c6b`, `4d0ac12` | `v2-api-recepcion-oc`; E2E `v2-recepcion-compras` | 0037 |
| R11 Nada se borra; correcciones auditadas | Hecho | `ba09e06`, `cd1a56a` | `v2-api-correcciones`; E2E `v2-admin-importacion` | 0037 |
| 1 La ruta la define el coordinador (confirmado) | Hecho | `c40de51` | `v2-api-ordenes` | 0032 |
| 2 La suborden arranca donde se detectó; "Reponer desde el inicio" arranca en la primera etapa | Hecho, **por confirmar** | `69434bc` | `v2-api-decisiones` | 0033 |
| 3 Novedad rechazada vuelve al autor; las piezas siguen detenidas | Hecho, **por confirmar** | `69434bc`, `0963264` | `v2-api-decisiones`; E2E `v2-rutas-novedades` | 0033 |
| 4 Entregas parciales | Hecho, **por confirmar** | `1c69a26` | `v2-api-etapas`; E2E `v2-rutas-novedades` | 0032 |
| 5 Reparto por cantidades entre órdenes de compra | Hecho, **por confirmar** | `dd73c6b` | `v2-api-recepcion-oc`; E2E `v2-recepcion-compras` | 0037 |
| 6 Diferencia de recepción como novedad | Hecho, **por confirmar** | `dd73c6b` | `v2-api-recepcion-oc`; E2E `v2-recepcion-compras` | 0032 |
| 7 Cierre automático | Hecho, **por confirmar** | `69434bc` | `v2-integridad-flujo` | 0036 |
| 8 Foto opcional salvo tipos que la exijan | Hecho, **por confirmar** | `1c69a26` | `v2-api-fotos`; E2E `v2-offline` | 0033 |
| 9 Solo el coordinador gestiona productos (confirmado) | Hecho | `45466dd`, `c0c7138` | `v2-api-catalogos`, `v2-api-importacion`; E2E `v2-admin-importacion` | 0035 |
| 10 Indicadores básicos de eficiencia | Hecho, **por confirmar** | `5db82ac`, `4d0ac12` | `v2-api-indicadores` | 0039 |

Alcance adicional cumplido: sync offline de supervisores (`db49733`, `fdd610d`; ADR 0034), importación de productos con vista previa (ADR 0035), órdenes de compra con PDF y verificación posdespliegue (`f5fa21f`).

## 3. Supuestos que el cliente debe confirmar

Detalle en `docs/preguntas-abiertas.md`, sección "Sesión v2". Cambiarlos es barato (el ADR está indicado en esa tabla).

- Del documento del cliente: S2 a S8 y S10 (tabla de la sección 2).
- Del orquestador: P28 (novedad con 0 piezas), P29 (rechazo en recepción: suborden desde la primera etapa), P30 (sin cancelar órdenes), P31 (no se corrige una orden cerrada, salvo compras y asignaciones), P32, P33 (el supervisor no ve indicadores), P34, P35 (el admin valida consumos), P36, P37 (hora del dispositivo), P38 (todo rechazo aprobado con piezas crea suborden), P39 (el admin cierra una novedad abandonada).

## 4. Modelo de datos y migraciones

- `0010_roles_v2.sql`: migración de roles (`jefe` desaparece; su validación pasa al admin y la gestión de órdenes de consumo al coordinador). Prueba: `v2-roles-migracion.test.ts` (ningún permiso cruzado).
- `0011_produccion_etapas.sql`: `products`, `mfg_orders` (con `parent_id` para subórdenes), `route_steps`, `stage_reports`, `stage_incidents`, `incident_types`, `incident_photos`, `purchase_orders`, `purchase_order_lines`, `po_allocations`, `corrections`, `import_batches`, `import_rows`.
- `0012_produccion_etapas_triggers.sql`: triggers de inmutabilidad y de conservación por etapa, cierre y asignaciones, y la vista `stage_balance` (plan de consulta fijado por `v2-plan-stage-balance.test.ts`, E-08).
- Los triggers de inmutabilidad de la v1 siguen intactos; no se añadió ningún `DELETE` sobre tablas de negocio.

## 5. Cambios de contrato

- Módulos nuevos de la API: productos, tipos de novedad, órdenes de producción, reportes de etapa, novedades y fotos, tablero de planta, órdenes de compra con PDF, asignaciones, correcciones, importación de productos e indicadores (con CSV).
- Roles y permisos nuevos (ADR 0031); la matriz ruta por rol está en `v2-matriz-rutas.test.ts`.
- Sync: mutaciones `etapa.reportar` y de novedades de etapa en `/sync/push`; `X-Version-Cliente` mínimo **3** (un cliente anterior recibe 426 y la app se actualiza sin perder registros pendientes).
- Tipos y esquemas Zod en `packages/shared` (`produccion.ts`, `esquemas-produccion.ts`).
- Dependencias: `fflate` 0.8.3 (ADR 0035) y `hono` 4.13.16 (ADR 0040), fijadas en el lockfile.

## 6. Gates (números reales; evidencia en `docs/evidencia/v2.md`)

| Gate | Resultado |
|---|---|
| `pnpm lint`, `pnpm typecheck`, `pnpm format:check` | Sin errores |
| `pnpm test` | **3.005 pruebas en verde** (shared 339, web 889, worker 1.777) |
| Cobertura de líneas | shared **100 %**, worker **97,64 %** (umbral 80 %) |
| `pnpm test:e2e` | **52 de 52** (36 anteriores y 16 E2E v2 nuevos) |
| `pnpm audit --prod` | Sin vulnerabilidades conocidas |
| `pnpm test:lighthouse` | 17 URLs ≥ 90; mínimos Performance 95, Accessibility 100, Best Practices 96 |
| 20 repeticiones de concurrencia | **20 de 20** |
| Procesos en segundo plano | Ninguno vivo al terminar |

## 7. Hallazgos de las revisiones y su estado

- **Arquitectura** (`docs/auditoria/arquitectura-v2.md`, F0): aprobar con cambios; incorporados en el ADR 0038.
- **Esquema** (`docs/auditoria/esquema-v2.md`, F1.5): sin críticos ni altos; 2 medios (E-01: suborden obligatoria para cerrar, corregido en `0012`) y 7 bajos, todos con estado en el documento.
- **Seguridad** (`docs/auditoria/seguridad-v2.md`, F7): sin críticos. S-v2-01 alta (disponibilidad: tablero con más de 100 órdenes) y S-v2-02 media (visibilidad entre supervisores) **corregidos** en `9e9db42` con prueba de regresión; S-v2-03 (`hono`) corregido (ADR 0040); S-v2-04, 05 y 07 bajas aceptadas con justificación; S-v2-06 heredado de la v1 (el backup incluye hashes), documentado en `docs/despliegue.md`.
- **F7.2** (E2E): destapó un defecto funcional real (la orden de compra con PDF creada por la UI no subía el PDF), dos hallazgos de axe y seis pantallas con CLS alto; todos corregidos (`06c9133`, `1c95940`).
- **Intermitencias** con el PC cargado en dos pruebas de tiempo ajustado (ver la evidencia); pasaron en reposo y aisladas. No se tocaron umbrales ni aserciones.

## 8. Pendientes humanos

Detalle y comandos en `docs/pendientes-humanos.md` (sección "v2"):

1. Auditar y hacer el push de la rama y los tags.
2. Abrir el PR a `main`.
3. Plan Workers Paid activo.
4. Staging: migraciones `0010` a `0012`, crear el admin, verificación posdespliegue.
5. Prueba en una tablet real (Lighthouse y axe se midieron en Chromium de Playwright: D17).
6. Confirmar los supuestos con el cliente.
7. Producción.

Contrato menor sin cerrar (no bloquea): nombres de usuario en reportes, novedades y correcciones; total asignado por orden de producción; `id` de idempotencia en asignaciones.

Fuera de alcance, según lo pedido: ERP, lectura automática de PDF, material bruto y eficiencia por material.

## 9. Mapa de commits

`git log --oneline main..feat/v2-produccion-etapas` (53 commits hasta antes de este informe):

```
afd0ae9 chore: iniciar sesión v2
4e5fa4d test(web): apagar el localStorage experimental de Node 25+ en vitest
558237c docs(plan): plan de la sesión v2
5d62b03 docs(adr): registrar el modelo de dominio de la producción por etapas
fea11e6 docs(adr): registrar los roles y permisos de la v2
88c7619 docs(adr): registrar rutas, etapas y reportes de etapa
bf410e1 docs(adr): registrar el ciclo de la novedad y las subórdenes
f469fda docs(adr): registrar la sincronización offline de la v2
5e5482e docs(adr): registrar la importación de productos y la librería de excel
34af633 docs(adr): registrar el cierre automático de órdenes
b178068 docs(adr): registrar correcciones, órdenes de compra y asignaciones
6990153 docs: registrar los supuestos de la v2 en preguntas abiertas
ecb462b docs(auditoria): guardar la revisión de arquitectura de la v2
51ee38e docs(adr): ajustar el diseño de la v2 tras la revisión de arquitectura
80365fd docs(progreso): cerrar la fase 0 de la v2
4ba4d87 feat(auth): migrar a los roles de la v2 y remapear el módulo de consumo
eac4ea3 feat(db): agregar el esquema de producción por etapas con sus invariantes
eb3d34a docs: pausar la sesión v2 con F1.3 pendiente de commit
43ba377 feat(shared): agregar los contratos de producción por etapas y estabilizar la suite web
10effd6 docs: registrar el modo eficiente y mover la pausa a docs/pausas
e9f3aae feat(db): agregar el seed v2 y las muestras anonimizadas
af18824 fix(db): conservar los bytes exactos de las muestras generadas
891d914 fix(db): exigir la suborden de toda novedad aprobada para cerrar y registrar la revisión de esquema
baf5ef2 fix(db): corregir el tipo de TextDecoder en la prueba del seed v2 y cerrar F1
45466dd feat(api): agregar la API de productos y tipos de novedad
c40de51 feat(api): agregar la API de órdenes de producción con ruta y saldos
1c69a26 feat(api): agregar reportes de etapa, novedades y fotos de novedad
69434bc feat(api): agregar decisiones de novedades, subórdenes automáticas y cierre en cascada
dd73c6b feat(api): agregar recepción, órdenes de compra con PDF y asignaciones
ba09e06 feat(api): agregar las correcciones auditadas del administrador
1f97fe4 test(api): agregar la matriz ruta por rol de la API v2
b6d8696 feat(api): hacer idempotentes las carreras de inicio y recepción y probar la concurrencia v2
5c66d37 test(api): dar tiempo explícito a la prueba de profundidad y cerrar F2
db49733 feat(sync): procesar las mutaciones de planta v2 en el push y servir el tablero
334a124 fix(api): excluir del límite general las fotos de novedades y el PDF de compra
11f1bd2 test(api): corregir el PDF grande de la prueba de límites
c0c7138 feat(api): agregar la importación de productos con vista previa y aplicación atómica
5db82ac feat(api): agregar indicadores de producción y su exportación CSV segura
f5fa21f feat(infra): agregar el script de verificación posdespliegue y su prueba
fdd610d feat(sync): registrar etapas y novedades sin conexión y guardar el tablero de planta
1e86796 docs(infra): documentar el despliegue y la verificación de la v2
daf3fb9 docs: agregar el manual de usuario de la v2
0963264 feat(web): agregar las pantallas del supervisor para producción por etapas
eed3c00 feat(web): agregar las pantallas del coordinador para órdenes, productos y recepción
4d0ac12 feat(web): agregar importación de productos, órdenes de compra, asignaciones e indicadores
cd1a56a feat(web): agregar las pantallas del administrador para aprobar, corregir y auditar
1751306 test(e2e): ajustar los E2E v1 a las rutas reubicadas y cerrar F4
9b2439a test(db): fijar el plan de consulta de stage_balance (E-08)
9e9db42 fix(seguridad): corregir el tablero con más de 100 órdenes y la visibilidad entre supervisores
06c9133 test(e2e): agregar los E2E v2 y corregir los defectos que destaparon
1c95940 fix(web): evitar los saltos de diseño de las pestañas y del tablero y medir Lighthouse en las pantallas v2
f20ec79 docs: ajustar el manual de usuario a las pantallas reales y registrar las desviaciones v2
1b50fbd docs: registrar la evidencia de F7 y los pendientes humanos de la v2
```
