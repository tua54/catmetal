# Notas de plataforma

Particularidades encontradas en Windows, Cloudflare y las librerías durante la sesión.

## Windows

- **pnpm sin permisos de administrador.** `corepack enable` intenta escribir en `C:\Program Files\nodejs` y falla con `EPERM`. Alternativa sin admin: `corepack enable pnpm --install-directory "%APPDATA%\npm"` (esa carpeta ya está en el `PATH` del usuario; crearla si no existe).

## Diseño

- El servidor MCP de Figma no estaba conectado en la sesión. Se trabajó con `docs/diseno/README.md` y las capturas de baja resolución.

## Versiones

- `typescript-eslint` 8.72 admite `typescript >=4.8.4 <6.1.0`, así que no se puede usar TypeScript 7 (la versión `latest` en npm). Se fija TypeScript 6.0.x.
- `@cloudflare/vitest-pool-workers` 0.23 exige `vitest ^4.1.0`, así que no se puede usar Vitest 5. Se fija Vitest 4.1.x en todo el monorepo.

## Cloudflare (verificado en documentación oficial el 2026-10-29)

Fuente: informe de `documentation-researcher` (URLs en cada punto).

- **`@cloudflare/vitest-pool-workers` está deprecado** (npm: "renamed to @cloudflare/vitest-plugin"). Se usa **`@cloudflare/vitest-plugin` 1.4.x**, con la misma API. Desde 0.13 ya no existe `defineWorkersConfig`: se usa el plugin `cloudflareTest()` dentro de `defineConfig` de `vitest/config`. `isolatedStorage` y `singleWorker` ya no existen (aislamiento por archivo). `SELF`/`env` de `cloudflare:test` están deprecados: usar `import { env, exports } from 'cloudflare:workers'` y `exports.default.fetch()`. `exports.default.fetch` no sirve assets. Migraciones en pruebas: `readD1Migrations(dir)` + `applyD1Migrations(env.DB, env.TEST_MIGRATIONS)` en un `setupFiles`. https://developers.cloudflare.com/workers/testing/vitest-integration/
- **Cobertura en el pool de Workers: solo istanbul** (v8 no funciona). Hay reportes de cobertura 0 % con istanbul; se verifica en la Fase 0.
- **Rate Limiting**: clave `ratelimits` en `wrangler.jsonc` (`name`, `namespace_id` string numérica, `simple: { limit, period }`), `period` solo 10 o 60. `const { success } = await env.LOGIN_LIMITER.limit({ key })`. Aproximado y por ubicación. https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/
- **Static Assets**: `run_worker_first` acepta un array de patrones (`["/api/*"]`) y se combina con `not_found_handling: "single-page-application"`. Las respuestas servidas directamente desde assets **no pasan por el Worker**, así que no llevan las cabeceras que pone Hono: hay que cubrirlas con un `_headers` en el build o con `run_worker_first: true`.
- **Entornos**: `vars`, KV, R2, etc. no se heredan; `triggers`, `observability` y `assets` sí. Se repiten todos los bindings en cada entorno por regla general.
- **D1**: `batch()` atómico y secuencial; 100 parámetros enlazados por sentencia; 1000 consultas por invocación en Paid (un batch cuenta como una); FK siempre activas; `PRAGMA defer_foreign_keys = on` dentro de migraciones. `migrations_pattern` existe y debe empezar por `migrations_dir`.
- **PBKDF2**: workerd define `DEFAULT_MAX_PBKDF2_ITERATIONS = 100000` y lanza `DOMNotSupportedError` por encima. Los docs de Web Crypto no lo mencionan. https://github.com/cloudflare/workerd/blob/main/src/workerd/io/limit-enforcer.h
- **Drizzle**: la documentación actual describe el formato de carpetas de drizzle-kit v1; con 0.31.x se verifica el formato real al generar. `drizzle-kit migrate/push` con `d1-http` van contra D1 remota: **prohibidos**; se aplica con `wrangler d1 migrations apply DB --local`. Para triggers: `drizzle-kit generate --custom --name triggers` (queda en el journal).
- **Hono**: `secureHeaders` con `contentSecurityPolicy`; `@hono/zod-validator` 0.9 acepta Zod 4; el hook debe devolver una `Response` para reemplazar el 400 por defecto.

## React Router 7 en Vitest

- En Vitest, `react-router` se resolvía como CommonJS y `react-router/dom` como ESM: quedaban dos contextos de router y fallaba `useRouteError`. Solución en `apps/web`: usar el `RouterProvider` de `react-router` pasándole `flushSync` de `react-dom` (lo mismo que hace internamente `react-router/dom`).

