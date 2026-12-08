# Desviaciones respecto a la spec

Todo lo que difiere de `docs/spec.md` o quedó incompleto, con su motivo y su ADR si aplica.

| # | Fase | Desviación | Motivo | Referencia |
|---|---|---|---|---|
| D1 | 0 | Se usa `@cloudflare/vitest-plugin` 1.4.11 en lugar de `@cloudflare/vitest-pool-workers` (nombrado en la spec §2 y en `CLAUDE.md`). | El paquete original fue deprecado y renombrado (misma API, mismas D1/R2 reales locales). La última versión del original (0.23.0) no recibirá correcciones. | ADR 0001 |
| D2 | 1 | Esquema con elementos adicionales a la §4: `devices.instalacion_id`, `sync_mutations.payload_json`, `settings.sync_epoca`, `token_hash` UNIQUE, índices `refresh_tokens(familia_id)` y UNIQUE en `validations(consumption_id)` y `consumptions(corrige_a)`, `CHECK` de longitud en fechas, y triggers adicionales (autoría, versión, validación previa, reglas de validación, evidencias, órdenes terminales, `_no_delete` en más tablas). | Revisión de `software-architect`: trazabilidad física en tablet compartida, no perder mutaciones rechazadas, restauración con Time Travel, defensa en profundidad de las reglas de negocio. Ninguna relaja la spec; todas la endurecen. | ADR 0006, 0008, 0009 |
| D3 | 0–6 | El diseño se tomó de `docs/diseno/README.md` y capturas de baja resolución; el MCP de Figma no estaba disponible. | Entorno de la sesión. Medidas aproximadas; revisión visual pendiente en tablet real. | `docs/notas-plataforma.md`, ADR 0011 |
| D4 | 3 | El indicador global sin conexión y sin pendientes dice "Sin conexión · Todo sincronizado"; con pendientes cuenta elementos de la cola (registros, novedades y fotos), no solo consumos ("5 por sincronizar" para 3 consumos con 1 novedad y 1 foto). | "0 por sincronizar" se lee mal; contar elementos refleja lo que falta enviar. | `apps/web/src/sync/estado.ts` |
| D5 | 4 | WebKit (Safari) no envía la cookie `Secure` por `http://localhost`: en la E2E de WebKit una recarga completa pierde la sesión en línea (vuelve al login con el perfil de la tablet). El login offline, el SW e IndexedDB sí funcionan. Las pruebas offline completas solo corren en Chromium; WebKit corre la suite de humo. | Limitación de WebKit en HTTP local; en producción (HTTPS) no aplica. | ADR 0008, `e2e/registro-humo.spec.ts` |
| D6 | 5 | La gestión de órdenes del jefe y las pantallas de administración requieren conexión (lo indican en pantalla). La validación del jefe sí tolera cortes (S5: se encola en el outbox). | Simplicidad; S5 solo exige que la app del jefe "tolere cortes". | `apps/web/src/pages/{jefe/ordenes,admin}` |
| D7 | 6 | Lighthouse, instalabilidad y accesibilidad se midieron con Chromium de Playwright y throttling simulado en un PC de desarrollo, no en la tablet real. El workflow `ci.yml` no se ejecutó en GitHub (no hay push en la sesión). | La sesión no tiene tablets ni push. | `docs/evidencia/lighthouse/resumen.json`, `docs/pendientes-humanos.md` |
| D8 | 1–6 | Varias tareas se ejecutaron **adelantadas** respecto al orden de fases (4.1, 3.3–3.5, 4.2–4.4, 5.1–5.4, 6.1, 6.4), en paralelo y con archivos disjuntos; cada commit lleva la fase a la que pertenece. | Aprovechar el paralelismo sin bloquear dependencias. | `docs/progreso.md` |
| D9 | correcciones-v1.1 | La primera capa contra fuerza bruta (binding de Rate Limiting, clave IP + email) **se omite** cuando el login viene de un dispositivo conocido verificado (cookie `mp_dispositivo` válida para esa cuenta). En los demás casos se aplica igual que en la spec §5. | En planta todas las tablets comparten la IP pública. Con la clave IP + email, otro equipo de la planta podía agotarle el límite al usuario legítimo y violar la condición (a) de la spec §5 v2.1. El cupo propio del dispositivo en D1 (5 por 15 min) es más estricto que el del binding. | ADR 0018 |
| D10 | correcciones-v1.1 (B2) | Ventana de gracia en la rotación del refresh: si se presenta un token ya rotado y su sucesor se creó hace **30 s o menos** y sigue sin revocar, no se trata como robo. Se revoca el sucesor y se emite otro de la misma familia (`reintentarDentroDeGracia`, `apps/worker/src/auth/sesiones.ts`). Fuera de esa ventana se revoca toda la familia y se audita `sesion.reutilizacion`. | Reintentos legítimos por respuestas perdidas con mala señal en planta. La spec v2.1 §5 lo permite (≤ 30 s), siempre que esté documentado en un ADR y aquí. El robo se sigue detectando en el siguiente refresco del dueño legítimo. | ADR 0008 punto 3 |
| D11 | correcciones-v1.2 (A1) | Columna interna `escritura_id` (TEXT anulable) en 11 tablas del esquema de la §4: `users`, `refresh_tokens`, `settings`, `materials`, `production_orders`, `order_supervisors`, `order_planned_materials`, `consumptions`, `incidents`, `evidences` y `validations` (migración 0009, solo `ADD COLUMN`). No sale por la API, la sync, la auditoría ni el backup. | Condiciona cada fila de auditoría y cada escritura dependiente a que la misma sentencia hizo el cambio, sin depender de coincidencias de hora o de valores (trazabilidad de la spec §1 y §4). También sirve de testigo de concurrencia optimista (N1, N2). Endurece la spec; no relaja nada. | ADR 0028 |
| D12 | correcciones-v1.2 (A3) | `POST /api/v1/auth/logout` no exige la versión mínima del cliente. | Un cliente desactualizado siempre debe poder revocar su sesión; el logout solo reduce privilegios. | ADR 0026, enmienda 1 |

