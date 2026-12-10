# ADR 0066 · Colada en dos momentos (v3.4, H9)

Estado: aceptado (2026-12-10). Enmienda ADR 0051 (colada v3 sin conexión) y el supuesto P56.

## Contexto
En planta la carga se conoce al fundir y las piezas horas después, al desmoldar. La v3.3 exigía piezas para guardar la colada y «Continuar» (piezas) requería conexión. El cierre automático de las 03:00 cerraba aprobada una colada sin piezas.

## Opciones consideradas
1. Guardar las piezas solo en línea (`PUT /pours/:id/items`). Descartada: el supervisor trabaja sin conexión.
2. Reenviar `colada3.registrar` con las piezas. Descartada: es idempotente por id y no admite cambios.
3. Mutación nueva `colada3.piezas` (mismo comando que `PUT /pours/:id/items`) y cuerpo opcional del cierre.

## Decisión
- Opción 3. `colada3.piezas` = `{ id, renglones (1–60), observacion? }`, procesada por `editarRenglones` con su auditoría (`colada3.editar`, `colada3.renglon`, `colada3.renglon_editar`) en el mismo batch que la fila `aplicada`.
- `colada3.cerrar` y `POST /pours/:id/close` aceptan `{ sin_piezas?, observacion? }`. Sin piezas solo se cierra con `sin_piezas: true` y observación (422 `COLADA_SIN_PIEZAS`); queda aprobada sin inventario: todo el bruto es pérdida. Sin columna nueva: la observación y la auditoría (`sin_piezas: 1`) lo registran.
- El cierre automático no cierra coladas sin piezas; el indicador del día las lista (`coladas_sin_piezas`).

## Consecuencias
- Compatible con las tablets instaladas: `{ id }` sigue siendo un cierre válido y `colada3.registrar` ya admitía renglones vacíos. Una tablet vieja nunca registró coladas sin piezas, así que su cierre no choca con la regla nueva.
- Pruebas: `v3-push-colada`, `v3-api-pours`, `v3-api-informes`, `colada-dos-momentos`, `MisColadas`, `ColadaNuevaPage`.

## Cómo revertir
Quitar `colada3.piezas` de `TIPOS_MUTACION`/`mutacionSchema`/`push.ts`, volver a `cerrarPour(ctx, id)` sin cuerpo y restaurar la condición de `cerrarVencidas`. Las mutaciones `colada3.piezas` ya aplicadas quedan como ediciones de renglones auditadas.