## Wrangler en Windows y en el pool de pruebas

- `wrangler dev` lanza `workerd.exe` como proceso nieto: para detenerlo hace falta matar el árbol (`taskkill /PID <pid> /T /F`). `scripts/dev.mjs` lo hace; en POSIX usa `detached` y mata el grupo de procesos.
- `wrangler d1 migrations apply --local` pide confirmación; sin TTY usa "fallback value: yes". Sin migraciones sale con código 0.
- `readD1Migrations('ruta')` resuelve rutas relativas desde el `cwd` (pnpm ejecuta los scripts en la carpeta del paquete).
- `secrets.required` en `wrangler.jsonc` (no se hereda: se repite por entorno) tipa los secretos en `wrangler types` sin leer `.dev.vars` y hace que `wrangler dev` avise si faltan.
- El binding `ratelimits` funciona en el pool de Vitest: 5 llamadas pasan y la sexta se bloquea.
- La cobertura istanbul **sí** funciona con `@cloudflare/vitest-plugin` 1.4.11 y Vitest 4.1.12 (no da 0 %).
- `vitest.config.mjs` (no `.ts`) en el worker: una config en TypeScript arrastra `@types/node` al programa de `src/` y permitiría usar APIs de Node sin error de tipos.
- Wrangler detecta que lo ejecuta un agente y anuncia una "Local Explorer API" en `/cdn-cgi/local/explorer/api` (solo local).
- `vite-plugin-pwa` con `injectRegister: 'inline'` rompería la CSP `script-src 'self'`: usar `'script'` o `virtual:pwa-register`.

## Drizzle y migraciones D1 (verificado en la tarea 1.1)

- drizzle-kit 0.31.11 genera archivos planos `NNNN_nombre.sql` más `meta/_journal.json` y `meta/NNNN_snapshot.json` (sin carpetas). `--custom` también genera snapshot. Wrangler y `readD1Migrations` solo leen los `.sql` del nivel superior: no hace falta `migrations_pattern`.
- drizzle-kit reescribe `migrations/meta/*.json` con tabulaciones en cada `db:generate`: esa carpeta está en `.prettierignore`.
- Wrangler (y `readD1Migrations`) separa sentencias como `sqlite3_complete`: entiende `CREATE TRIGGER ... BEGIN ... END;` y trata `--> statement-breakpoint` como comentario. Dentro del cuerpo de un trigger no debe aparecer `END;` salvo al final.
- SQLite no documenta el orden de disparo de varios triggers sobre la misma sentencia: si dos abortan, el mensaje que gana no es determinista.
- Errores de D1 por trigger: `D1_ERROR: <mensaje del RAISE>: SQLITE_CONSTRAINT (extended: SQLITE_CONSTRAINT_TRIGGER)`. Los CHECK fallidos incluyen el nombre de la restricción.
- `notnull` es palabra reservada en SQLite: no sirve como alias.
- En el pool de Workers no hay `fs`: las pruebas que necesitan leer archivos del repo reciben el contenido como binding generado en `vitest.config.mjs` (igual que `TEST_MIGRATIONS`).

## Workers (runtime)

- `crypto.getRandomValues` en workerd acepta como máximo 64 KiB por llamada.
- D1 rechaza `sqlite_version()` ("not authorized"). Los errores de FOREIGN KEY de D1 no indican tabla ni columna.
- En D1, `LIKE ?` con patrones largos construidos a partir de UUID o correos falló con "LIKE or GLOB pattern too complex"; usar `instr()` o rangos.
- En D1, `meta.changes` de una sentencia **incluye las filas que escriben sus triggers** (un INSERT en `validations` que dispara `validations_aplica_decision` devuelve `changes = 2`). Desde B11 (correcciones v1.1), aprobar y rechazar ya no dependen de ese conteo: verifican el resultado con una lectura en el mismo batch (`filasEsperadas` en `dominio/plan.ts`).

## R2 y streams en workerd (tarea 6.1)

- El `DecompressionStream` de workerd rechaza un gzip de varios miembros ("Trailing bytes after end of compressed data"); `zlib` de Node y `gunzip` sí lo leen completo. El manifest del backup trae `segmentos_gzip` para descomprimir por miembros en workerd.
- Miniflare (como R2) exige en multipart partes de al menos 5 MiB y del mismo tamaño, salvo la última.
- `crypto.DigestStream` está disponible en workerd y en el pool de pruebas.

## PWA (tarea 4.2)

