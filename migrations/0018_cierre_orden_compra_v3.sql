-- v3 (ADR 0058): el cierre automático de la orden de compra cuenta también las asignaciones v3
-- (`po_assignments`, incluida la reposición) y resta las devoluciones registradas. La cantidad entregada
-- de una línea es una vista derivada; el trigger de transición del estado la usa en vez de repetir la suma.
CREATE VIEW po_line_entregado AS
SELECT l.id AS line_id, l.purchase_order_id, l.cantidad,
  COALESCE((SELECT SUM(a.cantidad) FROM po_allocations AS a WHERE a.line_id = l.id), 0)
  + COALESCE((SELECT SUM(x.cantidad) FROM po_assignments AS x WHERE x.purchase_order_line_id = l.id), 0)
  - COALESCE((SELECT SUM(r.cantidad) FROM customer_returns AS r
              WHERE r.purchase_order_id = l.purchase_order_id AND r.product_id = l.product_id
                AND r.estado = 'registrada'), 0) AS entregado
FROM purchase_order_lines AS l;
--> statement-breakpoint
DROP TRIGGER purchase_orders_estado_cambio;
--> statement-breakpoint
CREATE TRIGGER purchase_orders_estado_cambio
BEFORE UPDATE OF estado, cerrada_at ON purchase_orders
BEGIN
  SELECT RAISE(ABORT, 'transición de estado de orden de compra no permitida')
  WHERE NEW.estado IS NOT OLD.estado
    AND NOT ((OLD.estado = 'abierta' AND NEW.estado = 'cerrada')
          OR (OLD.estado = 'cerrada' AND NEW.estado = 'abierta'));
  SELECT RAISE(ABORT, 'cerrada_at debe ir con el estado cerrada')
  WHERE (NEW.estado = 'abierta' AND NEW.cerrada_at IS NOT NULL)
     OR (NEW.estado = 'cerrada' AND NEW.cerrada_at IS NULL);
  SELECT RAISE(ABORT, 'ORDEN_COMPRA_INCOMPLETA')
  WHERE OLD.estado = 'abierta' AND NEW.estado = 'cerrada'
    AND (NOT EXISTS (SELECT 1 FROM purchase_order_lines AS l WHERE l.purchase_order_id = OLD.id)
         OR EXISTS (SELECT 1 FROM po_line_entregado AS e WHERE e.purchase_order_id = OLD.id AND e.entregado <> e.cantidad));
  SELECT RAISE(ABORT, 'ORDEN_COMPRA_COMPLETA')
  WHERE OLD.estado = 'cerrada' AND NEW.estado = 'abierta'
    AND EXISTS (SELECT 1 FROM purchase_order_lines AS l WHERE l.purchase_order_id = OLD.id)
    AND NOT EXISTS (SELECT 1 FROM po_line_entregado AS e WHERE e.purchase_order_id = OLD.id AND e.entregado <> e.cantidad);
END;
--> statement-breakpoint
-- Una orden de compra cerrada no recibe asignaciones nuevas (la reposición reabre la orden al devolver).
CREATE TRIGGER po_assignments_oc_abierta
BEFORE INSERT ON po_assignments
BEGIN
  SELECT RAISE(ABORT, 'ORDEN_COMPRA_CERRADA')
  WHERE (SELECT po.estado FROM purchase_order_lines AS l
         JOIN purchase_orders AS po ON po.id = l.purchase_order_id WHERE l.id = NEW.purchase_order_line_id) = 'cerrada';
END;
