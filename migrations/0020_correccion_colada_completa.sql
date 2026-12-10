-- v3.4 (H7, ADR 0067): la corrección de una colada cubre toda la colada (carga, consumibles, piezas y
-- observación), la pide solo el supervisor y la aprueba el administrador. Fuera del mes, el
-- administrador «reabre» la colada para que el supervisor pueda pedirla. Nada se borra: una carga que
-- sobra queda «anulada» por la corrección; la que cambia guarda la corrección que la cambió.
ALTER TABLE pour_charges ADD COLUMN correccion_id text REFERENCES pour_corrections(id);
--> statement-breakpoint
ALTER TABLE pour_charges ADD COLUMN anulada integer NOT NULL DEFAULT 0 CHECK (anulada IN (0, 1));
--> statement-breakpoint
ALTER TABLE pour_charges ADD COLUMN updated_at text;
--> statement-breakpoint
ALTER TABLE pours ADD COLUMN reabierta_at text;
--> statement-breakpoint
-- Antes: ninguna carga cambiaba. Ahora: solo cantidad o anulada, solo con una corrección APROBADA de la
-- misma colada en ese mismo instante (igual que la inserción por corrección de 0017). Lo demás, nunca.
DROP TRIGGER pour_charges_inmutable;
--> statement-breakpoint
CREATE TRIGGER pour_charges_inmutable BEFORE UPDATE ON pour_charges
BEGIN
  SELECT RAISE(ABORT, 'una carga de colada solo cambia por corrección aprobada')
  WHERE NEW.id IS NOT OLD.id OR NEW.pour_id IS NOT OLD.pour_id OR NEW.tipo IS NOT OLD.tipo
    OR NEW.clave IS NOT OLD.clave OR NEW.nombre IS NOT OLD.nombre OR NEW.unidad IS NOT OLD.unidad
    OR NEW.created_at IS NOT OLD.created_at
    OR NEW.correccion_id IS NULL
    OR NOT EXISTS (
      SELECT 1 FROM pour_corrections c
      WHERE c.id = NEW.correccion_id AND c.pour_id = OLD.pour_id AND c.estado = 'aprobada'
        AND c.updated_at = NEW.updated_at
    );
END;