## Sesión v2 (seguimiento de producción por etapas)

Los requisitos v2 (`docs/referencia/v2/PROMPT-V2.md` §1) prevalecen sobre `docs/spec.md` en lo que cambian.

| # | Fase | Desviación | Motivo | Referencia |
|---|---|---|---|---|
| D13 | v2 F1 | El rol `jefe` desaparece. Quedan `supervisor`, `coordinador_logistica` y `admin`; la cola de validación de consumos pasa al admin y la gestión de órdenes de consumo al coordinador. La spec §3 define tres roles distintos. | R7: el administrador aprueba todo; el coordinador crea órdenes. Migración `0010_roles_v2.sql` con prueba de que ningún permiso quedó cruzado (`v2-roles-migracion.test.ts`). | ADR 0031 |
| D14 | v2 F1 | El esquema crece con las tablas de producción por etapas (migraciones `0011`/`0012`: productos, rutas, reportes y novedades de etapa, subórdenes, recepciones, órdenes de compra, asignaciones, correcciones) y triggers de conservación por etapa. La §4 de la spec no las contempla. | Alcance de la v2 (R1–R11). Invariantes también en SQL. | ADR 0030, 0032, 0033, 0036, 0037 |
| D15 | v2 F3 | La sync offline v2 añade mutaciones `etapa.reportar` y `novedad_etapa.*` y un tablero de planta; el pull y el snapshot de la v1 ignoran las entidades v2. Crear órdenes, aprobar, recibir, asignar, corregir e importar son solo en línea. | R: offline solo para supervisores. Se conserva el sync del módulo de consumo sin cambios. | ADR 0034 |
| D16 | v2 F5 | Los archivos XLSX de la importación de productos se leen en el cliente con `fflate` y un lector propio (límites de tamaño y de ZIP); el servidor valida y aplica. Dependencia nueva fijada en el lockfile. | No hay librería XLSX segura y pequeña para Workers; evita abrir ZIP en el servidor. | ADR 0035 |
| D17 | v2 F7 | Lighthouse (tablet simulada, Chromium de Playwright) audita también las pantallas v2. Igual que en D7, no se midió en la tablet real. Antes de cerrar se corrigieron desplazamientos de diseño (CLS) de las barras de pestañas y del tablero del supervisor que dejaban 6 pantallas por debajo de 90 en Performance. | Entorno de la sesión. | `docs/evidencia/v2.md` |
| D18 | v2 F7 | La suborden de una novedad aprobada es obligatoria (todo rechazo aprobado con piezas la crea, sin opción de descartar piezas). | R8; el cliente no pidió descartes. | P38 en `docs/preguntas-abiertas.md` |

## Sesión v2.1 (ajustes tras las pruebas del usuario)

| # | Fase | Desviación | Motivo | Referencia |
|---|---|---|---|---|
| D19 | v2.1 A4 | El módulo de consumo de materia prima de la v1 queda **oculto y apagado por defecto** para todos los roles (la spec §3 y la v2 lo conservaban fuera del flujo principal). Sus rutas de API responden 404 `MODULO_NO_DISPONIBLE` y la PWA no lo ofrece; no se borró nada. | Decisión del usuario tras probar la v2. | ADR 0044 |
| D20 | v2.1 A5 | La orden de compra tiene estado (`abierta`/`cerrada`, con "Parcial" derivado) y se cierra y reabre sola. El esquema de la v2 (ADR 0037) no tenía estado. | Pedido del usuario. | ADR 0042 |
| D21 | v2.1 A6 | El PDF de la orden de compra es obligatorio al crearla; las anteriores sin PDF no admiten asignaciones hasta adjuntarlo. | Decisión del usuario. | ADR 0043 |
| D22 | v2.1 A3 | Las órdenes de producción pueden tener un supervisor responsable, solo informativo (R3 no cambia). | Decisión del usuario (opción C). | ADR 0041 |

