# ADR 0056 — Aprobación del inventario por el coordinador

Estado: aceptado · v3

## Contexto
Las piezas de una colada cerrada entran como "pendiente de aprobación"; el coordinador las aprueba, las manda a reproceso (solo costo) o las rechaza (pérdida definitiva).

## Opciones consideradas
1) Estados en la fila del renglón. 2) Tabla insert-only `pour_decisions` y estado derivado.

## Decisión
Opción 2: cada decisión (`aprobar`, `reproceso`, `rechazo`, `recuperar`, `reproceso_a_rechazo`) es una fila inmutable con el costo por kg vigente en la fecha de la colada. Triggers: la suma decidida ≤ buenas; recuperar y pasar a rechazo ≤ lo que está en reproceso; solo se decide una colada cerrada; el rechazo es definitivo. Nada pendiente se asigna a la orden de compra (trigger `INVENTARIO_NO_APROBADO`).

## Consecuencias
Devolver una colada solo es posible sin decisiones aplicadas.

## Cómo revertir
No aplica: las filas no se borran.
