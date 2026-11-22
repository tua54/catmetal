# Revisión de seguridad v2 (producción por etapas)

- Fecha: 2026-11-22. Rama `feat/v2-produccion-etapas` (tags `v2-fase-0` a `v2-fase-6`).
- Revisor: `general-purpose` en rol `security-reviewer`, solo lectura (corrió `pnpm audit --prod` y dos reproducciones fuera del repo).
- **Veredicto: aprobar con cambios.** Sin críticos. Un hallazgo alto (disponibilidad) y uno medio, ambos corregidos con prueba de regresión (`apps/worker/test/v2-seguridad-revision.test.ts`). Autenticación, sesión y cabeceras no cambiaron respecto a la v1 (`git diff main..HEAD` no toca `auth/`, `rutas/auth.ts` ni `cabeceras.ts`).

## Hallazgos

| Id | Sev. | Componente | Estado |
|---|---|---|---|
| S-v2-01 | Alta (disponibilidad) | `dominio/ordenes-produccion.ts` (`saldosDe`), `rutas/tablero.ts` | **Corregido** |
| S-v2-02 | Media | `detalleOrdenProduccion`, `rutas/fotos-novedad-etapa.ts` | **Corregido** |
| S-v2-03 | Baja | `hono` 4.13.14 (5 avisos moderados/bajos) | **Corregido** (ADR 0040, `hono` 4.13.16; `pnpm audit --prod` limpio) |
| S-v2-04 | Baja | `PUT /incident-photos/:id` distingue "no existe" de "no es tuya" | Aceptado: ids UUID v7 de 74 bits aleatorios, no enumerables en la práctica |
| S-v2-05 | Baja | La foto de una novedad puede subirse después de la decisión del administrador | Aceptado: diseño offline (AR-15); sha256 y tamaño ya declarados; la cola marca `falta_foto` |
| S-v2-06 | Info (heredado de la v1) | El backup incluye `password_hash`, `token_hash` y las claves de R2 | Riesgo aceptado y documentado en `docs/despliegue.md` §13.5 |
| S-v2-07 | Baja | Un `inicio` repetido devuelve el reporte de otro supervisor (AR-10a) | Aceptado: solo expone un id y una hora a quien ya ve la orden |

### S-v2-01 — el tablero fallaba con más de 100 órdenes abiertas
`GET /plant/board` pide hasta `MAX_ORDENES_TABLERO` (500) y `saldosDe` enlazaba un parámetro por orden; D1 admite 100 por sentencia, así que la orden abierta número 101 hacía responder 500 a todas las tablets (los reportes ya encolados seguían subiendo por `/sync/push`). **Corrección:** los ids van como un solo parámetro JSON (`json_each`), como en importación e indicadores. **Prueba:** 150 órdenes abiertas, el tablero responde 200 con todos los saldos (falló antes con `too many SQL variables`).

### S-v2-02 — novedades y fotos ajenas visibles entre supervisores
`GET /mfg-orders/:id` y `GET /incident-photos/:id` exigían solo `produccion.ver`, contradiciendo la cola (`soloMias`): un supervisor podía leer el texto y descargar las fotos de las novedades de otro. **Decisión (política conservadora):** el supervisor ve solo las novedades y fotos que reportó; coordinador y administrador ven todo; los saldos y reportes siguen siendo de todos (se necesitan para reportar). La foto ajena responde 404 como si no existiera. **Prueba:** el otro supervisor no ve el texto ni el id de la foto y recibe 404 al descargarla; autor, coordinador y administrador sí la ven.

### S-v2-03 — avisos de `hono`
Ninguno explotable aquí (no se usa `hono/csrf`, `validator('form')`, `hono/css` ni `mount()`; el aviso del RegExpRouter con fin de línea codificado no se reprodujo y todas las rutas exigen sesión e ids UUID v7). Se actualizó igualmente a 4.13.16 (ADR 0040). `fflate` 0.8.3 no tiene avisos.

## Comprobado y correcto (según el revisor)

- **Autorización**: todas las rutas v2 pasan por `autenticar` y `requierePermiso` o una validación de dominio equivalente; matriz exacta por rol; el rol se lee de D1 en cada petición (el JWT no lleva rol) y el CHECK `users_rol_valido` impide que `jefe` sobreviva; AR-12 por etapa (reportar solo etapas productivas, recepción solo con `recepcion.registrar`, corregir solo el autor, también por trigger); no autoaprobación y decisor admin activo en dominio y en SQL; cola y tablero acotados por autor para el supervisor; subidas de foto y PDF comprueban autoría o permiso antes de leer el cuerpo.
- **Integridad y concurrencia**: triggers `*_no_delete` en todas las tablas nuevas y ningún `DELETE` en el dominio; UNIQUE parciales (suborden por novedad, corrección por rechazada, un inicio por orden y etapa, código de orden); marcas de escritura (ADR 0028) en auditorías y dependientes; idempotencia de reportes, recepción y `/sync/push`; correcciones con trigger por (entidad, campo) sin SQL dinámico y `CORRECCION_DESACTUALIZADA`; importación por conjuntos con parámetros enlazados y conflicto por versión; migración 0010 sin cascadas (FK `no action`).
- **Entradas no confiables**: lector XLSX (64 entradas, tamaño declarado, razón de compresión, rutas con `..`, total descomprimido, `<!ENTITY` rechazado, `DOMParser`, sin evaluar fórmulas; un ZIP de 200 MiB con el directorio central falseado no se expandió) y revalidación completa en el servidor; PDF (`%PDF-`, `Content-Type` exacto, tamaño y sha256 declarados, 10 MB en streaming, clave derivada en el servidor, descarga como `attachment` con `nosniff`); fotos (magic bytes, sha256, 5 MB en streaming); CSV con neutralización de fórmulas y nombre de archivo de lista cerrada; SQL v2 sin datos concatenados y `LIKE` con `ESCAPE`; sin `dangerouslySetInnerHTML`, `innerHTML` ni `eval` en el web.
- **Sesión, CSRF y cabeceras**: `verificarOrigen` antes de toda ruta (incluidos los PUT binarios), 426 antes de leer el cuerpo, límites de cuerpo por ruta, CSP sin `unsafe-inline`, HSTS, `X-Frame-Options`, `no-store` en la API.
- **Offline y cliente**: `tablero_planta` y las evidencias por `user_id`, borrado transaccional por usuario, sin tokens en `localStorage`, caché de consultas vaciada al cambiar de usuario; el outbox acepta solo tres tipos de mutación v2 y el servidor revalida el rol en cada una.
- **Datos y R2**: ninguna ruta expone `storage_key` ni `pdf_storage_key`; el Worker nunca borra objetos (B4); logs con ids, sin datos personales.
- **Ficheros sensibles**: `git ls-files` solo contiene las muestras anonimizadas de `docs/referencia/v2/muestras/`; los originales con datos reales están ignorados y no aparecen en ningún commit; `.dev.vars` ignorado y `.dev.vars.example` solo con nombres.