## Sesión v2.2 (eficiencia de material, ingeniería, informes del administrador)

| # | Fase | Desviación | Motivo | Referencia |
|---|---|---|---|---|
| D23 | v2.2 B1 | Tablas `heats` y `heat_orders` (coladas) con eficiencia derivada y reparto del bruto por neto. | Pedido del cliente: medir eficiencia de material. | ADR 0045 |
| D24 | v2.2 B3 | Etapa opcional `ingenieria` (primera, sin piezas, plano/modelo/molde); migración 0015 reconstruye cinco tablas. | Pedido del cliente. | ADR 0048 |
| D25 | v2.2 B2 | `mfg_orders.purchase_order_id`: el cliente de los informes sale de la orden de compra. | Rechazos por cliente. | ADR 0047 |
| D26 | v2.2 B4 | Informes solo del administrador (el coordinador pierde `indicadores.ver`). | Decisión del cliente. | ADR 0049 |
| D27 | v2.2 B5 | Asignar exige el PDF subido (resuelve P40). | Confirmado por el cliente. | ADR 0050 |
| D28 | v2.2 | `VERSION_CLIENTE` y mínima en 4; `testTimeout` del worker en 30 s. | Contrato nuevo (Ingeniería, colada). | ADR 0048 |

## Sesión v3 (la colada como centro)

| # | Fase | Desviación | Motivo | Referencia |
|---|---|---|---|---|
| D29 | v3 | La colada es el centro: las piezas buenas aprobadas cumplen las líneas del requerimiento por cascada (prioridad, fecha, antigüedad); el cumplimiento es derivado, nunca guardado. | Pedido del cliente. | ADR 0051, 0052 |
| D30 | v3 | Las etapas posteriores a la fundición quedan apagadas por defecto tras un interruptor del administrador; nada se borró. | Pedido del cliente. | ADR 0053, 0061 |
| D31 | v3 | Migraciones 0017–0019: tablas de la colada, requerimiento, devoluciones, asignaciones y salidas de etapa, solo con SQL (sin Drizzle). | Contratos nuevos. | ADR 0051, 0061 |
| D32 | v3 | Aprobación del inventario por el coordinador y correcciones de coladas con aprobación del administrador. | Pedido del cliente. | ADR 0056, 0057 |
| D33 | v3 | Devoluciones con reposición automática y cierre/reapertura de la orden de compra por la vista `po_line_entregado`. | Pedido del cliente. | ADR 0058 |

## v3.1 · D1 — Excel del requerimiento (ADR 0062)
- Idempotencia de la importación por clave natural, no por índice único.
- Consolidado diario: «malas» y «coladas» son del producto del día y se repiten en cada línea de ese producto; las buenas son las que la cascada asignó a la línea ese día.

## v3.1 · D2 — devoluciones (ADR 0063)
- Evidencia de la devolución: una sola vez; para reemplazarla hay que anular la devolución y registrar otra.
- Filtros de la lista en el cliente (máximo 500 devoluciones).

## v3.1 · D4 — informes con formato (ADR 0064)
- Filtro por producto: coladas que lo incluyen (el reparto del bruto cuenta todos los productos de la colada).
- Filtro de cliente solo en devoluciones; el filtro de clase es el de la colada.

## v3.1 · D5 — tope de operaciones R2 en `fase6-cron-continuacion`
- Medición real (backup completo, D1/R2 locales): 41 tablas → 169 operaciones de R2 (≈ 4,1 por tabla: página, relectura, progreso y manifiesto) y 44 consultas a D1.
- El tope fijo de 60 por continuación (subido en la v3 al agregar 13 tablas) pasa a calcularse: `ceil((4 × tablas + 5) / 3)`. Una prueba nueva verifica que el gasto real cabe en `4 × tablas + 5`; si una tabla nueva gasta más, falla esa prueba en vez de obligar a tocar un número.

## v3.1 · D5 — fallas halladas por los E2E (corregidas)
- `/reports/v3` y `/reports/returns` quedaban bajo el interruptor del módulo de consumo (prefijo `/reports`): con el valor por defecto (apagado) respondían 404 y la pantalla de informes no cargaba datos. Se exceptúan en `modulo-consumo.ts` con prueba de regresión (`v21-a3-a4-…`).
- Las pantallas de coladas mostraban el id del producto porque el servidor envía `codigo` y la web leía `producto_codigo`.
- Las pantallas del administrador (correcciones, coladas cerradas, informes de coladas) viven bajo `/coordinador/…` con guarda de permiso (el administrador accede); no bajo `/admin/…`.
