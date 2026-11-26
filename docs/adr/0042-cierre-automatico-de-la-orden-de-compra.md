# ADR 0042 — Cierre automático de la orden de compra

- Estado: aceptado
- Fecha: 2026-11-26
- Fase: v2.1 (A5)
- Relacionadas: ADR 0037 (órdenes de compra y asignaciones), ADR 0036 (cierre de órdenes de producción).

## Contexto

El usuario asignó piezas recibidas a una orden de compra de cliente y pidió que, al tener asignado todo lo que el cliente pidió, la orden de compra pase sola a cerrada, con estados visibles Abierta, Parcial y Cerrada.

## Opciones consideradas

1. Estado solo derivado (sin columna): no permite cerrar "de verdad" ni auditar el cierre.
2. Trigger SQL que cierra solo: el cierre quedaría sin su fila de auditoría en el mismo batch.
3. **Columna `estado` (`abierta`/`cerrada`) y `cerrada_at`**, con sentencias condicionales de cierre y de reapertura al final del batch de la asignación o de la corrección, y triggers de validación como red de seguridad.

## Decisión

Opción 3, igual que el cierre de órdenes de producción (ADR 0036). `purchase_orders.estado` y `cerrada_at` (migración `0013`, CHECK de columna). "Parcial" se deriva (hay asignaciones y no está cerrada) y se calcula en la lista, el detalle y los indicadores. `sentenciasEstadoOrdenCompra` cierra la orden si todas sus líneas tienen asignada exactamente la cantidad pedida y la reabre si volvió a faltar; se agrega al final del batch de `POST /allocations` y de `POST /corrections` (líneas y asignaciones), cada una con su auditoría (`orden_compra.cerrar` y `orden_compra.reabrir`) condicionada a su propia marca de escritura. Triggers de la `0014`: transiciones válidas, `ORDEN_COMPRA_INCOMPLETA` al cerrar sin completar, `ORDEN_COMPRA_COMPLETA` al reabrir una completa y `ORDEN_COMPRA_CERRADA` al asignar a una cerrada. El tope por línea ya existía (`ASIGNACION_EXCEDE_LINEA`). Filtro `estado` en `GET /purchase-orders`.

## Consecuencias

- Dos asignaciones simultáneas que completan la misma línea no pueden pasarse (los batches de D1 se serializan y el trigger evalúa la suma real): una entra y la otra recibe 409; si caben ambas, se cierra una sola vez (prueba determinista).
- Una orden cerrada responde `ORDEN_COMPRA_CERRADA`; una corrección del administrador que deja faltante la reabre sola.
- Las órdenes existentes quedan `abierta` y se cierran con el siguiente cambio que las complete (no hay cierre retroactivo).

## Cómo revertir

Ignorar la columna `estado` (todas `abierta`) y quitar las sentencias de `ordenes-compra.ts`; los triggers de la `0014` se pueden eliminar con una migración nueva (no se borran los de inmutabilidad).
