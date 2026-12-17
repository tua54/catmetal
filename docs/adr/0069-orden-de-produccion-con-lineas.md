# ADR 0069 · Orden de producción con varias líneas (v3.5, J7 / I1)

## Contexto
Hasta la v3.4 cada producto del requerimiento era una orden suelta (`OP-00012`). El coordinador necesita una orden por requerimiento (un cliente, normalmente una orden de compra) con un producto por línea, y ver en cada línea la descripción y las etapas del producto.

## Opciones consideradas
1. Tabla nueva `req_orders` con cabecera y `req_lines.order_id`. Más limpio, pero toca cada consulta, el backup, la restauración y las tablets.
2. Dos columnas en `req_lines`: `orden_codigo` (código común `OP-0012`) y `linea` (1, 2…). La cabecera se deriva. Cambio aditivo; el cumplimiento sigue derivándose por producto (cascada).

## Decisión
Opción 2 (migración 0023). Las líneas nuevas se llaman `OP-0012-1`, `OP-0012-2`…; el código de la orden es el siguiente al mayor existente (4 dígitos). Una orden nueva se crea por cliente y orden de compra en el requerimiento manual o Excel; la orden de compra y la reposición de una devolución (por grupo) generan UNA orden con N líneas. `POST /req-lines` acepta `orden_codigo` opcional para agregar a una orden existente (mismo cliente y tipo, `LINEA_DE_OTRO_CLIENTE`). Triggers: toda línea nueva exige orden y número, mismo cliente y tipo dentro de la orden, y la orden/número no cambian. Migración de datos: las líneas normales de una misma orden de compra se agrupan bajo el código de la primera; las demás quedan cada una en su orden. Los códigos ya impresos no cambian (siguen siendo el código de la línea). El estado nueva/activa sigue por línea; la impresión sale por línea agrupada por orden. Backup, restauración y auditoría incluyen las columnas nuevas (y se completaron las de 0020–0022 que faltaban).

## Consecuencias
Contrato compatible: los campos nuevos son aditivos. Las tablets no crean líneas. Una línea con código manual forma su propia orden.

## Cómo revertir
Ignorar `orden_codigo`/`linea` en la interfaz; las columnas pueden quedar. No hay migración inversa (solo hacia adelante).
