-- v3.5 (J7, I1, ADR 0069): una orden de producción es UNA por requerimiento (cliente + orden de compra)
-- y cada producto es una línea numerada: OP-0012-1, OP-0012-2… Las líneas siguen siendo filas de
-- req_lines (el cumplimiento sigue derivándose de las coladas); la orden es el código común
-- `orden_codigo` y el número de línea `linea`. Nada se borra y ningún código ya impreso cambia: las
-- líneas existentes conservan su código como referencia (se siguen encontrando) y se agrupan bajo
-- la orden de su orden de compra (o quedan solas).
ALTER TABLE req_lines ADD COLUMN orden_codigo text CHECK (orden_codigo IS NULL OR (length(trim(orden_codigo)) > 0 AND length(orden_codigo) <= 60));
--> statement-breakpoint
ALTER TABLE req_lines ADD COLUMN linea integer CHECK (linea IS NULL OR (typeof(linea) = 'integer' AND linea >= 1));
--> statement-breakpoint
-- Agrupar las líneas existentes: las de una misma orden de compra (normales) comparten orden, con el
-- código de la primera; las demás (sin orden de compra y reposiciones) quedan cada una en su orden.
UPDATE req_lines SET version = version + 1,
  orden_codigo = CASE
    WHEN tipo = 'normal' AND purchase_order_id IS NOT NULL THEN
      (SELECT x.codigo FROM req_lines x WHERE x.tipo = 'normal' AND x.purchase_order_id = req_lines.purchase_order_id
       ORDER BY x.created_at, x.id LIMIT 1)
    ELSE codigo
  END;
--> statement-breakpoint
UPDATE req_lines SET version = version + 1,
  linea = (SELECT COUNT(*) FROM req_lines y
           WHERE y.orden_codigo = req_lines.orden_codigo
             AND (y.created_at < req_lines.created_at OR (y.created_at = req_lines.created_at AND y.id <= req_lines.id)));
--> statement-breakpoint
CREATE UNIQUE INDEX req_lines_orden_linea ON req_lines (orden_codigo, linea);
--> statement-breakpoint
CREATE INDEX req_lines_orden ON req_lines (orden_codigo);
--> statement-breakpoint
-- Toda línea nueva pertenece a una orden y a un número de línea; todas las líneas de una orden son del
-- mismo cliente y del mismo tipo (normal o devolución).
CREATE TRIGGER req_lines_orden_obligatoria BEFORE INSERT ON req_lines
BEGIN
  SELECT RAISE(ABORT, 'una línea pertenece a una orden de producción con su número de línea')
  WHERE NEW.orden_codigo IS NULL OR NEW.linea IS NULL;
  SELECT RAISE(ABORT, 'LINEA_DE_OTRO_CLIENTE')
  WHERE EXISTS (SELECT 1 FROM req_lines o WHERE o.orden_codigo = NEW.orden_codigo AND (o.cliente <> NEW.cliente OR o.tipo <> NEW.tipo));
END;
--> statement-breakpoint
CREATE TRIGGER req_lines_orden_inmutable BEFORE UPDATE ON req_lines
WHEN (OLD.orden_codigo IS NOT NULL AND NEW.orden_codigo IS NOT OLD.orden_codigo) OR (OLD.linea IS NOT NULL AND NEW.linea IS NOT OLD.linea)
BEGIN SELECT RAISE(ABORT, 'la orden y el número de una línea no cambian'); END;
