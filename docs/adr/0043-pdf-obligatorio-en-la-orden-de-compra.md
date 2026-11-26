# ADR 0043 — PDF obligatorio en la orden de compra

- Estado: aceptado
- Fecha: 2026-11-26
- Fase: v2.1 (A6)
- Relacionadas: ADR 0037 y 0038 (AR-13).

## Contexto

El PDF de la orden de compra era opcional (se podía subir después). El usuario decidió que sea obligatorio. Hay órdenes anteriores, p. ej. los datos locales de prueba, sin PDF.

## Opciones consideradas

1. Exigirlo solo en la interfaz: el servidor es el que manda.
2. Migrar las existentes con un PDF falso: inventa datos.
3. **Obligatorio al crear (servidor y formulario); las existentes quedan "Falta PDF" y no admiten asignaciones hasta que el coordinador adjunte el PDF.**

## Decisión

Opción 3. `pdf` es obligatorio en `crearOrdenCompraSchema` ("Adjunte el PDF de la orden de compra."); se mantienen el tope de 10 MB, el sha256 y la firma `%PDF-`. `falta_pdf` se deriva (sin PDF declarado). `POST /purchase-orders/:id/pdf` declara tamaño y sha256 de una orden sin PDF (auditoría `orden_compra.adjuntar_pdf`, idempotente con los mismos datos, conflicto con otros) y los bytes se suben con el `PUT` existente. Solo el coordinador (`ordenes_compra.gestionar`). Asignar exige PDF declarado: `ORDEN_COMPRA_SIN_PDF` desde el dominio y desde un trigger de la `0014`. Se exige el PDF **declarado**, no el subido: la subida es el paso siguiente de la misma pantalla y se reintenta sin recrear la orden.

## Consecuencias

- Los datos locales de prueba sin PDF se ven como "Falta PDF" en la lista y el detalle (filtro `falta_pdf`).
- El seed v2 ya trae su orden de compra con PDF de muestra.
- Una orden con PDF declarado pero sin subir se muestra "PDF por subir" y admite asignaciones (supuesto registrado en `docs/preguntas-abiertas.md`, P40).

## Cómo revertir

Volver a `pdf: pdfOrdenCompraMetaSchema.nullable().default(null)` y quitar la guarda de la asignación; el trigger se elimina con una migración nueva.
