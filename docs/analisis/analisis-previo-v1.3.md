# Análisis previo a la v1.3 — Control de Materia Prima · Catmetal S.A.S.

- Fecha: 2026-11-13.
- Revisión analizada: `main` en `78f59d3` (merge del PR #1; tags `correcciones-v1.2`, `correcciones-v1.1`, `fase-0` a `fase-6`).
- Sesión de **solo lectura**. No se modificó código, configuración, migraciones ni documentos. No hubo commits ni tags. Este es el único archivo creado y queda sin commit.
- Fuentes: el código, `docs/` y tres revisiones de solo lectura hechas por subagentes (arquitectura, esquema e inventario de API/frontend). Los límites de Cloudflare se verificaron en la documentación oficial el 2026-11-13.

---

## Resumen ejecutivo

1. El sistema está **completo y es estable** para lo que se pidió: el supervisor registra consumos en la tablet (incluso sin internet), el jefe los aprueba o rechaza y todo queda trazado sin poder borrarse.
2. La calidad es alta: **2.365 pruebas automáticas**. Todas pasan en el entorno oficial del proyecto (Node 24). En este PC, que tiene Node 26, 32 pruebas fallan por la versión de Node, no por el código. Es un ajuste menor que conviene hacer al empezar la v1.3.
3. **Todavía no hay nada en producción.** Faltan la cuenta de Cloudflare en plan de pago, los identificadores de la base y del almacenamiento, el dominio, los secretos y el primer administrador. Todo está documentado paso a paso.
4. El **plan gratuito de Cloudflare no sirve**: el inicio de sesión, la sincronización y el respaldo diario superan sus límites. Hace falta el plan **Workers Paid** (unos USD 5 al mes de base).
5. Hoy **no existe inventario ni importación desde el ERP**. Los materiales y las órdenes se crean a mano en la app.
6. Las dos funciones se pueden agregar sin poner en riesgo lo aprobado si se hacen como **funciones con conexión, para jefe y admin**, sin tocar el modo sin internet de las tablets.
7. El riesgo principal de la v1.3 es romper sin querer las tablets que tengan una versión anterior. Se evita con reglas simples de compatibilidad. Para eso proponemos un primer paso de "blindaje" antes de cualquier función nueva.
8. Antes de empezar, el equipo debe responder unas **12 preguntas de negocio**: formato del ERP, qué pasa con un saldo negativo, si las tablets deben ver el inventario, etc. Están en la sección final.

---

## 1. Mapa del sistema

### Monorepo (pnpm workspaces, Node ≥ 24; `.nvmrc` = 24)

| Paquete | Ruta | Rol |
|---|---|---|
| `@catmetal/shared` | `packages/shared/src` | Fuente única de contratos: esquemas Zod (`esquemas.ts`), errores (`errores.ts`), permisos (`permisos.ts`), dominio y constantes (`dominio.ts`), reportes (`reportes.ts`), snapshot (`snapshot.ts`) y contraseñas (`contrasenas.ts`). ADR 0003. |
| `@catmetal/worker` | `apps/worker` | Cloudflare Worker: API Hono, D1, R2, KV, crons y servicio de la PWA. |
| `@catmetal/web` | `apps/web` | PWA React + Vite + Dexie + Workbox (`injectManifest`). |
| Migraciones | `migrations/0000…0009_*.sql` + `meta/` | Esquema D1 (Drizzle Kit 0.31) y triggers en migraciones aparte (ADR 0006). |
| Scripts | `scripts/*.mjs` | Desarrollo, seed, E2E, Lighthouse, primer admin, desbloqueo de emergencia y restauración de backup. Solo Node, multiplataforma. |
| E2E | `e2e/*.spec.ts`, `playwright.config.ts` | Playwright: Chromium completo y WebKit en modo humo (D5). |
| CI | `.github/workflows/ci.yml`, `deploy-staging.yml` | Ubuntu 24.04. El deploy es solo `workflow_dispatch` con environment protegido. |

### Cómo se conectan (`apps/worker/wrangler.jsonc`, ADR 0004)

```
Tablet PWA (Dexie/IndexedDB + Service Worker)
   │ HTTPS mismo origen
   ▼
Worker "catmetal-mp"  (run_worker_first: true → todas las rutas pasan por el Worker)
   ├─ /api/v1/*  → Hono (apps/worker/src/app.ts: crearApp/crearApi)
   ├─ resto      → env.ASSETS.fetch (../web/dist, SPA fallback) + cabeceras de seguridad
   ├─ scheduled  → cron/ejecutar.ts  ("0 8 * * *" backup+mantenimiento; "0 9-13 * * *" continuaciones)
   ├─ DB (D1)        fuente de verdad: negocio, sesiones, cupos de login, settings, audit_log
   ├─ EVIDENCE (R2)  fotos, prefijo evidencias/
   ├─ BACKUPS (R2)   backups/AAAA-MM-DD/*.ndjson.gz + manifest.json (90 días)
   ├─ CONFIG (KV)    declarado, **sin uso** en apps/worker/src
   └─ LOGIN_LIMITER  binding de Rate Limiting (5/60 s, IP+email)
```

- Entrada: `apps/worker/src/index.ts`, con `fetch = app.fetch` y `scheduled → ejecutarCron`.
- Entornos: el nivel superior es el local, más `env.staging` y `env.production`. Los bindings y las `vars` se repiten por entorno; `assets`, `triggers` y `observability` se heredan.

---

## 2. Modelo de datos

Detalle completo en la revisión de esquema (resumen abajo). Fuentes: `migrations/`, `apps/worker/src/db/schema.ts` y `apps/worker/test/integridad-esquema.test.ts`.

### Tablas (15)

| Tabla | PK | Notas |
|---|---|---|
| `users` | UUID v7 (servidor) | email único en minúsculas; rol supervisor/jefe/admin |
| `devices` | UUID | `instalacion_id` |
| `refresh_tokens` | UUID (servidor) | `token_hash` único; familia; se purga por cron |
| `login_cupos` | (user_id, origen) | cupos de login (ADR 0018); se purga; no se exporta en el backup |
| `settings` | clave | lista blanca `tolerancia_pct`, `sync_epoca` (triggers 0008) |
| `materials` | UUID (servidor) | `codigo` único, `unidad`, `costo_unitario_cop`, `activo` |
| `production_orders` | UUID (cliente o servidor) | `codigo` único; estado planeada/en_proceso/finalizada/cancelada |
| `order_supervisors` | (order_id, user_id) | asignación con `activo` |
| `order_planned_materials` | (order_id, material_id) | cantidad planeada > 0 (REAL) |
| `consumptions` | UUID del cliente | cantidad REAL > 0, `version`, `estado`, `corrige_a` único parcial, `costo_unitario_cop_snapshot`, `requiere_novedad`, `registro_tardio` |
| `incidents` | UUID del cliente | novedad inmutable |
| `evidences` | UUID del cliente | mime, ≤ 5 MiB, sha256, `subido` 0→1, `storage_key` único |
| `validations` | UUID del cliente | 1:1 con el consumo; motivo obligatorio si rechaza |
| `sync_mutations` | `mutation_id` del cliente | idempotencia del push; `payload_json` ≤ 64 KiB |
| `audit_log` | `seq INTEGER AUTOINCREMENT` + `id` UUID | **cursor de sincronización** (ADR 0005); inmutable, sin saltos |

### Estados y transiciones

| Entidad | Transiciones | Dónde se hacen cumplir |
|---|---|---|
| Orden | planeada → en_proceso / cancelada; en_proceso → finalizada / cancelada | SQL: `production_orders_transicion` (0004) y `_estado_terminal` (0001). Worker: solo `start` y `finish`; cancelar no se expone (P16). |
| Consumo | pendiente → aprobado / rechazado, **solo mediante una fila de `validations`** | SQL: `validations_aplica_decision` y `consumptions_estado_con_validacion`. Worker: permisos, tolerancia y `version`. |
| Validación, novedad, auditoría, `sync_mutations` | inmutables | triggers `*_no_update` / `*_no_delete` |
| Evidencia | `subido` 0 → 1 | SQL + Worker (R2 antes) |
| Asignación, usuario, material | `activo` 1 ↔ 0 | solo Worker |

### Triggers de inmutabilidad (35, lista exacta en `integridad-esquema.test.ts:43`)

- **Sin DELETE** en 13 tablas de negocio. `refresh_tokens` y `login_cupos` no tienen este trigger, a propósito: el cron los purga.
- **Sin UPDATE**: `audit_log`, `validations`, `incidents` y `sync_mutations`.
- **`consumptions`**:
  - autoría inmutable;
  - `version + 1` en cada UPDATE;
  - decidido inmutable;
  - validado no se edita;
  - la corrección solo procede sobre un rechazado;
  - inserción válida.
- `audit_log_seq_creciente` y `_sin_saltos`.
- Reglas de validación: no validar lo propio, el validador debe ser jefe activo y la novedad es obligatoria si `requiere_novedad`.
- **Sin protección SQL contra UPDATE** (la protege solo el Worker, por omisión de rutas): la identidad de `materials` (`codigo`, `unidad`), de `production_orders` (`codigo`, `creada_por`) y de `order_planned_materials`. Ver la deuda D1 en la §10.

### Auditoría y marca de escritura (ADR 0028, migración 0009)

- Hay una columna `escritura_id` en 11 tablas.
- La sentencia principal fija una marca UUID v7. La auditoría y las escrituras dependientes se insertan con `INSERT … SELECT … WHERE EXISTS (… escritura_id = ?)` en el **mismo `db.batch()`**, mediante `sentenciaAuditoriaCondicional` y `sentenciaDependiente` (`apps/worker/src/auditoria/auditar.ts:468,487`).
- Las condiciones solo se construyen con `porMarca`, `porPkNueva`, `porReserva` y `porAuditoria` (`auditar.ts:309–375`).
- Una prueba estática prohíbe `INSERT INTO audit_log` fuera de `auditar.ts`.
- **Garantía:** hay fila de auditoría ⇔ esa sentencia escribió. Esto vale sin depender de horas ni de valores.
- **Obligación para toda tabla o escritura nueva:**
  1. tener `escritura_id`, si su escritura es condicional;
  2. escribir la auditoría en el mismo batch;
  3. registrarse en `COLUMNAS_AUDITABLES` y `COLUMNAS_BOOLEANAS`;
  4. omitir la marca en los tipos `Fila*`;
  5. tener una prueba de "plan perdedor" con el mismo `ahora`.

### Dónde vive cada regla

| Regla | SQL | Worker | Cliente |
|---|---|---|---|
| No borrar, auditoría inmutable, `seq` sin saltos | ✔ | — | — |
| Transiciones de orden | ✔ | ✔ | — |
| Consumo decidido inmutable, autoría, `version` | ✔ | ✔ (CONFLICTO) | — |
| No autoaprobar / validador jefe / novedad obligatoria | ✔ | ✔ (caso "único jefe") | UI |
| Tolerancia S7 (`requiere_novedad`) | — | ✔ autoridad (`dominio/consumos.ts:186`) | aviso previo (`features/consumos/reglas.ts`) |
| Unidades, material activo, costo congelado | — | ✔ (`consumos.ts:212`) | UI |
| Permisos y visibilidad | — | ✔ | filtro local y guardas |
| Idempotencia del push | ✔ (PK) | ✔ | outbox ordenado |

---

## 3. Roles y permisos

Matriz en `packages/shared/src/permisos.ts:26-37`, verificada contra la spec §3 por `apps/worker/test/permisos-matriz.test.ts`.

| Permiso | supervisor | jefe | admin |
|---|---|---|---|
| `ordenes.ver_todas` | – (solo asignadas) | ✓ | ✓ |
| `ordenes.gestionar` (crear, iniciar, finalizar) | – | ✓ | ✓ |
| `consumos.registrar` | ✓ | ✓ | – |
| `consumos.editar_propio` (pendiente) | ✓ | – | – |
| `novedades.registrar` | ✓ | ✓ | – |
| `consumos.validar` | – | ✓ (nunca lo propio) | – |
| `auditoria.ver_todo` | – (solo lo propio) | ✓ | ✓ |
| `admin.gestionar` (usuarios, materiales, asignaciones, tolerancia) | – | – | ✓ |

**Servidor**
- `autenticar` (`middleware/autenticar.ts:36`) lee **el rol desde D1 en cada petición** y verifica que la familia de refresh siga vigente.
- `requierePermiso` (`:62`) aplica la matriz.
- Las reglas de datos están en `dominio/visibilidad.ts` (`ordenesVisibles`, `puedeVerOrden`, `puedeVerConsumo`) y en el dominio (autoaprobación, solo lo propio, orden en proceso).

**Cliente**
- `apps/web/src/rutas/acceso.ts`: `PERMISO_DE_AREA`, área → permiso.
- `rutas/guardas.tsx`: `RequiereSesion`, `RequiereArea` e `InicioPorRol`.
- Las guardas del cliente son solo de experiencia de uso. La autoridad es siempre el servidor.

---

## 4. API

Montaje en `apps/worker/src/app.ts`. Prefijo `/api/v1`. Orden de middlewares:

1. `cabecerasSeguridad` (CSP `'self'`, HSTS, nosniff, DENY, COOP).
2. `onError` / `notFound`.
3. `verificarSecretos` (≥ 43 caracteres y distintos; si no, 500).
4. `verificarOrigen`: CSRF por `Origin`, 403 `ORIGEN_INVALIDO`.
5. `verificarVersionCliente`: 426 `CLIENTE_DESACTUALIZADO`. Exentos: `/health` y `POST /auth/logout`.
6. `limitarCuerpo`: 64 KB en general y 2 MB en `/sync/push`. `PUT /evidences` tiene su propio tope de 5 MB.
7. Por ruta: `autenticar` y `requierePermiso`.

### Endpoints reales (33)

| Grupo | Endpoints | Roles |
|---|---|---|
| Salud | `GET /health` | público |
| Auth | `POST /auth/login`, `/auth/refresh`, `/auth/logout`; `GET /auth/me` | público / cookie / autenticado |
| Usuarios | `GET/POST /users`, `PATCH /users/:id` (incluye `desbloquear`) | admin |
| Materiales | `GET /materials`; `POST`, `PATCH /materials/:id` | GET autenticado; escritura admin |
| Settings | `GET /settings`; `PATCH /settings/tolerancia` | autenticado / admin |
| Órdenes | `GET /orders`, `GET /orders/:id`; `POST /orders`, `/:id/start`, `/:id/finish`; `PUT /orders/:id/supervisors` | lectura según visibilidad; gestión jefe y admin; asignación admin |
| Consumos | `GET /orders/:id/consumptions`; `POST /consumptions`; `PATCH /consumptions/:id`; `POST /consumptions/:id/incident` | supervisor y jefe (editar: supervisor autor) |
| Evidencias | `PUT /evidences/:id` (binario jpg/png/webp ≤ 5 MB); `GET /evidences/:id` | autor de la novedad / visibilidad |
| Validación | `GET /validations/queue`; `POST /consumptions/:id/approve`, `/reject` | jefe |
| Auditoría | `GET /audit`; `GET /orders/:id/audit` | supervisor: lo propio; jefe y admin: todo |
| Reportes | `GET /reports/orders/:id/summary`; `GET /reports/orders/:id/export.csv` (streaming, lotes de 500) | jefe, admin y supervisor asignado |
| Sync | `POST /sync/push`; `GET /sync/pull`; `GET /sync/snapshot` | autenticado |

- Los contratos están en `packages/shared/src/esquemas.ts`: `loginSchema` :202, `crearOrdenSchema` :295, `crearConsumoSchema` :321, `mutacionSchema` :422, `syncPushRequestSchema` :450, `resultadoMutacionSchema` :484 y `syncPullResponseSchema` :529. También en `reportes.ts` y `snapshot.ts`.
- **Errores:** 34 códigos en `packages/shared/src/errores.ts`, con formato único `{code, message, details?}` y estado HTTP fijo por código. Manejador en `apps/worker/src/errores.ts:62`: un error no controlado responde 500 y deja el log `error_no_controlado`.

### Versión de cliente (ADR 0026) y compatibilidad

- El cliente envía `X-Version-Cliente: 2` (`VERSION_CLIENTE`, `esquemas.ts:73`). Sin la cabecera, el cliente cuenta como versión 1.
- `VERSION_MINIMA_CLIENTE = "1"` en los tres entornos, así que hoy no bloquea a nadie. Un cliente con 426 conserva su outbox.
- **Fragilidad importante: los clientes validan las respuestas con enums cerrados.**
  - `resultadoMutacionSchema.code` es `z.enum(CODIGOS_ERROR)` (`esquemas.ts:484`).
  - El motor hace `syncPushResponseSchema.parse` (`apps/web/src/sync/motor.ts:704`) y `syncPullResponseSchema.parse` (`:827`).
  - Por eso, un **código de error nuevo**, un valor nuevo de `resultado` o un **tipo de cambio de sync nuevo** hace fallar el parseo de **todo** el lote en un cliente viejo.
  - Como la respuesta del push queda guardada en `sync_mutations` y se repite de forma idempotente, esa tablet **queda atascada sin remedio** hasta que se actualice.
- ¿Hay tablets instaladas? Según `docs/preguntas-abiertas.md` P27 y `docs/pendientes-humanos.md` §6–12, **la v1 no se ha desplegado**. Si sigue así cuando salga la v1.3, no hay clientes viejos que proteger, pero la regla igual aplica desde la primera instalación real. Ver las preguntas.

---

## 5. Sincronización offline

### Protocolo

1. **Escritura local.** El cliente escribe en Dexie y encola en `outbox` (`apps/web/src/datos/outbox.ts`, 1.471 líneas) con:
   - `mutation_id` UUID v7;
   - `seq_local`;
   - las claves afectadas.

   La vista local se recalcula en `datos/derivar.ts`, a partir del estado del servidor más la cola.
2. **Push.** El motor (`apps/web/src/sync/motor.ts`, 1.015 líneas) envía lotes a `POST /sync/push` con `user_id`, `epoca` y `enviado_at`.
3. **Procesamiento en el servidor** (`apps/worker/src/sync/push.ts`). Las mutaciones se procesan en orden.
   - Si `sync_mutations` ya tiene ese `mutation_id`, devuelve la respuesta guardada (idempotencia por PK).
   - Si no, ejecuta el **mismo comando de dominio que la API REST**, con la fila `sync_mutations` condicionada a la marca de escritura.
   - Resultados: `aplicada`, `rechazada` o `conflicto`, siempre guardados.
   - Un error transitorio o el **presupuesto de consultas** (ADR 0025: 800 de 1000) corta el lote; el resto se reenvía con backoff.
4. **Época** (ADR 0009/0016). Si cambió, el servidor responde 409 `EPOCA_CAMBIADA` sin procesar nada. Tras una restauración, las tablets reenvían lo que el servidor perdió.
5. **Pull** (`sync/pull.ts`). Lee la ventana `audit_log.seq > cursor` (hasta 1000 filas), relee el estado actual por ids, filtra por visibilidad y corta en 200 cambios.
   - Tipos de cambio: `upsert`, `revocar`, `hidratar` (asignación nueva) y `reiniciar` (cambio de rol).
6. **Snapshot** (`sync/snapshot.ts`, ADR 0022). Pagina el estado actual (500 por página) bajo un `MAX(seq)` fijo, con token de página ligado a la identidad (ADR 0029).
   - El cliente guarda las páginas en `snapshot_entidades` y las reemplaza de forma atómica al completar.
7. **Conflictos.** El estado del servidor nunca pisa una entidad con cola propia (queda `servidor_diferido`). Un `conflicto` se adopta como autoridad del servidor.

### Qué tocar para agregar una entidad sincronizable nueva

| Capa | Archivos |
|---|---|
| Migración | `migrations/0010_*.sql`: tabla, `escritura_id`, índices. Triggers en una migración `--custom` aparte. |
| Drizzle | `apps/worker/src/db/schema.ts`, con `Fila*` y `Omit` de la marca. Lo vigila `test/esquema-vs-migraciones.test.ts`. |
| Shared | `dominio.ts` (`ENTIDADES_SYNC`, `TIPOS_MUTACION`), `esquemas.ts` (payload y `mutacionSchema`), `tipos.ts`, `reportes.ts` y `snapshot.ts` si el id es compuesto. |
| Auditoría | `auditoria/auditar.ts`: `COLUMNAS_AUDITABLES`, `COLUMNAS_BOOLEANAS`, `TABLAS_CON_MARCA`. El `order_id` de la fila de auditoría es lo que da la visibilidad en el pull. |
| Worker sync | `sync/entidades.ts`: descriptor en `DESCRIPTORES` y, si hace falta, un `Ambito` nuevo en `esVisible`, `pudoSerVisible` y `sentenciaPorIds`. |
| Push (solo si la tablet escribe) | Los 4 `switch` de `sync/push.ts` y `consumoDelQueDepende`. La dependencia hoy supone un consumo padre. Revisar `COSTO_MAXIMO_PASO`. |
| Backup y restauración | `cron/tablas.ts` (`TABLAS_BACKUP`, hijo→padre, `columnasTecnicas`) y `scripts/restauracion-nucleo.mjs` (`TABLAS`, `ORDEN_IMPORTACION`, los `WHEN` de V6), más `docs/despliegue.md` §9.2. |
| Cliente Dexie | `datos/db.ts`: `this.version(4).stores(...)`, solo aditiva; hoy está en la v3. También `datos/tipos.ts`, `entidades.ts` (`revocarEntidad`), `aplicar-cambios.ts`, `snapshot-temporal.ts` (`CONOCIDAS`), `retencion.ts` y `consultas.ts`. Si es mutable, además `outbox.ts` y `derivar.ts`. |
| **Re-hidratación** | Una tablet que se actualiza ya tiene el cursor más allá del histórico de la entidad nueva, que ignoró antes. Hay que **forzar un snapshot `inicial` tras el upgrade de Dexie**. Si no, nunca lo verá. |
| Pruebas | Worker: visibilidad pull/snapshot, auditoría con marca, backup, presupuesto, concurrencia con `ahora` inyectado. Cliente: aplicar, revocar, snapshot y migración v3→v4 con outbox pendiente. E2E offline. |

Los cambios de una entidad tocan 7 o más lugares que deben coincidir. Los `datos` de cada entidad se arman como listas de columnas en texto en el Worker y se revalidan a mano en el cliente (`esMaterial`, `typeof`). **No hay un esquema Zod compartido de los `datos` por entidad.**

---

## 6. Frontend

**Rutas** (`apps/web/src/rutas/rutas.tsx`; cada área se carga diferida):
- `/login` (pública).
- `/supervisor`: `MisOrdenesPage`, `ordenes/:id` (`DetalleOrdenPage`), `ordenes/:id/registrar` (`RegistroConsumoPage`).
- `/jefe`: `ValidacionPage` (índice), `ordenes`, `ordenes/nueva`, `ordenes/:id` (`DetalleOrdenJefePage`, con resumen y CSV).
- `/admin` (`AdminLayout`): usuarios (índice), `materiales`, `asignaciones`, `tolerancia`.
- `/sincronizacion` (todos los roles) y `*` (404).
- `/diseno` solo en desarrollo.

**Datos:**
- Supervisor y `/sincronizacion`: **solo Dexie** (`useConsultaLocal`, `datos/consultas.ts`).
- Cola del jefe: mixta. Lee del servidor y de la copia en Dexie; las decisiones van por el outbox.
- Órdenes del jefe y todo `/admin`: **solo online** (TanStack Query, `features/*/api.ts`), lo que la pantalla avisa (desviación D6).

**Componentes base** (`components/ui/`): `Boton`, `Campo`, `SelectBuscable`, `SelectCorto`, `Interruptor`, `Chip`, `PildoraConexion`, `Tarjeta`, `ListaRegistros`, `LineaTiempo`, `DialogoConfirmacion`, `CapaModal`, `VisorImagen`, `EstadoVacio`, `EstadosCarga`, `Aviso`/`ProveedorAvisos`, `Avatar`, `BarraSuperior` y `BloqueNovedad`. Layout en `components/layout/` (`AppLayout`, `PantallaBloqueo`, `AvisosSesion`…).

**PWA** (`apps/web/vite.config.ts`, `src/pwa/sw/sw.ts`):
- `injectManifest`, `registerType: 'prompt'`.
- Precache de los estáticos y `NavigationRoute` a `index.html`. **La API nunca se cachea.**
- Aviso de actualización en `AvisoActualizacion.tsx`.

**Sistema visual** (`docs/diseno/README.md`; tokens en `apps/web/src/styles/index.css` `@theme`):
- Colores: primario `brand-600 #0539CC`, hover y foco `brand-500 #0349FF`, barra y login `ink-950 #111111`, superficie `#F5F7F9`.
- Estados: verde, ámbar y rojo.
- Tipografía: Poppins empaquetada; números `tabular-nums`.
- Reglas: WCAG AA, objetivos táctiles de 44 px o más, nada depende de hover.
- Formatos: COP `es-CO`, hora de Bogotá de 12 h.
- Pendientes: el logo oficial en SVG y los íconos definitivos (`pendientes-humanos.md` #2).

---

## 7. Calidad: estado real de los gates hoy

Ejecutados en este PC (Windows 11, **Node 26.13.0**, pnpm 12.16.1) sobre `78f59d3`:

| Gate | Resultado | Duración |
|---|---|---|
| `pnpm lint` | ✅ exit 0 | 84 s |
| `pnpm typecheck` | ✅ exit 0 | 28 s |
| `pnpm format:check` | ❌ exit 1, **solo** por `.vs/catmetal/v17/DocumentLayout.json` y `.vs/VSWorkspaceState.json`: carpeta de Visual Studio sin rastrear, ni en `.gitignore` ni en `.prettierignore`. Los archivos del repo cumplen el formato. | 13 s |
| `pnpm test`, shared | ✅ 12 archivos, **265 pruebas**, 100 % de líneas (317/317), 94,94 % de ramas | 5 s |
| `pnpm test`, web | ❌ 74 archivos, **662 pruebas: 630 pasan, 32 fallan**, todas en `src/auth/sesion.test.ts`, con `TypeError: Cannot read properties of undefined (reading 'clear')` en `localStorage.clear()` (línea 64) | 206 s |
| `pnpm test`, worker | ✅ (corrido aparte con `pnpm --filter @catmetal/worker test`, porque el fallo de web detuvo el recursivo) 77 archivos, **1.438 pruebas**, **98,38 % de líneas** (2500/2541), 91,72 % de ramas | 215 s |
| `pnpm test:e2e` | ⏭ **No ejecutado**: los navegadores de Playwright no están instalados en este PC (no existe `%LOCALAPPDATA%\ms-playwright`). Última evidencia: 36 E2E pasan (`docs/evidencia/correcciones-v1.2.md`). | — |

**Diagnóstico del fallo web (verificado):**
- Node ≥ 25 trae Web Storage experimental activado y expone un `localStorage` global que, sin `--localstorage-file`, vale `undefined` y tapa el de jsdom. El aviso aparece en el log: "localStorage is not available because --localstorage-file was not provided".
- Al repetir el archivo con `NODE_OPTIONS=--no-experimental-webstorage`, pasan **32/32**.
- El CI usa Node 24 (`.nvmrc`), donde no ocurre. Pero `package.json` declara `"engines": { "node": ">=24" }`, que admite Node 26: **es una fragilidad del entorno, no un defecto funcional**.
- Arreglo propuesto para la v1.3: fijar `engines` a `24.x`, o hacer que `vitest.config.ts` de web sea robusto ante Node 25+.

**Total:** 2.365 pruebas, el mismo número que el informe v1.2 (265 + 662 + 1.438). 2.333 pasan; las 32 restantes pasan con Node 24 o con la bandera.

**Cobertura:** el umbral de líneas del 80 % solo se exige en `apps/worker` y `packages/shared`. `apps/web` no tiene umbral.

**Concurrencia:** pruebas deterministas con `ahora` inyectado y planes sobre el mismo estado:
- `fase3-push-concurrencia`;
- `correcciones-b4-evidencias-concurrencia`;
- `correcciones-n1-concurrencia-optimista`;
- `correcciones-a1-*`.

La v1.2 las repitió 20/20. Hoy pasaron dentro de la suite del Worker; no se repitieron 20 veces en esta sesión.

**Lentitud:**
- El Worker suma 663 s de pruebas en 215 s de reloj. El setup del pool, 509 s acumulados, domina: cada archivo levanta su D1 local con las 10 migraciones.
- Web gasta 1.286 s acumulados de entorno jsdom.
- La prueba de rendimiento del snapshot (`[ADR 0022] 500 consumos: reemplazo 563 ms`) depende de la máquina. Hay que vigilarla si se endurece su umbral.
- No se detectaron pruebas intermitentes en esta corrida.

---

## 8. Preparación para producción

### Placeholders y pasos humanos (`apps/worker/wrangler.jsonc`, `docs/despliegue.md`, `docs/pendientes-humanos.md`)

- Identificadores por reemplazar:
  - `REEMPLAZAR_CON_ID_D1_STAGING` (l.130) y `REEMPLAZAR_CON_ID_KV_STAGING` (l.149);
  - `REEMPLAZAR_CON_ID_D1_PRODUCCION` (l.181) y `REEMPLAZAR_CON_ID_KV_PRODUCCION` (l.200);
  - `routes` de producción comentado (`REEMPLAZAR_CON_DOMINIO_PRODUCCION`, l.167).
- Secretos `JWT_SECRET` y `REFRESH_SECRET` (32 bytes, `wrangler secret put` por entorno). `.dev.vars` es solo local y está en `.gitignore`.
- Migraciones 0000–0009 con `wrangler d1 migrations apply --remote` (§4). La 0009 va antes del Worker v1.2+.
- Primer admin con `scripts/crear-admin-sql.mjs` (§5).
- GitHub environment `staging` protegido, token de CI sin alcance sobre producción, MDM de tablets y verificaciones de staging (A1/B4 concurrente, clasificador de errores de D1, `octet_length`, atomicidad de `--file`).
- **Ninguna de estas tareas está hecha.** Producción no existe todavía.
- `VERSION_MINIMA_CLIENTE = "1"`: no subirla hasta que todas las tablets envíen la cabecera.

### Workers Free frente a Paid (límites verificados en developers.cloudflare.com el 2026-11-13)

| Recurso | Lo que asume el código | Free | Paid | ¿Falla en Free? |
|---|---|---|---|---|
| CPU por petición HTTP | Login con PBKDF2-SHA256 de **100.000 iteraciones** (`packages/shared/src/dominio.ts:80`), más un hash ficticio anti-enumeración cuando el usuario no existe; `rehash` en el login | **10 ms** | 30 s por defecto, configurable hasta 5 min (`limits.cpu_ms`) | **Sí.** 100k iteraciones superan con holgura 10 ms: el **login fallaría siempre** (exceso de CPU). |
| CPU por cron | Backup gzip en streaming + multipart a R2, hasta ~10 min de presupuesto (`cron/presupuesto.ts`) | **10 ms** | 15 min si el intervalo es ≥ 1 h (los dos crons de este proyecto lo cumplen) | **Sí.** El backup no avanzaría ni con una página. |
| Consultas D1 por invocación | Push: hasta 800 contadas (ADR 0025), contando **cada sentencia** de un batch. Cron: 950 batches/consultas. CSV: un batch por cada 500 filas. | **50** | 1.000 | **Sí** en push, snapshot, backup y CSV grandes. Un push de 25 mutaciones hace varias lecturas (`first`/`all`) más un batch por mutación y supera 50. |
| Cómo cuenta un batch | — | La doc oficial dice que **un `db.batch()` cuenta como una sola consulta** para este límite. Los límites por sentencia (100 parámetros, 100 KB) se aplican a cada sentencia. | igual | En Paid, **el presupuesto del push es conservador** (sobrecuenta), no insuficiente. `cron/presupuesto.ts` y `docs/notas-plataforma.md` están bien. Conviene unificar el comentario de ADR 0025. |
| Subrequests (R2, etc.) | Cron con hasta 1.000 operaciones R2 | **50** | 10.000 | Sí, en el backup. |
| Tamaño de D1 | Crecimiento de `audit_log` | **500 MB** por base (5 GB por cuenta) | 10 GB por base | A mediano plazo, con fotos fuera de D1. |
| Time Travel | Restauración ≤ 30 días, alineada con la retención de mutaciones en las tablets (ADR 0016) | **7 días** | 30 días | **Sí:** rompe la premisa de la ADR 0016/§9.1. |
| Crons por cuenta | 2 expresiones | 5 | 250 | No. |
| Peticiones | Pocas tablets | 100.000 por día | sin tope diario | No, en el volumen de una planta. |

**Conclusión:** **Workers Paid es obligatorio**, como ya dicen la spec §2 y `pendientes-humanos.md` #6.
- No hace falta fijar `limits.cpu_ms`: el valor por defecto de 30 s cubre el login, y el cron con intervalo ≥ 1 h tiene 15 min.
- Se puede fijar explícitamente como documentación (decisión menor para la v1.3).

---

## 9. Puntos de extensión

### (a) Importación de materiales y órdenes desde un ERP

| Aspecto | Propuesta |
|---|---|
| Dónde | **Endpoint admin solo online** en el mismo Worker: `POST /api/v1/admin/importaciones` (simulación) y `POST …/:id/aplicar`. El cliente admin parsea el CSV o Excel y envía JSON por trozos. Un cron solo si el ERP ofrece una API para consultar; con su propio presupuesto, como `cron/presupuesto.ts`. **No hace falta un Worker separado.** |
| Migración `0010` | `materials.codigo_erp` y `production_orders.codigo_erp` (`ADD COLUMN` anulable, con índice único parcial `WHERE codigo_erp IS NOT NULL`). Tablas nuevas: `erp_import_batches` (id del servidor, origen, `huella` sha256 **UNIQUE**, estado recibido→validado→aplicado/rechazado, contadores, `creado_por`, `escritura_id`) y `erp_import_rows` (`(batch_id, n_fila)`, `payload_json` acotado, `resultado`, `entidad_id`, `antes_json`). |
| Triggers | `_no_delete` en las nuevas; transición de estado del lote; filas de importación inmutables una vez resueltas. Aprovechar para añadir `*_identidad_inmutable` en `materials` (`codigo`, `unidad`) y `production_orders` (`codigo`, `creada_por`): ver D1 en la §10. |
| Auditoría | Una fila de `audit_log` por entidad escrita (acción `material.importar`, `orden.importar`), derivada con un helper nuevo **dentro de `auditar.ts`** (`… FROM materials WHERE escritura_id = ?`). Más una fila por lote. `datos_antes` se copia a `antes_json` en el mismo batch. |
| Escritura | `INSERT … SELECT … FROM json_each(?)` (el patrón existe en `dominio/ordenes.ts:306`) con `ON CONFLICT(codigo_erp) DO UPDATE … WHERE` solo si algo cambió. **Nunca** `INSERT OR REPLACE` (prohibido por la prueba estática de ADR 0006). Trozos de unos cientos de filas: 100 parámetros y 100 KB por sentencia. |
| Contratos | Esquemas Zod por fila en `packages/shared` con errores por número de fila. La misma normalización numérica que P18 y las unidades permitidas (`kg`, `g`, `l`, `ml`, `und`, `m`). Códigos de error nuevos **solo en endpoints REST nuevos**, nunca en el push (ver §4). |
| Sync | Los materiales son globales: cada fila importada genera una fila de auditoría que **todas las tablets** recorren en el pull (200 cambios por llamada). Importar solo lo que cambió. Si un lote es enorme, valorar un `reiniciar`/snapshot en lugar de miles de upserts. |
| UI | Pantalla nueva en `/admin/importaciones`: subir archivo, vista previa con errores por fila, confirmar e historial de lotes. Reutilizar `Tarjeta`, `ListaRegistros`, `Aviso` y `DialogoConfirmacion`. |
| Pruebas | Idempotencia (el mismo archivo dos veces no hace nada), simulación sin escrituras, conflicto `codigo` sin `codigo_erp`, presupuesto de consultas, auditoría con marca, backup y restauración (V3/V4) de las tablas nuevas, y un E2E admin. |
| Riesgos | (1) **Desactivar un material** desde el ERP hace que los consumos offline pendientes de ese material se **rechacen** con `MATERIAL_INACTIVO`: riesgo de perder datos de planta (P24, D3). (2) Cambiar la **unidad** de un material corrompería `cantidad_en_unidad_plan` y los saldos: exigir un material nuevo. (3) Cambiar el **costo** solo afecta a consumos futuros (S12), lo cual es correcto. (4) Cerrar o cancelar órdenes desde el ERP: los estados terminales son irreversibles por trigger, y lo tardío queda como `registro_tardio`. (5) Cambiar el plan (`order_planned_materials`) recalcula la tolerancia; hace falta un ADR. |

### (b) Módulo de inventario/existencias (hoy no existe)

| Aspecto | Propuesta |
|---|---|
| Modelo | **Ledger inmutable** `inventory_movements`. Tipos: `entrada` (manual o ERP), `consumo`, `ajuste` y `reverso`. Cantidad **con signo**, en la unidad del material, guardada como **entero escalado** (milésimas), no REAL: evita la deriva de `EPSILON_ACUMULADO`. Columnas: `consumption_id` UNIQUE parcial, `import_batch_id`, `ref_externa` UNIQUE parcial, `lote`, `motivo`, `actor_id` y `escritura_id`. |
| Saldo | `SUM` por material (índice `(material_id)`). Si hace falta rendimiento, una tabla derivada `inventory_balances(material_id[, lote])` actualizada con incrementos relativos (`SET cantidad = cantidad + ?`) en el mismo batch. Los batches de D1 se serializan, así que no se pierden actualizaciones. Debe ser **reconstruible** desde el ledger, y la restauración debe reconstruirla. |
| Relación con consumos | El movimiento de salida se inserta **en el mismo batch que la aprobación** (`dominio/validaciones.ts`), como sentencia dependiente `porMarca('validations', …)`, tanto en REST como en push. El UNIQUE sobre `consumption_id` da la idempotencia. Los pendientes se muestran como "comprometido", calculado al vuelo. No usar un trigger sobre `validations`: obligaría a convertir unidades en SQL y acoplaría el trigger más crítico. |
| Saldo negativo | **Permitirlo y marcarlo** (alerta o reporte). Bloquear un consumo o una aprobación por falta de stock perdería datos de planta. Si el negocio exige bloquear: guarda `WHERE saldo + ? >= 0` en la principal, como `guardaAcumulado`. **Es una pregunta para el equipo.** |
| Migración | `0011` (o en la `0010`) con las tablas, índices `(material_id, created_at)`, triggers `_no_update`/`_no_delete` y una inserción válida (signo coherente con el tipo; `consumption_id` solo si el consumo está aprobado). **No reconstruir tablas existentes**: añadir CHECK o NOT NULL a `consumptions` o `validations` obligaría a recrearlas y arrastraría unos 12 triggers. Si hay claves nuevas en `settings`, recrear `settings_insercion_valida` y `_valores_validos` como en la 0008. |
| Sync | **Solo online en la v1.3** (jefe y admin). Un saldo offline en la tablet sería engañoso, porque otras tablets consumen en paralelo. Sincronizarlo exige todo lo de la §5 más la re-hidratación. Como mucho, un saldo informativo con fecha. |
| Presupuesto | La aprobación suma 1 o 2 sentencias. Volver a medir `fase3-push-limites` y `correcciones-b12` y revisar `COSTO_MAXIMO_PASO = 40`. |
| Backup | `TABLAS_BACKUP` y la restauración: clase del ledger; la tabla de saldos excluida y reconstruida, o exportada y verificada contra el ledger. |
| Pruebas | Aprobación concurrente del mismo consumo con el mismo `ahora` (un movimiento, una auditoría), rechazo sin movimiento, corrección con reverso, saldo igual a la suma del ledger, restauración, presupuesto. |
| Riesgos | Doble conteo (lo mitigan el UNIQUE y el mismo batch), deriva por REAL (enteros escalados), un movimiento sin consumo aprobado (trigger de inserción) y una aprobación sin movimiento (mismo batch, prueba de "plan perdedor"). |

### (c) Una pantalla o reporte nuevo

- **Contrato:** esquema de la respuesta en `packages/shared/src/reportes.ts`.
- **Worker:** consulta agregada en SQL dentro de un `db.batch()` de lectura, como `dominio/reportes.ts`, y ruta en `rutas/reportes.ts` con `requierePermiso` y la visibilidad de `dominio/visibilidad.ts`.
- **CSV:** streaming por lotes, reutilizando `neutralizarCeldaCsv`, BOM, `;` y CRLF.
- **Índices:** para reportes por periodo o por material, `consumptions(material_id, estado)` y `(created_at)`; hoy faltan (D5). Si superan el presupuesto, precalcular un resumen diario en el cron, en una tabla derivada fuera de las inmutables.
- **UI:** ruta diferida en `rutas/rutas.tsx` bajo el área del rol, con TanStack Query en `features/<x>/api.ts` y los componentes base. Es online, sin outbox.
- **Pruebas:** permisos por rol (ampliar `permisos-matriz`), visibilidad, CSV contra fórmulas, accesibilidad con axe en E2E y Lighthouse ≥ 90.
- **Riesgo:** bajo, porque es solo lectura. Cuidar no exponer datos de órdenes no asignadas a supervisores.

---

## 10. Deuda técnica, riesgos abiertos, preguntas y desviaciones vigentes

### Deuda y riesgos técnicos

| Id | Severidad | Hallazgo | Ubicación |
|---|---|---|---|
| R1 | **Alta** (al haber tablets) | Los enums cerrados en las respuestas de push y pull (`code`, `resultado`, `tipo`) atascan para siempre a los clientes viejos si el servidor añade valores. | `esquemas.ts:484`, `motor.ts:704,827` |
| R2 | **Alta** (para cualquier entidad nueva) | No hay re-hidratación del histórico de una entidad nueva tras actualizar Dexie. | `datos/db.ts`, `sync/motor.ts` |
| R3 | Media | La identidad de `materials` (`codigo`, `unidad`) y de `production_orders` (`codigo`, `creada_por`) solo la protege el Worker. El ERP sería un escritor nuevo. | `migrations/0001`, `0004` |
| R4 | Media | Cantidades REAL con `EPSILON_ACUMULADO`; no sirven para un ledger. | `dominio/consumos.ts:50,186` |
| R5 | Media | Un consumo offline sobre un material desactivado se rechaza (P24): posible pérdida de datos de planta, y el ERP lo amplifica. | `dominio/consumos.ts:228` |
| R6 | Media | Cada entidad se describe en 7 o más lugares, sin un esquema Zod compartido de `datos`; la prueba solo vigila el backup. | `sync/entidades.ts`, `datos/aplicar-cambios.ts` |
| R7 | Media | Complejidad del cliente: `outbox.ts` (1.471 líneas), `motor.ts` (1.015) y 4 modos de adopción. Cada mutación offline nueva es cara. | `apps/web/src/datos`, `sync` |
| R8 | Baja | El push solo conoce mutaciones del dominio de consumos (4 `switch`, dependencia de un consumo padre). | `sync/push.ts` |
| R9 | Baja | `engines: >=24` admite Node 26, donde fallan 32 pruebas web; `.vs/` no está ignorado. | `package.json`, `.gitignore`, `.prettierignore` |
| R10 | Baja | ADR 0025 cuenta cada sentencia de un batch, mientras la doc oficial cuenta el batch como una consulta. Es conservador, pero la documentación es inconsistente. | `sync/presupuesto.ts`, ADR 0025 |
| R11 | Baja | `esquema-vs-migraciones` no compara la expresión de los CHECK, los tipos ni los valores por defecto. | `apps/worker/test/esquema-vs-migraciones.test.ts` |
| R12 | Baja | KV `CONFIG` declarado y sin uso. | `wrangler.jsonc` |
| R13 | Info | `apps/web` sin umbral de cobertura. | `apps/web/vitest.config.ts` |

**Abiertos de rondas anteriores:**
- seguridad S-02 (las cookies de dispositivo sobreviven al cambio de contraseña), S-08 (lectura de `mp_refresh` frente a subdominios) y S-v12-04;
- medir el login offline (600k iteraciones) y el reemplazo del snapshot en la tablet real;
- crecimiento de `audit_log` y backup antes de las 13:00 UTC.

### Preguntas abiertas que condicionan la v1.3 (`docs/preguntas-abiertas.md`)

- **P8 (ERP):** hoy el supuesto es "no en la v1". La v1.3 la reabre.
- **P24:** consumo offline tras desasignar o desactivar el material; hoy se rechaza. Se vuelve crítica con el ERP.
- **P2/S10:** corregir un consumo aprobado; hoy no se permite. Afecta al inventario: requiere movimientos de ajuste o reverso.
- **P4/S11:** conversiones de unidades; solo `kg↔g` y `l↔ml`. Afecta al inventario y al ERP si este usa otras unidades.
- **P20:** lote obligatorio ("SIN LOTE"). Afecta a si el inventario se lleva por lote.
- **P11:** tolerancia global. El ERP podría traerla por material u orden.
- **P16:** no se puede cancelar ni reabrir órdenes. El ERP podría pedirlo.
- **P7:** retención de datos (Ley 1581). El ledger y los lotes de importación agregan datos.
- **P25:** sin 2FA para admin y jefe. La importación da más poder al admin.

### Desviaciones vigentes (`docs/desviaciones.md`)

- **D6:** las órdenes del jefe y el admin son solo online. Encaja con la propuesta de que ERP e inventario también lo sean.
- **D11:** `escritura_id` en 11 tablas. Toda tabla nueva sigue el patrón.
- **D5/D7:** WebKit con humo solo en HTTP local; Lighthouse sin tablet real. Siguen pendientes de validar en una tablet.
- **D9/D10/D12:** ajustes de seguridad y sesión que la v1.3 no debe tocar.

---

## Opinión del software-architect

El rol de `software-architect` lo hizo `general-purpose` con un brief completo de arquitecto, porque en esta sesión no estaba disponible un subagente con ese nombre. Revisión de solo lectura. Resumen fiel:

- **Fortalezas:**
  - el servidor es la autoridad, con plan condicional, auditoría en el mismo batch y marca de escritura;
  - triggers como defensa en profundidad;
  - idempotencia garantizada por la base;
  - protocolo de sync explícito y documentado;
  - pruebas de regresión deterministas.

  "Para datos de planta es sólido."
- **Fragilidades:**
  - entidades descritas a mano en 6 o 7 lugares;
  - formas de los `datos` sincronizados fuera de `shared`;
  - complejidad acumulada del cliente;
  - un push que solo conoce el dominio de consumos.
- **Compatibilidad:** el riesgo más grave es añadir un código de error o un valor de enum que un cliente viejo no conoce, porque la tablet queda atascada para siempre.
  - Recomienda que el **primer commit de la v1.3** haga el parseo tolerante en el cliente y añada en el servidor una prueba que impida ampliar `CODIGOS_ERROR`, `RESULTADOS_MUTACION` o `TIPOS_CAMBIO_SYNC` sin subir `VERSION_CLIENTE`.
  - Recomienda también **subir `VERSION_CLIENTE` a 3** en la v1.3, aunque no se exija, para tener telemetría.
- **Despliegue de la v1.3:**
  1. Backup y bookmark de Time Travel.
  2. Migración **solo aditiva**, compatible con el Worker anterior.
  3. Worker y assets en un mismo deploy.
  4. Clientes actualizados por Service Worker.

  `VERSION_MINIMA_CLIENTE` se sube solo si hace falta, nunca junto con el deploy y después de un turno completo para vaciar los outbox. **No hacer rollback del Worker** con clientes v1.3 activos.
- **ERP:** endpoint admin online en el mismo Worker, `codigo_erp` UNIQUE, `hash` del archivo, modo simulación, Zod por fila y trozos de 100 a 200 filas. Hay que medir el efecto en el pull de las tablets.
- **Inventario:** ledger inmutable con `origen_id` UNIQUE, escrito en el mismo batch que la aprobación, con compensaciones en vez de UPDATE y saldo calculado o derivado reconstruible. **Solo online** en la v1.3.
- **Reportes:** online, agregación SQL en batch de lectura e índices por fecha y material. Si crecen, un resumen diario precalculado en el cron.

**Discrepancias con esta revisión, ya resueltas:**
- El arquitecto sugería fijar `limits.cpu_ms` y temía que el cron se quedara corto si "un batch cuenta como una" era falso. La doc oficial confirma que **un batch cuenta como una consulta** y que un cron con intervalo ≥ 1 h tiene 15 min de CPU en Paid. El riesgo no existe: solo hay que unificar el comentario de ADR 0025.
- Las cuotas diarias de filas de D1 en Free que citó de memoria no aparecen en la página oficial consultada. No se usan como argumento.

**Revisión de esquema:** la hizo `general-purpose` en el rol de `database-specialist`, de solo lectura. No encontró defectos críticos ni altos. Sus hallazgos medios y bajos están en la §10 (R3, R4, R5, R11 y D5 de la §9c).

---

## Recomendaciones para la v1.3 (priorizadas)

1. **Blindaje de compatibilidad (antes de cualquier función nueva), ADR nuevo.**
   - Cliente: parseo tolerante de `code`, `resultado` y `tipo` (lo desconocido se trata como rechazo genérico o se ignora).
   - Servidor: prueba que congele `CODIGOS_ERROR`, `RESULTADOS_MUTACION` y `TIPOS_CAMBIO_SYNC` y obligue a subir `VERSION_CLIENTE`.
   - `VERSION_CLIENTE = 3`.
   - Regla escrita: **códigos nuevos solo en endpoints REST nuevos**.
2. **Higiene del entorno.**
   - Fijar `engines.node` a `24.x` (o hacer `apps/web/vitest.config.ts` robusto a Node 25+).
   - Añadir `.vs/` a `.gitignore` y `.prettierignore`.
   - Unificar la nota de ADR 0025 con la doc oficial.
3. **Triggers de identidad** en una migración aditiva: `materials` (`codigo`, `unidad`) y `production_orders` (`codigo`, `creada_por`). Es la condición previa para tener un escritor ERP.
4. **Importación ERP como función admin online:**
   - simulación, luego aplicación;
   - `codigo_erp` UNIQUE parcial y `huella` del lote UNIQUE;
   - auditoría por fila con marca, trozos bajo el presupuesto de consultas;
   - aplicar solo lo que cambió.
5. **Inventario como ledger inmutable online**, con enteros escalados, el movimiento en el mismo batch que la aprobación, saldo negativo permitido y marcado (según la respuesta del negocio) y el saldo derivado reconstruible en el backup.
6. **Reportes nuevos** online sobre índices nuevos (`consumptions(material_id, estado)`, fechas), con permisos verificados en `permisos-matriz`.
7. **No añadir mutaciones offline nuevas** en la v1.3. Si alguna resulta imprescindible: primero generalizar la dependencia de `push.ts`, crear esquemas Zod compartidos de `datos` por entidad y la re-hidratación por snapshot en el upgrade de Dexie, con su ADR.
8. **Despliegue de la v1.3:** checklist en `docs/despliegue.md` §6 con migración aditiva → Worker → assets, sin rollback y `VERSION_MINIMA_CLIENTE` solo después de un turno. Si la v1 aún no está en producción, conviene **hacer primero el despliegue de la v1.2 en staging** y cerrar las verificaciones pendientes (A1/B4 concurrente, D1 remota) antes de sumar funciones.
9. **Pendientes de rondas anteriores que conviene cerrar en paralelo:**
   - S-02, S-08 y S-v12-04;
   - medir en una tablet real el login offline y el snapshot;
   - umbral de cobertura en `apps/web`.

---

## Preguntas que el equipo debe responder antes de empezar

1. **¿Ya hay tablets o un entorno en producción o staging con la v1.x?** De eso depende cuánta compatibilidad hacia atrás exige la v1.3.
2. **ERP:**
   - ¿qué sistema es?
   - ¿entrega CSV/Excel, una API (REST/SOAP) o ambos?
   - ¿quién importa y con qué frecuencia?
   - ¿el ERP es la fuente de verdad de materiales y órdenes, o la app puede seguir creándolos?
3. ¿Qué campos trae el ERP?
   - **materiales**: código, nombre, unidad, costo, activo;
   - **órdenes**: código, plan de materiales, fechas, estado.
   
   ¿Hay un código estable y único por registro?
4. Si el ERP **desactiva un material** o **cierra una orden** mientras hay consumos offline pendientes, ¿se aceptan esos consumos (marcados para revisión) o se rechazan? (P24)
5. ¿El ERP puede **cambiar el plan** de una orden en proceso? ¿La tolerancia se recalcula con el plan nuevo?
6. ¿Puede cambiar la **unidad** de un material existente? (La propuesta es que no: material nuevo.)
7. **Inventario:**
   - ¿por material o por material y lote?
   - ¿por bodega o ubicación? (S8 dice una sola planta)
   - ¿de dónde salen las entradas: ERP, registro manual en la app o ambos?
8. ¿Se permite **saldo negativo** (registrar y marcar) o se debe bloquear el consumo o la aprobación?
9. ¿El inventario descuenta al **aprobar** el consumo (propuesta) o al registrarlo?
10. ¿Los supervisores necesitan ver existencias **en la tablet sin conexión**, o basta con que lo vean jefe y admin con conexión?
11. ¿Cómo se corrige un consumo **aprobado** erróneo (P2/S10): ajuste de inventario por el jefe, reverso, otro flujo?
12. ¿Qué **reportes nuevos** se necesitan (consumo por periodo, por material, valorizado, existencias, diferencias plan vs real) y para qué rol?

---

## Evidencia de comandos ejecutados y procesos cerrados

Todos los comandos son locales y de lectura, o gates permitidos. No se ejecutó nada remoto, ni `wrangler` directamente, ni push.

| Comando | Resultado |
|---|---|
| `git status --short`, `git log --oneline -5`, `git tag` | `main` en `78f59d3`; solo `.vs/` sin rastrear; tags `fase-0…6`, `correcciones-v1.1`, `correcciones-v1.2` |
| Lecturas de `docs/`, `migrations/`, `apps/`, `packages/` (`cat`, `sed`, `grep`, `wc`) | — |
| `pnpm lint` (`timeout 1500`) | exit 0, 84 s |
| `pnpm typecheck` | exit 0, 28 s |
| `pnpm format:check` | exit 1, 13 s: solo 2 archivos de `.vs/` |
| `pnpm test` | exit 1, 218 s: shared 265/265; web 630/662 (32 fallos en `sesion.test.ts`, Node 26); el recursivo se detuvo antes del Worker |
| `pnpm --filter @catmetal/worker test` | exit 0, 221 s: 77 archivos, 1.438/1.438, líneas 98,38 % |
| `NODE_OPTIONS=--no-experimental-webstorage pnpm exec vitest run src/auth/sesion.test.ts` (en `apps/web`, diagnóstico) | 32/32 pasan |
| `node -v` | v26.13.0 (`.nvmrc`: 24) |
| `pnpm test:e2e` | **no ejecutado**: navegadores de Playwright no instalados |
| Consulta a la documentación oficial (subagente web-fetch): developers.cloudflare.com/workers/platform/limits y /d1/platform/limits | Cifras de la §8 |

**Subagentes (3 de solo lectura en paralelo, más 1 de consulta web):**
- `general-purpose` en el rol de `software-architect`;
- `general-purpose` en el rol de `database-specialist`;
- `general-purpose` para el inventario de API y frontend;
- `web-fetch` para los límites de Cloudflare.

Ninguno modificó archivos.

**Procesos en segundo plano:**
- Las dos tareas de shell en segundo plano (gates y pruebas del Worker) terminaron por sí solas.
- Comprobación final con `Get-CimInstance Win32_Process` filtrando `vitest|wrangler|workerd|playwright`: **sin procesos vivos**.
- No se lanzó `wrangler dev` ni Playwright.
