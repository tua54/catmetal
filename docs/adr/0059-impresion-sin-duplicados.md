# ADR 0059 — Impresión y descarga que activan las órdenes

Estado: aceptado · v3

## Contexto
Las órdenes nacen "nueva"; al imprimir o descargar el lote pasan a "activa" con fecha, usuario y lote, sin repetirse.

## Opciones consideradas
1) Marca en el cliente. 2) Un `UPDATE … WHERE estado_impresion = nueva` en el mismo batch que la auditoría.

## Decisión
Opción 2: `print_batches` + `req_lines.lote_id`. Dos descargas simultáneas no pueden sacar la misma orden porque la segunda ya no encuentra "nueva". La reimpresión ("COPIA") no cambia estados.

## Consecuencias
El PDF y el Excel se arman en el navegador con los datos que devuelve la API.

## Cómo revertir
Dejar las órdenes en nueva.
