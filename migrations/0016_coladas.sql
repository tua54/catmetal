-- v2.2 (ADR 0045): coladas (carga al horno) y las órdenes que se vacían en ellas. Escrita a mano a
-- partir de `drizzle-kit generate` (que dejó el snapshot y el journal). Tablas nuevas, sin reconstruir
-- ninguna existente. Nada se borra: los kilogramos y las piezas solo cambian por corrección auditada.
--
-- Peso bruto = chatarra + retorno + aleaciones (derivado). Peso neto de una fila = piezas × peso de la
-- copia del producto de la orden. Neto de la colada ≤ bruto (NETO_EXCEDE_BRUTO). Los mensajes de los
-- RAISE son el CÓDIGO de error de la API (convención de la 0012).
CREATE TABLE `heats` (
	`id` text PRIMARY KEY NOT NULL,
	`fecha_hora` text NOT NULL,
	`familia` text NOT NULL,
	`chatarra_kg` real NOT NULL,
	`retorno_kg` real NOT NULL,
	`aleaciones_kg` real NOT NULL,
	`registrada_por` text NOT NULL,
	`client_created_at` text NOT NULL,
	`server_received_at` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`correccion_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`escritura_id` text,
	FOREIGN KEY (`registrada_por`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "heats_familia_valida" CHECK(familia IN ('acero', 'hierro_gris', 'nodular', 'inoxidable', 'acero_manganeso', 'alto_cromo')),
	CONSTRAINT "heats_kg_validos" CHECK(chatarra_kg >= 0 AND chatarra_kg <= 1000000 AND retorno_kg >= 0 AND retorno_kg <= 1000000 AND aleaciones_kg >= 0 AND aleaciones_kg <= 1000000),
	CONSTRAINT "heats_bruto_positivo" CHECK(chatarra_kg + retorno_kg + aleaciones_kg > 0),
	CONSTRAINT "heats_version_positiva" CHECK(typeof(version) = 'integer' AND version >= 1),
	CONSTRAINT "heats_fechas_iso" CHECK((length(fecha_hora) = 24 AND fecha_hora GLOB '????-??-??T??:??:??.???Z') AND (length(client_created_at) = 24 AND client_created_at GLOB '????-??-??T??:??:??.???Z') AND (length(server_received_at) = 24 AND server_received_at GLOB '????-??-??T??:??:??.???Z') AND (length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z') AND (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z'))
);
--> statement-breakpoint
CREATE INDEX `heats_fecha_hora` ON `heats` (`fecha_hora`);--> statement-breakpoint
CREATE TABLE `heat_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`heat_id` text NOT NULL,
	`order_id` text NOT NULL,
	`piezas` integer NOT NULL,
	`correccion_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`escritura_id` text,
	FOREIGN KEY (`heat_id`) REFERENCES `heats`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_id`) REFERENCES `mfg_orders`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "heat_orders_piezas_validas" CHECK(typeof(piezas) = 'integer' AND piezas >= 1),
	CONSTRAINT "heat_orders_fechas_iso" CHECK((length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z') AND (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `heat_orders_heat_id_order_id_unico` ON `heat_orders` (`heat_id`,`order_id`);--> statement-breakpoint
CREATE INDEX `heat_orders_order_id` ON `heat_orders` (`order_id`);
--> statement-breakpoint
-- Nada se borra
CREATE TRIGGER heats_no_delete
BEFORE DELETE ON heats
BEGIN
  SELECT RAISE(ABORT, 'heats no admite DELETE: se corrige con una corrección');
END;
--> statement-breakpoint
CREATE TRIGGER heat_orders_no_delete
BEFORE DELETE ON heat_orders
BEGIN
  SELECT RAISE(ABORT, 'heat_orders no admite DELETE: se corrige con una corrección');
END;
--> statement-breakpoint
-- Colada: nace con version 1 y sin corrección; los datos reportados no cambian.
CREATE TRIGGER heats_insercion_valida
BEFORE INSERT ON heats
BEGIN
  SELECT RAISE(ABORT, 'id de colada no es un UUID en minúsculas')
  WHERE length(NEW.id) <> 36 OR NEW.id GLOB '*[^0-9a-f-]*';
  SELECT RAISE(ABORT, 'una colada nace con version 1 y sin corrección')
  WHERE NEW.version IS NOT 1 OR NEW.correccion_id IS NOT NULL;
END;
--> statement-breakpoint
CREATE TRIGGER heats_version
BEFORE UPDATE ON heats
WHEN NEW.version IS NOT OLD.version + 1
BEGIN
  SELECT RAISE(ABORT, 'todo cambio de una colada debe incrementar version en 1');
END;
--> statement-breakpoint
CREATE TRIGGER heats_inmutables
BEFORE UPDATE ON heats
WHEN NEW.id IS NOT OLD.id
  OR NEW.fecha_hora IS NOT OLD.fecha_hora
  OR NEW.familia IS NOT OLD.familia
  OR NEW.registrada_por IS NOT OLD.registrada_por
  OR NEW.client_created_at IS NOT OLD.client_created_at
  OR NEW.server_received_at IS NOT OLD.server_received_at
  OR NEW.created_at IS NOT OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'los datos fijos de una colada no cambian');
END;
--> statement-breakpoint
-- Los kilogramos solo cambian por la corrección recién insertada (la última de esa colada), de un
-- solo campo, con el valor anterior y el nuevo exactos.
CREATE TRIGGER heats_corregibles
BEFORE UPDATE ON heats
WHEN NEW.chatarra_kg IS NOT OLD.chatarra_kg
  OR NEW.retorno_kg IS NOT OLD.retorno_kg
  OR NEW.aleaciones_kg IS NOT OLD.aleaciones_kg
  OR NEW.correccion_id IS NOT OLD.correccion_id
BEGIN
  SELECT RAISE(ABORT, 'los kilogramos de una colada solo cambian por corrección')
  WHERE NEW.correccion_id IS OLD.correccion_id
    OR NOT EXISTS (
      SELECT 1 FROM corrections AS c
      WHERE c.id = NEW.correccion_id
        AND c.entidad = 'heats'
        AND c.entidad_id = OLD.id
        AND NOT EXISTS (
          SELECT 1 FROM corrections AS c2
          WHERE c2.entidad = 'heats' AND c2.entidad_id = OLD.id AND c2.rowid > c.rowid
        )
        AND (
          (c.campo = 'chatarra_kg'
            AND OLD.chatarra_kg = CAST(c.valor_anterior AS REAL)
            AND NEW.chatarra_kg = CAST(c.valor_nuevo AS REAL)
            AND NEW.retorno_kg IS OLD.retorno_kg AND NEW.aleaciones_kg IS OLD.aleaciones_kg)
          OR (c.campo = 'retorno_kg'
            AND OLD.retorno_kg = CAST(c.valor_anterior AS REAL)
            AND NEW.retorno_kg = CAST(c.valor_nuevo AS REAL)
            AND NEW.chatarra_kg IS OLD.chatarra_kg AND NEW.aleaciones_kg IS OLD.aleaciones_kg)
          OR (c.campo = 'aleaciones_kg'
            AND OLD.aleaciones_kg = CAST(c.valor_anterior AS REAL)
            AND NEW.aleaciones_kg = CAST(c.valor_nuevo AS REAL)
            AND NEW.chatarra_kg IS OLD.chatarra_kg AND NEW.retorno_kg IS OLD.retorno_kg)
        )
    );
END;
--> statement-breakpoint
-- Neto ≤ bruto después de cambiar los kilogramos (tolerancia de redondeo de 1 g).
CREATE TRIGGER heats_neto_update
AFTER UPDATE OF chatarra_kg, retorno_kg, aleaciones_kg ON heats
BEGIN
  SELECT RAISE(ABORT, 'NETO_EXCEDE_BRUTO')
  WHERE (SELECT COALESCE(sum(x.piezas * o.producto_peso_kg), 0)
         FROM heat_orders AS x JOIN mfg_orders AS o ON o.id = x.order_id
         WHERE x.heat_id = NEW.id)
    > NEW.chatarra_kg + NEW.retorno_kg + NEW.aleaciones_kg + 0.001;
END;
--> statement-breakpoint
-- Orden de una colada: nace sin corrección, de una orden abierta, de la familia de la colada, con
-- fundición en la ruta y con peso del producto (ADR 0045, 0046).
CREATE TRIGGER heat_orders_insercion_valida
BEFORE INSERT ON heat_orders
BEGIN
  SELECT RAISE(ABORT, 'id de orden de colada no es un UUID en minúsculas')
  WHERE length(NEW.id) <> 36 OR NEW.id GLOB '*[^0-9a-f-]*';
  SELECT RAISE(ABORT, 'una orden de colada nace sin corrección')
  WHERE NEW.correccion_id IS NOT NULL;
  SELECT RAISE(ABORT, 'ORDEN_CERRADA')
  WHERE (SELECT o.estado FROM mfg_orders AS o WHERE o.id = NEW.order_id) IS NOT 'abierta';
  SELECT RAISE(ABORT, 'COLADA_ORDEN_SIN_FUNDICION')
  WHERE (SELECT o.ruta FROM mfg_orders AS o WHERE o.id = NEW.order_id) NOT LIKE '%fundicion%';
  SELECT RAISE(ABORT, 'FAMILIA_NO_COINCIDE')
  WHERE (SELECT p.familia FROM mfg_orders AS o JOIN products AS p ON p.id = o.product_id
         WHERE o.id = NEW.order_id) IS NOT (SELECT h.familia FROM heats AS h WHERE h.id = NEW.heat_id);
  SELECT RAISE(ABORT, 'PESO_PRODUCTO_NO_DEFINIDO')
  WHERE (SELECT o.producto_peso_kg FROM mfg_orders AS o WHERE o.id = NEW.order_id) IS NULL;
END;
--> statement-breakpoint
CREATE TRIGGER heat_orders_neto_insert
AFTER INSERT ON heat_orders
BEGIN
  SELECT RAISE(ABORT, 'NETO_EXCEDE_BRUTO')
  WHERE (SELECT COALESCE(sum(x.piezas * o.producto_peso_kg), 0)
         FROM heat_orders AS x JOIN mfg_orders AS o ON o.id = x.order_id
         WHERE x.heat_id = NEW.heat_id)
    > (SELECT h.chatarra_kg + h.retorno_kg + h.aleaciones_kg + 0.001 FROM heats AS h WHERE h.id = NEW.heat_id);
END;
--> statement-breakpoint
CREATE TRIGGER heat_orders_inmutable
BEFORE UPDATE ON heat_orders
BEGIN
  SELECT RAISE(ABORT, 'una orden de colada es inmutable')
  WHERE NEW.id IS NOT OLD.id
    OR NEW.heat_id IS NOT OLD.heat_id
    OR NEW.order_id IS NOT OLD.order_id
    OR NEW.created_at IS NOT OLD.created_at;
  SELECT RAISE(ABORT, 'las piezas de una orden de colada solo cambian por corrección')
  WHERE (NEW.piezas IS NOT OLD.piezas OR NEW.correccion_id IS NOT OLD.correccion_id)
    AND (
      NEW.correccion_id IS OLD.correccion_id
      OR NOT EXISTS (
        SELECT 1 FROM corrections AS c
        WHERE c.id = NEW.correccion_id
          AND c.entidad = 'heat_orders'
          AND c.entidad_id = OLD.id
          AND c.campo = 'piezas'
          AND c.valor_anterior = CAST(OLD.piezas AS TEXT)
          AND c.valor_nuevo = CAST(NEW.piezas AS TEXT)
          AND NOT EXISTS (
            SELECT 1 FROM corrections AS c2
            WHERE c2.entidad = 'heat_orders' AND c2.entidad_id = OLD.id AND c2.rowid > c.rowid
          )
      )
    );
END;
--> statement-breakpoint
CREATE TRIGGER heat_orders_neto_update
AFTER UPDATE OF piezas ON heat_orders
BEGIN
  SELECT RAISE(ABORT, 'NETO_EXCEDE_BRUTO')
  WHERE (SELECT COALESCE(sum(x.piezas * o.producto_peso_kg), 0)
         FROM heat_orders AS x JOIN mfg_orders AS o ON o.id = x.order_id
         WHERE x.heat_id = NEW.heat_id)
    > (SELECT h.chatarra_kg + h.retorno_kg + h.aleaciones_kg + 0.001 FROM heats AS h WHERE h.id = NEW.heat_id);
END;
--> statement-breakpoint
-- Correcciones de la colada: el trigger de validación se recrea con los campos nuevos y un trigger de
-- aplicación por (entidad, campo) (AR-06: sin SQL dinámico).
DROP TRIGGER corrections_insercion_valida;
--> statement-breakpoint
CREATE TRIGGER corrections_insercion_valida
BEFORE INSERT ON corrections
BEGIN
  SELECT RAISE(ABORT, 'CORRECCION_INVALIDA')
  WHERE (NEW.entidad || '.' || NEW.campo) NOT IN (
    'mfg_orders.cantidad', 'mfg_orders.fecha_entrega', 'stage_reports.buenas',
    'stage_incidents.cantidad', 'stage_incidents.estado', 'purchase_order_lines.cantidad',
    'po_allocations.cantidad', 'mfg_orders.purchase_order_id', 'heats.chatarra_kg',
    'heats.retorno_kg', 'heats.aleaciones_kg', 'heat_orders.piezas'
  );
  SELECT RAISE(ABORT, 'PERMISO_DENEGADO')
  WHERE NOT EXISTS (
    SELECT 1 FROM users AS u WHERE u.id = NEW.corregido_por AND u.rol = 'admin' AND u.activo = 1
  );
  -- Piezas: texto de un entero decimal sin ceros a la izquierda.
  SELECT RAISE(ABORT, 'CORRECCION_INVALIDA')
  WHERE NEW.campo IN ('cantidad', 'buenas', 'piezas')
    AND (NEW.valor_nuevo GLOB '*[^0-9]*' OR NEW.valor_nuevo = ''
         OR CAST(CAST(NEW.valor_nuevo AS INTEGER) AS TEXT) <> NEW.valor_nuevo
         OR length(NEW.valor_nuevo) > 9);
  SELECT RAISE(ABORT, 'CORRECCION_INVALIDA')
  WHERE NEW.entidad IN ('mfg_orders', 'purchase_order_lines', 'heat_orders')
    AND NEW.campo IN ('cantidad', 'piezas')
    AND CAST(NEW.valor_nuevo AS INTEGER) < 1;
  -- Kilogramos de una colada (ADR 0045): decimal sin signo con un solo punto, hasta 1.000.000 kg y
  -- un bruto que sigue siendo mayor que cero.
  SELECT RAISE(ABORT, 'CORRECCION_INVALIDA')
  WHERE NEW.entidad = 'heats'
    AND (NEW.valor_nuevo = '' OR NEW.valor_nuevo GLOB '*[^0-9.]*' OR NEW.valor_nuevo GLOB '*.*.*'
         OR NEW.valor_nuevo GLOB '.*' OR NEW.valor_nuevo GLOB '*.' OR length(NEW.valor_nuevo) > 12
         OR CAST(NEW.valor_nuevo AS REAL) > 1000000);
  SELECT RAISE(ABORT, 'CORRECCION_INVALIDA')
  WHERE NEW.entidad = 'heats' AND (
    SELECT (CASE NEW.campo WHEN 'chatarra_kg' THEN CAST(NEW.valor_nuevo AS REAL) ELSE h.chatarra_kg END)
         + (CASE NEW.campo WHEN 'retorno_kg' THEN CAST(NEW.valor_nuevo AS REAL) ELSE h.retorno_kg END)
         + (CASE NEW.campo WHEN 'aleaciones_kg' THEN CAST(NEW.valor_nuevo AS REAL) ELSE h.aleaciones_kg END)
    FROM heats AS h WHERE h.id = NEW.entidad_id
  ) <= 0;
  SELECT RAISE(ABORT, 'CORRECCION_INVALIDA')
  WHERE NEW.campo = 'fecha_entrega'
    AND NOT (length(NEW.valor_nuevo) = 10
             AND NEW.valor_nuevo GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'
             AND date(NEW.valor_nuevo) = NEW.valor_nuevo);
  -- Vínculo con la orden de compra: '' = sin cliente; si no, una orden de compra existente.
  SELECT RAISE(ABORT, 'CORRECCION_INVALIDA')
  WHERE NEW.campo = 'purchase_order_id' AND NEW.valor_nuevo <> ''
    AND NOT EXISTS (SELECT 1 FROM purchase_orders AS po WHERE po.id = NEW.valor_nuevo);
  -- Una novedad de Ingeniería no detiene piezas (ADR 0048).
  SELECT RAISE(ABORT, 'CORRECCION_INVALIDA')
  WHERE NEW.entidad = 'stage_incidents' AND NEW.campo = 'cantidad' AND NEW.valor_nuevo <> '0'
    AND (SELECT i.etapa FROM stage_incidents AS i WHERE i.id = NEW.entidad_id) = 'ingenieria';
  SELECT RAISE(ABORT, 'CORRECCION_INVALIDA')
  WHERE NEW.campo = 'estado' AND NOT (NEW.valor_anterior = 'rechazada' AND NEW.valor_nuevo = 'corregida');
  -- La orden de la corrección es la de la entidad corregida.
  SELECT RAISE(ABORT, 'CORRECCION_INVALIDA')
  WHERE NEW.order_id IS NOT CASE NEW.entidad
      WHEN 'mfg_orders' THEN NEW.entidad_id
      WHEN 'stage_reports' THEN (SELECT r.order_id FROM stage_reports AS r WHERE r.id = NEW.entidad_id)
      WHEN 'stage_incidents' THEN (SELECT i.order_id FROM stage_incidents AS i WHERE i.id = NEW.entidad_id)
      WHEN 'po_allocations' THEN (SELECT a.order_id FROM po_allocations AS a WHERE a.id = NEW.entidad_id)
      WHEN 'heat_orders' THEN (SELECT x.order_id FROM heat_orders AS x WHERE x.id = NEW.entidad_id)
      ELSE NULL
    END;
  SELECT RAISE(ABORT, 'ORDEN_CERRADA')
  WHERE NEW.entidad IN ('mfg_orders', 'stage_reports', 'stage_incidents')
    AND (SELECT o.estado FROM mfg_orders AS o WHERE o.id = NEW.order_id) IS NOT 'abierta';
  -- El valor anterior es el actual y el estado de la entidad lo permite.
  SELECT RAISE(ABORT, 'CORRECCION_DESACTUALIZADA')
  WHERE NOT (
    (NEW.entidad = 'mfg_orders' AND EXISTS (
      SELECT 1 FROM mfg_orders AS o
      WHERE o.id = NEW.entidad_id
        AND ((NEW.campo = 'cantidad' AND CAST(o.cantidad AS TEXT) = NEW.valor_anterior)
          OR (NEW.campo = 'fecha_entrega' AND o.fecha_entrega = NEW.valor_anterior)
          OR (NEW.campo = 'purchase_order_id' AND COALESCE(o.purchase_order_id, '') = NEW.valor_anterior))))
    OR (NEW.entidad = 'stage_reports' AND EXISTS (
      SELECT 1 FROM stage_reports AS r
      WHERE r.id = NEW.entidad_id AND CAST(r.buenas AS TEXT) = NEW.valor_anterior))
    OR (NEW.entidad = 'stage_incidents' AND EXISTS (
      SELECT 1 FROM stage_incidents AS i
      WHERE i.id = NEW.entidad_id
        AND ((NEW.campo = 'cantidad' AND i.estado IN ('pendiente', 'rechazada')
              AND CAST(i.cantidad AS TEXT) = NEW.valor_anterior)
          OR (NEW.campo = 'estado' AND i.estado = NEW.valor_anterior))))
    OR (NEW.entidad = 'purchase_order_lines' AND EXISTS (
      SELECT 1 FROM purchase_order_lines AS l
      WHERE l.id = NEW.entidad_id AND CAST(l.cantidad AS TEXT) = NEW.valor_anterior))
    OR (NEW.entidad = 'po_allocations' AND EXISTS (
      SELECT 1 FROM po_allocations AS a
      WHERE a.id = NEW.entidad_id AND CAST(a.cantidad AS TEXT) = NEW.valor_anterior))
    OR (NEW.entidad = 'heats' AND EXISTS (
      SELECT 1 FROM heats AS h
      WHERE h.id = NEW.entidad_id
        AND ((NEW.campo = 'chatarra_kg' AND h.chatarra_kg = CAST(NEW.valor_anterior AS REAL))
          OR (NEW.campo = 'retorno_kg' AND h.retorno_kg = CAST(NEW.valor_anterior AS REAL))
          OR (NEW.campo = 'aleaciones_kg' AND h.aleaciones_kg = CAST(NEW.valor_anterior AS REAL)))))
    OR (NEW.entidad = 'heat_orders' AND EXISTS (
      SELECT 1 FROM heat_orders AS x
      WHERE x.id = NEW.entidad_id AND CAST(x.piezas AS TEXT) = NEW.valor_anterior))
  );
END;
--> statement-breakpoint
CREATE TRIGGER corrections_aplica_heats_chatarra_kg
AFTER INSERT ON corrections
WHEN NEW.entidad = 'heats' AND NEW.campo = 'chatarra_kg'
BEGIN
  UPDATE heats
  SET chatarra_kg = CAST(NEW.valor_nuevo AS REAL), correccion_id = NEW.id,
      version = version + 1, updated_at = NEW.created_at
  WHERE id = NEW.entidad_id;
END;
--> statement-breakpoint
CREATE TRIGGER corrections_aplica_heats_retorno_kg
AFTER INSERT ON corrections
WHEN NEW.entidad = 'heats' AND NEW.campo = 'retorno_kg'
BEGIN
  UPDATE heats
  SET retorno_kg = CAST(NEW.valor_nuevo AS REAL), correccion_id = NEW.id,
      version = version + 1, updated_at = NEW.created_at
  WHERE id = NEW.entidad_id;
END;
--> statement-breakpoint
CREATE TRIGGER corrections_aplica_heats_aleaciones_kg
AFTER INSERT ON corrections
WHEN NEW.entidad = 'heats' AND NEW.campo = 'aleaciones_kg'
BEGIN
  UPDATE heats
  SET aleaciones_kg = CAST(NEW.valor_nuevo AS REAL), correccion_id = NEW.id,
      version = version + 1, updated_at = NEW.created_at
  WHERE id = NEW.entidad_id;
END;
--> statement-breakpoint
CREATE TRIGGER corrections_aplica_heat_orders_piezas
AFTER INSERT ON corrections
WHEN NEW.entidad = 'heat_orders' AND NEW.campo = 'piezas'
BEGIN
  UPDATE heat_orders
  SET piezas = CAST(NEW.valor_nuevo AS INTEGER), correccion_id = NEW.id, updated_at = NEW.created_at
  WHERE id = NEW.entidad_id;
END;
