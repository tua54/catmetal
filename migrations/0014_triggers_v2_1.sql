-- v2.1: triggers de integridad de A3, A5 y A6 (ADR 0041, 0042, 0043). Misma convención que la 0012:
-- el mensaje del RAISE es el CÓDIGO de error de la API. El servidor comprueba y escribe todo en un
-- batch; estos triggers son la defensa en profundidad (una carrera nunca deja datos incoherentes).

-- ---------------------------------------------------------------------------------------------
-- A3: el responsable de una orden es un supervisor activo (solo informativo)
-- ---------------------------------------------------------------------------------------------
-- En la inserción solo se valida en una orden raíz: una suborden hereda el responsable de su padre
-- aunque el supervisor se haya desactivado después (la suborden no debe fallar por eso).
CREATE TRIGGER mfg_orders_responsable_insercion
BEFORE INSERT ON mfg_orders
WHEN NEW.responsable_id IS NOT NULL AND NEW.parent_id IS NULL
BEGIN
  SELECT RAISE(ABORT, 'RESPONSABLE_INVALIDO')
  WHERE NOT EXISTS (
    SELECT 1 FROM users AS u WHERE u.id = NEW.responsable_id AND u.rol = 'supervisor' AND u.activo = 1
  );
END;
--> statement-breakpoint
CREATE TRIGGER mfg_orders_responsable_cambio
BEFORE UPDATE OF responsable_id ON mfg_orders
WHEN NEW.responsable_id IS NOT OLD.responsable_id AND NEW.responsable_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'RESPONSABLE_INVALIDO')
  WHERE NOT EXISTS (
    SELECT 1 FROM users AS u WHERE u.id = NEW.responsable_id AND u.rol = 'supervisor' AND u.activo = 1
  );
END;
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------
-- A5: estado de la orden de compra
-- ---------------------------------------------------------------------------------------------
-- Una orden de compra nace abierta.
CREATE TRIGGER purchase_orders_estado_insercion
BEFORE INSERT ON purchase_orders
WHEN NEW.estado IS NOT 'abierta' OR NEW.cerrada_at IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'una orden de compra nace abierta');
END;
--> statement-breakpoint
-- Transiciones: abierta → cerrada solo con todas las líneas asignadas exactamente; cerrada → abierta
-- solo si vuelve a faltar cantidad en alguna línea. `cerrada_at` va con el estado.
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
         OR EXISTS (
           SELECT 1 FROM purchase_order_lines AS l
           WHERE l.purchase_order_id = OLD.id
             AND COALESCE((SELECT sum(a.cantidad) FROM po_allocations AS a WHERE a.line_id = l.id), 0)
                 <> l.cantidad
         ));
  SELECT RAISE(ABORT, 'ORDEN_COMPRA_COMPLETA')
  WHERE OLD.estado = 'cerrada' AND NEW.estado = 'abierta'
    AND EXISTS (SELECT 1 FROM purchase_order_lines AS l WHERE l.purchase_order_id = OLD.id)
    AND NOT EXISTS (
      SELECT 1 FROM purchase_order_lines AS l
      WHERE l.purchase_order_id = OLD.id
        AND COALESCE((SELECT sum(a.cantidad) FROM po_allocations AS a WHERE a.line_id = l.id), 0)
            <> l.cantidad
    );
END;
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------
-- A5 y A6: una asignación exige una orden de compra con PDF y abierta
-- ---------------------------------------------------------------------------------------------
CREATE TRIGGER po_allocations_orden_compra_habilitada
BEFORE INSERT ON po_allocations
BEGIN
  SELECT RAISE(ABORT, 'ORDEN_COMPRA_SIN_PDF')
  WHERE (SELECT po.pdf_storage_key FROM purchase_order_lines AS l
         JOIN purchase_orders AS po ON po.id = l.purchase_order_id WHERE l.id = NEW.line_id) IS NULL;
  SELECT RAISE(ABORT, 'ORDEN_COMPRA_CERRADA')
  WHERE (SELECT po.estado FROM purchase_order_lines AS l
         JOIN purchase_orders AS po ON po.id = l.purchase_order_id WHERE l.id = NEW.line_id) = 'cerrada';
END;
