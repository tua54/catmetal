# ADR 0061 — Salidas de etapa, sync de la colada y cierre automático

## Contexto
La v3 (ADR 0053) deja las etapas posteriores a la fundición detrás de un interruptor. Faltaban tres piezas: qué significa «encender mecanizado», cómo viaja la colada sin conexión y cuándo se cierra sola.

## Opciones consideradas
1. Reutilizar `stage_reports` de la v2 para las salidas. Descartada: está atada a órdenes de producción, que la v3 no usa para cumplir el requerimiento.
2. Tabla nueva `stage_outputs` (migración 0019), solo inserción, con trigger de conservación.
3. Cerrar la colada solo a mano. Descartada: el pedido es que cierre al terminar el día.

## Decisión
- `stage_outputs(etapa, product_id, piezas)`: exige la etapa encendida (`ETAPA_APAGADA`) y que no salga más de lo que entró (`CONSERVACION_ETAPA`): aprobadas de fundición, o la salida de mecanizado si está encendido y la etapa es alistamiento.
- `contablesPorProducto` usa la salida de la última etapa activa; con todo apagado, las buenas aprobadas (comportamiento sin cambios).
- Mutaciones `colada3.registrar` y `colada3.cerrar` en `/sync/push`, con el mismo comando de dominio que REST (idempotente por id). Subida mínima de versión de cliente no necesaria: son tipos nuevos que una PWA vieja no envía.
- `cerrarVencidas` corre en el cron de las 03:00 de Bogotá (invocación de inicio) y cierra las coladas abiertas de días anteriores con su auditoría `colada3.cerrar_auto`.

## Consecuencias
Apagar la etapa devuelve el cumplimiento a fundición sin borrar nada. El backup y la restauración incluyen `stage_outputs`. Las continuaciones del backup necesitan más operaciones de R2 (13+ tablas).

## Cómo revertir
Apagar el interruptor; la tabla puede quedar vacía. Para quitar el cierre automático, retirar la llamada en `cron/ejecutar.ts`.
