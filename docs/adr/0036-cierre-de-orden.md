# ADR 0036 — Cierre automático de la orden y de sus subórdenes

- Estado: aceptado
- Fecha: 2026-11-15
- Fase: v2 (F0)
- Enmendado por: ADR 0038 (ajustes tras la revisión de arquitectura; prevalece donde difiera).
- Relacionadas: 0030, 0033.

## Contexto

La orden original no se cierra hasta que ella y todas sus subórdenes terminen (R9). Se cierra sola cuando están completas (supuesto 7). Invariante: cierre solo si está completa y sin novedades pendientes.

## Opciones consideradas

1. **Estado solo derivado** (calculado en cada lectura). Sin escrituras, pero el cierre no queda como evento auditado, no hay `cerrada_at` para el cumplimiento de la fecha de entrega y cada lectura recorre el árbol.
2. **Cierre guardado por un cron.** Introduce demora y una escritura sin actor.
3. **Cierre guardado en el mismo batch de la escritura que completa la orden**, con UPDATE condicionados en SQL y un trigger que lo verifica.

## Decisión

Se adopta la **opción 3**.

**Orden completa** (sin contar subórdenes): `cantidad` = piezas recibidas (`buenas` de `recepcion`) + piezas de sus novedades `aprobada`, y no tiene novedades `pendiente` ni `rechazada` (incluidas las informativas). Por la conservación, esto implica que ninguna etapa tiene piezas en proceso.

**Orden cerrada**: completa y todas sus subórdenes directas `cerrada`. Una novedad aprobada con piezas siempre tiene su suborden (ADR 0033), así que el árbol entero tiene que terminar.

**Cuándo se intenta cerrar**: al final del batch de cada escritura que puede completar una orden (recepción, decisión de novedad, corrección), se agregan UPDATE condicionados para la orden afectada y luego para cada ancestro, de la hoja a la raíz:

```sql
UPDATE mfg_orders SET estado = 'cerrada', cerrada_at = ?, escritura_id = ?, updated_at = ?, version = version + 1
WHERE id = ? AND estado = 'abierta' AND <completa> AND NOT EXISTS (SELECT 1 FROM mfg_orders h WHERE h.parent_id = mfg_orders.id AND h.estado <> 'cerrada')
```

Como las sentencias de un batch se ejecutan en orden, cerrar la suborden permite cerrar al padre en la sentencia siguiente. Cada cierre lleva su auditoría `orden_produccion.cerrar` condicionada a su marca (ADR 0028). El actor es quien hizo la escritura que completó la orden.

**Trigger**: `mfg_orders.estado` solo pasa de `abierta` a `cerrada` si se cumple la condición (defensa en profundidad), y `cerrada` es terminal. Con la orden cerrada no se aceptan reportes, novedades ni correcciones (`ORDEN_CERRADA`), tampoco de `fecha_entrega`: queda como estaba al cerrar. Sí se aceptan asignaciones de sus piezas recibidas a órdenes de compra y correcciones de esas asignaciones.

## Consecuencias

- El cierre queda auditado, con hora, y alimenta el indicador de cumplimiento de la fecha de entrega (`cerrada_at` de la raíz frente a `fecha_entrega`).
- La profundidad del árbol de subórdenes es pequeña; el número de UPDATE por batch es la profundidad + 1.
- No hay cancelación de órdenes en la v2 (no se pidió; pregunta abierta P30).

## Cómo revertir

Quitar los UPDATE de cierre y el trigger, y calcular el estado al leer (opción 1). Las órdenes ya cerradas conservan su `cerrada_at`.
