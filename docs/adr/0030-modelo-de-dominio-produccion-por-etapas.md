# ADR 0030 — Modelo de dominio de la producción por etapas

- Estado: aceptado (con la revisión de arquitectura de F0, ver la sección "Revisión")
- Fecha: 2026-11-15
- Fase: v2 (F0)
- Enmendado por: ADR 0038 (ajustes tras la revisión de arquitectura; prevalece donde difiera).
- Relacionadas: 0031 (roles), 0032 (rutas y etapas), 0033 (ciclo de la novedad), 0034 (sync), 0035 (importaciones), 0036 (cierre), 0037 (correcciones y órdenes de compra). Reutiliza ADR 0006 (triggers en migración propia), 0010 (auditoría en el mismo batch) y 0028 (marca de escritura).

## Contexto

La v2 (`docs/referencia/v2/PROMPT-V2.md` §1) cambia el centro del sistema: ya no es el consumo de materia prima sino el **avance de cada orden de producción por sus etapas**, con piezas buenas, piezas rechazadas o con novedad, aprobación del administrador, subórdenes automáticas, recepción, órdenes de compra y asignación. Las cantidades son **piezas enteras**. Las invariantes deben vivir en el servidor y, donde se pueda, en SQL:

1. Conservación por etapa: entradas = buenas + con novedad (detenidas) + en proceso.
2. Ninguna etapa usa más de lo entregado por la anterior.
3. Asignaciones a órdenes de compra ≤ piezas recibidas.
4. Cierre solo si la orden está completa y sin novedades pendientes.

El módulo de consumo de materia prima (`production_orders`, `consumptions`…) se conserva y sale del flujo principal.

## Opciones consideradas

1. **Reutilizar `production_orders`** del módulo de consumo, agregando columnas. Se descarta: su estado (`planeada/en_proceso/finalizada/cancelada`), sus triggers de transición y su visibilidad por asignación de supervisores no encajan con la v2 (cualquier supervisor reporta cualquier etapa), y mezclar los dos ciclos de vida pondría en riesgo el módulo que debe seguir funcionando.
2. **Estado mutable por etapa** (una fila por orden y etapa con contadores que se actualizan). Simple de leer, pero cada reporte es un UPDATE concurrente sobre la misma fila, la historia queda solo en la auditoría y los reportes offline tendrían conflictos de versión.
3. **Libro de eventos inmutables + saldos derivados**. Cada reporte de etapa y cada novedad es una fila inmutable (salvo correcciones auditadas, ADR 0037); los saldos se calculan con `SUM` sobre esas filas. Los reportes offline son inserciones idempotentes por id del cliente, sin conflictos de versión. Las invariantes se comprueban con una vista de saldos en triggers.

## Decisión

Se adopta la **opción 3**. Tablas nuevas (migración `0011`, triggers y vista en `0012`, ADR 0006). Todas con `created_at`/`updated_at` ISO de 24 caracteres, `escritura_id` (ADR 0028) y trigger `_no_delete`.

| Tabla | Clave | Contenido |
|---|---|---|
| `route_steps` | (`ruta`, `etapa`) | Catálogo fijo de las 7 rutas posibles y sus pasos: `posicion`, `etapa`, `anterior` (NULL en el primer paso). Incluye el paso final `recepcion` en cada ruta. Inmutable (ADR 0032). |
| `products` | `id` UUID v7 del servidor | `codigo` único (normalizado), `cliente`, `descripcion`, `material`, `peso_kg` (REAL > 0 o NULL), `ruta_habitual`, `activo`, `version`, `creado_por`. |
| `incident_types` | `id` del servidor | Tipos de novedad: `nombre` y `nombre_normalizado` único, `exige_foto`, `activo`, `sistema` (tipo reservado "Diferencia en recepción"), `creado_por`, `version`. |
| `mfg_orders` | `id` del servidor | Orden de producción: `codigo` (codificación/lote) único, `product_id` y **copia** de los datos del producto (`producto_codigo`, `producto_cliente`, `producto_descripcion`, `producto_material`, `producto_peso_kg`), `cantidad` (entero > 0), `fecha_entrega` (`AAAA-MM-DD`), `ruta`, `parent_id` y `raiz_id` (subórdenes), `origen_novedad_id` (único), `estado` (`abierta`/`cerrada`), `cerrada_at`, `creada_por`, `version`. |
| `stage_reports` | `id` UUID v7 del cliente | Evento de etapa: `order_id`, `etapa`, `tipo` (`inicio`/`avance`), `buenas` (entero ≥ 0), `fin` (0/1), `reportado_por`, `client_created_at`, `server_received_at`. Un solo `inicio` por (orden, etapa). |
| `stage_incidents` | `id` UUID v7 del cliente | Novedad o rechazo: `order_id`, `etapa`, `tipo_id`, `cantidad` de piezas detenidas (entero ≥ 0; 0 = novedad informativa), `descripcion`, `estado` (`pendiente`/`aprobada`/`rechazada`/`corregida`), `corrige_a` (único), `reponer_desde_inicio`, `decidida_por`, `decidida_at`, `motivo_decision`, `reportado_por`, `client_created_at`, `server_received_at`, `version` (ADR 0033). |
| `incident_photos` | `id` del cliente | Fotos de una novedad de etapa: mismo contrato que `evidences` (mime JPEG/PNG/WebP, ≤ 5 MiB, `sha256`, `storage_key` único, `subido` 0→1). |
| `purchase_orders`, `purchase_order_lines`, `po_allocations` | `id` del servidor | Órdenes de compra de clientes, sus líneas y la asignación de piezas recibidas (ADR 0037). |
| `corrections` | `id` del servidor | Correcciones auditadas del administrador (ADR 0037). |
| `import_batches`, `import_rows` | `id` del servidor | Importación de productos (ADR 0035). |

