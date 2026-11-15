# ADR 0034 — Sincronización offline de la producción por etapas

- Estado: aceptado
- Fecha: 2026-11-15
- Fase: v2 (F0)
- Enmendado por: ADR 0038 (ajustes tras la revisión de arquitectura; prevalece donde difiera).
- Relacionadas: 0005 (cursor `seq`), 0009/0016 (época), 0022 (snapshot), 0025 (presupuesto del push), 0026 (versión mínima), 0031 (versión 3).

## Contexto

Los supervisores deben registrar etapas y novedades sin conexión, con outbox e idempotencia (`PROMPT-V2.md` §3). Crear órdenes, aprobar, crear subórdenes, recibir, asignar, corregir e importar requieren conexión. El análisis previo (`docs/analisis/analisis-previo-v1.3.md` §5 y §10, R2, R6, R7) advierte que agregar una entidad al pull por cursor de `audit_log` toca 7 o más lugares y exige re-hidratar el histórico tras actualizar Dexie, y que el cliente ya es complejo.

## Opciones consideradas

1. **Integrar las entidades v2 en el pull por cursor y en el snapshot** (descriptores en `sync/entidades.ts`, Dexie v4 con una tabla por entidad, re-hidratación forzada). Máxima coherencia con la v1, pero muy caro y frágil (R2, R6, R7).
2. **Tablero de planta como foto completa + mutaciones de planta por el push existente.** El servidor sirve `GET /api/v1/plant/board`: las órdenes abiertas con el saldo de cada etapa ya calculado, los tipos de novedad activos y las novedades del propio usuario que debe corregir. El cliente guarda la foto entera en Dexie y la reemplaza en cada actualización. Las escrituras de planta viajan como mutaciones nuevas del `POST /sync/push` actual (idempotencia por `sync_mutations`, época, presupuesto y backoff ya probados).
3. **Endpoint de push aparte para la v2.** Duplicaría la idempotencia y la época.

## Decisión

Se adopta la **opción 2**. El módulo de consumo conserva su sync sin cambios; el pull y el snapshot ignoran las entidades v2.

**Mutaciones sincronizables** (nuevas en `TIPOS_MUTACION`, procesadas por el mismo comando de dominio que su ruta REST):

| Tipo | Payload | Regla de conflicto |
|---|---|---|
| `etapa.reportar` | `id` (UUID v7), `order_id`, `etapa`, `tipo` (`inicio`/`avance`), `buenas`, `fin`, `novedad?` (`id`, `tipo_id`, `cantidad`, `descripcion`, `fotos[]`), `client_created_at` | Inserción idempotente por `id`. Si ya existe con el mismo contenido: `aplicada` (idempotente). Si existe con otro contenido: `rechazada` `ID_DUPLICADO`. Si falla una invariante (`CONSERVACION_ETAPA`, `ETAPA_NO_INICIADA`, `ETAPA_ANTERIOR_NO_TERMINADA`, `ETAPA_YA_INICIADA`, `ORDEN_CERRADA`, `ETAPA_FUERA_DE_RUTA`, `FOTO_OBLIGATORIA`): `rechazada` con ese código. |
| `novedad_etapa.crear` | `id`, `order_id`, `etapa`, `tipo_id`, `cantidad`, `descripcion`, `fotos[]`, `client_created_at` | Igual. |
| `novedad_etapa.corregir` | `id` (de la novedad nueva), `corrige_a`, `tipo_id`, `cantidad`, `descripcion`, `fotos[]`, `client_created_at` | Igual; además `NOVEDAD_NO_RECHAZADA` si la original ya no está `rechazada` y `PERMISO_DENEGADO` si no es del autor. |

- **El servidor es la autoridad y nunca fusiona.** Una mutación rechazada queda visible en `/sincronizacion` con su motivo (comportamiento actual del outbox) y en el tablero como "No se pudo registrar"; el supervisor vuelve a registrar con el saldo vigente. No se pierde el dato: la mutación rechazada queda guardada en `sync_mutations` y en la tablet.
- **Orden**: el outbox envía en orden; un `avance` que depende de su `inicio` del mismo lote funciona porque el push procesa en secuencia. Si el `inicio` fue rechazado, el `avance` responde `ETAPA_NO_INICIADA`.
- **Fotos**: `incident_photos` con el mismo flujo que `evidences` (declaradas en la mutación, subidas después con `PUT /api/v1/incident-photos/:id`, mismo tope de 5 MiB y validación de tipo por contenido). La cola de subida del cliente se generaliza con el tipo de foto.
- **Vista sin conexión**: el cliente muestra la última foto del tablero más las mutaciones pendientes de su outbox aplicadas encima (solo para mostrar: suma `buenas`, resta `en_proceso`, marca la etapa como iniciada o terminada). Al volver la conexión, el motor empuja el outbox y luego descarga una foto nueva.
- **Cuándo se refresca la foto**: al iniciar sesión, al volver la conexión, después de cada push con resultados `aplicada`/`rechazada`, al entrar al tablero y cada 60 s con la pantalla visible. Tope de 500 órdenes abiertas; si hay más, la respuesta lo indica (`truncado`) y la pantalla avisa.
- **Solo online** (TanStack Query, sin outbox; la interfaz lo indica como en la desviación D6): órdenes de producción, productos, importación, tipos de novedad, decisiones del administrador, recepción, órdenes de compra, asignaciones, correcciones, indicadores.
- **Versión**: `VERSION_CLIENTE = 3` y mínima `"3"` (ADR 0031). Los códigos y tipos nuevos se agregan a la vez en `packages/shared`, que comparten cliente y servidor.
- **Dexie**: versión nueva solo aditiva con la tabla `tablero_planta` (una fila por usuario). No hace falta re-hidratación: la foto es completa.
- **Presupuesto del push** (ADR 0025): cada mutación v2 declara su costo en sentencias; una mutación con novedad y 5 fotos debe caber bajo `COSTO_MAXIMO_PASO`.

## Consecuencias

- Las tablets ven el estado de toda la planta con la frescura de la última foto; con mala señal, dos supervisores pueden reportar sobre el mismo saldo y el segundo recibe un rechazo explicado. Es la regla de conflicto aceptada: el servidor decide y nada se fusiona en silencio.
- Las dos rutas (REST y push) ejecutan el mismo comando de dominio, como en la v1.
- Crecimiento: el tablero se calcula con la vista de saldos; con 500 órdenes abiertas es una consulta agregada por petición.

## Cómo revertir

Quitar los tipos de mutación v2 del push (las mutaciones guardadas en `sync_mutations` siguen respondiendo igual) y dejar el registro de etapas solo en línea.
