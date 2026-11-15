# ADR 0032 — Rutas, etapas y reportes de etapa

- Estado: aceptado
- Fecha: 2026-11-15
- Fase: v2 (F0)
- Enmendado por: ADR 0038 (ajustes tras la revisión de arquitectura; prevalece donde difiera).
- Relacionadas: 0030 (modelo), 0033 (novedad), 0036 (cierre).

## Contexto

Etapas: fundición, mecanizado y alistamiento, en ese orden, más la recepción final del coordinador. La ruta puede saltar etapas (R2), la define el coordinador en cada orden (supuesto 1, confirmado), el producto sugiere una ruta habitual y la ruta de una orden queda fija y auditada. Cualquier supervisor reporta cualquier etapa: inicio, fin, piezas buenas y rechazadas (R3). Las buenas siguen, las rechazadas quedan detenidas (R4). Una etapa no inicia sin piezas entregadas por la anterior (R5). Una etapa puede durar días y entregar por partes (supuesto 4).

## Opciones consideradas

1. **Ruta como tabla hija `order_stages`** (una fila por etapa de la orden). Flexible, pero exige comprobar en SQL que el orden es el canónico y que no hay repetidas.
2. **Ruta como texto con lista cerrada + catálogo `route_steps`**. Solo hay 7 subconjuntos ordenados no vacíos de tres etapas. Un `CHECK (ruta IN (...))` garantiza que la ruta es válida y el catálogo da a los triggers la etapa anterior sin lógica de texto.

## Decisión

Se adopta la **opción 2**.

- Valores de `ruta` (columna `TEXT` con `CHECK`, en `mfg_orders.ruta` y `products.ruta_habitual`): `fundicion`, `mecanizado`, `alistamiento`, `fundicion,mecanizado`, `fundicion,alistamiento`, `mecanizado,alistamiento`, `fundicion,mecanizado,alistamiento`. Constante `RUTAS` en `packages/shared`.
- `route_steps(ruta, posicion, etapa, anterior)` se llena en la migración con los pasos de cada ruta **más el paso `recepcion`** al final (su `anterior` es la última etapa productiva). Es inmutable.
- `ETAPAS = ['fundicion', 'mecanizado', 'alistamiento', 'recepcion']`; las tres primeras son `ETAPAS_PRODUCTIVAS`.
- La ruta de la orden es inmutable (trigger) y se audita en `orden_produccion.crear`. La ruta habitual del producto es solo la propuesta del formulario.

**Reportes de etapa** (`stage_reports`, eventos inmutables, ADR 0030):

| Acción | Quién | Reglas |
|---|---|---|
| `inicio` | supervisor | Etapa productiva de la ruta, sin `inicio` previo (UNIQUE parcial), `entradas > 0` (R5), orden abierta. Sin cantidades. |
| `avance` | supervisor | Etapa con `inicio`. `buenas ≥ 0` y, opcionalmente, `rechazadas` con tipo y descripción (crea una novedad, ADR 0033). `buenas + rechazadas ≤ en_proceso` (conservación). Puede repetirse (entregas parciales, supuesto 4): la etapa siguiente puede iniciar con lo ya entregado. |
| `fin` | supervisor | Un `avance` con `fin = 1`. Exige que la etapa anterior esté terminada (o que no haya anterior) y que, después de este reporte, `en_proceso = 0`. |
| recepción | coordinador | Un `avance` en la etapa `recepcion` (sin `inicio` ni `fin`): `buenas` = piezas recibidas. Si recibe menos que lo entregado por la última etapa y la entrega de esa etapa está terminada, la diferencia se registra como novedad de tipo sistema "Diferencia en recepción" (supuesto 6). Puede informar otras novedades al recibir (R6). |

**Estado de una etapa** (derivado, no guardado): `pendiente` (sin `inicio`), `en_proceso` (con `inicio` y sin `fin` posterior, o con `en_proceso > 0`), `terminada` (con `fin` y `en_proceso = 0`). Si una corrección o una novedad corregida devuelve piezas a una etapa terminada, la etapa vuelve a `en_proceso` y admite nuevos `avance` y otro `fin`. Por eso no hay UNIQUE sobre `fin`.

**Tiempos** (indicadores): duración de la etapa = último `fin` − `inicio`, con la hora del dispositivo (`client_created_at`), que es la hora real del evento en planta aunque se sincronice después.

## Consecuencias

- Los triggers pueden calcular `entradas` con un `JOIN` a `route_steps`, sin parsear texto.
- Agregar una etapa nueva exige una migración que amplíe el `CHECK` y el catálogo: es un cambio de contrato deliberado.
- Una suborden usa la misma lista de rutas (ADR 0033): su ruta es un sufijo de la ruta de la orden original o la ruta completa.

## Cómo revertir

Cambiar a la opción 1 con una migración que cree `order_stages` desde `route_steps` y la ruta de cada orden; las filas de `stage_reports` no cambian.
