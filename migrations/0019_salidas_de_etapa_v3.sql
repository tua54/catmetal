-- v3 (ADR 0053): etapas posteriores a la fundición detrás de un interruptor. Al encender una etapa, las
-- piezas buenas APROBADAS de las coladas son su entrada y su salida (lo que reporta el supervisor) es
-- la entrada de la siguiente; la línea del requerimiento solo se cumple con la salida de la última
-- etapa activa. Tabla de solo inserción; nada se borra.
CREATE TABLE stage_outputs (
  id text PRIMARY KEY NOT NULL,
  etapa text NOT NULL CHECK (etapa IN ('mecanizado', 'alistamiento')),
  product_id text NOT NULL REFERENCES products(id),
  piezas integer NOT NULL CHECK (typeof(piezas) = 'integer' AND piezas >= 1 AND piezas <= 1000000),
  registrada_por text NOT NULL REFERENCES users(id),
  created_at text NOT NULL CHECK (length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z')
);
--> statement-breakpoint
CREATE INDEX stage_outputs_producto ON stage_outputs (product_id, etapa);
--> statement-breakpoint
CREATE TRIGGER stage_outputs_no_delete BEFORE DELETE ON stage_outputs
BEGIN SELECT RAISE(ABORT, 'stage_outputs no admite DELETE: se usan correcciones'); END;
--> statement-breakpoint
CREATE TRIGGER stage_outputs_inmutable BEFORE UPDATE ON stage_outputs
BEGIN SELECT RAISE(ABORT, 'una salida de etapa es inmutable'); END;
--> statement-breakpoint
CREATE TRIGGER stage_outputs_insercion BEFORE INSERT ON stage_outputs
BEGIN
  SELECT RAISE(ABORT, 'ETAPA_APAGADA')
  WHERE (SELECT activa FROM stage_switches WHERE etapa = NEW.etapa) IS NOT 1;
  -- Conservación: no sale más de lo que entró (aprobadas de fundición, o la salida de la etapa anterior activa).
  SELECT RAISE(ABORT, 'CONSERVACION_ETAPA')
  WHERE NEW.piezas + (SELECT COALESCE(SUM(o.piezas), 0) FROM stage_outputs o WHERE o.product_id = NEW.product_id AND o.etapa = NEW.etapa)
    > CASE
        WHEN NEW.etapa = 'alistamiento' AND (SELECT activa FROM stage_switches WHERE etapa = 'mecanizado') = 1
          THEN (SELECT COALESCE(SUM(o.piezas), 0) FROM stage_outputs o WHERE o.product_id = NEW.product_id AND o.etapa = 'mecanizado')
        ELSE (SELECT COALESCE(SUM(d.piezas), 0) FROM pour_decisions d JOIN pour_items i ON i.id = d.item_id
              WHERE i.product_id = NEW.product_id AND d.tipo IN ('aprobar', 'recuperar'))
      END;
END;