- Con `injectManifest`, vite-plugin-pwa agrega los íconos del manifest al precache además de `globPatterns` (salían duplicados): `includeManifestIcons: false`.
- `lib.webworker` choca con `lib.dom`: el Service Worker tiene su propio `tsconfig` (`apps/web/src/pwa/sw/tsconfig.json`).
- Los comentarios XML de un SVG no pueden contener `--`: sharp/librsvg falla al rasterizarlo.
- `browser-image-compression` descarga por defecto su código de Web Worker desde `cdn.jsdelivr.net`: rompe la CSP `'self'` y no funciona sin conexión. Usar siempre `useWebWorker: false`.

## Hooks de Claude Code (sesión de correcciones v1.1)

- Si la sesión principal corre con un agente (`--agent` o `"agent"` en `settings.json`), la entrada de los hooks trae `agent_type` también en la sesión principal (https://code.claude.com/docs/en/hooks, campos comunes). Para distinguir un subagente hay que usar `agent_id`, no `agent_type`. Ver `docs/BLOQUEO.md`.

## AUTOINCREMENT y conflictos ignorados (N2)

- En SQLite (3.53.1 de Node 24) y en la D1 local, un `INSERT` que se omite por `ON CONFLICT DO NOTHING` u `OR IGNORE` **hace avanzar igual** `sqlite_sequence` en una tabla AUTOINCREMENT. En cambio, un fallo por CHECK, por trigger (`RAISE(ABORT)`) o por rollback de la transacción no lo hace avanzar. En `audit_log`, ese avance abre un hueco en `seq`, y `audit_log_seq_sin_saltos` rechaza toda auditoría posterior. Las inserciones idempotentes en `audit_log` usan `INSERT … SELECT … WHERE NOT EXISTS`. Lo protege `apps/worker/test/correcciones-n2-autoincrement.test.ts`.

## Backup acotado por bytes y restauración (M3 y M4, ADR 0020 y 0021)

- `octet_length(x)` está disponible en la D1 local de workerd (verificado con `wrangler d1 execute --local`: `octet_length('ñ') = 2`, `octet_length(12345) = 5`, `octet_length(NULL) = NULL`). `sqlite_version()` no se puede consultar en D1 ("not authorized"), así que la versión de SQLite no se verifica por SQL. Queda por confirmar en la D1 remota: si `octet_length` no existiera allí, el respaldo es `length(CAST(col AS BLOB))` (la ventana adaptativa acota igual lo que lee SQLite).
- Las funciones de ventana (`SUM(...) OVER (ORDER BY ... ROWS UNBOUNDED PRECEDING)`, `COUNT(*) OVER ()`) funcionan en la D1 local.
- **D1 admite como mucho 5 términos en un SELECT compuesto** (`UNION ALL`): con 6 falla con "too many terms in compound SELECT". Una lista `VALUES` larga (40 filas o más) sí funciona. Las consultas de verificación de la restauración van una por tabla por eso.
- `PRAGMA foreign_key_check` y la lectura de `sqlite_sequence` funcionan en la D1 local.
- `wrangler d1 execute --local --file` con `CREATE TRIGGER … BEGIN … END;` funciona, y se comportó de forma **atómica**: un archivo que falla a mitad (la guardia de `restauracion.sql`) no dejó ningún cambio (ni la tabla de la guardia). No se verificó contra la D1 remota (prohibido): el procedimiento de §9.2 asume lo peor y manda descartar la base si falla.
- `sqlite_master.sql` de un trigger es el texto del `CREATE TRIGGER` tal como está en la migración (desde `CREATE` hasta `END`, sin el `;` ni los comentarios previos): `triggersDeMigraciones` lo reproduce exactamente (lo comprueba `fase6-restauracion.test.ts`).
- Límite de tamaño de sentencia: el script de restauración parte los `INSERT` en 90 000 bytes como mucho (el límite documentado de D1 es de 100 KB por sentencia). No se verificó contra la D1 remota.
- workerd local (Miniflare y el pool de Vitest) no aplica el límite de 128 MB de memoria de producción: la cota de memoria del backup se prueba con el medidor `observarPagina`, no con el runtime.
- En Windows, `spawnSync('npx', [...], { shell: true })` no cita los argumentos: un `--command` con espacios hay que pasarlo entre comillas.

## Restauración: revisión de esquema R-01 a R-10

- **Node 24 no admite strings de más de ~512 MiB** (`buffer.constants.MAX_STRING_LENGTH` = 536 870 888). El CLI anterior (`gunzipSync(...).toString()` y el SQL armado en un solo texto) fallaba con "Cannot create a string longer than 0x1fffffe8 characters" en un backup sintético con `audit_log` de 597 MiB sin comprimir (320 006 filas). El CLI actual lee cada NDJSON con `zlib.createGunzip()` + `readline` y escribe con `fs.createWriteStream` (contrapresión con `drain`). Con el mismo backup terminó en 9,2 s, con un pico de RSS de 288 MiB y `--max-old-space-size=1024`, y escribió 663 MiB de SQL.
- `zlib.createGunzip()` lee los gzip de varios miembros completos.
- En la D1 local, `pragma_foreign_key_check` (función de tabla) y un `WITH … SELECT` dentro de `NOT EXISTS (…)` funcionan: así la verificación puede fallar sola dentro de un `INSERT … SELECT NOT EXISTS (…)` (R-02). Un archivo `--file` local que falla por el `CHECK` no deja la tabla auxiliar.
- R-06: en remoto, si `wrangler d1 execute --file` es atómico y si devuelve las filas de un `SELECT` (workers-sdk #6088) **no está verificado**. Por eso la verificación aborta sola, y ante cualquier fallo de `restauracion.sql` la base se descarta.
- R-03: si D1 no tiene `octet_length`, el error es "no such function: …". El backup lo detecta una vez por invocación, pasa a `length(CAST(col AS BLOB))` y registra `backup_sin_octet_length`.
- R-07: el trigger `settings_insercion_valida` (migración 0008) solo admite las claves conocidas de `settings`. Una migración que agregue una clave debe recrearlo antes, y actualizar `CLAVES_SETTINGS_SEMBRADAS` en `scripts/restauracion-nucleo.mjs`, porque la guardia de la restauración exige exactamente las claves sembradas.

## Node 25+ y `localStorage` en las pruebas web (sesión v2, 2026-11-15)

- Node 25 y posteriores activan Web Storage experimental y exponen un `localStorage` global que, sin `--localstorage-file`, vale `undefined` y tapa el de jsdom: `src/auth/sesion.test.ts` fallaba con `Cannot read properties of undefined (reading 'clear')` (32 pruebas) en el PC del equipo, que tiene Node 26.
- Arreglo: `apps/web/vitest.config.ts` pasa `execArgv: ['--no-experimental-webstorage']` a los workers de Vitest. La bandera existe desde Node 22, así que también vale con Node 24 (`.nvmrc`, CI).

## D1: reconstruir una tabla padre con filas hijas (F1.1, migración 0010)

- Con `PRAGMA defer_foreign_keys = on`, SQLite lleva un **contador** de violaciones de FK diferidas. El `DROP TABLE` de la tabla padre (borrado implícito) lo sube por cada fila hija que la referencia, y solo un `INSERT` en la tabla padre **ya con su nombre definitivo** lo vuelve a bajar. El orden de drizzle-kit (copiar a `__new_T`, `DROP T`, `RENAME`) deja el contador en positivo y el `COMMIT` falla en cuanto hay filas hijas; en Miniflare/workerd el fallo sale como `Error: internal error; reference = …` (no como `FOREIGN KEY constraint failed`).
- Procedimiento que sí funciona: copia auxiliar (`CREATE TABLE __copia_T AS SELECT * FROM T`), `DROP TABLE T`, `CREATE TABLE __new_T …`, `ALTER TABLE __new_T RENAME TO T`, `INSERT INTO T SELECT … FROM __copia_T`, `DROP TABLE __copia_T`. La prueba estática de `integridad-esquema.test.ts` admite el `DROP` de una tabla creada antes en la misma migración.
- `applyD1Migrations` (vitest-plugin) ejecuta cada migración en un solo `batch` (una transacción): el `PRAGMA` aplica a toda la migración.

## Pruebas web intermitentes bajo carga (Windows, Node 26)

- Síntoma: la suite web completa fallaba en 2 a 6 pruebas distintas por corrida (esperas `findBy*`/`waitFor` agotadas), todas verdes al correr solas.
- Causa: demasiados workers jsdom en paralelo (un worker por núcleo) con carga en frío de React Router, Dexie en memoria y el contrato de shared; las esperas de Testing Library (5 s) se agotaban por CPU, no por lógica.
- Arreglo: `maxWorkers: 4` y `testTimeout: 15_000` en `apps/web/vitest.config.ts`, y `asyncUtilTimeout: 15000` en `apps/web/src/test/setup.ts`. Ninguna aserción cambió; una espera que nunca se cumple sigue fallando.

## jsdom + fake-indexeddb: filas con `ArrayBuffer` (F3.2)

Reescribir una fila que contiene un `ArrayBuffer` con `Dexie.modify` o `put` la vuelve a clonar; después `crypto.subtle.digest` sobre ese buffer falla con `TypeError` y la subida lo trata como error de red. Para adelantar el backoff de una foto en pruebas, usa el `ahora` inyectable del motor, no `modify`.
