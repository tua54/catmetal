# Progreso de la sesión

> Después de una compactación de contexto o de un reinicio, **lee este archivo primero** y retoma desde "Siguiente paso".

## Estado actual

- Rama de trabajo: `feat/v2-produccion-etapas`, creada desde `main` (`78f59d3`, merge del PR #1 con la v1.2).
- **Sesión v2.1 en curso** (ajustes tras las pruebas del usuario). Misión: `docs/referencia/v2/PROMPT-V2.1.md`. La v2 está terminada (tag `v2.0.0-rc1`).
- Sesiones anteriores cerradas: v1 (`INFORME-FINAL.md`), v1.1 (`INFORME-CORRECCIONES.md`), v1.2 (`INFORME-CORRECCIONES-V1.2.md`).

## Siguiente paso

**Sesión v2.1** (ver "Sesión v2.1" abajo): A1–A6 implementados; falta cerrar los gates y escribir `docs/INFORME-V2.1.md`. Después, equipo humano: auditar la rama, push y PR; correr Lighthouse y las 20 repeticiones de concurrencia (omitidos a pedido en esta ronda) antes de producción.

## Sesión v2.1

Misión en `docs/referencia/v2/PROMPT-V2.1.md`. Modo eficiente: sin subagentes (el orquestador implementó todo), pruebas por archivos afectados y la suite completa al final; Lighthouse y las 20 repeticiones de concurrencia quedan pendientes por pedido del humano.

- C0 (`9074713`, `d9601ee`): misión v2.1 en CLAUDE.md. Python no existe en esta máquina: el primer commit salió sin el CLAUDE.md y se completó con un commit nuevo (el historial solo se agrega).
- A1 (`5ffddac`): `SaldoEtapa.en_suborden`, `saldosConEstado` (estado derivado con propagación hacia atrás), "Terminar etapa" y mensajes claros en la PWA, "En suborden" con enlace. La API ya admitía una entrega de 0 con fin: se fijó con pruebas (novedad en la última y en la primera etapa).
- A2: confirmado por el usuario (la suborden de la prueba arrancó en fundición porque eligió "Reponer desde el inicio"). Sin cambios.
- A3/A5/A6/A4: migraciones 0013 y 0014, ADR 0041–0044, contratos en `packages/shared`, dominio y rutas del Worker, PWA y pruebas (ver el informe).

### Autoauditoría v2.1

- ¿Se cumple el criterio? Sí en A1–A6 (cada uno con pruebas de regresión primero para A1, y pruebas de API, web y E2E).
- ¿Qué podría romperse? (1) Dos interruptores del módulo de consumo (Worker y PWA) que deben coincidir; (2) órdenes de compra existentes sin PDF o ya completas quedan "Falta PDF"/"Abierta" hasta el siguiente cambio (P40, P41); (3) el estado derivado de etapa propaga "terminada" hacia atrás (solo si en proceso = 0).
- ¿Cada escritura tiene auditoría? Sí, en el mismo batch: `orden_produccion.responsable`, `orden_compra.cerrar`/`reabrir`/`adjuntar_pdf` y las existentes de asignación y corrección.
- ¿Permisos? Permiso nuevo `ordenes_produccion.asignar_responsable` (coordinador y administrador); el supervisor no asigna. R3 no cambia.
- ¿Offline? El tablero y "Terminar etapa" funcionan sin conexión (misma mutación `etapa.reportar`); el responsable, las órdenes de compra y el PDF requieren conexión.
- Supuestos nuevos: P40–P43 en `docs/preguntas-abiertas.md`.

## Sesión v2

### Mapeo de subagentes

Verificado el 2026-11-15 en la lista de tipos de agente de la sesión. **Solo están disponibles** `general-purpose`, `Explore`, `Plan`, `claude`, `claude-code-guide`, `web-fetch` y `statusline-setup`. Ninguno de los especializados del mapeo de `CLAUDE.md` aparece, así que cada rol se cubre con `general-purpose` y un brief completo del rol más el bloque de stack. No se creó, editó ni copió ninguna definición de subagente. Por el límite de uso que pidió el humano: **un subagente a la vez**.

| Rol | Subagente usado | Notas |
|---|---|---|
| Backend (Worker, D1, sync servidor) | `general-purpose` | Brief de backend + stack. |
| Revisión de esquema SQL | `general-purpose` en rol `database-specialist` | Solo lectura. F1. |
| Frontend y sync cliente | `general-purpose` en rol `react-developer` | Brief extra detallado para la sync. |
| Sistema visual | `general-purpose` en rol `ui-ux-designer` | Contra `docs/diseno/README.md`. |
| QA | `general-purpose` en rol `test-engineer` | E2E de F7. |
| Seguridad | `general-purpose` en rol `security-reviewer` | Solo lectura. F7. |
| Segunda opinión de arquitectura | `general-purpose` en rol `software-architect` | Solo lectura. F0. |
| Documentación | `web-fetch` | Verificar APIs y límites oficiales. |

### Registro cronológico

- 2026-11-15. C0: rama `feat/v2-produccion-etapas` desde `main`; misión v2 en `CLAUDE.md`; insumos con datos reales (`docs/referencia/v2/*.xlsx`, `*.pdf`) y `.vs/` en `.gitignore` y `.prettierignore`.
- H1 (`4e5fa4d`): pruebas web robustas en Node 25+ (`--no-experimental-webstorage`). Navegadores de Playwright instalados (`pnpm test:e2e:instalar`).
- F0: plan (`558237c`), ADR 0030–0037 (`5d62b03`…`b178068`), supuestos en `preguntas-abiertas.md` (`6990153`). Segunda opinión de arquitectura encargada a `general-purpose` en rol `software-architect` (solo lectura).
- F0.3: revisión de arquitectura "aprobar con cambios" (4 altos, 8 medios, 4 bajos) guardada en `ecb462b`; todos incorporados en el ADR 0038 (`51ee38e`). Gates de cierre de F0: lint, typecheck y format:check OK. Decisión menor: `pnpm test` y `test:e2e` completos se corren al cerrar F1.1 (F0 solo cambió documentos y la configuración de vitest, ya probada con sesion.test.ts 32/32). Tag `v2-fase-0`.
- F1.1: el subagente backend se cortó dos veces por el límite de uso; el orquestador cerró la tarea. Autoauditoría:
  - ¿Criterio? Sí: matriz exacta por rol (ADR 0031/0038 AR-12) en `permisos.ts` y su prueba; migración 0010 reconstruye `users` (`jefe` → `coordinador_logistica` con auditoría `usuario.rol_migrado`, FK y triggers verificados en `v2-roles-migracion.test.ts`); validador de consumos = admin activo; `VERSION_CLIENTE` 3 y mínima "3".
  - ¿Qué podría romperse? Restaurar backups pre-v2 con rol `jefe` (pendiente en F1.2: mapeo en `restauracion-nucleo.mjs`, AR-05). Las pantallas `/jefe` se movieron a `/admin` (validación) y `/coordinador` (órdenes de materia prima); pruebas trasladadas sin perder casos (mismo número de pruebas y de `expect`).
  - ¿Auditoría? La única escritura nueva es la migración, con su fila por usuario.
  - ¿Permisos de los tres roles? Sí, matriz exacta y suite completa en verde.
  - ¿Offline? Sin cambios funcionales en la sync.
  - E2E: 2 ajustes del orquestador (correo enmascarado del coordinador; el helper de asignación ignora asignados que ya no son supervisores, porque una prueba asciende a uno a admin).
  - Gates: lint, typecheck, format OK; `pnpm test` 2456 pruebas (shared 300, web 668, worker 1488; líneas worker 98,38 %, shared 100 %); E2E 33/36 y luego las 6 de los 2 archivos corregidos en verde.
- F1.2 (esquema v2). Autoauditoría:
  - ¿Criterio? Sí: 13 tablas (0011, con las 19 filas de `route_steps` y el tipo de sistema), vista `stage_balance` y 64 triggers (0012) con las invariantes de los ADR 0030/0038; Drizzle, `auditar.ts`, backup y restauración actualizados; pull y snapshot ignoran las entidades v2 (`v2-sync-ignora`). Carreras a nivel SQL deterministas en `v2-integridad-flujo` (dos reportes, dos asignaciones, doble aprobación → una suborden, dos correcciones, cierre en cascada de 3 niveles).
  - Prueba que falló primero: sin la 0012, 26/30 de `v2-integridad-flujo` fallaban.
  - ¿Qué podría romperse? Los códigos de los RAISE salen como `CONFLICTO` hasta F1.3. El tope de profundidad (AR-16) e `inicio` idempotente (AR-10a) quedan para el dominio (F2): SQLite no permite CTE en triggers.
  - Decisión menor (AR-05): el mapeo `jefe → coordinador_logistica` no va en `restauracion-nucleo.mjs`. La restauración exige que la base de destino esté en la misma migración que el backup; un backup pre-v2 se restaura sobre una base en 0009 y al aplicar 0010 se remapean los roles con su auditoría (cubierto por `v2-roles-migracion`). Se documenta en `docs/despliegue.md` (F8).
  - Pruebas ajustadas: `fase6-cron-backup` (lista de excluidas incluye `route_steps`, orden de exportación con las tablas v2, tope de operaciones de 100 a 8 × tablas, igual margen por tabla y lejos de 1000); `correcciones-m1-seguridad` (excluidas); timeouts de 60 s en `fase6-cron-continuacion` y `fase6-cron-mantenimiento` (26 tablas); `integridad-esquema` (listas literales); `v2-roles-migracion` migra solo hasta 0010.
  - ¿Auditoría? Las escrituras son de F2; `COLUMNAS_AUDITABLES` y `TABLAS_CON_MARCA` ya incluyen las tablas v2 (sin claves de R2).
  - Gates: worker 81 archivos, 1595 pruebas, 98,42 % de líneas; shared 301/301, 100 %; lint, typecheck y format OK.
- F1.3 (contratos en `packages/shared`): implementada por `general-purpose` (se cortó por el límite de uso antes de entregar); verificada por el orquestador **sin commit**. typecheck y lint OK; shared 339/339, 100 % de líneas; worker `v2-errores-raise`, `v2-push-tipos-produccion`, `v2-integridad-flujo` y `fase3-push` 60/60; web `src/sync` 98/98; format OK. **Bloquea el commit**: la suite web completa falla de forma intermitente (corrida 1: 2 fallos; corrida 2: 6 fallos en pruebas distintas: rutas, AppLayout, PantallaBloqueo, validación admin, supervisor, órdenes del coordinador). Esas pruebas pasan solas (25/25 en el par repetido), así que parece carga del pool de jsdom en este PC (Windows, Node 26) más el contrato nuevo, que pesa más al cargar. El subagente subió `testTimeout` a 15 s en `apps/web/vitest.config.ts`, y no bastó: los fallos son de las esperas de Testing Library (`findBy`/`waitFor`, 1 s por defecto), no del timeout de la prueba. Opciones al retomar: limitar `maxWorkers` en web o subir `asyncUtilTimeout` en `src/test/setup.ts` (sin tocar aserciones) y correr la suite completa 2 veces seguidas en verde.
  - **Resuelto (2026-11-19)**: `maxWorkers: 4` en `apps/web/vitest.config.ts` y `asyncUtilTimeout: 15000` en `src/test/setup.ts`, sin tocar aserciones (causa en `docs/notas-plataforma.md`). Web completa: 2 corridas seguidas en verde (75 archivos, 670 pruebas, ~230 s). Worker completo: 83 archivos, 1600 pruebas. shared: 339, 100 % de líneas. lint, typecheck y format OK. Autoauditoría F1.3: criterio cumplido; el push rechaza provisionalmente las mutaciones v2 hasta F3.1 (sin escritura de negocio, sin auditoría que añadir); sin cambios de permisos; el parseo tolerante (AR-11) mantiene la compatibilidad de la v3 del cliente; sin supuestos nuevos.
- F1.4 (seed y muestras, orquestador sin subagente por el modo eficiente): `scripts/seed-v2.mjs` (productos, tipos de novedad, OP-2026-1000 con 1000 bujes, 100 rechazadas aprobadas y su suborden, OP-2026-1001 corta recibida/cerrada/asignada a OC-0001 con PDF en el R2 local, OP-2026-1002 nueva) llamado por `seed.mjs`; `scripts/generar-muestras-v2.mjs` (CSV, XLSX y PDF inventados, deterministas, en `docs/referencia/v2/muestras/`). Prueba `apps/worker/test/v2-seed.test.ts` aplica el SQL del seed a la D1 real con todos los triggers y lo repite (idempotente). Worker completo 84 archivos, 1606 pruebas. Autoauditoría: el seed escribe auditoría `seed` por fila con el estado final; inserta con `INSERT … SELECT … WHERE NOT EXISTS` (los triggers BEFORE INSERT corren antes de ON CONFLICT); sin DELETE; sin supuestos nuevos. La ruta de la suborden es el tramo desde la etapa rechazada (`mecanizado,alistamiento`).
- F1.5 (revisión de esquema por `general-purpose` con rol de `database-specialist`): sin críticos ni altos; E-01 corregido en `0012` (cierre exige la suborden de toda novedad aprobada con piezas) con prueba; el resto, registrado en `docs/auditoria/esquema-v2.md`. Autoauditoría: sin escrituras de negocio nuevas; trigger de cierre solo se endurece; worker (schema/flujo/seed) 171/171.
- Cierre de F1 (2026-11-21): corregido un error de tipo en `v2-seed.test.ts` (TextDecoder de Workers sin `ignoreBOM`; el BOM se comprueba en los bytes, misma aserción). Gates: lint, typecheck, format OK; shared 339 (100 %), web 670, worker 1607 (98,43 %); E2E 36/36. Tag `v2-fase-1`.
- F2.1 (productos y tipos de novedad): `dominio/{productos,tipos-novedad}.ts`, `rutas/{productos,tipos-novedad}.ts`, montadas en `/products` y `/incident-types`; prueba `v2-api-catalogos` (10). Autoauditoría: criterio cumplido (CRUD auditado en el mismo batch, versión optimista con marca ADR 0028, sin DELETE); permisos exactos de la matriz (productos solo coordinador, tipos solo supervisor, lectura `produccion.ver`); el tipo de sistema no se modifica (trigger); sin offline (fuera de alcance); sin supuestos nuevos. Gates: lint y typecheck OK.
- F2.2 (órdenes de producción): `dominio/ordenes-produccion.ts` y `rutas/ordenes-produccion.ts` (`POST/GET /mfg-orders`, `GET /mfg-orders/:id` con saldos derivados, reportes, novedades con fotos y `falta_foto`, subórdenes y correcciones); prueba `v2-api-ordenes` (9), incluida la comparación de los saldos con la vista `stage_balance`. Autoauditoría: solo el coordinador crea; copia del producto inmutable (probado al editar el producto); código reservado -S<n>, duplicado y producto inactivo rechazados sin escribir; auditoría `orden_produccion.crear` con `order_id` en el mismo batch; sin DELETE; sin supuestos nuevos. Gates: lint y typecheck OK.
- F2.3 (reportes de etapa, novedades y fotos): `dominio/etapas.ts`, `dominio/fotos-novedad-etapa.ts`, `rutas/{ordenes-produccion,novedades-etapa,fotos-novedad-etapa}.ts`; endpoints `POST /mfg-orders/:id/reports` (201 o 200 si ya estaba), `POST /mfg-orders/:id/incidents`, `POST /stage-incidents/:id/correct`, `PUT|GET /incident-photos/:id`. Pruebas `v2-api-etapas` (11) y `v2-api-fotos` (4). Autoauditoría: el inicio y el reporte son idempotentes por id y por (orden, etapa) (AR-10); conservación, etapa en la ruta, ETAPA_NO_INICIADA y ETAPA_SIN_ENTRADAS responden con su código y no dejan nada escrito (el reporte y su novedad van en un solo batch condicionado a la marca); permisos por etapa (AR-12): reportes solo `produccion.reportar`, novedad en recepción solo `recepcion.registrar`; una novedad sin foto con tipo que la exige se acepta con `falta_foto` (AR-10b); la clave de R2 no sale por la API; cada escritura con su auditoría y `order_id`; sin DELETE. E-04 (la orden existe → 404) y E-03 (ORDEN_CERRADA se comprueba antes de escribir) aplicados. Pendiente de F2.4: la prueba de corrección con una novedad rechazada de verdad (necesita la decisión del admin). Gates: lint y typecheck OK.
- F2.4 (decisiones, suborden y cierre): `dominio/{decisiones,cierre,novedades-etapa}.ts`, rutas `GET /stage-incidents` (cola; el supervisor solo ve las suyas), `POST /stage-incidents/:id/approve|reject`. Prueba `v2-api-decisiones` (10). Autoauditoría: aprobar con piezas crea la suborden en el mismo batch (ruta por `rutaDeSuborden`, código `<padre>-S<n>` con `n` calculado dentro del INSERT, copia del padre, misma raíz) y audita ambas; E-02 cubierto en el dominio; tope de profundidad 10 (AR-16) con prueba de 10 niveles y rechazo del 11; solo admin decide, autoaprobación 403 (probado con un supervisor ascendido), versión vieja 409, ya decidida `NOVEDAD_NO_PENDIENTE`; el cierre automático (`sentenciasDeCierre`) va al final del batch de la acción, de abajo hacia arriba, con la misma condición de completitud que el trigger (probado: cascada de 3 niveles en un batch, idempotente, incompleta no cierra, cerrada rechaza reportes). Corrección del hueco de F2.3: al corregir, la novedad rechazada pasa a `corregida` en el mismo batch (si no, bloquearía el cierre), con su auditoría. Decisión menor: la respuesta de aprobar trae `suborden_id`, no el código (se calcula en el INSERT). Sin DELETE. Gates: lint, typecheck y las 44 pruebas `v2-api-*` OK.
- F2.5 (recepción, órdenes de compra y asignaciones): `dominio/{ordenes-compra,pdf-orden-compra}.ts`, `rutas/ordenes-compra.ts` (`/purchase-orders`, `/allocations`), y `registrarRecepcion` en `dominio/etapas.ts` (`POST /mfg-orders/:id/receptions`: la recepción reutiliza el reporte como `avance` de `recepcion`, con la diferencia declarada como novedad y el cierre automático al final del batch). Prueba `v2-api-recepcion-oc` (13). Autoauditoría: entregas parciales e idempotencia por id (también con la orden ya cerrada); recibir más que lo entregado → CONSERVACION_ETAPA sin escribir; solo `recepcion.registrar` (coordinador); la diferencia es una novedad del tipo de sistema aprobada por el admin, que crea la suborden con la ruta completa de la raíz; orden de compra con líneas en un batch (número único por cliente, producto inexistente → 404 sin escribir); PDF declarado al crear y subido verificado (magic bytes `%PDF-`, tamaño, sha256; idempotente; sin clave de R2 en la API); ver: coordinador y admin (AR-12), supervisor 403; asignaciones: límites por trigger (`ASIGNACION_EXCEDE_RECIBIDO`, `ASIGNACION_EXCEDE_LINEA`, `PRODUCTO_NO_COINCIDE` 422) sin dejar nada escrito. Decisión menor: el PDF reutiliza los códigos `EVIDENCIA_*` (tipo, tamaño, ya subida) para no ampliar el contrato compartido; si el cliente quiere mensajes propios se agregan en F4/F5. Sin DELETE. Gates: lint, typecheck y las 57 pruebas `v2-api-*` OK.
- F2.6 (correcciones): `dominio/correcciones.ts`, `rutas/correcciones.ts` (`POST/GET /corrections`; ver: `auditoria.ver_todo`). La corrección es una fila inmutable; los triggers validan y aplican; el batch lleva la verificación (`filasEsperadas`), dos auditorías (la corrección y el dato corregido, con antes y después) y el intento de cierre automático. Prueba `v2-api-correcciones` (10): cantidad y fecha de la orden, conservación (CONSERVACION_ETAPA sin dejar fila), valor anterior desactualizado (y dos correcciones simultáneas: gana una), buenas de un reporte con tope de lo asignado, novedades (cantidad y rechazada→corregida AR-09), cierre automático tras corregir la cantidad, líneas y asignaciones, y permisos (solo admin corrige; supervisor no ve). Matriz ruta × rol de la v2 (`v2-matriz-rutas`, 44 pruebas): cobertura exacta contra `app.routes` y CSRF; las rutas v2 salen de la matriz v1 con la referencia explícita (`PREFIJOS_RUTAS_V2`), sin debilitarla.
- F2.7 (concurrencia determinista, `v2-concurrencia-api`, 12 pruebas, 5 repeticiones seguidas sin fallos): dos avances que pasan las entradas (uno entra), dos que caben (entran), dos `inicio` simultáneos (uno escribe, el otro responde como reintento), mismo reporte dos veces, dos recepciones que se pasan, doble aprobación (una suborden), aprobar vs rechazar, dos aprobaciones del mismo padre (códigos S1 y S2 distintos), dos asignaciones que pasan lo recibido o lo que pide la línea, asignación vs corrección de lo recibido, reporte vs corrección de la cantidad. Hallazgo corregido: dos `inicio` simultáneos respondían 409 por el índice único; `ejecutarReporteIdempotente` re-planea una vez y responde como reintento (AR-10a) en `/reports` y `/receptions`. Autoauditoría F2: cada escritura de negocio con su auditoría en el mismo batch, sin DELETE, permisos exactos por rol (matriz), nada de claves de R2 en la API, sin supuestos nuevos. Gates parciales: lint y typecheck OK; worker completo (sin los 2 tests de rutas ya corregidos) 1684 de 1686 antes de la matriz y 341/341 en las tres suites de rutas después.
- Cierre de F2 (2026-11-21): la prueba larga de profundidad máxima recibió un tiempo explícito de 120 s (45 llamadas en serie; con la suite completa en paralelo superaba los 5 s por defecto), sin tocar aserciones. Gates: lint, typecheck y format:check OK; shared 339 (100 % de líneas), web 670, worker 1730 (97,59 % de líneas); E2E 36/36. Tag `v2-fase-2`.
- F3.1 (sync servidor): `sync/push.ts` procesa `etapa.reportar`, `novedad_etapa.crear` y `novedad_etapa.corregir` con el MISMO comando de dominio que la ruta REST, con la fila `aplicada` de `sync_mutations` en el mismo batch (un reporte repetido es una respuesta `aplicada` sin escribir; una carrera con el mismo `id` o `inicio` se re-planea y se reconoce; novedades repetidas se reconocen por clave natural, ADR 0016). `GET /plant/board` (`rutas/tablero.ts`, `produccion.ver`): órdenes abiertas con saldos (tope `MAX_ORDENES_TABLERO` y `truncado`), tipos de novedad activos y las novedades rechazadas propias por corregir (`dominio/novedades-etapa.ts`, que ahora comparte la hidratación de fotos con la cola). La prueba provisional `v2-push-tipos-produccion` (esperaba el rechazo previo a F3.1) se reemplaza por `v2-push-produccion` (12): lote en orden con novedad y fotos, reenvío idempotente, mismo reporte con otro mutation_id, conflicto de datos distintos, rechazos con su código y la mutación rechazada guardada, dos tablets con el mismo inicio, permisos por etapa, corregir por el push, coordinador y admin sin permiso de planta, costo del paso más caro (reporte + novedad + 5 fotos) bajo `COSTO_MAXIMO_PASO`, y el tablero. La matriz v2 suma `GET /plant/board`. Decisión menor sobre E-05: `ETAPA_SIN_ENTRADAS` y `ETAPA_NO_INICIADA` responden `rechazada` con su código (como fija el ADR 0034), no como error reintentable: un reintento automático no distingue 'todavía no llegó' de 'nunca llegará' y dejaría el outbox atascado; la mutación rechazada queda guardada y visible, y el supervisor la registra de nuevo con el saldo vigente. Autoauditoría: cada escritura con su auditoría; permisos por etapa conservados (AR-12); sin supuestos nuevos. Gates parciales: lint, typecheck y 596 pruebas de sync, rutas y v2 OK.
- F3.2 (sync cliente, subagente `general-purpose` en rol react-developer; verificado por el orquestador): Dexie v4 aditiva con `tablero_planta`; `datos/outbox-planta.ts` (reportar etapa, novedad y corrección con fotos, atómico y en orden), `datos/tablero-planta.ts`, `datos/vista-planta.ts` (`aplicarPendientes`, solo para mostrar), `sync/use-tablero-planta.ts`; el motor sube fotos de novedad por `/incident-photos/` y descarta las de mutaciones rechazadas (AR-15), y refresca el tablero tras push, al volver la conexión, al abrir y cada 60 s visible. Parseo tolerante (AR-11). 39 pruebas nuevas (fallaban antes: las 4 suites no cargaban); web `src/datos` + `src/sync` 249/249; lint y typecheck OK. Nota: el commit `11f1bd2` incluyó por error pruebas en rojo en curso de este subagente (typecheck del web fallaba hasta este commit). Particularidad de plataforma anotada: en jsdom con fake-indexeddb, reescribir filas con `ArrayBuffer` por `Dexie.modify`/`put` las reclona y `crypto.subtle.digest` falla; mover el backoff de una foto en pruebas con el `ahora` inyectable del motor.
- Servidor adicional hecho mientras tanto: F5.1 importación de productos (`c0c7138`, 10 pruebas), F6.1 indicadores y CSV (`5db82ac`, ADR 0039, 8 pruebas), F2.9 límite de cuerpo para fotos y PDF (`334a124`), F8.1 `scripts/verificar-despliegue.mjs` (`f5fa21f`).
- F4.1 (pantallas del supervisor, subagente `general-purpose` en rol react-developer + ui-ux-designer; verificado por el orquestador): `/supervisor` es ahora el tablero de planta (`features/produccion/*`, `pages/supervisor/*`); registrar etapa y entregas con saldo y errores de conservación, novedad suelta, corregir rechazadas, tipos de novedad (solo en línea, versión optimista); el consumo de materias primas pasó a `/supervisor/consumo` como acceso secundario; `SelectorFotos` extraído y compartido. 51 pruebas nuevas; las existentes solo cambiaron rutas y títulos reubicados. Web completo 83 archivos / 746 pruebas, lint, typecheck y format OK. Desviación declarada por el subagente: no corrió la fase roja por separado (las pruebas se escribieron antes pero no se ejecutaron en rojo). Pendientes: sin axe (accesibilidad con roles y labels), el contrato del tablero no trae el código de lote por separado, y los E2E v1 que esperan el h1 'Mis órdenes en proceso' se ajustan al cerrar la fase.
- F4.2a (coordinador, parte 1, subagente `general-purpose`; verificado por el orquestador): `features/logistica/*`, `pages/coordinador/CoordinadorLayout.tsx` y `pages/coordinador/produccion/*` (órdenes con ruta fija, detalle con saldos, reportes, novedades con fotos y subórdenes; tablero de etapas y rechazos; productos con versión optimista; recepción parcial con diferencia declarada y fotos, idempotente por `id`), `RequierePermiso` en `rutas/guardas.tsx`. Las órdenes de materia prima v1 siguen en `/coordinador/ordenes*`. 41 pruebas nuevas, en rojo antes (39 fallos, 2 pasadas por la guarda ya existente) y en verde después. Web completo 88 archivos / 787 pruebas, lint, typecheck y format OK. Brechas: nombres de usuario no disponibles en el contrato; filtro de orden del tablero solo con abiertas; `prepararFotos` importado desde `datos/outbox` (marcado interno).
- F4.2b / F5.1 cliente / F5.2 / F6.1 pantalla (subagente `general-purpose`, reanudado tras el límite de uso; verificado por el orquestador): importación de productos con lector propio `features/importacion/{xlsx,csv,tabla,…}.ts` sobre `fflate` 0.8.3 exacta (ADR 0035; lockfile +8 líneas; el análisis de seguridad lo cubre F7), pantalla `/coordinador/productos/importar` con vista previa filtrable, aplicar idempotente y conflictos; órdenes de compra con PDF verificado (`%PDF-`, tamaño, sha256 en el cliente), detalle con avance por línea y descarga autenticada, diálogo de asignación; indicadores con período en hora de Bogotá, barras accesibles y siete exportaciones CSV. Decisiones: sin Web Worker (hilo principal con aviso; ≤ 5 MiB y ≤ 5000 filas); fórmula sin valor guardado → fila con error; razón de compresión 100:1 revisada en entradas de 64 KiB o más. Pruebas nuevas: lectores 23, pantallas en `importar-productos`, `ordenes-compra` e `indicadores`. Web completo 91 archivos / 841 pruebas, lint, typecheck y format OK. `pnpm audit --prod`: 5 hallazgos (1 baja, 4 moderadas) en hono y @hono/zod-validator del worker, anteriores y sin high/critical (a documentar en F7). Desviación declarada: no se guardó la salida roja de los lectores; las pantallas sí se corrieron en rojo antes.
- F4.3 (pantallas del administrador, subagente `general-purpose`, reanudado tras un atasco del watchdog; verificado por el orquestador): tablero general (`/admin`), cola de aprobación (`/admin/novedades`: aprobar con suborden o 'reponer desde el inicio', rechazar con motivo, errores NOVEDAD_NO_PENDIENTE/CONFLICTO/AUTOAPROBACION/PROFUNDIDAD_MAXIMA/ORDEN_CERRADA, fotos autenticadas), correcciones guiadas de los 7 campos con valor actual precargado, historial de auditoría con etiquetas v2, detalle de orden en solo lectura, usuarios con roles v2 en `/admin/usuarios`; pantallas v1 como acceso secundario. 31 pruebas nuevas (en rojo antes, salida del subagente en su scratchpad). Web completo 94 archivos / 889 pruebas, lint, typecheck y format OK. Riesgos: E2E v1 con `inicio: '/admin'`; selector de órdenes de correcciones limitado a la primera página; `AUTOAPROBACION` y `CONFLICTO` con textos propios en `features/aprobacion/mensajes.ts`.
- Cierre de F4 (2026-11-22): los E2E v1 se ajustaron a las rutas reubicadas (ayudas `abrirConsumo` y `abrirUsuarios` en `e2e/apoyo/ui.ts`; `abrirRegistroDeConsumo` espera `/supervisor/consumo`), sin tocar aserciones de fondo. Gates: lint, typecheck y format OK; web 94 archivos / 889 pruebas; E2E 36/36. Tag `v2-fase-4`.
- 2026-11-22. F7 (tras el reinicio del PC, sin procesos colgados): revisión de seguridad (`seguridad-v2.md`, S-v2-01 alta y S-v2-02 media corregidas en `9e9db42`; `hono` 4.13.16, ADR 0040) y E-08 (`9b2439a`). Los 10 archivos E2E v2 sin commit se revisaron, se completaron y se confirmaron (`06c9133`): 16 E2E v2, 52 de 52 en total.
- F7.2 destapó un defecto real: crear una orden de compra por la UI subía el PDF a `/purchase-orders/undefined/pdf` (el cliente no desenvolvía `{ orden_compra }`); corregido junto con dos hallazgos de axe.
- F7.3 (`1c95940`): Lighthouse dejaba 6 pantallas v2 bajo 90 por CLS (pestañas que saltan de fila al cargar la tipografía; tablero del supervisor). Corregido sin tocar umbrales; el script de Lighthouse ahora envía `X-Version-Cliente` y audita 17 pantallas v2 (mínimos 95/100/96). E2E offline: espera al service worker activo.
- Gates finales (`docs/evidencia/v2.md`): lint, typecheck y format sin errores; 3.005 pruebas; cobertura de líneas shared 100 % y worker 97,64 %; E2E 52/52; `pnpm audit --prod` limpio; 20 de 20 repeticiones de concurrencia; Lighthouse ≥ 90.
- F8: manual de usuario ajustado a las pantallas reales (`f20ec79`), desviaciones D13 a D18, pendientes humanos de la v2, plan-v2 al día. Informe `docs/INFORME-V2.md`, tags `v2-fase-7`, `v2-fase-8` y `v2.0.0-rc1`.

#### Autoauditoría de F7 y F8

- ¿Se cumple el criterio? Sí: escenarios del prompt cubiertos por E2E, altos y críticos de seguridad corregidos, gates en verde.
- ¿Qué podría romperse? Dos pruebas con tiempo límite ajustado fallaron de forma intermitente con el PC cargado (ver evidencia); las pestañas ya no envuelven (con muchas secciones se desplazan en horizontal, comprobado a 1180 px).
- ¿Cada escritura tiene auditoría? Sin cambios de dominio en esta etapa; los cambios fueron de UI, pruebas y scripts.
- ¿Permisos correctos para los tres roles? `v2-permisos.spec.ts` y `v2-matriz-rutas.test.ts` en verde.
- ¿Funciona sin conexión? `v2-offline.spec.ts` 4 de 4 repeticiones.
- ¿Supuestos nuevos? Ninguno de negocio; D17 y D18 registradas en `docs/desviaciones.md`.

## Sesión de correcciones v1.2

### Mapeo de subagentes

Verificado el 2026-10-30 en la lista de tipos de agente de la sesión. Todos los del mapeo de `CLAUDE.md` están disponibles; no se creó, editó ni copió ninguno.

| Rol | Subagente | Disponible | Notas |
|---|---|---|---|
| Backend (Worker, Hono, D1, auth, sync servidor) | `general-purpose` | Sí | Brief con el rol completo y el bloque de stack. A1, A3, A5, A6-servidor, A8. |
| Revisión de esquema SQL | `database-specialist` | Sí | Solo lectura. Revisión de A1 al cerrar P1. |
| Frontend y sync del cliente | `react-developer` | Sí | A2, A4, A6-cliente, A7. Brief extra detallado para la sync. |
| Sistema visual | `ui-ux-designer` | Sí | Solo si el aviso de A7 lo requiere. |
| QA | `test-engineer` | Sí | Bloque de stack. |
| Seguridad | `security-reviewer` | Sí | Solo lectura. A1, A3, A5, A6 y A8 al final. |
| Segunda opinión de arquitectura | `software-architect` | Sí | Solo lectura. ADR 0028 (A1). |
| Documentación | `documentation-researcher` / `deep-researcher` | Sí | Solo lectura. |

No se usan `mvc-dotnet-developer`, `angular-developer` ni `orchestrator`.

### Registro cronológico

- 2026-10-30. Estado verificado: rama `fix/auditoria-v1`, archivos del equipo sin confirmar (`CLAUDE.md`, `.claude/sesion.json` apuntando a `docs/INFORME-CORRECCIONES-V1.2.md`, `docs/correcciones-v1.2.md`, `docs/ARRANQUE-CORRECCIONES-V1.2.md`). C0 en `a749532`.
- Plan escrito en `docs/plan-correcciones-v1.2.md`. Borrador del ADR 0028 (A1, opción (b): marca `escritura_id` por plan, que generaliza el `reserva_id` de la ADR 0018) enviado a `software-architect`.
- Enmienda 1 del ADR 0023 (A2) en `c122104`. A2 delegado a `react-developer`.
- Segunda opinión de `software-architect` sobre el ADR 0028: aprobar con cambios (marca general, tipo opaco, columna fuera del backup, no fuga, auditorías con estado previo convertidas). Incorporada; ADR aceptado en `5632b44`. A1 delegado a `general-purpose`. Posible N1 (concurrencia optimista de materiales por `updated_at`) encargado para verificar.
- A10 y A9 preparados por el orquestador (prueba estática de runners: falla con `ubuntu-latest`, pasa con `ubuntu-24.04`). Se confirman después de A1 y A2.
- A2 entregado (646 pruebas web, E2E 3/3). A1 entregado (1411 pruebas worker, 98,41 %; N1 confirmado y corregido). Gates del orquestador sobre el árbol combinado: lint, typecheck, format:check OK; `pnpm test` 2322 pruebas sin fallos; `pnpm test:e2e` 36 passed. Commits: ADR 0028 notas `d2ee8af`, A1+N1 `6fbad17`, ADR 0023 notas `233015c`, A2 `8206366`, estados `a47bff0`.
- Enmiendas de ADR para P2: 0026 (`8cd866b`), 0018 (`b0647aa`), ADR 0029 nuevo para A6 (`8129096`), 0022 enmienda 1 para A7 (`b5d9b9f`). A10 `f57c03f`, A9 `81aa189`.
- Revisión de esquema de A1 (database-specialist): aprobado; R-v12-01 → N2. Guardada en `b5d777c`.
- A6-cliente `27de118`. Revisión de seguridad: aprobada con observaciones, guardada en `2061fcb`; S-v12-01 corregido en `23289d0` (ADR 0018 `babb0e4`). N3 (pruebas del limitador dependientes de la hora) encontrado en los gates finales y corregido en `947b69f`.
- Gates finales en `23289d0`: lint, typecheck, format OK; 2365 pruebas; E2E 36; audit sin vulnerabilidades; Lighthouse ≥ 90; 20/20 repeticiones de concurrencia. Sin procesos vivos.
- P2: A4 `6775a8a`, A3 `30641d4`, A5 `d0bdf03`, A8 `11965e0`, A6-servidor `77f0612`, N2 `d20436b`, A7 `7c8cf4f`.

## Sesión de correcciones v1.1

### Mapeo de subagentes

Verificado el 2026-10-30 en la lista de tipos de agente de la sesión. Todos los del mapeo de `CLAUDE.md` están disponibles; no se creó, editó ni copió ninguno.

| Rol | Subagente | Disponible | Notas |
|---|---|---|---|
| Backend (Worker, Hono, D1, auth, sync servidor) | `general-purpose` | Sí | Brief con el rol completo y el bloque de stack. |
| Revisión de esquema SQL | `database-specialist` | Sí | Modo revisión, sin modificar archivos. Bloque de stack. |
| Frontend y sync del cliente | `react-developer` | Sí | Brief extra detallado para la sync. |
| Sistema visual | `ui-ux-designer` | Sí | |
| QA | `test-engineer` | Sí | Bloque de stack. |
| Seguridad | `security-reviewer` | Sí | Solo lectura. |
| Segunda opinión de arquitectura | `software-architect` | Sí | Solo lectura. M1 y M4. |
| Documentación | `documentation-researcher` / `deep-researcher` | Sí | Solo lectura. |

No se usan `mvc-dotnet-developer`, `angular-developer` ni `orchestrator`.

### Registro cronológico

- 2026-10-30. Se verificó el estado: rama `build/v1`, cambios del equipo sin confirmar (`CLAUDE.md`, `docs/spec.md`, `_mover-a-claude/` borrado, `.claude/` nuevo, `docs/correcciones-v1.1.md`, `docs/ARRANQUE-CORRECCIONES.md`). `.claude/` está instalado y `guardia.mjs` está activo: bloquea el push con exit 2.
- **Bloqueo**: `guardia.mjs` trata a la sesión principal como un subagente, porque el `"agent": "orchestrator"` global hace que llegue `agent_type`. Por eso bloquea `git switch`, `add`, `commit` y `tag`. No se rodeó. Ver `docs/BLOQUEO.md`.
- Se escribió `docs/plan-correcciones.md`.
- El equipo corrigió `guardia.mjs` (solo `agent_id`) y borró `docs/BLOQUEO.md`. Se creó `fix/auditoria-v1`. C1 quedó en `5e5cdcf`.

## Mapeo de subagentes

Verificado el 2026-10-29 en `~/.claude/agents/` y en la lista de tipos de agente de la sesión. Todos los subagentes del mapeo de `CLAUDE.md` están disponibles; no se creó, editó ni copió ninguno.

| Rol | Subagente | Disponible | Notas |
|---|---|---|---|
| Backend (Worker, Hono, Drizzle/D1, auth, sync servidor) | `general-purpose` | Sí | Herramientas completas. Brief con el rol completo. |
| Revisión de esquema SQL | `database-specialist` | Sí | Orientado a SQL Server/EF Core: brief con bloque de stack; en modo revisión no modifica archivos. |
| Frontend (PWA) | `react-developer` | Sí | |
| Sincronización (cliente) | `react-developer` | Sí | Brief extra detallado. |
| Sistema visual | `ui-ux-designer` | Sí | |
| QA | `test-engineer` | Sí | Orientado a .NET: brief con bloque de stack. |
| Seguridad | `security-reviewer` | Sí | Solo lectura (Read, Glob, Grep, Web). El orquestador guarda el informe. |
| Segunda opinión de arquitectura | `software-architect` | Sí | Solo lectura. |
| Documentación | `documentation-researcher` / `deep-researcher` | Sí | Solo lectura. |

No se usan `mvc-dotnet-developer`, `angular-developer` ni `orchestrator`.

## Prerrequisitos verificados (2026-10-29)

- Node.js v24.18.0, npm 11.16.0, git 2.45.2.windows.1, corepack 0.35.0.
- pnpm no estaba en el `PATH`. `corepack enable` falla sin permisos de administrador (`EPERM` en `C:\Program Files\nodejs`). Se instaló el shim de usuario con `corepack enable pnpm --install-directory %APPDATA%\npm` → pnpm 12.16.1. Ver `docs/notas-plataforma.md`.
- **`.claude/` no estaba instalado**: la configuración y los hooks siguen en `_mover-a-claude/` (paso 0 de `docs/ARRANQUE.md` sin ejecutar). Por la regla 7 el orquestador no crea `.claude/`. Los hooks `guardia.mjs` y `no-parar.mjs` **no están activos** en esta sesión; el orquestador cumple sus reglas de forma voluntaria y lo indica en cada brief. Registrado en `docs/pendientes-humanos.md`.
- El servidor MCP de Figma no está conectado: se trabaja con `docs/diseno/README.md` y las capturas.

## Registro cronológico

### Arranque

- Línea base en `main` (`chore: línea base de orquestación y especificación`), incluye `_mover-a-claude/` porque es la configuración entregada del proyecto.
- Rama `build/v1` creada.

### Fase 0 — Fundaciones (cerrada)

- 0.1 Monorepo y herramientas (general-purpose). Versiones: ADR 0001. pnpm 12 con `allowBuilds` y `minimumReleaseAge`.
- `documentation-researcher` verificó APIs de Cloudflare/Drizzle/Hono: `@cloudflare/vitest-pool-workers` está deprecado → se usa `@cloudflare/vitest-plugin` (desviación D1).
- 0.2 Contratos de `packages/shared` (general-purpose): 115 pruebas, 100 % de líneas.
- 0.4 Esqueleto de la PWA (react-developer), en paralelo con 0.2.
- 0.3 Worker, Wrangler, pruebas en el pool de Workers y `pnpm dev` (general-purpose). ADR 0004: `run_worker_first: true` para aplicar cabeceras a todo.
- 0.5 CI y README (general-purpose).
- `software-architect` revisó por adelantado las ADR de la Fase 1 (cursor, triggers, hashes, sesiones): 4 hallazgos altos incorporados (hidratación de órdenes recién asignadas, sobre laxo en /sync/push, user_id del autor en el sobre, época de sync) → ADR 0009 y ADR 0005/0006/0008 reescritas.
- Decisión menor: `sourcemap: true` en la web se revisa en la Fase 6.
- Evidencia: `docs/evidencia/fase-0.md`.
- Incidente (fase 0): el commit de cierre `4ef958b` dejó este registro con huecos por un error de comillas en bash (sustitución de comandos). Ningún comando dañino se ejecutó (solo falló un `pnpm dev\`). Corregido en el commit siguiente; desde entonces los documentos se editan con las herramientas de edición, no con heredocs.

### Fase 1 — Base de datos y auth (cerrada)

- 1.0 Contratos de shared endurecidos por ADR 0008/0009 (general-purpose).
- 1.1 Esquema Drizzle, migraciones 0000 (generada), 0001 (26 triggers a mano) y 0002 (settings iniciales con `sync_epoca` aleatoria por base) (general-purpose).
- 1.2 Seed local idempotente (general-purpose). Credenciales: `admin@catmetal.test`, `jefe@catmetal.test`, `supervisor1@catmetal.test`, `supervisor2@catmetal.test`, contraseña `SEED_PASSWORD` de `apps/worker/.dev.vars`.
- Decisión menor: en `audit_log`, las claves compuestas usan `entidad_id = '<order_id>:<user_id>'` (`order_supervisors`) y `'<order_id>:<material_id>'` (`order_planned_materials`); `settings` usa su `clave`.
- Decisión menor: el seed usa `ON CONFLICT DO NOTHING` en vez de `INSERT OR IGNORE` para no ocultar violaciones de CHECK.
- 1.3 Auth completa (general-purpose): login, refresh con rotación y ventana de gracia, bloqueo, CSRF, permisos, usuarios.
- 1.4 Matriz de permisos de la §3 (test-engineer): 48 pruebas.
- 1.5 Revisión del esquema (database-specialist): `docs/auditoria/revision-esquema-fase-1.md`.
- 1.7 Aplicación de la revisión (general-purpose): ADR 0010, migraciones 0003–0004, 34 triggers.
- Preguntas nuevas: P20 (lote obligatorio), P21 (fotos HEIC).
- Cierre: gates en verde, 466 pruebas. Evidencia: `docs/evidencia/fase-1.md`.

### Fase 2 — API de negocio (cerrada)

- 2.1 Infraestructura de comandos de dominio, materiales, settings, órdenes y asignaciones (general-purpose), en curso.
- **Tarea adelantada 4.1** (sistema visual y componentes base, `ui-ux-designer`, ADR 0011): se ejecuta en paralelo con la Fase 2 porque solo toca `apps/web/src/components/ui` y no depende del backend. Su commit lleva `Fase: 4`.
- 2.1 confirmada. 4.1 (adelantada) confirmada: 76 pruebas de componentes.
- En paralelo: 2.2 (consumos, novedades, evidencias), 2.4 (auditoría y reportes) y **tarea adelantada 3.3** (capa Dexie + outbox, `react-developer`, ADR 0012; solo toca `apps/web/src/datos`).
- 2.2, 2.3, 2.4 confirmadas (consumos/novedades/evidencias, validaciones, auditoría/reportes). 2.5 (test-engineer): 421 pruebas transversales, sin defectos.
- 2.6 revisión de seguridad: 0 críticos, 0 altos, 1 medio. `docs/auditoria/seguridad-fase-2.md`. ADR 0013 (auditoría de identidades solo para admin; sin correo en la auditoría). Correcciones en la tarea 2.8 (en curso).
- Tareas adelantadas confirmadas: 3.3 (Dexie + outbox) y 3.4 (cliente de auth, Dexie v2 con tabla `candados`).
- Decisión menor (3.4): el login cae al verificador offline solo ante error de red o 5xx del servidor; un rechazo del servidor (credenciales, bloqueo, origen) nunca abre la sesión offline. Se revisará en la seguridad de la Fase 4.
- `pnpm audit --prod`: sin vulnerabilidades conocidas.
- 2.8 correcciones de seguridad confirmadas (`2594d7e`).
- Cierre: 1.428 pruebas en verde; `pnpm audit --prod` sin vulnerabilidades. Evidencia: `docs/evidencia/fase-2.md`.

### Fase 3 — Sincronización (cerrada)

- Adelantadas y confirmadas: 3.3 (Dexie + outbox), 3.4 (cliente de auth), contrato `/sync/snapshot` (orquestador), 3.5 (motor de sync del cliente, `react-developer`).
- Decisión menor (3.5): sin conexión y sin pendientes, el indicador dice "Sin conexión · Todo sincronizado" (en vez de "0 por sincronizar").
- En curso: 3.1–3.2 servidor de sync (`general-purpose`), y **tarea adelantada 4.2** (shell PWA, login, layout, estado de sync; `react-developer`; plan de la Fase 4 ya confirmado).
- 3.1–3.2 servidor de sync confirmado (`8388341`); ADR 0015 (visibilidad de usuarios, revocación, errores).
- Adelantadas confirmadas: 4.2 (shell PWA, login, layout, estado de sync) y 6.1 (cron de backup, ADR 0014). Planes de las Fases 4, 5 y 6 confirmados por adelantado.
- En curso: 3.6 (revisión de protocolo y esquema, `database-specialist`), 4.3 (pantallas del supervisor) y 4.4a (infraestructura E2E, `test-engineer`).
- 3.6 revisión del protocolo (`docs/auditoria/revision-esquema-fase-3.md`): 3 altos. ADR 0016 (época en el push, retención de 30 días, idempotencia por clave natural, backup con continuaciones). Contrato de shared ajustado por el orquestador (`dc92e42`). Pregunta P24.
- 4.4a infraestructura E2E confirmada (18 pruebas, Chromium y WebKit; login offline ~280 ms en Chromium y ~1,5 s en WebKit).
- En curso: 3.8 (correcciones del servidor), 3.9 (correcciones del cliente), 4.3 (pantallas del supervisor).
- Pendiente menor: que `scripts/seed.mjs` acepte `SEED_PASSWORD` por variable de entorno para retirar `scripts/e2e-precarga-seed.mjs`.
- 3.8 (servidor) y 3.9 (cliente) corrigieron los hallazgos de la revisión 3.6. Pruebas inestables corregidas sin tocar aserciones (rate limiter y rutas lazy).
- Cierre: shared 209, worker 1.152, web 374 pruebas; audit sin vulnerabilidades. Evidencia: `docs/evidencia/fase-3.md`.

### Fase 4 — PWA del supervisor (cerrada)

- Adelantadas y confirmadas: 4.1, 4.2 (+4.2b), 4.3, 4.4a. En curso: 4.4b (E2E offline con foto y tablet compartida).
- **Tareas adelantadas de la Fase 5** en paralelo: 5.1–5.2 (pantallas del jefe, `react-developer`) y 5.3 (pantallas de admin, otro `react-developer`), con archivos separados; ambos tocan solo su bloque de `src/rutas/rutas.tsx`.
- 4.4b E2E offline con foto y tablet compartida; 4.5 revisión de seguridad (2 medios); ADR 0017; 4.7 correcciones (cliente `c6b442b`, servidor `c7b855e`); `wrangler.jsonc` sin invocation logs ni URLs públicas en producción.
- Cierre: 1.859 pruebas unitarias/integración y 25 E2E en verde; audit sin vulnerabilidades. Evidencia: `docs/evidencia/fase-4.md`.

### Fase 5 — PWA del jefe y del admin (cerrada)

- Ejecutada adelantada en paralelo con la Fase 4: 5.1–5.2 pantallas del jefe (`react-developer`), 5.3 administración (`react-developer`), 5.4 E2E (`test-engineer`).
- Cierre: mismos gates que la Fase 4. Evidencia: `docs/evidencia/fase-5.md`.

### Fase 6 — Endurecimiento y despliegue (cerrada)

- Adelantadas y confirmadas: 6.1 cron de backup; 6.4 `docs/despliegue.md`, `deploy-staging.yml` (solo manual) y `scripts/crear-admin-sql.mjs`; `wrangler.jsonc` sin invocation logs, producción sin workers.dev ni preview URLs.
- En curso: 6.3 instalabilidad, Lighthouse y axe automatizados (`test-engineer`); 6.2 endurecimiento de la UI (`ui-ux-designer`); M5 rendimiento del snapshot (`general-purpose`).
- 6.2 UI endurecida (`ui-ux-designer`), M5 snapshot, 6.3 instalabilidad/Lighthouse/axe (`test-engineer`), 6.5 revisión final (`security-reviewer`: 0 críticos, 0 altos, 1 medio), 6.7 correcciones (servidor, cliente, workflow por SHA, guía).
- Cierre: 1.926 pruebas, 33 E2E, Lighthouse ≥ 90, audit --prod sin vulnerabilidades. Evidencia: `docs/evidencia/fase-6.md`.
- C2 y N1 resueltos (e06919d). ADR 0019 (M2), 0023 (M7) y 0018 (M1, con la segunda opinión de software-architect: aprobar con cambios, todos incorporados).
- D9 (desviaciones) y P25 (preguntas abiertas) registradas para M1.
- ADR 0022 (M5/M6) aceptado (82b88ca); react-developer implementa. ADR 0020 (M3) y 0021 (M4) propuestos por general-purpose; segunda opinión de software-architect en curso. M1 en implementación.
- M1 resuelto (e8e5a27). N2 (seed y AUTOINCREMENT) resuelto (25c254a); D1 local recreada con seed --reset. N3 registrado (P2).
- M2-servidor (d498af3), M5/M6 (bf91c2f). M7 y M2-cliente encargados a react-developer. Decisión menor: B1 y B6 (P2, solo `apps/worker/src/auth/`) se adelantan en paralelo con el resto de P1, con archivos disjuntos, igual que D8 en la v1.
- M3/M4 (88c6afb), B1 (f5d4454), B6 (51a3ed3), B7 (231ad15; 0008 aplicada a la D1 local), B8 (8f24550). En curso: M7 y M2-cliente (react-developer), B3+B12+B11 y B4 (general-purpose).
- B4 (ea0f97d, ADR 0024), B3-servidor (f8b5c1b), B12 (65e4732, ADR 0025), B11 (69eb496). Revisión de esquema guardada (5bcfbc0): aprobado con cambios, R-01 alto. ADR 0026 (B5).
- M7 y M2-cliente (ea2b5df). El react-developer que los implementó quedó esperando un comando en segundo plano; el orquestador corrió los gates y la E2E y confirmó su trabajo. Gates de P1: format:check, y E2E 35/35.
- Revisión de seguridad (5ad5b39, d4b6d21) con seguimiento de M7: 0 críticos, altos o medios. S-02, S-05 y S-06 (53487c8), S-03 y S-09 (2c29a5d, d14566f, ADR 0027); S-01 se acepta para respetar la spec §5 (d).
- P2 del cliente: B3 (cc367e4), B9 (8045d1f), B10 (79f0999) y B5 (68dc60d).
- Gates finales en verde: 2.252 pruebas, 35 E2E, audit sin vulnerabilidades y Lighthouse 100. Informe y tag `correcciones-v1.1`.

## Sesión v2.2 (en curso, INTERRUMPIDA por límite de uso)

Hecho y verificado: C0, ADR 0045–0050, B4 (commit `4ec7d04`). Migraciones 0015 (Ingeniería, vínculo OC, familia, PDF subido) y 0016 (coladas), contratos shared, API (coladas, informes `/analytics/*`, ingeniería, familias, B5), seed v2, sync `colada.registrar`, VERSION_CLIENTE 4. Worker: 107 archivos, 1904 pruebas, 97,67 % líneas; shared 393+ pruebas; tsc y lint OK.
Hecho sin verificar (suite web no terminó): pantallas web (supervisor: Ingeniería y Registrar colada; coordinador: Ingeniería/OC en nueva orden y familia en productos; admin: `/admin/informes` eficiencia, rechazos, coladas) y sus pruebas nuevas (`planta-v22.test.tsx`, `informes.test.tsx`).

## Siguiente paso
1. Correr `pnpm --filter @catmetal/web test`, corregir fallos (pruebas de ordenes/productos/navegación, `Tarjeta` como `region`).
2. UI pendiente: B5 en pantalla de órdenes de compra (falta_pdf = no subido), correcciones del admin con campos nuevos (colada, vínculo OC).
3. E2E (coladas, ingeniería, informes, permisos), manual de usuario, despliegue (0015/0016, clasificar familias), desviaciones, preguntas P44+, ADR de VERSION_CLIENTE 4, evidencia, `docs/INFORME-V2.2.md`, tag `v2.2.0-rc1`. Lighthouse y 20 repeticiones: pendientes.


## Sesión v2.2.1 (en curso)

Base: v2.2 verificada en CI. C0 hecho (CLAUDE.md actualizado). Tareas K1 (E2E v2.2), K2 (correcciones del admin con campos v2.2), K3 (Lighthouse y 20 repeticiones). Restricción: una sola cosa a la vez, workers=1, sin suites completas.

## Siguiente paso
1. K1: E2E de colada offline, Ingeniería, informes y axe. 2. K2. 3. K3. 4. Informe v2.2.1 y tag v2.2.1-rc1.

- K1 hecho: `e2e/v22-colada-ingenieria-informes.spec.ts` (colada offline, Ingeniería, informes admin con CSV y 403 a otros roles, axe de las 5 pantallas nuevas). Chromium, 3/3 en verde (workers=1). Autoauditoría: solo prueba y un tipo en el apoyo; sin cambios de producto; sin procesos colgados.
- K2 hecho: `CorreccionesPage` ofrece el vínculo con la orden de compra (select de OC o quitar) y el tipo «Colada» (chatarra, retorno, aleaciones con coma decimal y piezas por orden). 8 pruebas de componente (`correcciones-v22.test.tsx`) y 1 E2E (más axe). Manual actualizado. Autoauditoría: sin cambios de servidor ni de permisos (solo admin, ya exigido por `/corrections`); cada corrección sigue auditada por el servidor; requiere conexión como antes.
- K3 hecho: Lighthouse 19 pantallas ≥ 90 (mín. Performance 90) y 20/20 repeticiones de concurrencia (`docs/evidencia/v2.2.1.md`). Informe `docs/INFORME-V2.2.1.md`. Sesión v2.2.1 terminada; siguiente paso: auditoría humana, push y CI.


## Sesión v3 (cerrada)

Base: v2.2.1. Rama `feat/v3-coladas`. Misión: `docs/referencia/v3/PROMPT-V3.md`. Plan: `docs/plan-v3.md`. Restricción: una cosa a la vez, workers=1, sin suites completas.

- P1: cálculos puros (`packages/shared/src/coladas-v3.ts`).
- P2: migración 0017 (catálogos, interruptores, costos, coladas, requerimiento, devoluciones, asignaciones, triggers); auditoría, backup y restauración actualizados.
- P3–P6: API de coladas, requerimiento (cascada, consolidado, impresión sin duplicados), cliente (inventario, asignación, devoluciones con reposición), catálogos, informes del administrador, correcciones con aprobación.
- P6b: migración 0019 (salidas de etapa tras su interruptor), mutaciones `colada3.registrar`/`colada3.cerrar` en `/sync/push`, cierre automático por cron, API de clase de productos.
- P7: pantallas (nueva colada sin conexión, pendientes, requerimiento, coladas por aprobar, productos sin clase, informes con interruptores), seed v3 con su prueba, E2E `e2e/v3-colada.spec.ts` (verde, Chromium, workers=1), manual y despliegue.
- Autoauditoría: cada escritura con auditoría en el mismo batch; permisos por rol probados; el cumplimiento es derivado (no hay carrera de escritura); colada sin conexión idempotente. Riesgos: la importación Excel del requerimiento no se hizo (solo alta manual y desde la orden de compra); el Excel del consolidado queda como exportación pendiente; pantallas de devoluciones y de correcciones de coladas solo por API.

## Siguiente paso
Equipo humano: auditar la rama, correr en CI la suite completa, los E2E completos, Lighthouse y las 20 repeticiones de concurrencia; push y PR; staging → prueba en tablet → producción. Ver `docs/INFORME-V3.md`.


## Sesión v3.1 (terminada)

Base: v3 (`v3.0.0-rc1`) con 3 fallas del CI (`docs/evidencia/ci-v3.md`). Misión: `docs/referencia/v3/PROMPT-V3.1.md`. Restricción: una cosa a la vez, workers=1, sin suites completas.

- D0 hecho: auditoría de la impresión del requerimiento movida a `auditar.ts` (`auditoriaDeImpresionDeRequerimiento`, misma fila, condicionada a la marca); 34 filas v3 en la matriz de permisos (sondeo, `filasV3`), CSRF 19 → 38 escrituras, y lista de JSON mal formado ampliada. Las tres pruebas guardianas pasan sin debilitar nada; el selector de actor del CSRF y del JSON mal formado ahora prefiere a quien sí tiene el permiso (más estricto). Autoauditoría: sin cambios de negocio; la auditoría sigue en el mismo `db.batch()`.

## Siguiente paso
v3.1 terminada (D0–D5, ver `docs/INFORME-V3.1.md`). Equipo humano: correr en CI la suite completa y los E2E completos, push y PR.


## Sesión v3.2 (en curso)

Base: v3.1. Misión: `docs/referencia/v3/PROMPT-V3.2.md`. Hallazgos H1–H3. Restricción: una cosa a la vez, workers=1, sin suites completas.

- E1 hecho: causa de H2 = el formulario pedía los materiales sin filtrar por familia (33 filas de las tres familias en un select); semilla y API estaban bien (prueba `v32-api-catalogo-materiales`).
- E2 hecho: `SeccionCarga` + `carga.ts` (filas fijas, consumibles en und, adicional, bruto en vivo, confirmación al cambiar de familia). E2E de la colada actualizado (verde, Chromium, axe).
- E3 hecho: `CampoNumerico` + `lib/numero.ts` en colada, correcciones de coladas, devoluciones y requerimiento; el esquema de cargas del servidor exige 3 decimales y und enteras.
- Autoauditoría: sin cambios de permisos ni de contrato (solo validación más estricta); auditoría intacta; la colada sigue en el outbox sin conexión.

## Siguiente paso
v3.2 terminada (ver `docs/INFORME-V3.2.md`). Equipo humano: CI completo, push y PR.


## Sesión v3.3 (terminada)

Base: v3.2. Misión: `docs/referencia/v3/PROMPT-V3.3.md` (H4: menú del supervisor simple). Restricción: una cosa a la vez, workers=1, sin suites completas.

- F1 hecho: interruptor `VITE_ETAPAS_COMPLETAS` (ADR 0065). Menú Qué producir / Nueva colada / Mis coladas; direcciones viejas redirigen; responsable y asignación ocultos en las pantallas del coordinador/indicadores; Mis coladas (abiertas de hoy con Continuar/Cerrar, cerradas con Solicitar corrección); Qué producir con filtro de familia que preselecciona la familia en Nueva colada.
- Autoauditoría: sin cambios de servidor ni de permisos; sin escrituras nuevas (Continuar usa `PUT /pours/:id/items` y Cerrar la cola `colada3.cerrar`, ambos ya auditados); Cerrar funciona sin conexión, Continuar requiere conexión; supuesto: el interruptor es de compilación (como el del consumo). Las pruebas de pantallas ocultas corren con el interruptor encendido en vitest; las E2E de pantallas ocultas se saltan por defecto y corren con `E2E_ETAPAS_COMPLETAS=true`.

## Siguiente paso
v3.3 terminada (ver `docs/INFORME-V3.3.md`). Equipo humano: CI completo (incluida una corrida con `E2E_ETAPAS_COMPLETAS=true`), push y PR.

## Sesión v3.4

Base: v3.3. Misión: `docs/referencia/v3/PROMPT-V3.4.md` (H5–H10). Restricción: una cosa a la vez, workers=1, sin suites completas.

- G0 hecho: misión en CLAUDE.md. El arreglo manual de `CorreccionesPage.tsx`, HALLAZGOS y PROMPT-V3.4 ya estaban en el commit 7023c88.

- G1 hecho (H10): regresión en `correcciones-v22.test.tsx` (Correcciones → Órdenes de compra; roja con la clave vieja) y prueba estática `lib/claves-cache.test.ts` (resuelve cada queryKey y exige que ninguna de useInfiniteQuery pueda coincidir con una de useQuery; roja con la clave vieja). Revisión de `apps/web/src`: no hay otros choques. Autoauditoría: solo pruebas, sin escrituras ni permisos.

- G2 hecho (H8): `lib/etiquetas.ts` (catálogo → estados fijos → humanizar; nunca guion bajo) y `features/v3/useEtiquetas.ts`. Aplicado en Coladas, Mis coladas, Aprobar coladas, Qué producir, Requerimiento (y su Excel), Consolidado diario (Excel), Devoluciones (motivo) e Informes (tablas, gráficas y Excel). Prueba `pages/v3/etiquetas-v3.test.tsx` (7 pantallas sin claves con guion bajo + Excel); roja con el código anterior. Autoauditoría: solo presentación; sin escrituras ni permisos; sin conexión se humaniza la clave si no hay catálogo en caché.

- G3 hecho (H5 + H5-bis del usuario, 2026-12-10): «Qué se produjo» como tabla (encabezados una vez, kg buenos/malos y total) con los productos pendientes de la clase elegida y, plegable, «Otras clases» de la familia con la nota de la clase; sin buscador ni «Agregar producto». Supuesto P57 (todas las pendientes, no solo las impresas). Pruebas: `ColadaNuevaPage.test.tsx` (3 nuevas, rojas con el código anterior) y servidor `v3-api-pours.test.ts` (producto de otra clase de la familia, el servidor ya lo aceptaba). Autoauditoría: sin cambios de contrato ni del outbox; mismo `registrarColada3Local`.

- G4 hecho (H9, ADR 0066): guardar la colada solo con la carga; Mis coladas muestra todas las abiertas con «Falta registrar piezas» (rojo si es de un día anterior); «Continuar» por la cola local (`colada3.piezas`) con la tabla de G3; cerrar exige piezas o «Colada sin piezas buenas» con observación (`COLADA_SIN_PIEZAS`); el cierre automático no cierra coladas sin piezas; `/day-indicator` trae `coladas_sin_piezas` (se muestra en el tablero del coordinador en G7). Guardianas completadas: `TIPOS_MUTACION` (shared) y `POST /pours/:id/close` pasa a CON_JSON en la prueba transversal. La prueba del cierre automático cambió con la regla (ahora verifica las dos ramas). Autoauditoría: cada escritura con su auditoría en el mismo batch (reusa `editarRenglones`/`planEstado`); permisos sin cambios (`produccion.reportar`); compatible con tablets viejas (`{ id }` válido); P56 actualizado.

### G5 (H7) — autoauditoría
- Criterio: solo el supervisor solicita (admin 403 en ruta y dominio); la corrección cubre carga, consumibles, piezas y observación; el admin aprueba/rechaza y «Reabre» fuera del mes. Cumplido (worker v3-api-correcciones 7/7, rojo 3 con el código anterior; web CorreccionesColadas 8/8, rojo 5).
- Integridad: migración 0020 hacia adelante; trigger de pour_charges angostado (solo cantidad/anulada con corrección aprobada del mismo instante), probado por SQL; sin DELETE (lo que sobra se anula). Cada cambio con auditoría en el mismo batch (colada3.correccion_carga, _carga_nueva, reabrir).
- Permisos: matriz completada (corrections [400,403,403]; reopen [403,403,404]); CSRF 41 rutas. Sin conexión: no aplica (requiere conexión, como antes). Supuesto: P52 cambia (ADR 0067).

### G6 (H6) y G7 — autoauditoría
- Criterio H6: menú del administrador en el orden pedido, un solo «Informes» (inicio en /admin, contenido v3), Coladas de solo lectura con filtros y «Reabrir», Configuración (clases con eficiencia, materiales, consumibles, costos/kg, interruptores de etapas). Tablero general, Aprobaciones, Correcciones v2 e informes v2.2 tras VITE_ETAPAS_COMPLETAS; direcciones viejas → Informes. Cumplido (menu-admin-v34 12/12, admin-v34 5/5).
- Criterio G7: Tablero (indicador del día + aviso rojo «Colada sin piezas de ayer» + consolidado) · Órdenes de compra · Requerimiento · Aprobar coladas · Devoluciones · Productos. Ocultos: Órdenes de producción (lista, nueva, detalle), Tablero de etapas y rechazos, Pendientes (dentro del Tablero), Productos sin clase (botón en Productos). Cumplido (menu-coordinador-v34 7/7, TableroCoordinador 2/2).
- Antes → después. Admin (11 → 8): Tablero general · Aprobaciones · Correcciones · Historial · Usuarios · Órdenes de compra · Devoluciones · Informes · Correcciones de coladas · Coladas cerradas · Informes de coladas → Informes · Correcciones de coladas · Coladas · Devoluciones · Órdenes de compra · Historial · Usuarios · Configuración. Coordinador (9 → 6): Órdenes de producción · Requerimiento · Coladas por aprobar · Pendientes · Tablero de etapas y rechazos · Productos · Productos sin clase · Órdenes de compra · Devoluciones → Tablero · Órdenes de compra · Requerimiento · Aprobar coladas · Devoluciones · Productos.
- Riesgos: nada se borró; con el interruptor encendido los menús anteriores siguen (pruebas). Permisos del servidor sin cambios; rutas nuevas con permisos existentes. Sin escrituras nuevas en el servidor (Configuración usa /catalogs, /costs, /stage-switches con su auditoría). E2E v2 que dependen de pantallas ocultas se saltan con el interruptor apagado (como en v3.3); nueva e2e/v34-menus.spec.ts. Supuesto P58.
- Nota: G6 y G7 van en un solo commit porque comparten rutas.tsx y el mismo interruptor.

### Cierre — E2E (Chromium, --workers=1, axe)
- La carpeta de navegadores de Playwright ya no estaba en la máquina: se reinstaló Chromium (`playwright install chromium`, el comando de `test:e2e:instalar`).
- `e2e/v34-menus.spec.ts` 3/3 (tras precisar dos selectores ambiguos de la propia prueba).
- Relacionadas (v2-permisos, v33-menu-supervisor, v3-colada, v31-flujos, v2-accesibilidad, v2-recepcion-compras): 12 verdes, 4 saltadas (pantallas v2 tras el interruptor), 2 fallos:
  - `v3-colada`: la E2E usaba la etiqueta vieja «Buenas · CÓDIGO»; la tabla de G3 la nombra «Buenas de CÓDIGO» y la E2E no se actualizó en G3. Corregida la E2E.
  - `v2-recepcion-compras` (asignaciones): falló con «locator.click: Test ended» (tiempo agotado). La repetición para ver el detalle la detuvo Claude Code por falta de memoria del equipo; no se relanzó. Queda para el CI.
- La corrección de `v3-colada` no se volvió a correr por el mismo motivo: queda para el CI.
- Procesos al cierre: ningún node, workerd, wrangler, vitest ni Playwright activo (los `chrome` listados son el navegador del usuario).

## Siguiente paso (v3.4)
v3.4 terminada (ver `docs/INFORME-V3.4.md`). Equipo humano: CI completo, en especial `v3-colada` y `v2-recepcion-compras` (asignaciones), más una corrida con `E2E_ETAPAS_COMPLETAS=true`; después push y PR.

## Sesión v3.5

Base: v3.4. Misión: `docs/referencia/v3/PROMPT-V3.5.md` (I1–I10; I10 aplazado). Restricción: una cosa a la vez, workers=1, sin suites completas.

- J0 hecho: misión en CLAUDE.md y `.claude/sesion.json` (v3.5). J0b: no hay resultado de CI nuevo en `docs/evidencia/`; `v3-colada` y `v2-recepcion-compras` siguen pendientes del CI.

## Siguiente paso (v3.5)
J1 (código de producto no editable).

- J1 hecho (I8): `PATCH /products/:id` rechaza `codigo` con 400 VALIDACION (esquema compartido) y no escribe; el diálogo de edición muestra el código de solo lectura y no lo envía. Pruebas: `v2-api-catalogos` (nueva) y `productos.test.tsx` (nueva). De paso: dos errores de tipos preexistentes en `v3-api-devoluciones` y `v3-api-informes-filtros` (tipo del producto). Autoauditoría: sin cambios de esquema SQL ni de permisos; la importación por código no cambia.

- J2 hecho (I4): causa de «salen mal»: Rechazar y A reproceso enviaban la decisión sin motivo y el servidor lo exige (400). Ahora cada botón abre un formulario con piezas (≤ disponibles, entero) y motivo obligatorio salvo al aprobar y al recuperar; se muestra la descripción y el desglose (Buenas · Aprobadas · En reproceso · Rechazadas · Por decidir); sección «Piezas en reproceso» con Recuperar y Pasar a rechazo. Prueba `AprobacionColadasPage.test.tsx` (4). El servidor no cambió. Autoauditoría: sin escrituras nuevas; permisos y auditoría ya existentes (`inventario.*`). Pendiente de cierre: E2E del flujo completo (se agrega al E2E final).

- J3 hecho (I5): migración 0021 (customer_returns.group_id y observacion; hacia adelante, sin borrar; las devoluciones viejas son de una línea). Servidor: `POST /returns/group` (varias líneas de un mismo cliente en un batch; todo o nada; idempotente; una orden de reposición por línea ligada a su orden de compra, ya lista para agruparse en J7), `GET /returns/available?cliente=` (entregado por producto y orden de compra) y `GET /returns/customers`; `POST /returns/:id/cancel` acepta `completa`; la evidencia es de la devolución completa. `POST /returns` (una línea) sigue igual. Pantalla: cliente desplegable (o buscar por orden de compra que fija el cliente), tabla de productos entregados con casillas, orden de compra elegible si el producto está en varias, cantidad con tope, datos comunes una vez. Pruebas: `v3-api-devoluciones` (+6: listas, varias líneas con evidencia y anulación completa, todo o nada, clientes distintos, concurrencia, permiso) y `DevolucionesPage.test` (flujo con varios productos). Guardianas completadas: matriz (+2 filas), CSRF 41→42, errores JSON. Autoauditoría: cada fila nueva con su auditoría en el mismo batch; permisos `ordenes_compra.gestionar`/`ver`; requiere conexión. Supuesto P59: el costo/indicador de reposición ya se calcula por línea (cada línea es una devolución).

- J4 hecho (I6): `por_producto` del informe v3 trae `kg_malos`, `pct_buenas` y `pct_malas` (sobre lo producido en piezas: buenas+malas; `null` si no hay producción); la pantalla y el Excel (mismas columnas) los muestran. Prueba `v3-api-informes-filtros` (nueva: 8 buenas, 2 malas → 80 % / 20 %, 32 y 8 kg). Supuesto P60: el porcentaje es por piezas. Sin cambios de permisos ni escrituras.

- J5 hecho (I3, corrige H5-bis): «Agregar producto» vuelve en «Qué se produjo»: buscador por código o descripción sobre los productos activos de la misma familia (cualquier clase) que aún no están en la tabla; las piezas sin orden quedan como inventario y se cuentan en la clase de su producto; si no existe, el texto manda a pedir al coordinador crear el producto. Servidor: `GET /pour-products?familia=` (`produccion.ver`; el registro de la colada ya aceptaba cualquier producto con peso). Pruebas: `ColadaNuevaPage.test` (la prueba de H5-bis «sin Agregar» cambió por orden del usuario en I3; +2 nuevas), `v3-api-pours` (+1), matriz (+1 fila). Autoauditoría: solo lectura nueva; sin cambios del outbox (mismos renglones); el catálogo de la familia se cachea (staleTime 10 min) para el trabajo sin conexión.

- J6 hecho (I7): migración 0022 (`catalog_items.clases`, JSON; NULL = todas las clases de la familia). `POST /catalogs` acepta `clases` (deben ser de la familia: `CLASE_NO_ES_DE_FAMILIA`; solo materiales y consumibles) y `orden`; omitirlos no cambia lo guardado; la auditoría registra las clases separadas por coma (columna `clases` añadida a las auditables). Configuración: por material, casillas de las clases a las que aplica, ↑/↓ para el orden (renumera de 10 en 10, sin empates) y «También en» otra familia (una fila por familia, como ya era el modelo); activar y desactivar ya existían, nada se borra. «Nueva colada» solo ofrece lo activo que aplica a la familia y la clase elegidas, en el orden configurado. Pruebas: `v3-api-catalogo-clases` (4), `configuracion-i7.test` (4). Supuesto P61: el servidor NO rechaza una carga de un material que ya no aplica a la clase (una tablet con catálogo viejo no pierde su colada); la restricción es de la pantalla. La corrección de coladas sigue usando la familia, sin filtro de clase, para no anular cargas antiguas por error.

### J7 (I1) · orden de producción con varias líneas — hecho
- Migración 0023 (`orden_codigo`, `linea`, triggers, relleno de lo existente), ADR 0069. Requerimiento manual/Excel, orden de compra y reposición de devoluciones crean UNA orden con N líneas (`OP-0012-1…`); `orden_codigo` en `POST /req-lines` agrega a una orden existente (mismo cliente). Pantalla: cliente desde lista (o nuevo), destino «orden nueva / agregar a», descripción y etapas por línea, tabla agrupada por orden; Excel con Orden y Etapas.
- Se completaron columnas faltantes de backup/restauración/auditoría de 0020–0022 (pour_charges, pours.reabierta_at, customer_returns, catalog_items.clases).
- Pruebas: worker ordenes-lineas 4, requerimiento 7, devoluciones, excel, seed, backup/restauración; web RequerimientoPage 2. Supuesto P63: una línea con código manual forma su propia orden; el estado nueva/activa sigue por línea.
- Siguiente paso: J8 (producido vs solicitado), luego J10, cierre.

### J8 (I2) · producido vs solicitado — hecho
- `GET /req-lines` agrega `malas` por línea (malas del producto repartidas entre sus líneas vigentes en proporción a lo solicitado, resto a la mayor fracción; supuesto P62). Pantalla: Solicitado · Producido bueno · Malas · Pendiente · % cumplido · Por aprobar (aparte) por línea y totales por orden; Excel con las mismas columnas. Pruebas: worker (reparto y cuadre), web 3.
- Siguiente paso: J10 (capturas, marca de agua, auditoría de impresiones), luego cierre.

### J10 (I9) · capturas, marca de agua y auditoría de impresiones — hecho
- `POST /usage-events` (cualquier rol; idempotente por id; fila `uso_pantalla` en `audit_log` con usuario, pantalla, detalle y hora del dispositivo). Web: la tecla Imprimir Pantalla (`keyup`), `beforeprint` y toda descarga (`descargarXlsx`, `guardarArchivo`: PDF/CSV) se registran; cola en localStorage que se envía al volver la conexión. Marca de agua discreta (usuario + fecha y hora) en informes, indicadores, órdenes de compra, devoluciones y requerimiento. Límite técnico documentado: una app web no detecta pantallazos del sistema operativo (recortes, botones de tablet, fotos con celular).
- Guardianes: matriz +3 filas, CSRF 42→43, lista de cuerpos JSON. Pruebas: worker 2, web 4.
- Siguiente paso: cierre (manual, E2E de 3 perfiles + axe, informe, tag).

### Cierre v3.5
- E2E (Chromium, un worker) y axe de los tres perfiles verdes; manual actualizado; `docs/INFORME-V3.5.md` escrito. Siguiente paso: nada pendiente salvo el CI y el humano (ver informe).
