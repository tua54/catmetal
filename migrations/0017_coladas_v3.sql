-- v3 (ADR 0051–0060): la colada como centro. Migración nueva hacia adelante, escrita a mano. Tablas
-- SQL (sin Drizzle, como la auditoría de nuevas entidades) con triggers de coherencia e inmutabilidad.
-- Nada se borra: toda tabla de negocio tiene su trigger *_no_delete. Los mensajes de los RAISE son el
-- CÓDIGO de error de la API (convención de la 0012).

-- Productos: familia de la v3 (tres) y clase (ADR 0060). Las seis familias de la v2.2 se migran a las tres.
ALTER TABLE products ADD COLUMN familia3 text CHECK (familia3 IS NULL OR familia3 IN ('nodular', 'gris', 'aceros'));
--> statement-breakpoint
ALTER TABLE products ADD COLUMN clase text;
--> statement-breakpoint
UPDATE products SET familia3 = CASE familia
  WHEN 'nodular' THEN 'nodular' WHEN 'hierro_gris' THEN 'gris'
  WHEN 'acero' THEN 'aceros' WHEN 'inoxidable' THEN 'aceros' WHEN 'acero_manganeso' THEN 'aceros'
  WHEN 'alto_cromo' THEN 'aceros' END, version = version + 1