**Saldos derivados.** Vista `stage_balance(order_id, etapa, posicion, entradas, buenas, detenidas, en_proceso)`:

- `entradas`: la `cantidad` de la orden si el paso no tiene `anterior`; si no, la suma de `buenas` de la etapa anterior de la ruta de esa orden.
- `buenas`: suma de `stage_reports.buenas` de la etapa.
- `detenidas`: suma de `stage_incidents.cantidad` de la etapa con `estado` en (`pendiente`, `aprobada`, `rechazada`). Las `corregida` no cuentan: su reemplazo (`corrige_a`) toma esas piezas.
- `en_proceso` = `entradas − buenas − detenidas`.

La recepción es el último paso de toda ruta (ADR 0032): sus `buenas` son las **piezas recibidas**, y su `detenidas` la diferencia o las novedades al recibir.

**Invariantes en SQL** (triggers de `0012`; el servidor las comprueba antes, para responder con un código claro, y el trigger es la defensa en profundidad):

1. Conservación (1 y 2): después de cada INSERT o UPDATE de cantidades en `stage_reports`, `stage_incidents` y `mfg_orders.cantidad`, ninguna fila de `stage_balance` de esa orden puede tener `en_proceso < 0` (`RAISE(ABORT, 'CONSERVACION_ETAPA')`). Como el chequeo recorre todas las etapas de la orden, también impide bajar las `buenas` de una etapa por debajo de lo que ya usó la siguiente.
2. Asignaciones (3): `po_allocations` no puede superar las piezas recibidas de la orden ni la cantidad de la línea (ADR 0037).
3. Cierre (4): `mfg_orders.estado` solo pasa a `cerrada` si la orden está completa y sin novedades abiertas y todas sus subórdenes están cerradas (ADR 0036). `cerrada` es terminal.
4. Inicio (R5): un `inicio` exige `entradas > 0`.
5. Inmutabilidad: `stage_reports`, `incident_photos` (salvo `subido`), `po_allocations`, `purchase_order_lines`, `corrections`, `route_steps` sin UPDATE, salvo las columnas que habilita una corrección (ADR 0037). Ruta, producto y copia del producto de `mfg_orders`, inmutables.

**Concurrencia.** Los batches de D1 son serializables. Cada escritura sigue el patrón de `dominio/plan.ts`: lectura y validación, sentencia principal condicionada y marca de escritura (ADR 0028) para la auditoría y las dependientes. Las tres carreras del prompt quedan cubiertas así: dos reportes simultáneos sobre la misma orden y etapa (el segundo choca con el trigger de conservación si ya no caben, o con el UNIQUE del `inicio`); dos asignaciones simultáneas del mismo lote (trigger de asignación); dos aprobaciones del mismo rechazo (`UPDATE … WHERE estado = 'pendiente'` como principal y `mfg_orders.origen_novedad_id` UNIQUE: **una** suborden).

**Auditoría.** Toda escritura va con su fila de `audit_log` en el mismo `db.batch()`, condicionada a la marca. Las entidades nuevas se registran en `COLUMNAS_AUDITABLES`, `COLUMNAS_BOOLEANAS` y `TABLAS_CON_MARCA`. `audit_log.order_id` (sin FK, migración 0003) guarda el id de la `mfg_order` para las entidades v2; el pull y el snapshot del módulo de consumo deben ignorar las entidades v2 (las sirve el tablero de planta, ADR 0034).

**Backup y restauración.** Las tablas nuevas se agregan a `cron/tablas.ts` y a `scripts/restauracion-nucleo.mjs` en orden hijo→padre, con `escritura_id` como columna técnica (ADR 0021).

## Consecuencias

- Las historias completas quedan en filas de negocio (no solo en `audit_log`), lo que simplifica los indicadores (ADR F6) y la sincronización offline (sin conflictos de versión en los reportes).
- Los saldos se calculan en cada lectura. Para el volumen de una planta (cientos de órdenes abiertas, decenas de eventos por orden) es barato; si crece, se puede materializar un saldo reconstruible.
- Las invariantes en triggers convierten una carrera en un error del batch (se traduce a 409 `CONFLICTO` o al código de negocio), nunca en datos inconsistentes.
- Dos tablas de "órdenes" conviven: `production_orders` (consumo) y `mfg_orders` (producción por etapas). En la interfaz, "Orden de producción" es la v2; el módulo de consumo habla de "órdenes de materia prima".

## Cómo revertir

Las migraciones 0011 y 0012 solo agregan tablas, vistas y triggers. Revertir es dejar de usar las rutas v2 y, con una migración nueva, eliminar los triggers y la vista (las tablas quedan como histórico; nunca se borran datos).
