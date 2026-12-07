# ADR 0057 — Corrección de colada con aprobación del administrador

Estado: aceptado · v3

## Contexto
Dentro del mes, el supervisor puede pedir corregir una colada cerrada; el administrador ve antes y después y decide. Fuera del mes solo el administrador reabre.

## Opciones consideradas
1) Reusar `corrections` (campo a campo, solo admin). 2) Tabla `pour_corrections` con la propuesta completa.

## Decisión
Opción 2. Al aprobar, un solo batch aplica la propuesta; los triggers de inmutabilidad permiten la edición solo si existe la corrección aprobada sin aplicar. Si dejaría inventario negativo (menos buenas que lo decidido, o menos disponible que lo asignado al cliente) se bloquea con `INVENTARIO_NEGATIVO`.

## Consecuencias
Los informes usan solo datos aprobados y marcan las coladas con cambios pendientes.

## Cómo revertir
Volver a corrección campo a campo.