WHERE familia IS NOT NULL;
--> statement-breakpoint
CREATE TABLE catalog_items (
  id text PRIMARY KEY NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('familia', 'clase', 'material', 'consumible', 'cuba', 'motivo_devolucion')),
  clave text NOT NULL CHECK (length(clave) BETWEEN 1 AND 60),
  nombre text NOT NULL CHECK (length(trim(nombre)) > 0 AND length(nombre) <= 120),
  familia text,
  unidad text CHECK (unidad IS NULL OR unidad IN ('kg', 'und')),
  valor real CHECK (valor IS NULL OR (valor > 0 AND valor <= 100)),
  orden integer NOT NULL DEFAULT 0,
  activo integer NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  created_at text NOT NULL CHECK (length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z'),
  updated_at text NOT NULL CHECK (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z')
);
--> statement-breakpoint
CREATE UNIQUE INDEX catalog_items_unico ON catalog_items (tipo, clave, ifnull(familia, ''));
--> statement-breakpoint
CREATE TABLE stage_switches (
  etapa text PRIMARY KEY NOT NULL CHECK (etapa IN ('ingenieria', 'fundicion', 'mecanizado', 'alistamiento')),
  activa integer NOT NULL CHECK (activa IN (0, 1)),
  updated_by text REFERENCES users(id),
  updated_at text NOT NULL CHECK (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z')
);
--> statement-breakpoint
INSERT INTO stage_switches (etapa, activa, updated_at) VALUES
  ('ingenieria', 0, '2026-12-07T00:00:00.000Z'), ('fundicion', 1, '2026-12-07T00:00:00.000Z'), ('mecanizado', 0, '2026-12-07T00:00:00.000Z'), ('alistamiento', 0, '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
CREATE TABLE cost_catalog (
  id text PRIMARY KEY NOT NULL,
  familia text NOT NULL,
  clase text NOT NULL,
  costo_kg real NOT NULL CHECK (costo_kg >= 0 AND costo_kg <= 1000000),
  vigente_desde text NOT NULL CHECK (length(vigente_desde) = 10 AND vigente_desde GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]' AND date(vigente_desde) = vigente_desde),
  creado_por text NOT NULL REFERENCES users(id),
  created_at text NOT NULL CHECK (length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z')
);
--> statement-breakpoint
CREATE UNIQUE INDEX cost_catalog_unico ON cost_catalog (familia, clase, vigente_desde);
--> statement-breakpoint
CREATE TABLE pours (
  id text PRIMARY KEY NOT NULL,
  fecha text NOT NULL CHECK (length(fecha) = 10 AND fecha GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]' AND date(fecha) = fecha),
  numero integer NOT NULL CHECK (typeof(numero) = 'integer' AND numero >= 1),
  cuba text NOT NULL,
  familia text NOT NULL CHECK (familia IN ('nodular', 'gris', 'aceros')),
  clase text NOT NULL,
  sinterizacion integer NOT NULL DEFAULT 0 CHECK (sinterizacion IN (0, 1)),
  campana integer NOT NULL CHECK (typeof(campana) = 'integer' AND campana >= 1),
  estado text NOT NULL DEFAULT 'abierta' CHECK (estado IN ('abierta', 'cerrada')),
  aprobacion text NOT NULL DEFAULT 'pendiente' CHECK (aprobacion IN ('pendiente', 'aprobada', 'devuelta')),
  observacion text CHECK (observacion IS NULL OR length(observacion) <= 1000),
  motivo_devolucion text,
  registrada_por text NOT NULL REFERENCES users(id),
  cerrada_at text,
  cerrada_por text REFERENCES users(id),
  aprobada_por text REFERENCES users(id),
  aprobada_at text,
  correccion_pendiente integer NOT NULL DEFAULT 0 CHECK (correccion_pendiente IN (0, 1)),
  client_created_at text NOT NULL CHECK (length(client_created_at) = 24 AND client_created_at GLOB '????-??-??T??:??:??.???Z'),
  server_received_at text NOT NULL CHECK (length(server_received_at) = 24 AND server_received_at GLOB '????-??-??T??:??:??.???Z'),
  version integer NOT NULL DEFAULT 1 CHECK (typeof(version) = 'integer' AND version >= 1),
  created_at text NOT NULL CHECK (length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z'),
  updated_at text NOT NULL CHECK (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z'),
  escritura_id text
);
--> statement-breakpoint
CREATE UNIQUE INDEX pours_fecha_numero ON pours (fecha, numero);
--> statement-breakpoint
CREATE INDEX pours_cuba_campana ON pours (cuba, campana);
--> statement-breakpoint
CREATE TABLE pour_charges (
  id text PRIMARY KEY NOT NULL,
  pour_id text NOT NULL REFERENCES pours(id),
  tipo text NOT NULL CHECK (tipo IN ('material', 'consumible', 'adicional')),
  clave text NOT NULL,
  nombre text,
  cantidad real NOT NULL CHECK (cantidad > 0 AND cantidad <= 1000000),
  unidad text NOT NULL CHECK (unidad IN ('kg', 'und', 'g', 'l', 'ml', 'm')),
  created_at text NOT NULL CHECK (length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z')
);
--> statement-breakpoint
CREATE UNIQUE INDEX pour_charges_unico ON pour_charges (pour_id, tipo, clave);
--> statement-breakpoint
CREATE TABLE pour_items (
  id text PRIMARY KEY NOT NULL,
  pour_id text NOT NULL REFERENCES pours(id),
  product_id text NOT NULL REFERENCES products(id),
  buenas integer NOT NULL CHECK (typeof(buenas) = 'integer' AND buenas >= 0 AND buenas <= 1000000),
  malas integer NOT NULL DEFAULT 0 CHECK (typeof(malas) = 'integer' AND malas >= 0 AND malas <= 1000000),
  peso_kg real NOT NULL CHECK (peso_kg > 0),
  clase_producto text,
  correccion_id text,
  created_at text NOT NULL CHECK (length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z'),
  updated_at text NOT NULL CHECK (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z'),
  CHECK (buenas + malas >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX pour_items_unico ON pour_items (pour_id, product_id);
--> statement-breakpoint
CREATE INDEX pour_items_producto ON pour_items (product_id);
--> statement-breakpoint
CREATE TABLE pour_decisions (
  id text PRIMARY KEY NOT NULL,
  item_id text NOT NULL REFERENCES pour_items(id),
  tipo text NOT NULL CHECK (tipo IN ('aprobar', 'reproceso', 'rechazo', 'recuperar', 'reproceso_a_rechazo')),
  piezas integer NOT NULL CHECK (typeof(piezas) = 'integer' AND piezas >= 1),
  motivo text CHECK (motivo IS NULL OR (length(trim(motivo)) > 0 AND length(motivo) <= 500)),
  costo_kg real,
  decidida_por text NOT NULL REFERENCES users(id),
  created_at text NOT NULL CHECK (length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z'),
  CHECK (tipo IN ('aprobar', 'recuperar') OR motivo IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX pour_decisions_item ON pour_decisions (item_id);
--> statement-breakpoint
CREATE TABLE pour_corrections (
  id text PRIMARY KEY NOT NULL,
  pour_id text NOT NULL REFERENCES pours(id),
  solicitada_por text NOT NULL REFERENCES users(id),
  motivo text NOT NULL CHECK (length(trim(motivo)) > 0 AND length(motivo) <= 500),
  antes_json text NOT NULL CHECK (json_valid(antes_json)),
  despues_json text NOT NULL CHECK (json_valid(despues_json)),
  estado text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aprobada', 'rechazada')),
  decidida_por text REFERENCES users(id),
  decidida_at text,
  motivo_decision text,
  created_at text NOT NULL CHECK (length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z'),
  updated_at text NOT NULL CHECK (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z')
);
--> statement-breakpoint
CREATE UNIQUE INDEX pour_corrections_una_pendiente ON pour_corrections (pour_id) WHERE estado = 'pendiente';
--> statement-breakpoint
CREATE TABLE print_batches (
  id text PRIMARY KEY NOT NULL,
  numero integer NOT NULL UNIQUE,
  formato text NOT NULL CHECK (formato IN ('pdf', 'excel')),
  creado_por text NOT NULL REFERENCES users(id),
  cantidad integer NOT NULL CHECK (cantidad >= 0),
  created_at text NOT NULL CHECK (length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z')
);
--> statement-breakpoint
CREATE TABLE customer_returns (
  id text PRIMARY KEY NOT NULL,
  purchase_order_id text NOT NULL REFERENCES purchase_orders(id),
  product_id text NOT NULL REFERENCES products(id),
  cantidad integer NOT NULL CHECK (typeof(cantidad) = 'integer' AND cantidad >= 1),
  motivo text NOT NULL,
  fecha text NOT NULL CHECK (length(fecha) = 10 AND fecha GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]' AND date(fecha) = fecha),
  evidencia_key text,
  estado text NOT NULL DEFAULT 'registrada' CHECK (estado IN ('registrada', 'anulada')),
  anulada_motivo text,
  creada_por text NOT NULL REFERENCES users(id),
  version integer NOT NULL DEFAULT 1,
  created_at text NOT NULL CHECK (length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z'),
  updated_at text NOT NULL CHECK (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z'),
  escritura_id text
);
--> statement-breakpoint
CREATE TABLE req_lines (
  id text PRIMARY KEY NOT NULL,
  codigo text NOT NULL UNIQUE CHECK (length(trim(codigo)) > 0 AND length(codigo) <= 60),
  interno text CHECK (interno IS NULL OR length(interno) <= 80),
  prioridad integer NOT NULL CHECK (prioridad IN (1, 2, 3)),
  cliente text NOT NULL CHECK (length(trim(cliente)) > 0 AND length(cliente) <= 120),
  product_id text NOT NULL REFERENCES products(id),
  unidades integer NOT NULL CHECK (typeof(unidades) = 'integer' AND unidades >= 1),
  fecha_entrega text NOT NULL CHECK (length(fecha_entrega) = 10 AND fecha_entrega GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]' AND date(fecha_entrega) = fecha_entrega),
  observacion text CHECK (observacion IS NULL OR length(observacion) <= 1000),
  estado text NOT NULL DEFAULT 'nueva' CHECK (estado IN ('nueva', 'activa', 'anulada')),
  tipo text NOT NULL DEFAULT 'normal' CHECK (tipo IN ('normal', 'devolucion')),
  purchase_order_id text REFERENCES purchase_orders(id),
  purchase_order_line_id text REFERENCES purchase_order_lines(id),
  return_id text REFERENCES customer_returns(id),
  lote_id text REFERENCES print_batches(id),
  lote_at text,
  lote_por text REFERENCES users(id),
  anulada_motivo text,
  creada_por text NOT NULL REFERENCES users(id),
  version integer NOT NULL DEFAULT 1 CHECK (typeof(version) = 'integer' AND version >= 1),
  created_at text NOT NULL CHECK (length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z'),
  updated_at text NOT NULL CHECK (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z'),
  escritura_id text,
  CHECK (tipo = 'normal' OR return_id IS NOT NULL),
  CHECK (estado <> 'anulada' OR anulada_motivo IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX req_lines_producto ON req_lines (product_id, estado);
--> statement-breakpoint
CREATE UNIQUE INDEX req_lines_una_por_linea_oc ON req_lines (purchase_order_line_id) WHERE purchase_order_line_id IS NOT NULL AND tipo = 'normal';
--> statement-breakpoint
CREATE TABLE po_assignments (
  id text PRIMARY KEY NOT NULL,
  purchase_order_line_id text NOT NULL REFERENCES purchase_order_lines(id),
  product_id text NOT NULL REFERENCES products(id),
  cantidad integer NOT NULL CHECK (typeof(cantidad) = 'integer' AND cantidad >= 1),
  reposicion integer NOT NULL DEFAULT 0 CHECK (reposicion IN (0, 1)),
  asignada_por text NOT NULL REFERENCES users(id),
  created_at text NOT NULL CHECK (length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z')
);
--> statement-breakpoint
CREATE INDEX po_assignments_linea ON po_assignments (purchase_order_line_id);
--> statement-breakpoint
CREATE INDEX po_assignments_producto ON po_assignments (product_id);
--> statement-breakpoint
CREATE TRIGGER catalog_items_no_delete BEFORE DELETE ON catalog_items BEGIN SELECT RAISE(ABORT, 'catalog_items no admite DELETE: se usan estados'); END;
--> statement-breakpoint
CREATE TRIGGER cost_catalog_no_delete BEFORE DELETE ON cost_catalog BEGIN SELECT RAISE(ABORT, 'cost_catalog no admite DELETE: se usan estados'); END;
--> statement-breakpoint
CREATE TRIGGER pours_no_delete BEFORE DELETE ON pours BEGIN SELECT RAISE(ABORT, 'pours no admite DELETE: se usan estados'); END;
--> statement-breakpoint
CREATE TRIGGER pour_charges_no_delete BEFORE DELETE ON pour_charges BEGIN SELECT RAISE(ABORT, 'pour_charges no admite DELETE: se usan estados'); END;
--> statement-breakpoint
CREATE TRIGGER pour_items_no_delete BEFORE DELETE ON pour_items BEGIN SELECT RAISE(ABORT, 'pour_items no admite DELETE: se usan estados'); END;
--> statement-breakpoint
CREATE TRIGGER pour_decisions_no_delete BEFORE DELETE ON pour_decisions BEGIN SELECT RAISE(ABORT, 'pour_decisions no admite DELETE: se usan estados'); END;
--> statement-breakpoint
CREATE TRIGGER pour_corrections_no_delete BEFORE DELETE ON pour_corrections BEGIN SELECT RAISE(ABORT, 'pour_corrections no admite DELETE: se usan estados'); END;
--> statement-breakpoint
CREATE TRIGGER print_batches_no_delete BEFORE DELETE ON print_batches BEGIN SELECT RAISE(ABORT, 'print_batches no admite DELETE: se usan estados'); END;
--> statement-breakpoint
CREATE TRIGGER customer_returns_no_delete BEFORE DELETE ON customer_returns BEGIN SELECT RAISE(ABORT, 'customer_returns no admite DELETE: se usan estados'); END;
--> statement-breakpoint
CREATE TRIGGER req_lines_no_delete BEFORE DELETE ON req_lines BEGIN SELECT RAISE(ABORT, 'req_lines no admite DELETE: se usan estados'); END;
--> statement-breakpoint
CREATE TRIGGER po_assignments_no_delete BEFORE DELETE ON po_assignments BEGIN SELECT RAISE(ABORT, 'po_assignments no admite DELETE: se usan estados'); END;
--> statement-breakpoint
CREATE TRIGGER stage_switches_no_delete BEFORE DELETE ON stage_switches BEGIN SELECT RAISE(ABORT, 'stage_switches no admite DELETE: se usan estados'); END;
--> statement-breakpoint
-- Colada: nace abierta y pendiente; los datos de identificación no cambian; versión +1.
CREATE TRIGGER pours_insercion_valida BEFORE INSERT ON pours
BEGIN
  SELECT RAISE(ABORT, 'id de colada no es un UUID en minúsculas') WHERE length(NEW.id) <> 36 OR NEW.id GLOB '*[^0-9a-f-]*';
  SELECT RAISE(ABORT, 'una colada nace abierta, pendiente y sin cierre')
  WHERE NEW.estado IS NOT 'abierta' OR NEW.aprobacion IS NOT 'pendiente' OR NEW.version IS NOT 1
    OR NEW.cerrada_at IS NOT NULL OR NEW.aprobada_at IS NOT NULL OR NEW.correccion_pendiente IS NOT 0;
  SELECT RAISE(ABORT, 'CLASE_NO_ES_DE_FAMILIA')
  WHERE NOT EXISTS (SELECT 1 FROM catalog_items c WHERE c.tipo = 'clase' AND c.clave = NEW.clase AND c.familia = NEW.familia);
  SELECT RAISE(ABORT, 'CUBA_NO_VALIDA')
  WHERE NOT EXISTS (SELECT 1 FROM catalog_items c WHERE c.tipo = 'cuba' AND c.clave = NEW.cuba);
END;
--> statement-breakpoint
CREATE TRIGGER pours_version BEFORE UPDATE ON pours WHEN NEW.version IS NOT OLD.version + 1
BEGIN SELECT RAISE(ABORT, 'todo cambio de una colada debe incrementar version en 1'); END;
--> statement-breakpoint
CREATE TRIGGER pours_inmutables BEFORE UPDATE ON pours
WHEN NEW.id IS NOT OLD.id OR NEW.fecha IS NOT OLD.fecha OR NEW.numero IS NOT OLD.numero OR NEW.cuba IS NOT OLD.cuba
  OR NEW.familia IS NOT OLD.familia OR NEW.sinterizacion IS NOT OLD.sinterizacion OR NEW.campana IS NOT OLD.campana
  OR NEW.registrada_por IS NOT OLD.registrada_por OR NEW.created_at IS NOT OLD.created_at
  OR NEW.client_created_at IS NOT OLD.client_created_at OR NEW.server_received_at IS NOT OLD.server_received_at
BEGIN SELECT RAISE(ABORT, 'los datos fijos de una colada no cambian'); END;
--> statement-breakpoint
-- Una colada cerrada no vuelve a abrirse por el supervisor; el administrador la reabre fuera del mes (API).
CREATE TRIGGER pours_cierre BEFORE UPDATE OF estado ON pours WHEN NEW.estado IS NOT OLD.estado
BEGIN
  SELECT RAISE(ABORT, 'COLADA_CERRADA') WHERE OLD.estado = 'cerrada' AND NEW.estado = 'abierta' AND NEW.aprobacion = 'aprobada';
END;
--> statement-breakpoint
CREATE TRIGGER pours_aprobacion BEFORE UPDATE OF aprobacion ON pours WHEN NEW.aprobacion IS NOT OLD.aprobacion
BEGIN
  SELECT RAISE(ABORT, 'COLADA_NO_CERRADA') WHERE NEW.aprobacion = 'aprobada' AND NEW.estado IS NOT 'cerrada';
  SELECT RAISE(ABORT, 'COLADA_YA_APROBADA') WHERE OLD.aprobacion = 'aprobada' AND NEW.correccion_pendiente = 0 AND NEW.aprobacion = 'devuelta';
END;
--> statement-breakpoint
-- Cargas e ítems: solo con la colada abierta, o por una corrección aprobada (ítems con correccion_id).
CREATE TRIGGER pour_charges_insercion BEFORE INSERT ON pour_charges
BEGIN
  SELECT RAISE(ABORT, 'COLADA_CERRADA') WHERE (SELECT estado FROM pours WHERE id = NEW.pour_id) IS NOT 'abierta'
    AND NOT EXISTS (SELECT 1 FROM pour_corrections c WHERE c.pour_id = NEW.pour_id AND c.estado = 'aprobada' AND c.updated_at = NEW.created_at);
END;
--> statement-breakpoint
CREATE TRIGGER pour_items_insercion BEFORE INSERT ON pour_items
BEGIN
  SELECT RAISE(ABORT, 'COLADA_CERRADA') WHERE (SELECT estado FROM pours WHERE id = NEW.pour_id) IS NOT 'abierta'
    AND NOT EXISTS (SELECT 1 FROM pour_corrections c WHERE c.pour_id = NEW.pour_id AND c.estado = 'aprobada' AND c.updated_at = NEW.created_at);
  SELECT RAISE(ABORT, 'PESO_PRODUCTO_NO_DEFINIDO') WHERE (SELECT peso_kg FROM products WHERE id = NEW.product_id) IS NULL;
END;
--> statement-breakpoint
CREATE TRIGGER pour_items_inmutables BEFORE UPDATE ON pour_items
BEGIN
  SELECT RAISE(ABORT, 'un renglón de colada es inmutable en id, colada y producto')
  WHERE NEW.id IS NOT OLD.id OR NEW.pour_id IS NOT OLD.pour_id OR NEW.product_id IS NOT OLD.product_id OR NEW.peso_kg IS NOT OLD.peso_kg;
  SELECT RAISE(ABORT, 'COLADA_CERRADA')
  WHERE (NEW.buenas IS NOT OLD.buenas OR NEW.malas IS NOT OLD.malas)
    AND (SELECT estado FROM pours WHERE id = OLD.pour_id) IS NOT 'abierta'
    AND NOT EXISTS (SELECT 1 FROM pour_corrections c WHERE c.id = NEW.correccion_id AND c.pour_id = OLD.pour_id AND c.estado = 'aprobada');
  SELECT RAISE(ABORT, 'PIEZAS_POR_DEBAJO_DE_DECISIONES')
  WHERE NEW.buenas < (SELECT COALESCE(sum(CASE WHEN d.tipo IN ('aprobar', 'reproceso', 'rechazo') THEN d.piezas END), 0) FROM pour_decisions d WHERE d.item_id = OLD.id);
END;
--> statement-breakpoint
CREATE TRIGGER pour_decisions_insercion BEFORE INSERT ON pour_decisions
BEGIN
  SELECT RAISE(ABORT, 'COLADA_NO_CERRADA')
  WHERE (SELECT p.estado FROM pour_items i JOIN pours p ON p.id = i.pour_id WHERE i.id = NEW.item_id) IS NOT 'cerrada';
  SELECT RAISE(ABORT, 'PIEZAS_PENDIENTES_INSUFICIENTES')
  WHERE NEW.tipo IN ('aprobar', 'reproceso', 'rechazo')
    AND NEW.piezas > (SELECT i.buenas - COALESCE(sum(CASE WHEN d.tipo IN ('aprobar', 'reproceso', 'rechazo') THEN d.piezas END), 0)
                      FROM pour_items i LEFT JOIN pour_decisions d ON d.item_id = i.id WHERE i.id = NEW.item_id);
  SELECT RAISE(ABORT, 'PIEZAS_EN_REPROCESO_INSUFICIENTES')
  WHERE NEW.tipo IN ('recuperar', 'reproceso_a_rechazo')
    AND NEW.piezas > (SELECT COALESCE(sum(CASE d.tipo WHEN 'reproceso' THEN d.piezas WHEN 'recuperar' THEN -d.piezas WHEN 'reproceso_a_rechazo' THEN -d.piezas END), 0)
                      FROM pour_decisions d WHERE d.item_id = NEW.item_id);
  SELECT RAISE(ABORT, 'PERMISO_DENEGADO')
  WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.decidida_por AND u.rol = 'coordinador_logistica' AND u.activo = 1);
END;
--> statement-breakpoint
CREATE TRIGGER pour_decisions_inmutable BEFORE UPDATE ON pour_decisions
BEGIN SELECT RAISE(ABORT, 'una decisión de inventario es inmutable (el rechazo es definitivo)'); END;
--> statement-breakpoint
CREATE TRIGGER pour_charges_inmutable BEFORE UPDATE ON pour_charges
BEGIN SELECT RAISE(ABORT, 'una carga de colada solo cambia por corrección aprobada'); END;
--> statement-breakpoint
-- Asignación al cliente: nada pendiente se asigna (disponible = aprobadas + recuperadas del producto).
CREATE TRIGGER po_assignments_insercion BEFORE INSERT ON po_assignments
BEGIN
  SELECT RAISE(ABORT, 'ORDEN_COMPRA_SIN_PDF')
  WHERE (SELECT po.pdf_subido FROM purchase_order_lines l JOIN purchase_orders po ON po.id = l.purchase_order_id WHERE l.id = NEW.purchase_order_line_id) IS NOT 1;
  SELECT RAISE(ABORT, 'PRODUCTO_NO_ES_DE_LA_LINEA')
  WHERE (SELECT l.product_id FROM purchase_order_lines l WHERE l.id = NEW.purchase_order_line_id) IS NOT NEW.product_id;
  SELECT RAISE(ABORT, 'INVENTARIO_INSUFICIENTE')
  WHERE (SELECT COALESCE(sum(a.cantidad), 0) FROM po_assignments a WHERE a.product_id = NEW.product_id) + NEW.cantidad
    > (SELECT COALESCE(sum(d.piezas), 0) FROM pour_decisions d JOIN pour_items i ON i.id = d.item_id
       WHERE i.product_id = NEW.product_id AND d.tipo IN ('aprobar', 'recuperar'));
  SELECT RAISE(ABORT, 'ASIGNACION_EXCEDE_LINEA')
  WHERE NEW.reposicion = 0
    AND (SELECT COALESCE(sum(a.cantidad), 0) FROM po_assignments a WHERE a.purchase_order_line_id = NEW.purchase_order_line_id AND a.reposicion = 0) + NEW.cantidad
      > (SELECT l.cantidad FROM purchase_order_lines l WHERE l.id = NEW.purchase_order_line_id);
  SELECT RAISE(ABORT, 'REPOSICION_EXCEDE_DEVUELTO')
  WHERE NEW.reposicion = 1
    AND (SELECT COALESCE(sum(a.cantidad), 0) FROM po_assignments a WHERE a.purchase_order_line_id = NEW.purchase_order_line_id AND a.reposicion = 1) + NEW.cantidad
      > (SELECT COALESCE(sum(r.cantidad), 0) FROM customer_returns r JOIN purchase_order_lines l ON l.purchase_order_id = r.purchase_order_id AND l.product_id = r.product_id
         WHERE l.id = NEW.purchase_order_line_id AND r.estado = 'registrada');
END;
--> statement-breakpoint
CREATE TRIGGER po_assignments_inmutable BEFORE UPDATE ON po_assignments
BEGIN SELECT RAISE(ABORT, 'una asignación al cliente es inmutable'); END;
--> statement-breakpoint
-- Devolución: con orden de compra, producto de esa orden y tope de lo entregado menos lo ya devuelto.
CREATE TRIGGER customer_returns_insercion BEFORE INSERT ON customer_returns
BEGIN
  SELECT RAISE(ABORT, 'DEVOLUCION_PRODUCTO_NO_ES_DE_LA_ORDEN')
  WHERE NOT EXISTS (SELECT 1 FROM purchase_order_lines l WHERE l.purchase_order_id = NEW.purchase_order_id AND l.product_id = NEW.product_id);
  SELECT RAISE(ABORT, 'DEVOLUCION_EXCEDE_ENTREGADO')
  WHERE NEW.cantidad + (SELECT COALESCE(sum(r.cantidad), 0) FROM customer_returns r WHERE r.purchase_order_id = NEW.purchase_order_id AND r.product_id = NEW.product_id AND r.estado = 'registrada')
    > (SELECT COALESCE(sum(a.cantidad), 0) FROM po_assignments a JOIN purchase_order_lines l ON l.id = a.purchase_order_line_id
       WHERE l.purchase_order_id = NEW.purchase_order_id AND l.product_id = NEW.product_id AND a.reposicion = 0);
  SELECT RAISE(ABORT, 'MOTIVO_NO_VALIDO')
  WHERE NOT EXISTS (SELECT 1 FROM catalog_items c WHERE c.tipo = 'motivo_devolucion' AND c.clave = NEW.motivo AND c.activo = 1);
END;
--> statement-breakpoint
CREATE TRIGGER customer_returns_cambios BEFORE UPDATE ON customer_returns
BEGIN
  SELECT RAISE(ABORT, 'los datos de una devolución no cambian; solo se anula con motivo')
  WHERE NEW.id IS NOT OLD.id OR NEW.purchase_order_id IS NOT OLD.purchase_order_id OR NEW.product_id IS NOT OLD.product_id
    OR NEW.cantidad IS NOT OLD.cantidad OR NEW.motivo IS NOT OLD.motivo OR NEW.fecha IS NOT OLD.fecha OR NEW.creada_por IS NOT OLD.creada_por;
  SELECT RAISE(ABORT, 'una devolución anulada no se reactiva') WHERE OLD.estado = 'anulada' AND NEW.estado IS NOT 'anulada';
  SELECT RAISE(ABORT, 'toda anulación lleva motivo') WHERE NEW.estado = 'anulada' AND NEW.anulada_motivo IS NULL;
  SELECT RAISE(ABORT, 'todo cambio de una devolución debe incrementar version en 1') WHERE NEW.version IS NOT OLD.version + 1;
END;
--> statement-breakpoint
-- Líneas del requerimiento: código único auditado, estados nueva → activa (lote) / anulada con motivo.
CREATE TRIGGER req_lines_insercion BEFORE INSERT ON req_lines
BEGIN
  SELECT RAISE(ABORT, 'una línea nace nueva, sin lote y con version 1')
  WHERE NEW.estado IS NOT 'nueva' OR NEW.lote_id IS NOT NULL OR NEW.version IS NOT 1;
END;
--> statement-breakpoint
CREATE TRIGGER req_lines_version BEFORE UPDATE ON req_lines WHEN NEW.version IS NOT OLD.version + 1
BEGIN SELECT RAISE(ABORT, 'todo cambio de una línea debe incrementar version en 1'); END;
--> statement-breakpoint
CREATE TRIGGER req_lines_inmutables BEFORE UPDATE ON req_lines
WHEN NEW.id IS NOT OLD.id OR NEW.product_id IS NOT OLD.product_id OR NEW.tipo IS NOT OLD.tipo OR NEW.creada_por IS NOT OLD.creada_por
  OR NEW.created_at IS NOT OLD.created_at OR NEW.return_id IS NOT OLD.return_id
BEGIN SELECT RAISE(ABORT, 'los datos fijos de una línea del requerimiento no cambian'); END;
--> statement-breakpoint
CREATE TRIGGER req_lines_estado BEFORE UPDATE OF estado ON req_lines WHEN NEW.estado IS NOT OLD.estado
BEGIN
  SELECT RAISE(ABORT, 'transición de estado de línea no permitida')
  WHERE NOT ((OLD.estado = 'nueva' AND NEW.estado IN ('activa', 'anulada')) OR (OLD.estado = 'activa' AND NEW.estado = 'anulada'));
  SELECT RAISE(ABORT, 'IMPRESION_SIN_LOTE') WHERE NEW.estado = 'activa' AND (NEW.lote_id IS NULL OR NEW.lote_at IS NULL OR NEW.lote_por IS NULL);
END;
--> statement-breakpoint
-- Interruptor de etapa: solo el administrador.
CREATE TRIGGER stage_switches_cambio BEFORE UPDATE ON stage_switches
BEGIN
  SELECT RAISE(ABORT, 'PERMISO_DENEGADO')
  WHERE NEW.activa IS NOT OLD.activa AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.updated_by AND u.rol = 'admin' AND u.activo = 1);
  SELECT RAISE(ABORT, 'la etapa de un interruptor no cambia') WHERE NEW.etapa IS NOT OLD.etapa;
END;
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-1', 'familia', 'nodular', 'Hierro nodular', NULL, NULL, NULL, 0, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-2', 'familia', 'gris', 'Hierro gris', NULL, NULL, NULL, 1, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-3', 'familia', 'aceros', 'Aceros', NULL, NULL, NULL, 2, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-4', 'clase', 'ferritico', 'Ferrítico', 'nodular', NULL, 75, 0, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-5', 'clase', 'ferritico_perlitico', 'Ferrítico-perlítico', 'nodular', NULL, 75, 1, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-6', 'clase', 'perlitico', 'Perlítico', 'nodular', NULL, 75, 2, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-7', 'clase', 'cl20', 'CL20', 'gris', NULL, 75, 0, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-8', 'clase', 'cl30', 'CL30', 'gris', NULL, 75, 1, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-9', 'clase', 'cl40', 'CL40', 'gris', NULL, 75, 2, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-10', 'clase', 'inox_304', 'Inoxidable 304', 'aceros', NULL, 75, 0, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-11', 'clase', 'inox_316', 'Inoxidable 316', 'aceros', NULL, 75, 1, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-12', 'clase', 'inox_hh', 'Inoxidable HH', 'aceros', NULL, 75, 2, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-13', 'clase', 'inox_hk', 'Inoxidable HK', 'aceros', NULL, 75, 3, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-14', 'clase', 'bc_1020', 'Bajo carbono 1020', 'aceros', NULL, 75, 4, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-15', 'clase', 'bc_1025', 'Bajo carbono 1025', 'aceros', NULL, 75, 5, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-16', 'clase', 'bc_1030', 'Bajo carbono 1030', 'aceros', NULL, 75, 6, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-17', 'clase', 'bc_1035', 'Bajo carbono 1035', 'aceros', NULL, 75, 7, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-18', 'clase', 'bc_1040', 'Bajo carbono 1040', 'aceros', NULL, 75, 8, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-19', 'clase', 'bc_1045', 'Bajo carbono 1045', 'aceros', NULL, 75, 9, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-20', 'clase', 'ac_11', 'Alto cromo 11 %', 'aceros', NULL, 75, 10, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-21', 'clase', 'ac_14', 'Alto cromo 14 %', 'aceros', NULL, 75, 11, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-22', 'clase', 'ac_18', 'Alto cromo 18 %', 'aceros', NULL, 75, 12, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-23', 'clase', 'mn_c1', 'Manganeso C1', 'aceros', NULL, 75, 13, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-24', 'clase', 'mn_b2', 'Manganeso B2', 'aceros', NULL, 75, 14, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-25', 'clase', 'al_4140', 'Aleado 4140', 'aceros', NULL, 75, 15, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-26', 'clase', 'al_4340', 'Aleado 4340', 'aceros', NULL, 75, 16, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-27', 'clase', 'al_8620', 'Aleado 8620', 'aceros', NULL, 75, 17, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-28', 'material', 'chatarra_hr', 'chatarra HR', 'nodular', 'kg', NULL, 0, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-29', 'material', 'chatarra_cr', 'chatarra CR', 'nodular', 'kg', NULL, 1, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-30', 'material', 'retorno', 'retorno', 'nodular', 'kg', NULL, 2, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-31', 'material', 'grafito', 'grafito', 'nodular', 'kg', NULL, 3, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-32', 'material', 'ferrosilicio', 'ferrosilicio', 'nodular', 'kg', NULL, 4, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-33', 'material', 'liga_nodulizante', 'liga (nodulizante)', 'nodular', 'kg', NULL, 5, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-34', 'material', 'inoculante', 'inoculante', 'nodular', 'kg', NULL, 6, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-35', 'material', 'cobre', 'cobre', 'nodular', 'kg', NULL, 7, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-36', 'material', 'estano', 'estaño', 'nodular', 'kg', NULL, 8, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-37', 'material', 'chatarra_hr', 'chatarra HR', 'gris', 'kg', NULL, 0, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-38', 'material', 'chatarra_cr', 'chatarra CR', 'gris', 'kg', NULL, 1, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-39', 'material', 'chatarra_inoxidable', 'chatarra inoxidable', 'gris', 'kg', NULL, 2, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-40', 'material', 'retorno', 'retorno', 'gris', 'kg', NULL, 3, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-41', 'material', 'grafito', 'grafito', 'gris', 'kg', NULL, 4, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-42', 'material', 'ferrosilicio', 'ferrosilicio', 'gris', 'kg', NULL, 5, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-43', 'material', 'ferromanganeso', 'ferromanganeso', 'gris', 'kg', NULL, 6, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-44', 'material', 'inoculante', 'inoculante', 'gris', 'kg', NULL, 7, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-45', 'material', 'cobre', 'cobre', 'gris', 'kg', NULL, 8, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-46', 'material', 'estano', 'estaño', 'gris', 'kg', NULL, 9, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-47', 'material', 'chatarra_hr', 'chatarra HR', 'aceros', 'kg', NULL, 0, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-48', 'material', 'chatarra_inoxidable', 'chatarra inoxidable', 'aceros', 'kg', NULL, 1, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-49', 'material', 'retorno', 'retorno', 'aceros', 'kg', NULL, 2, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-50', 'material', 'grafito', 'grafito', 'aceros', 'kg', NULL, 3, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-51', 'material', 'ferrosilicio', 'ferrosilicio', 'aceros', 'kg', NULL, 4, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-52', 'material', 'ferromanganeso_ac', 'ferromanganeso AC', 'aceros', 'kg', NULL, 5, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-53', 'material', 'ferromanganeso_bc', 'ferromanganeso BC', 'aceros', 'kg', NULL, 6, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-54', 'material', 'ferrocromo_ac', 'ferrocromo AC', 'aceros', 'kg', NULL, 7, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-55', 'material', 'ferrocromo_bc', 'ferrocromo BC', 'aceros', 'kg', NULL, 8, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-56', 'material', 'ferroniquel', 'ferroníquel', 'aceros', 'kg', NULL, 9, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-57', 'material', 'niquel_puro', 'níquel puro', 'aceros', 'kg', NULL, 10, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-58', 'material', 'ferromolibdeno', 'ferromolibdeno', 'aceros', 'kg', NULL, 11, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-59', 'material', 'cobre', 'cobre', 'aceros', 'kg', NULL, 12, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-60', 'material', 'aluminio', 'aluminio', 'aceros', 'kg', NULL, 13, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-61', 'material', 'calciosilicio', 'calciosilicio', 'aceros', 'kg', NULL, 14, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-62', 'consumible', 'termocuplas', 'Termocuplas', 'nodular', 'und', NULL, 0, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-63', 'consumible', 'capsulas', 'Cápsulas de análisis', 'nodular', 'und', NULL, 1, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-64', 'consumible', 'termocuplas', 'Termocuplas', 'gris', 'und', NULL, 0, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-65', 'consumible', 'capsulas', 'Cápsulas de análisis', 'gris', 'und', NULL, 1, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-66', 'consumible', 'termocuplas', 'Termocuplas', 'aceros', 'und', NULL, 0, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-67', 'cuba', 'hierro_300', 'Hierro 300 kg', NULL, NULL, NULL, 0, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-68', 'cuba', 'acero_300', 'Acero 300 kg', NULL, NULL, NULL, 1, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-69', 'cuba', 'hierro_500', 'Hierro 500 kg', NULL, NULL, NULL, 2, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-70', 'cuba', 'acero_500', 'Acero 500 kg', NULL, NULL, NULL, 3, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-71', 'motivo_devolucion', 'defecto_fundicion', 'Defecto de fundición', NULL, NULL, NULL, 0, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-72', 'motivo_devolucion', 'dimension', 'Fuera de dimensión', NULL, NULL, NULL, 1, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-73', 'motivo_devolucion', 'calidad', 'Calidad del material', NULL, NULL, NULL, 2, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
INSERT INTO catalog_items (id, tipo, clave, nombre, familia, unidad, valor, orden, activo, created_at, updated_at) VALUES ('cat-74', 'motivo_devolucion', 'otro', 'Otro', NULL, NULL, NULL, 3, 1, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
