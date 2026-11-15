# ADR 0037 — Correcciones auditadas, órdenes de compra con PDF y asignación de piezas

- Estado: aceptado
- Fecha: 2026-11-15
- Fase: v2 (F0)
- Enmendado por: ADR 0038 (ajustes tras la revisión de arquitectura; prevalece donde difiera).
- Relacionadas: 0024 (subida de evidencias), 0028 (marca), 0030, 0036.

## Contexto

- R11: nada se borra; el administrador corrige con registros auditados (valor anterior, valor nuevo, quién y por qué).
- R10 y supuesto 5: el coordinador confirma la recepción y reparte las piezas recibidas entre varias órdenes de compra, por cantidades, sin pasar de lo recibido.
- Las órdenes de compra llegan en PDF (ejemplo: número, fecha, cliente, descripción, cantidad, unidad, precio, fecha de envío). Se registran a mano, con el PDF adjunto en el almacenamiento privado de R2, con validación de tipo y tamaño. El precio es opcional. No hay lectura automática de PDF.

## Opciones consideradas

Correcciones:

1. **UPDATE directo con auditoría** `antes/después`. Simple, pero los triggers de inmutabilidad tendrían que permitir UPDATE sin más condición.
2. **Fila de corrección inmutable que se aplica por trigger**: el administrador inserta en `corrections` (entidad, id, campo, valor anterior, valor nuevo, motivo) y un trigger `AFTER INSERT` hace el UPDATE. Los triggers de inmutabilidad permiten cambiar esa columna solo si existe la corrección que coincide con el valor anterior y el nuevo. La corrección queda como dato de negocio, no solo en `audit_log`.

## Decisión

**Correcciones: opción 2.**

| Entidad | Campo corregible | Reglas adicionales |
|---|---|---|
| `mfg_orders` | `cantidad` | Orden abierta; conservación. |
| `mfg_orders` | `fecha_entrega` | Orden abierta. |
| `stage_reports` | `buenas` | Orden abierta; conservación en todas las etapas. |
| `stage_incidents` | `cantidad` | Novedad `pendiente` o `rechazada`; orden abierta; conservación. |
| `purchase_order_lines` | `cantidad` | ≥ lo ya asignado a la línea. |
| `po_allocations` | `cantidad` | ≥ 0 (0 anula la asignación sin borrarla); ≤ lo recibido y ≤ la línea. |

- `corrections`: `id` del servidor, `entidad`, `entidad_id`, `campo`, `valor_anterior`, `valor_nuevo` (texto), `motivo` (5 a 500 caracteres), `corregido_por` (admin activo, trigger), `order_id` (para la visibilidad y el historial), `created_at`, `escritura_id`. Inmutable.
- El trigger `AFTER INSERT` aplica el cambio con `WHERE <campo> = valor_anterior`; si no coincide (otro cambio llegó antes), aborta con `CORRECCION_DESACTUALIZADA` → 409. Así dos correcciones concurrentes del mismo dato no se pisan.
- Después del cambio, los triggers de conservación y de asignación vuelven a comprobar las invariantes, y el batch intenta cerrar la orden (ADR 0036).
- Auditoría `correccion.registrar` con `datos_antes` y `datos_despues` del campo, condicionada a la marca de la corrección.
- Las correcciones se ven en el historial de la orden y en una pantalla del administrador.

**Órdenes de compra.**

- `purchase_orders`: `numero`, `cliente`, `fecha` (`AAAA-MM-DD`), `fecha_envio` (opcional), `observaciones` (opcional), UNIQUE (`cliente`, `numero`), `creada_por`, y los metadatos del PDF: `pdf_storage_key` (UNIQUE, `ordenes-compra/<id>`), `pdf_tamano_bytes`, `pdf_sha256`, `pdf_subido` (0→1), `pdf_subido_at`.
- `purchase_order_lines`: `product_id` (del catálogo), `descripcion` (la del PDF), `cantidad` (entero > 0), `unidad` (por defecto `und`), `precio_unitario` (opcional, ≥ 0). Se crean junto con la orden de compra en un solo batch; inmutables salvo corrección.
- PDF: `PUT /api/v1/purchase-orders/:id/pdf` con el binario, en el bucket privado `EVIDENCE` (sin bucket nuevo). Validación en el servidor: `Content-Type: application/pdf`, firma `%PDF-` en los primeros bytes, tamaño ≤ 10 MiB (`MAX_PDF_ORDEN_COMPRA_BYTES`, con su propio tope de cuerpo), SHA-256 igual al declarado. Se escribe en R2 antes de marcar `pdf_subido` (ADR 0024: sin borrado). Descarga con `GET …/pdf` solo para `ordenes_compra.gestionar` y `admin`, con `Content-Disposition: attachment` y `X-Content-Type-Options: nosniff`.

**Asignaciones.**

- `po_allocations`: `line_id`, `order_id` (orden de producción u suborden), `cantidad`, `asignada_por`, `created_at`. Inmutable salvo corrección.
- Reglas (Worker y trigger `BEFORE INSERT`/`UPDATE`): el producto de la línea es el de la orden; la suma asignada de la orden ≤ sus piezas recibidas; la suma asignada de la línea ≤ su cantidad. Dos asignaciones simultáneas del mismo lote: la segunda choca con el trigger si ya no cabe (409 `ASIGNACION_EXCEDE_RECIBIDO`).
- Avance por orden de compra: asignado / pedido por línea.

## Consecuencias

- La historia de una cantidad se reconstruye con `corrections` además de `audit_log`.
- Las correcciones no abren órdenes cerradas (ADR 0036): si hiciera falta, es una pregunta abierta para el cliente (P31).
- No hay borrado: una asignación equivocada se corrige a 0.

## Cómo revertir

Quitar el trigger que aplica las correcciones y volver a UPDATE directos con auditoría; las filas de `corrections` quedan como histórico.
