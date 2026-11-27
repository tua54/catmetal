# ADR 0050 — El PDF de la orden de compra debe estar subido para asignar

- Estado: aceptado
- Fecha: 2026-11-27
- Fase: v2.2 (B5)
- Enmienda: ADR 0043 y el supuesto P40 de la v2.1.

## Contexto

La v2.1 exigía el PDF **declarado**; si la subida fallaba, se aceptaban asignaciones sin archivo. El cliente confirmó que debe estar efectivamente subido.

## Decisión

El trigger `po_allocations_orden_compra_habilitada` y el dominio exigen `pdf_subido = 1` (no solo `pdf_storage_key`). Mismo código `ORDEN_COMPRA_SIN_PDF`, con el mensaje "El PDF aún no está subido". La pantalla ofrece "Adjuntar PDF" (reintentar la subida) y bloquea la asignación hasta entonces. P40 queda resuelto.

## Consecuencias

Una orden de compra cuya subida falló no admite asignaciones hasta reintentar. Las asignaciones ya hechas no cambian.

## Cómo revertir

Volver a comprobar solo `pdf_storage_key IS NULL` en el trigger y el dominio.
