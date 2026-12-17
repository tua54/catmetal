-- v3.5 (J3, I5): una devolución puede llevar varios productos. Cada producto sigue siendo una fila de
-- customer_returns (con su tope y su reposición); las filas de una misma devolución comparten
-- `group_id` (la devolución) y la observación. Las devoluciones de un solo producto ya guardadas
-- quedan con group_id NULL y se leen como una devolución de una línea. Nada se borra.
ALTER TABLE customer_returns ADD COLUMN group_id text;
--> statement-breakpoint
ALTER TABLE customer_returns ADD COLUMN observacion text CHECK (observacion IS NULL OR length(observacion) <= 500);
--> statement-breakpoint
CREATE INDEX customer_returns_grupo ON customer_returns (group_id) WHERE group_id IS NOT NULL;
