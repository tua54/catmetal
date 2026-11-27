# ADR 0047 — Vínculo de la orden de producción con la orden de compra (cliente) y rechazos por cliente

- Estado: aceptado
- Fecha: 2026-11-27
- Fase: v2.2 (B2)
- Relacionadas: ADR 0033 (subórdenes), 0037 (correcciones, órdenes de compra), 0045 (coladas).

## Contexto

El cliente salía del producto. Ahora se quiere ver cuánto material se rechaza **por cliente**: la orden de producción se fabrica para una orden de compra concreta (o para inventario).

## Decisión

- `mfg_orders.purchase_order_id` (opcional, FK). Lo elige el coordinador al crear la orden; sin él, la orden queda "sin cliente". Las subórdenes lo **heredan** del padre en el mismo INSERT (lo verifica el trigger). **El cliente de los informes sale de esa orden de compra**, no del producto.
- Cambiarlo es una **corrección auditada** (`mfg_orders.purchase_order_id`), solo con la orden abierta. Cambiarlo en una raíz no reescribe las subórdenes ya creadas (P44).
- Dos cifras de rechazo, en kg (piezas × peso neto de la orden) y en % (kg ÷ kg fundidos):
  - **rechazado**: toda pieza con novedad aprobada (cualquier etapa con piezas, incluida la recepción);
  - **perdido**: lo repuesto desde fundición, es decir, piezas de novedades aprobadas cuya suborden arranca en fundición (chatarra).
- Agrupaciones: cliente, producto, familia (la del producto) y período (fecha de decisión de la novedad, hora de Bogotá). Los kg fundidos salen de las coladas (ADR 0045) repartidas por orden.

## Consecuencias

- Una orden sin orden de compra aparece como "Sin cliente".
- Si el vínculo de una raíz se corrige, las subórdenes ya creadas conservan el suyo (se corrigen una a una si hace falta).

## Cómo revertir

Ignorar la columna; los informes volverían al cliente del producto.
