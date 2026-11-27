-- v2.2 (ADR 0046, 0047, 0048, 0050): etapa de Ingeniería, vínculo de la orden de producción con la
-- orden de compra (cliente), familia de material del producto y PDF realmente subido.
--
-- SQLite no permite cambiar un CHECK, así que `route_steps`, `mfg_orders`, `stage_reports`,
-- `stage_incidents` y `corrections` se reconstruyen con el procedimiento de la migración 0010 y la
-- regla de reconstrucción de la ADR 0010 (el PRAGMA foreign_keys=OFF de drizzle-kit no sirve en D1):
--   1. PRAGMA defer_foreign_keys = on (las FK se comprueban al confirmar);
--   2. DROP de la vista `stage_balance` y de los 43 triggers que mencionan alguna de las cinco tablas
--      (SQLite revisa los triggers y las vistas al reconstruir);
--   3. copia auxiliar `__copia_*`, DROP de la tabla, CREATE con el mismo nombre y los CHECK nuevos, y
--      copia de vuelta con la lista explícita de columnas (las columnas nuevas quedan NULL); con FK
--      diferidas el contador de violaciones vuelve a cero al reinsertar las filas padre;
--   4. índices, vista y triggers de nuevo (los de Ingeniería, el vínculo y la corrección del vínculo
--      van en los triggers recreados; ver los comentarios "v2.2");
--   5. filas nuevas de `route_steps` (las 7 rutas con Ingeniería), `products.familia` y el trigger de
--      asignaciones con el PDF efectivamente subido.
-- Generada con un script a partir del esquema real tras la 0014; `apps/worker/test/v22-migracion-0015`
-- verifica que no se pierde ninguna fila, que las FK quedan íntegras y que los triggers siguen vivos.
PRAGMA defer_foreign_keys = on;
--> statement-breakpoint
DROP VIEW stage_balance;
--> statement-breakpoint
DROP TRIGGER corrections_aplica_mfg_orders_cantidad;
--> statement-breakpoint
DROP TRIGGER corrections_aplica_mfg_orders_fecha_entrega;
--> statement-breakpoint
DROP TRIGGER corrections_aplica_po_allocations_cantidad;
--> statement-breakpoint
DROP TRIGGER corrections_aplica_purchase_order_lines_cantidad;
--> statement-breakpoint
DROP TRIGGER corrections_aplica_stage_incidents_cantidad;
--> statement-breakpoint
DROP TRIGGER corrections_aplica_stage_incidents_estado;
--> statement-breakpoint
DROP TRIGGER corrections_aplica_stage_reports_buenas;
--> statement-breakpoint
DROP TRIGGER corrections_insercion_valida;
--> statement-breakpoint
DROP TRIGGER corrections_no_delete;
--> statement-breakpoint
DROP TRIGGER corrections_no_update;
--> statement-breakpoint
DROP TRIGGER mfg_orders_cerrada_terminal;
--> statement-breakpoint
DROP TRIGGER mfg_orders_cierre;
--> statement-breakpoint
DROP TRIGGER mfg_orders_conservacion;
--> statement-breakpoint
DROP TRIGGER mfg_orders_corregibles;
--> statement-breakpoint
DROP TRIGGER mfg_orders_inmutables;
--> statement-breakpoint
DROP TRIGGER mfg_orders_insercion_valida;
--> statement-breakpoint
DROP TRIGGER mfg_orders_no_delete;
--> statement-breakpoint
DROP TRIGGER mfg_orders_responsable_cambio;
--> statement-breakpoint
DROP TRIGGER mfg_orders_responsable_insercion;
--> statement-breakpoint
DROP TRIGGER mfg_orders_version;
--> statement-breakpoint
DROP TRIGGER po_allocations_inmutable;
--> statement-breakpoint
DROP TRIGGER po_allocations_insercion_valida;
--> statement-breakpoint
DROP TRIGGER po_allocations_limites_insert;
--> statement-breakpoint
DROP TRIGGER po_allocations_limites_update;
--> statement-breakpoint
DROP TRIGGER purchase_order_lines_inmutable;
--> statement-breakpoint
DROP TRIGGER route_steps_no_delete;
--> statement-breakpoint
DROP TRIGGER route_steps_no_insert;
--> statement-breakpoint
DROP TRIGGER route_steps_no_update;
--> statement-breakpoint
DROP TRIGGER stage_incidents_conservacion_insert;
--> statement-breakpoint
DROP TRIGGER stage_incidents_conservacion_update;
--> statement-breakpoint
DROP TRIGGER stage_incidents_corregibles;
--> statement-breakpoint
DROP TRIGGER stage_incidents_decision_inmutable;
--> statement-breakpoint
DROP TRIGGER stage_incidents_inmutables;
--> statement-breakpoint
DROP TRIGGER stage_incidents_insercion_valida;
--> statement-breakpoint
DROP TRIGGER stage_incidents_no_delete;
--> statement-breakpoint
DROP TRIGGER stage_incidents_orden_cerrada;
--> statement-breakpoint
DROP TRIGGER stage_incidents_transicion;
--> statement-breakpoint
DROP TRIGGER stage_incidents_version;
--> statement-breakpoint
DROP TRIGGER stage_reports_conservacion_insert;
--> statement-breakpoint
DROP TRIGGER stage_reports_conservacion_update;
--> statement-breakpoint
DROP TRIGGER stage_reports_inmutable;
--> statement-breakpoint
DROP TRIGGER stage_reports_insercion_valida;
--> statement-breakpoint
DROP TRIGGER stage_reports_no_delete;
--> statement-breakpoint
CREATE TABLE `__copia_route_steps` AS SELECT * FROM `route_steps`;
--> statement-breakpoint
CREATE TABLE `__copia_mfg_orders` AS SELECT * FROM `mfg_orders`;
--> statement-breakpoint
CREATE TABLE `__copia_stage_reports` AS SELECT * FROM `stage_reports`;
--> statement-breakpoint
CREATE TABLE `__copia_stage_incidents` AS SELECT * FROM `stage_incidents`;
--> statement-breakpoint
CREATE TABLE `__copia_corrections` AS SELECT * FROM `corrections`;
--> statement-breakpoint
DROP TABLE `route_steps`;
--> statement-breakpoint
CREATE TABLE `__new_route_steps` (
	`ruta` text NOT NULL,
	`etapa` text NOT NULL,
	`posicion` integer NOT NULL,
	`anterior` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`escritura_id` text,
	PRIMARY KEY(`ruta`, `etapa`),
	CONSTRAINT "route_steps_ruta_valida" CHECK(ruta IN ('fundicion', 'mecanizado', 'alistamiento', 'fundicion,mecanizado', 'fundicion,alistamiento', 'mecanizado,alistamiento', 'fundicion,mecanizado,alistamiento', 'ingenieria,fundicion', 'ingenieria,mecanizado', 'ingenieria,alistamiento', 'ingenieria,fundicion,mecanizado', 'ingenieria,fundicion,alistamiento', 'ingenieria,mecanizado,alistamiento', 'ingenieria,fundicion,mecanizado,alistamiento')),
	CONSTRAINT "route_steps_etapa_valida" CHECK(etapa IN ('ingenieria', 'fundicion', 'mecanizado', 'alistamiento', 'recepcion')),
	CONSTRAINT "route_steps_anterior_valida" CHECK(anterior IS NULL OR anterior IN ('ingenieria', 'fundicion', 'mecanizado', 'alistamiento')),
	CONSTRAINT "route_steps_posicion_valida" CHECK(typeof(posicion) = 'integer' AND posicion >= 1),
	CONSTRAINT "route_steps_fechas_iso" CHECK((length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z') AND (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z'))
);
--> statement-breakpoint
ALTER TABLE `__new_route_steps` RENAME TO `route_steps`;
--> statement-breakpoint
DROP TABLE `mfg_orders`;
--> statement-breakpoint
CREATE TABLE `__new_mfg_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`codigo` text NOT NULL,
	`product_id` text NOT NULL,
	`producto_codigo` text NOT NULL,
	`producto_cliente` text NOT NULL,
	`producto_descripcion` text NOT NULL,
	`producto_material` text NOT NULL,
	`producto_peso_kg` real,
	`cantidad` integer NOT NULL,
	`fecha_entrega` text NOT NULL,
	`ruta` text NOT NULL,
	`parent_id` text,
	`raiz_id` text NOT NULL,
	`origen_novedad_id` text,
	`estado` text DEFAULT 'abierta' NOT NULL,
	`cerrada_at` text,
	`creada_por` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`correccion_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`escritura_id` text, `responsable_id` text REFERENCES users(id),
	`purchase_order_id` text,
	FOREIGN KEY (`purchase_order_id`) REFERENCES `purchase_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`parent_id`) REFERENCES `mfg_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`raiz_id`) REFERENCES `mfg_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`creada_por`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "mfg_orders_codigo_valido" CHECK(length(trim(codigo)) > 0 AND length(codigo) <= 60),
	CONSTRAINT "mfg_orders_codigo_reservado" CHECK(parent_id IS NOT NULL OR NOT (rtrim(codigo, '0123456789') <> codigo AND rtrim(codigo, '0123456789') GLOB '*-[Ss]')),
	CONSTRAINT "mfg_orders_cantidad_valida" CHECK(typeof(cantidad) = 'integer' AND cantidad >= 1),
	CONSTRAINT "mfg_orders_ruta_valida" CHECK(ruta IN ('fundicion', 'mecanizado', 'alistamiento', 'fundicion,mecanizado', 'fundicion,alistamiento', 'mecanizado,alistamiento', 'fundicion,mecanizado,alistamiento', 'ingenieria,fundicion', 'ingenieria,mecanizado', 'ingenieria,alistamiento', 'ingenieria,fundicion,mecanizado', 'ingenieria,fundicion,alistamiento', 'ingenieria,mecanizado,alistamiento', 'ingenieria,fundicion,mecanizado,alistamiento')),
	CONSTRAINT "mfg_orders_estado_valido" CHECK(estado IN ('abierta', 'cerrada')),
	CONSTRAINT "mfg_orders_cerrada_coherente" CHECK((estado = 'abierta' AND cerrada_at IS NULL) OR (estado = 'cerrada' AND cerrada_at IS NOT NULL)),
	CONSTRAINT "mfg_orders_arbol_coherente" CHECK((parent_id IS NULL AND origen_novedad_id IS NULL AND raiz_id = id) OR (parent_id IS NOT NULL AND origen_novedad_id IS NOT NULL AND raiz_id <> id AND parent_id <> id)),
	CONSTRAINT "mfg_orders_peso_positivo" CHECK(producto_peso_kg IS NULL OR producto_peso_kg > 0),
	CONSTRAINT "mfg_orders_version_positiva" CHECK(typeof(version) = 'integer' AND version >= 1),
	CONSTRAINT "mfg_orders_fecha_entrega_valida" CHECK((length(fecha_entrega) = 10 AND fecha_entrega GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]' AND date(fecha_entrega) = fecha_entrega)),
	CONSTRAINT "mfg_orders_fechas_iso" CHECK((length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z') AND (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z') AND (cerrada_at IS NULL OR (length(cerrada_at) = 24 AND cerrada_at GLOB '????-??-??T??:??:??.???Z')))
);
--> statement-breakpoint
ALTER TABLE `__new_mfg_orders` RENAME TO `mfg_orders`;
--> statement-breakpoint
DROP TABLE `stage_reports`;
--> statement-breakpoint
CREATE TABLE `__new_stage_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`etapa` text NOT NULL,
	`tipo` text NOT NULL,
	`buenas` integer DEFAULT 0 NOT NULL,
	`fin` integer DEFAULT false NOT NULL,
	`plano` integer,
	`modelo` integer,
	`molde` integer,
	`reportado_por` text NOT NULL,
	`client_created_at` text NOT NULL,
	`server_received_at` text NOT NULL,
	`correccion_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`escritura_id` text,
	FOREIGN KEY (`order_id`) REFERENCES `mfg_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`reportado_por`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "stage_reports_etapa_valida" CHECK(etapa IN ('ingenieria', 'fundicion', 'mecanizado', 'alistamiento', 'recepcion')),
	CONSTRAINT "stage_reports_tipo_valido" CHECK(tipo IN ('inicio', 'avance')),
	CONSTRAINT "stage_reports_buenas_validas" CHECK(typeof(buenas) = 'integer' AND buenas >= 0),
	CONSTRAINT "stage_reports_fin_booleano" CHECK(fin IN (0, 1)),
	CONSTRAINT "stage_reports_inicio_sin_cantidades" CHECK(tipo <> 'inicio' OR (buenas = 0 AND fin = 0 AND etapa <> 'recepcion')),
	CONSTRAINT "stage_reports_ingenieria_coherente" CHECK((etapa = 'ingenieria' AND buenas = 0 AND ((tipo = 'inicio' AND plano IS NULL AND modelo IS NULL AND molde IS NULL) OR (tipo = 'avance' AND plano IN (0, 1) AND modelo IN (0, 1) AND molde IN (0, 1) AND (fin = 0 OR (plano = 1 AND modelo = 1 AND molde = 1))))) OR (etapa <> 'ingenieria' AND plano IS NULL AND modelo IS NULL AND molde IS NULL)),
	CONSTRAINT "stage_reports_fechas_iso" CHECK((length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z') AND (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z') AND (length(client_created_at) = 24 AND client_created_at GLOB '????-??-??T??:??:??.???Z') AND (length(server_received_at) = 24 AND server_received_at GLOB '????-??-??T??:??:??.???Z'))
);
--> statement-breakpoint
ALTER TABLE `__new_stage_reports` RENAME TO `stage_reports`;
--> statement-breakpoint
DROP TABLE `stage_incidents`;
--> statement-breakpoint
CREATE TABLE `__new_stage_incidents` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`etapa` text NOT NULL,
	`tipo_id` text NOT NULL,
	`cantidad` integer NOT NULL,
	`descripcion` text NOT NULL,
	`estado` text DEFAULT 'pendiente' NOT NULL,
	`corrige_a` text,
	`reponer_desde_inicio` integer DEFAULT false NOT NULL,
	`decidida_por` text,
	`decidida_at` text,
	`motivo_decision` text,
	`reportado_por` text NOT NULL,
	`client_created_at` text NOT NULL,
	`server_received_at` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`correccion_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`escritura_id` text,
	FOREIGN KEY (`order_id`) REFERENCES `mfg_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tipo_id`) REFERENCES `incident_types`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`decidida_por`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`reportado_por`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "stage_incidents_etapa_valida" CHECK(etapa IN ('ingenieria', 'fundicion', 'mecanizado', 'alistamiento', 'recepcion')),
	CONSTRAINT "stage_incidents_ingenieria_sin_piezas" CHECK(etapa <> 'ingenieria' OR cantidad = 0),
	CONSTRAINT "stage_incidents_cantidad_valida" CHECK(typeof(cantidad) = 'integer' AND cantidad >= 0),
	CONSTRAINT "stage_incidents_descripcion_valida" CHECK(length(trim(descripcion)) > 0 AND length(descripcion) <= 500),
	CONSTRAINT "stage_incidents_estado_valido" CHECK(estado IN ('pendiente', 'aprobada', 'rechazada', 'corregida')),
	CONSTRAINT "stage_incidents_no_se_corrige_a_si_misma" CHECK(corrige_a IS NULL OR corrige_a <> id),
	CONSTRAINT "stage_incidents_reponer_booleano" CHECK(reponer_desde_inicio IN (0, 1)),
	CONSTRAINT "stage_incidents_decision_coherente" CHECK((estado = 'pendiente' AND decidida_por IS NULL AND decidida_at IS NULL AND motivo_decision IS NULL AND reponer_desde_inicio = 0) OR (estado <> 'pendiente' AND decidida_por IS NOT NULL AND decidida_at IS NOT NULL)),
	CONSTRAINT "stage_incidents_motivo_valido" CHECK((estado NOT IN ('rechazada', 'corregida') OR motivo_decision IS NOT NULL) AND (motivo_decision IS NULL OR length(trim(motivo_decision)) BETWEEN 5 AND 500)),
	CONSTRAINT "stage_incidents_version_positiva" CHECK(typeof(version) = 'integer' AND version >= 1),
	CONSTRAINT "stage_incidents_fechas_iso" CHECK((length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z') AND (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z') AND (length(client_created_at) = 24 AND client_created_at GLOB '????-??-??T??:??:??.???Z') AND (length(server_received_at) = 24 AND server_received_at GLOB '????-??-??T??:??:??.???Z') AND (decidida_at IS NULL OR (length(decidida_at) = 24 AND decidida_at GLOB '????-??-??T??:??:??.???Z')))
);
--> statement-breakpoint
ALTER TABLE `__new_stage_incidents` RENAME TO `stage_incidents`;
--> statement-breakpoint
DROP TABLE `corrections`;
--> statement-breakpoint
CREATE TABLE `__new_corrections` (
	`id` text PRIMARY KEY NOT NULL,
	`entidad` text NOT NULL,
	`entidad_id` text NOT NULL,
	`campo` text NOT NULL,
	`valor_anterior` text NOT NULL,
	`valor_nuevo` text NOT NULL,
	`motivo` text NOT NULL,
	`corregido_por` text NOT NULL,
	`order_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`escritura_id` text,
	FOREIGN KEY (`corregido_por`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_id`) REFERENCES `mfg_orders`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "corrections_campo_valido" CHECK((entidad || '.' || campo) IN ('mfg_orders.cantidad', 'mfg_orders.fecha_entrega', 'stage_reports.buenas', 'stage_incidents.cantidad', 'stage_incidents.estado', 'purchase_order_lines.cantidad', 'po_allocations.cantidad', 'mfg_orders.purchase_order_id', 'heats.chatarra_kg', 'heats.retorno_kg', 'heats.aleaciones_kg', 'heat_orders.piezas')),
	CONSTRAINT "corrections_motivo_valido" CHECK(length(trim(motivo)) BETWEEN 5 AND 500),
	CONSTRAINT "corrections_valores_distintos" CHECK(valor_anterior <> valor_nuevo),
	CONSTRAINT "corrections_fechas_iso" CHECK((length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z') AND (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z'))
);
--> statement-breakpoint
ALTER TABLE `__new_corrections` RENAME TO `corrections`;
--> statement-breakpoint
INSERT INTO `route_steps` (`ruta`, `etapa`, `posicion`, `anterior`, `created_at`, `updated_at`, `escritura_id`) SELECT `ruta`, `etapa`, `posicion`, `anterior`, `created_at`, `updated_at`, `escritura_id` FROM `__copia_route_steps`;
--> statement-breakpoint
-- Rutas con Ingeniería (ADR 0048): un INSERT por ruta (D1 limita los términos de un VALUES).
-- El catálogo vuelve a ser inmutable con los triggers de más abajo.
--> statement-breakpoint
INSERT INTO route_steps (ruta, etapa, posicion, anterior, created_at, updated_at) VALUES
  ('ingenieria,fundicion', 'ingenieria', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ingenieria,fundicion', 'fundicion', 2, 'ingenieria', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ingenieria,fundicion', 'recepcion', 3, 'fundicion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
--> statement-breakpoint
INSERT INTO route_steps (ruta, etapa, posicion, anterior, created_at, updated_at) VALUES
  ('ingenieria,mecanizado', 'ingenieria', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ingenieria,mecanizado', 'mecanizado', 2, 'ingenieria', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ingenieria,mecanizado', 'recepcion', 3, 'mecanizado', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
--> statement-breakpoint
INSERT INTO route_steps (ruta, etapa, posicion, anterior, created_at, updated_at) VALUES
  ('ingenieria,alistamiento', 'ingenieria', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ingenieria,alistamiento', 'alistamiento', 2, 'ingenieria', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ingenieria,alistamiento', 'recepcion', 3, 'alistamiento', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
--> statement-breakpoint
INSERT INTO route_steps (ruta, etapa, posicion, anterior, created_at, updated_at) VALUES
  ('ingenieria,fundicion,mecanizado', 'ingenieria', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ingenieria,fundicion,mecanizado', 'fundicion', 2, 'ingenieria', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ingenieria,fundicion,mecanizado', 'mecanizado', 3, 'fundicion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ingenieria,fundicion,mecanizado', 'recepcion', 4, 'mecanizado', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
--> statement-breakpoint
INSERT INTO route_steps (ruta, etapa, posicion, anterior, created_at, updated_at) VALUES
  ('ingenieria,fundicion,alistamiento', 'ingenieria', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ingenieria,fundicion,alistamiento', 'fundicion', 2, 'ingenieria', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ingenieria,fundicion,alistamiento', 'alistamiento', 3, 'fundicion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ingenieria,fundicion,alistamiento', 'recepcion', 4, 'alistamiento', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
--> statement-breakpoint
INSERT INTO route_steps (ruta, etapa, posicion, anterior, created_at, updated_at) VALUES
  ('ingenieria,mecanizado,alistamiento', 'ingenieria', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ingenieria,mecanizado,alistamiento', 'mecanizado', 2, 'ingenieria', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ingenieria,mecanizado,alistamiento', 'alistamiento', 3, 'mecanizado', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ingenieria,mecanizado,alistamiento', 'recepcion', 4, 'alistamiento', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
--> statement-breakpoint
INSERT INTO route_steps (ruta, etapa, posicion, anterior, created_at, updated_at) VALUES
  ('ingenieria,fundicion,mecanizado,alistamiento', 'ingenieria', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ingenieria,fundicion,mecanizado,alistamiento', 'fundicion', 2, 'ingenieria', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ingenieria,fundicion,mecanizado,alistamiento', 'mecanizado', 3, 'fundicion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ingenieria,fundicion,mecanizado,alistamiento', 'alistamiento', 4, 'mecanizado', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ingenieria,fundicion,mecanizado,alistamiento', 'recepcion', 5, 'alistamiento', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
--> statement-breakpoint
INSERT INTO `mfg_orders` (`id`, `codigo`, `product_id`, `producto_codigo`, `producto_cliente`, `producto_descripcion`, `producto_material`, `producto_peso_kg`, `cantidad`, `fecha_entrega`, `ruta`, `parent_id`, `raiz_id`, `origen_novedad_id`, `estado`, `cerrada_at`, `creada_por`, `version`, `correccion_id`, `created_at`, `updated_at`, `escritura_id`, `responsable_id`) SELECT `id`, `codigo`, `product_id`, `producto_codigo`, `producto_cliente`, `producto_descripcion`, `producto_material`, `producto_peso_kg`, `cantidad`, `fecha_entrega`, `ruta`, `parent_id`, `raiz_id`, `origen_novedad_id`, `estado`, `cerrada_at`, `creada_por`, `version`, `correccion_id`, `created_at`, `updated_at`, `escritura_id`, `responsable_id` FROM `__copia_mfg_orders`;
--> statement-breakpoint
INSERT INTO `stage_reports` (`id`, `order_id`, `etapa`, `tipo`, `buenas`, `fin`, `reportado_por`, `client_created_at`, `server_received_at`, `correccion_id`, `created_at`, `updated_at`, `escritura_id`) SELECT `id`, `order_id`, `etapa`, `tipo`, `buenas`, `fin`, `reportado_por`, `client_created_at`, `server_received_at`, `correccion_id`, `created_at`, `updated_at`, `escritura_id` FROM `__copia_stage_reports`;
--> statement-breakpoint
INSERT INTO `stage_incidents` (`id`, `order_id`, `etapa`, `tipo_id`, `cantidad`, `descripcion`, `estado`, `corrige_a`, `reponer_desde_inicio`, `decidida_por`, `decidida_at`, `motivo_decision`, `reportado_por`, `client_created_at`, `server_received_at`, `version`, `correccion_id`, `created_at`, `updated_at`, `escritura_id`) SELECT `id`, `order_id`, `etapa`, `tipo_id`, `cantidad`, `descripcion`, `estado`, `corrige_a`, `reponer_desde_inicio`, `decidida_por`, `decidida_at`, `motivo_decision`, `reportado_por`, `client_created_at`, `server_received_at`, `version`, `correccion_id`, `created_at`, `updated_at`, `escritura_id` FROM `__copia_stage_incidents`;
--> statement-breakpoint
INSERT INTO `corrections` (`id`, `entidad`, `entidad_id`, `campo`, `valor_anterior`, `valor_nuevo`, `motivo`, `corregido_por`, `order_id`, `created_at`, `updated_at`, `escritura_id`) SELECT `id`, `entidad`, `entidad_id`, `campo`, `valor_anterior`, `valor_nuevo`, `motivo`, `corregido_por`, `order_id`, `created_at`, `updated_at`, `escritura_id` FROM `__copia_corrections`;
--> statement-breakpoint
DROP TABLE `__copia_route_steps`;
--> statement-breakpoint
DROP TABLE `__copia_mfg_orders`;
--> statement-breakpoint
DROP TABLE `__copia_stage_reports`;
--> statement-breakpoint
DROP TABLE `__copia_stage_incidents`;
--> statement-breakpoint
DROP TABLE `__copia_corrections`;
--> statement-breakpoint
CREATE INDEX `corrections_entidad_entidad_id` ON `corrections` (`entidad`,`entidad_id`);
--> statement-breakpoint
CREATE INDEX `corrections_order_id` ON `corrections` (`order_id`);
--> statement-breakpoint
CREATE INDEX `mfg_orders_abiertas_id` ON `mfg_orders` (`id`) WHERE estado = 'abierta';
--> statement-breakpoint
CREATE UNIQUE INDEX `mfg_orders_codigo_unico` ON `mfg_orders` (`codigo`);
--> statement-breakpoint
CREATE UNIQUE INDEX `mfg_orders_origen_novedad_id_unico` ON `mfg_orders` (`origen_novedad_id`) WHERE origen_novedad_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX `mfg_orders_parent_id` ON `mfg_orders` (`parent_id`);
--> statement-breakpoint
CREATE INDEX `mfg_orders_product_id` ON `mfg_orders` (`product_id`);
--> statement-breakpoint
CREATE INDEX `mfg_orders_raiz_id` ON `mfg_orders` (`raiz_id`);
--> statement-breakpoint
CREATE INDEX `mfg_orders_responsable_id` ON `mfg_orders` (`responsable_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `route_steps_ruta_posicion_unico` ON `route_steps` (`ruta`,`posicion`);
--> statement-breakpoint
CREATE UNIQUE INDEX `stage_incidents_corrige_a_unico` ON `stage_incidents` (`corrige_a`) WHERE corrige_a IS NOT NULL;
--> statement-breakpoint
CREATE INDEX `stage_incidents_order_id_etapa` ON `stage_incidents` (`order_id`,`etapa`);
--> statement-breakpoint
CREATE INDEX `stage_incidents_pendientes_id` ON `stage_incidents` (`id`) WHERE estado = 'pendiente';
--> statement-breakpoint
CREATE INDEX `stage_incidents_tipo_id` ON `stage_incidents` (`tipo_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `stage_reports_inicio_unico` ON `stage_reports` (`order_id`,`etapa`) WHERE tipo = 'inicio';
--> statement-breakpoint
CREATE INDEX `stage_reports_order_id_etapa` ON `stage_reports` (`order_id`,`etapa`);
--> statement-breakpoint
CREATE INDEX `mfg_orders_purchase_order_id` ON `mfg_orders` (`purchase_order_id`);
--> statement-breakpoint
CREATE VIEW stage_balance AS
SELECT
  e.order_id AS order_id,
  e.etapa AS etapa,
  e.posicion AS posicion,
  e.entradas AS entradas,
  e.buenas AS buenas,
  e.detenidas AS detenidas,
  e.entradas - e.buenas - e.detenidas AS en_proceso
FROM (
  SELECT
    o.id AS order_id,
    s.etapa AS etapa,
    s.posicion AS posicion,
    CASE
      WHEN s.anterior IS NULL THEN o.cantidad
      -- Ingeniería no cuenta piezas (ADR 0048): al terminar entrega la cantidad completa.
      WHEN s.anterior = 'ingenieria' THEN
        CASE WHEN EXISTS (SELECT 1 FROM stage_reports AS r
                          WHERE r.order_id = o.id AND r.etapa = 'ingenieria' AND r.fin = 1)
             THEN o.cantidad ELSE 0 END
      ELSE COALESCE(
        (SELECT sum(r.buenas) FROM stage_reports AS r
         WHERE r.order_id = o.id AND r.etapa = s.anterior),
        0
      )
    END AS entradas,
    CASE
      WHEN s.etapa = 'ingenieria' THEN
        CASE WHEN EXISTS (SELECT 1 FROM stage_reports AS r
                          WHERE r.order_id = o.id AND r.etapa = 'ingenieria' AND r.fin = 1)
             THEN o.cantidad ELSE 0 END
      ELSE COALESCE(
        (SELECT sum(r.buenas) FROM stage_reports AS r WHERE r.order_id = o.id AND r.etapa = s.etapa),
        0
      )
    END AS buenas,
    COALESCE(
      (SELECT sum(i.cantidad) FROM stage_incidents AS i
       WHERE i.order_id = o.id AND i.etapa = s.etapa
         AND (
           i.estado IN ('pendiente', 'aprobada')
           OR (i.estado = 'rechazada'
               AND NOT EXISTS (SELECT 1 FROM stage_incidents AS c WHERE c.corrige_a = i.id))
         )),
      0
    ) AS detenidas
  FROM mfg_orders AS o
  JOIN route_steps AS s ON s.ruta = o.ruta
) AS e;
--> statement-breakpoint
CREATE TRIGGER corrections_aplica_mfg_orders_cantidad
AFTER INSERT ON corrections
WHEN NEW.entidad = 'mfg_orders' AND NEW.campo = 'cantidad'
BEGIN
  UPDATE mfg_orders
  SET cantidad = CAST(NEW.valor_nuevo AS INTEGER), correccion_id = NEW.id,
      version = version + 1, updated_at = NEW.created_at
  WHERE id = NEW.entidad_id;
END;
--> statement-breakpoint
CREATE TRIGGER corrections_aplica_mfg_orders_fecha_entrega
AFTER INSERT ON corrections
WHEN NEW.entidad = 'mfg_orders' AND NEW.campo = 'fecha_entrega'
BEGIN
  UPDATE mfg_orders
  SET fecha_entrega = NEW.valor_nuevo, correccion_id = NEW.id,
      version = version + 1, updated_at = NEW.created_at
  WHERE id = NEW.entidad_id;
END;
--> statement-breakpoint
CREATE TRIGGER corrections_aplica_po_allocations_cantidad
AFTER INSERT ON corrections
WHEN NEW.entidad = 'po_allocations' AND NEW.campo = 'cantidad'
BEGIN
  UPDATE po_allocations
  SET cantidad = CAST(NEW.valor_nuevo AS INTEGER), correccion_id = NEW.id, updated_at = NEW.created_at
  WHERE id = NEW.entidad_id;
END;
--> statement-breakpoint
CREATE TRIGGER corrections_aplica_purchase_order_lines_cantidad
AFTER INSERT ON corrections
WHEN NEW.entidad = 'purchase_order_lines' AND NEW.campo = 'cantidad'
BEGIN
  UPDATE purchase_order_lines
  SET cantidad = CAST(NEW.valor_nuevo AS INTEGER), correccion_id = NEW.id, updated_at = NEW.created_at
  WHERE id = NEW.entidad_id;
END;
--> statement-breakpoint
CREATE TRIGGER corrections_aplica_stage_incidents_cantidad
AFTER INSERT ON corrections
WHEN NEW.entidad = 'stage_incidents' AND NEW.campo = 'cantidad'
BEGIN
  UPDATE stage_incidents
  SET cantidad = CAST(NEW.valor_nuevo AS INTEGER), correccion_id = NEW.id,
      version = version + 1, updated_at = NEW.created_at
  WHERE id = NEW.entidad_id;
END;
--> statement-breakpoint
CREATE TRIGGER corrections_aplica_stage_incidents_estado
AFTER INSERT ON corrections
WHEN NEW.entidad = 'stage_incidents' AND NEW.campo = 'estado'
BEGIN
  UPDATE stage_incidents
  SET estado = 'corregida', cantidad = 0, correccion_id = NEW.id,
      version = version + 1, updated_at = NEW.created_at
  WHERE id = NEW.entidad_id;
END;
--> statement-breakpoint
CREATE TRIGGER corrections_aplica_stage_reports_buenas
AFTER INSERT ON corrections
WHEN NEW.entidad = 'stage_reports' AND NEW.campo = 'buenas'
BEGIN
  UPDATE stage_reports
  SET buenas = CAST(NEW.valor_nuevo AS INTEGER), correccion_id = NEW.id, updated_at = NEW.created_at
  WHERE id = NEW.entidad_id;
END;
--> statement-breakpoint
CREATE TRIGGER corrections_insercion_valida
BEFORE INSERT ON corrections
BEGIN
  SELECT RAISE(ABORT, 'CORRECCION_INVALIDA')
  WHERE (NEW.entidad || '.' || NEW.campo) NOT IN (
    'mfg_orders.cantidad', 'mfg_orders.fecha_entrega', 'stage_reports.buenas',
    'stage_incidents.cantidad', 'stage_incidents.estado', 'purchase_order_lines.cantidad',
    'po_allocations.cantidad', 'mfg_orders.purchase_order_id'
  );
  SELECT RAISE(ABORT, 'PERMISO_DENEGADO')
  WHERE NOT EXISTS (
    SELECT 1 FROM users AS u WHERE u.id = NEW.corregido_por AND u.rol = 'admin' AND u.activo = 1
  );
  -- Piezas: texto de un entero decimal sin ceros a la izquierda.
  SELECT RAISE(ABORT, 'CORRECCION_INVALIDA')
  WHERE NEW.campo IN ('cantidad', 'buenas')
    AND (NEW.valor_nuevo GLOB '*[^0-9]*' OR NEW.valor_nuevo = ''
         OR CAST(CAST(NEW.valor_nuevo AS INTEGER) AS TEXT) <> NEW.valor_nuevo
         OR length(NEW.valor_nuevo) > 9);
  SELECT RAISE(ABORT, 'CORRECCION_INVALIDA')
  WHERE NEW.entidad IN ('mfg_orders', 'purchase_order_lines') AND NEW.campo = 'cantidad'
    AND CAST(NEW.valor_nuevo AS INTEGER) < 1;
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
      ELSE NULL
    END;
  SELECT RAISE(ABORT, 'ORDEN_CERRADA')
  WHERE NEW.entidad IN ('mfg_orders', 'stage_reports', 'stage_incidents')
    AND (SELECT o.estado FROM mfg_orders AS o WHERE o.id = NEW.order_id) IS NOT 'abierta';
  -- El valor anterior es el actual y el estado de la entidad lo permite.
  SELECT RAISE(ABORT, 'CORRECCION_DESACTUALIZADA')
  WHERE NOT EXISTS (
    SELECT 1 FROM mfg_orders AS o
    WHERE NEW.entidad = 'mfg_orders' AND o.id = NEW.entidad_id
      AND ((NEW.campo = 'cantidad' AND CAST(o.cantidad AS TEXT) = NEW.valor_anterior)
        OR (NEW.campo = 'fecha_entrega' AND o.fecha_entrega = NEW.valor_anterior)
        OR (NEW.campo = 'purchase_order_id' AND COALESCE(o.purchase_order_id, '') = NEW.valor_anterior))
    UNION ALL
    SELECT 1 FROM stage_reports AS r
    WHERE NEW.entidad = 'stage_reports' AND r.id = NEW.entidad_id
      AND CAST(r.buenas AS TEXT) = NEW.valor_anterior
    UNION ALL
    SELECT 1 FROM stage_incidents AS i
    WHERE NEW.entidad = 'stage_incidents' AND i.id = NEW.entidad_id
      AND ((NEW.campo = 'cantidad' AND i.estado IN ('pendiente', 'rechazada')
            AND CAST(i.cantidad AS TEXT) = NEW.valor_anterior)
        OR (NEW.campo = 'estado' AND i.estado = NEW.valor_anterior))
    UNION ALL
    SELECT 1 FROM purchase_order_lines AS l
    WHERE NEW.entidad = 'purchase_order_lines' AND l.id = NEW.entidad_id
      AND CAST(l.cantidad AS TEXT) = NEW.valor_anterior
    UNION ALL
    SELECT 1 FROM po_allocations AS a
    WHERE NEW.entidad = 'po_allocations' AND a.id = NEW.entidad_id
      AND CAST(a.cantidad AS TEXT) = NEW.valor_anterior
  );
END;
--> statement-breakpoint
CREATE TRIGGER corrections_no_delete
BEFORE DELETE ON corrections
BEGIN
  SELECT RAISE(ABORT, 'corrections no admite DELETE: es un registro de auditoría');
END;
--> statement-breakpoint
CREATE TRIGGER corrections_no_update
BEFORE UPDATE ON corrections
BEGIN
  SELECT RAISE(ABORT, 'una corrección es inmutable');
END;
--> statement-breakpoint
CREATE TRIGGER mfg_orders_cerrada_terminal
BEFORE UPDATE ON mfg_orders
WHEN OLD.estado = 'cerrada'
BEGIN
  SELECT RAISE(ABORT, 'ORDEN_CERRADA');
END;
--> statement-breakpoint
CREATE TRIGGER mfg_orders_cierre
BEFORE UPDATE OF estado ON mfg_orders
WHEN NEW.estado IS NOT OLD.estado
BEGIN
  SELECT RAISE(ABORT, 'transición de estado de orden de producción no permitida')
  WHERE NOT (OLD.estado = 'abierta' AND NEW.estado = 'cerrada');
  SELECT RAISE(ABORT, 'ORDEN_INCOMPLETA')
  WHERE NEW.cantidad IS NOT (
      COALESCE((SELECT sum(r.buenas) FROM stage_reports AS r
                WHERE r.order_id = OLD.id AND r.etapa = 'recepcion'), 0)
      + COALESCE((SELECT sum(i.cantidad) FROM stage_incidents AS i
                  WHERE i.order_id = OLD.id AND i.estado = 'aprobada'), 0)
    )
    OR EXISTS (SELECT 1 FROM stage_incidents AS i
               WHERE i.order_id = OLD.id AND i.estado IN ('pendiente', 'rechazada'))
    OR EXISTS (SELECT 1 FROM mfg_orders AS h WHERE h.parent_id = OLD.id AND h.estado <> 'cerrada')
    -- Revisión de esquema E-01: una novedad aprobada con piezas debe tener su suborden; sin ella el
    -- cierre contaría como repuestas unas piezas que nadie repone.
    OR EXISTS (
      SELECT 1 FROM stage_incidents AS i
      WHERE i.order_id = OLD.id AND i.estado = 'aprobada' AND i.cantidad > 0
        AND NOT EXISTS (SELECT 1 FROM mfg_orders AS h WHERE h.origen_novedad_id = i.id)
    );
END;
--> statement-breakpoint
CREATE TRIGGER mfg_orders_conservacion
AFTER UPDATE OF cantidad ON mfg_orders
WHEN EXISTS (
  SELECT 1 FROM stage_balance AS b WHERE b.order_id = NEW.id AND b.en_proceso < 0
)
BEGIN
  SELECT RAISE(ABORT, 'CONSERVACION_ETAPA');
END;
--> statement-breakpoint
CREATE TRIGGER mfg_orders_corregibles
BEFORE UPDATE ON mfg_orders
WHEN NEW.cantidad IS NOT OLD.cantidad
  OR NEW.fecha_entrega IS NOT OLD.fecha_entrega
  OR NEW.purchase_order_id IS NOT OLD.purchase_order_id
  OR NEW.correccion_id IS NOT OLD.correccion_id
BEGIN
  SELECT RAISE(ABORT, 'la cantidad y la fecha de entrega de una orden solo cambian por corrección')
  WHERE NEW.correccion_id IS OLD.correccion_id
    OR NOT EXISTS (
      SELECT 1 FROM corrections AS c
      WHERE c.id = NEW.correccion_id
        AND c.entidad = 'mfg_orders'
        AND c.entidad_id = OLD.id
        AND NOT EXISTS (
          SELECT 1 FROM corrections AS c2
          WHERE c2.entidad = 'mfg_orders' AND c2.entidad_id = OLD.id AND c2.rowid > c.rowid
        )
        AND (
          (c.campo = 'cantidad'
            AND c.valor_anterior = CAST(OLD.cantidad AS TEXT)
            AND c.valor_nuevo = CAST(NEW.cantidad AS TEXT)
            AND NEW.fecha_entrega IS OLD.fecha_entrega
            AND NEW.purchase_order_id IS OLD.purchase_order_id)
          OR (c.campo = 'fecha_entrega'
            AND c.valor_anterior = OLD.fecha_entrega
            AND c.valor_nuevo = NEW.fecha_entrega
            AND NEW.cantidad IS OLD.cantidad
            AND NEW.purchase_order_id IS OLD.purchase_order_id)
          OR (c.campo = 'purchase_order_id'
            AND c.valor_anterior = COALESCE(OLD.purchase_order_id, '')
            AND c.valor_nuevo = COALESCE(NEW.purchase_order_id, '')
            AND NEW.cantidad IS OLD.cantidad
            AND NEW.fecha_entrega IS OLD.fecha_entrega)
        )
    );
END;
--> statement-breakpoint
CREATE TRIGGER mfg_orders_inmutables
BEFORE UPDATE ON mfg_orders
WHEN NEW.id IS NOT OLD.id
  OR NEW.codigo IS NOT OLD.codigo
  OR NEW.product_id IS NOT OLD.product_id
  OR NEW.producto_codigo IS NOT OLD.producto_codigo
  OR NEW.producto_cliente IS NOT OLD.producto_cliente
  OR NEW.producto_descripcion IS NOT OLD.producto_descripcion
  OR NEW.producto_material IS NOT OLD.producto_material
  OR NEW.producto_peso_kg IS NOT OLD.producto_peso_kg
  OR NEW.ruta IS NOT OLD.ruta
  OR NEW.parent_id IS NOT OLD.parent_id
  OR NEW.raiz_id IS NOT OLD.raiz_id
  OR NEW.origen_novedad_id IS NOT OLD.origen_novedad_id
  OR NEW.creada_por IS NOT OLD.creada_por
  OR NEW.created_at IS NOT OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'los datos fijos de una orden de producción no cambian');
END;
--> statement-breakpoint
CREATE TRIGGER mfg_orders_insercion_valida
BEFORE INSERT ON mfg_orders
BEGIN
  SELECT RAISE(ABORT, 'una orden de producción nace abierta y con version 1')
  WHERE NEW.estado IS NOT 'abierta' OR NEW.version IS NOT 1 OR NEW.correccion_id IS NOT NULL;
  SELECT RAISE(ABORT, 'la copia del producto de la orden no coincide con el producto')
  WHERE NEW.parent_id IS NULL AND NOT EXISTS (
    SELECT 1 FROM products AS p
    WHERE p.id = NEW.product_id
      AND p.codigo IS NEW.producto_codigo
      AND p.cliente IS NEW.producto_cliente
      AND p.descripcion IS NEW.producto_descripcion
      AND p.material IS NEW.producto_material
      AND p.peso_kg IS NEW.producto_peso_kg
  );
  SELECT RAISE(ABORT, 'SUBORDEN_INVALIDA')
  WHERE NEW.parent_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM mfg_orders AS padre
    JOIN stage_incidents AS i ON i.id = NEW.origen_novedad_id
    WHERE padre.id = NEW.parent_id
      AND padre.estado = 'abierta'
      AND padre.raiz_id = NEW.raiz_id
      AND padre.product_id = NEW.product_id
      AND padre.producto_codigo IS NEW.producto_codigo
      AND padre.producto_cliente IS NEW.producto_cliente
      AND padre.producto_descripcion IS NEW.producto_descripcion
      AND padre.producto_material IS NEW.producto_material
      AND padre.producto_peso_kg IS NEW.producto_peso_kg
      AND padre.fecha_entrega = NEW.fecha_entrega
      AND padre.purchase_order_id IS NEW.purchase_order_id
      AND NEW.ruta NOT LIKE 'ingenieria%'
      AND i.order_id = padre.id
      AND i.estado = 'aprobada'
      AND i.cantidad = NEW.cantidad
  );
END;
--> statement-breakpoint
CREATE TRIGGER mfg_orders_no_delete
BEFORE DELETE ON mfg_orders
BEGIN
  SELECT RAISE(ABORT, 'mfg_orders no admite DELETE: se usan estados');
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
CREATE TRIGGER mfg_orders_version
BEFORE UPDATE ON mfg_orders
WHEN NEW.version IS NOT OLD.version + 1
BEGIN
  SELECT RAISE(ABORT, 'todo cambio de una orden de producción debe incrementar version en 1');
END;
--> statement-breakpoint
CREATE TRIGGER po_allocations_inmutable
BEFORE UPDATE ON po_allocations
BEGIN
  SELECT RAISE(ABORT, 'una asignación es inmutable')
  WHERE NEW.id IS NOT OLD.id
    OR NEW.line_id IS NOT OLD.line_id
    OR NEW.order_id IS NOT OLD.order_id
    OR NEW.asignada_por IS NOT OLD.asignada_por
    OR NEW.created_at IS NOT OLD.created_at;
  SELECT RAISE(ABORT, 'la cantidad de una asignación solo cambia por corrección')
  WHERE (NEW.cantidad IS NOT OLD.cantidad OR NEW.correccion_id IS NOT OLD.correccion_id)
    AND (
      NEW.correccion_id IS OLD.correccion_id
      OR NOT EXISTS (
        SELECT 1 FROM corrections AS c
        WHERE c.id = NEW.correccion_id
          AND c.entidad = 'po_allocations'
          AND c.entidad_id = OLD.id
          AND c.campo = 'cantidad'
          AND c.valor_anterior = CAST(OLD.cantidad AS TEXT)
          AND c.valor_nuevo = CAST(NEW.cantidad AS TEXT)
          AND NOT EXISTS (
            SELECT 1 FROM corrections AS c2
            WHERE c2.entidad = 'po_allocations' AND c2.entidad_id = OLD.id AND c2.rowid > c.rowid
          )
      )
    );
END;
--> statement-breakpoint
CREATE TRIGGER po_allocations_insercion_valida
BEFORE INSERT ON po_allocations
BEGIN
  SELECT RAISE(ABORT, 'una asignación nace con piezas y sin corrección')
  WHERE NEW.cantidad < 1 OR NEW.correccion_id IS NOT NULL;
  SELECT RAISE(ABORT, 'PRODUCTO_NO_COINCIDE')
  WHERE (SELECT l.product_id FROM purchase_order_lines AS l WHERE l.id = NEW.line_id)
    IS NOT (SELECT o.product_id FROM mfg_orders AS o WHERE o.id = NEW.order_id);
END;
--> statement-breakpoint
CREATE TRIGGER po_allocations_limites_insert
AFTER INSERT ON po_allocations
BEGIN
  SELECT RAISE(ABORT, 'ASIGNACION_EXCEDE_RECIBIDO')
  WHERE (SELECT sum(a.cantidad) FROM po_allocations AS a WHERE a.order_id = NEW.order_id)
    > COALESCE((SELECT sum(r.buenas) FROM stage_reports AS r
                WHERE r.order_id = NEW.order_id AND r.etapa = 'recepcion'), 0);
  SELECT RAISE(ABORT, 'ASIGNACION_EXCEDE_LINEA')
  WHERE (SELECT sum(a.cantidad) FROM po_allocations AS a WHERE a.line_id = NEW.line_id)
    > (SELECT l.cantidad FROM purchase_order_lines AS l WHERE l.id = NEW.line_id);
END;
--> statement-breakpoint
CREATE TRIGGER po_allocations_limites_update
AFTER UPDATE OF cantidad ON po_allocations
BEGIN
  SELECT RAISE(ABORT, 'ASIGNACION_EXCEDE_RECIBIDO')
  WHERE (SELECT sum(a.cantidad) FROM po_allocations AS a WHERE a.order_id = NEW.order_id)
    > COALESCE((SELECT sum(r.buenas) FROM stage_reports AS r
                WHERE r.order_id = NEW.order_id AND r.etapa = 'recepcion'), 0);
  SELECT RAISE(ABORT, 'ASIGNACION_EXCEDE_LINEA')
  WHERE (SELECT sum(a.cantidad) FROM po_allocations AS a WHERE a.line_id = NEW.line_id)
    > (SELECT l.cantidad FROM purchase_order_lines AS l WHERE l.id = NEW.line_id);
END;
--> statement-breakpoint
CREATE TRIGGER purchase_order_lines_inmutable
BEFORE UPDATE ON purchase_order_lines
BEGIN
  SELECT RAISE(ABORT, 'una línea de orden de compra es inmutable')
  WHERE NEW.id IS NOT OLD.id
    OR NEW.purchase_order_id IS NOT OLD.purchase_order_id
    OR NEW.product_id IS NOT OLD.product_id
    OR NEW.descripcion IS NOT OLD.descripcion
    OR NEW.unidad IS NOT OLD.unidad
    OR NEW.precio_unitario IS NOT OLD.precio_unitario
    OR NEW.created_at IS NOT OLD.created_at;
  SELECT RAISE(ABORT, 'la cantidad de una línea solo cambia por corrección')
  WHERE (NEW.cantidad IS NOT OLD.cantidad OR NEW.correccion_id IS NOT OLD.correccion_id)
    AND (
      NEW.correccion_id IS OLD.correccion_id
      OR NOT EXISTS (
        SELECT 1 FROM corrections AS c
        WHERE c.id = NEW.correccion_id
          AND c.entidad = 'purchase_order_lines'
          AND c.entidad_id = OLD.id
          AND c.campo = 'cantidad'
          AND c.valor_anterior = CAST(OLD.cantidad AS TEXT)
          AND c.valor_nuevo = CAST(NEW.cantidad AS TEXT)
          AND NOT EXISTS (
            SELECT 1 FROM corrections AS c2
            WHERE c2.entidad = 'purchase_order_lines' AND c2.entidad_id = OLD.id
              AND c2.rowid > c.rowid
          )
      )
    );
END;
--> statement-breakpoint
CREATE TRIGGER route_steps_no_delete
BEFORE DELETE ON route_steps
BEGIN
  SELECT RAISE(ABORT, 'route_steps no admite DELETE: es un catálogo fijo');
END;
--> statement-breakpoint
CREATE TRIGGER route_steps_no_insert
BEFORE INSERT ON route_steps
BEGIN
  SELECT RAISE(ABORT, 'route_steps es un catálogo fijo: se cambia con una migración');
END;
--> statement-breakpoint
CREATE TRIGGER route_steps_no_update
BEFORE UPDATE ON route_steps
BEGIN
  SELECT RAISE(ABORT, 'route_steps es un catálogo fijo: se cambia con una migración');
END;
--> statement-breakpoint
CREATE TRIGGER stage_incidents_conservacion_insert
AFTER INSERT ON stage_incidents
WHEN EXISTS (
  SELECT 1 FROM stage_balance AS b WHERE b.order_id = NEW.order_id AND b.en_proceso < 0
)
BEGIN
  SELECT RAISE(ABORT, 'CONSERVACION_ETAPA');
END;
--> statement-breakpoint
CREATE TRIGGER stage_incidents_conservacion_update
AFTER UPDATE OF cantidad, estado ON stage_incidents
BEGIN
  SELECT RAISE(ABORT, 'CONSERVACION_ETAPA')
  WHERE EXISTS (
    SELECT 1 FROM stage_balance AS b WHERE b.order_id = NEW.order_id AND b.en_proceso < 0
  );
  SELECT RAISE(ABORT, 'ASIGNACION_EXCEDE_RECIBIDO')
  WHERE NEW.etapa = 'recepcion'
    AND COALESCE((SELECT sum(a.cantidad) FROM po_allocations AS a WHERE a.order_id = NEW.order_id), 0)
      > COALESCE((SELECT sum(r.buenas) FROM stage_reports AS r
                  WHERE r.order_id = NEW.order_id AND r.etapa = 'recepcion'), 0);
END;
--> statement-breakpoint
CREATE TRIGGER stage_incidents_corregibles
BEFORE UPDATE ON stage_incidents
WHEN NEW.cantidad IS NOT OLD.cantidad OR NEW.correccion_id IS NOT OLD.correccion_id
BEGIN
  SELECT RAISE(ABORT, 'la cantidad de una novedad solo cambia por corrección')
  WHERE NEW.correccion_id IS OLD.correccion_id
    OR NOT EXISTS (
      SELECT 1 FROM corrections AS c
      WHERE c.id = NEW.correccion_id
        AND c.entidad = 'stage_incidents'
        AND c.entidad_id = OLD.id
        AND NOT EXISTS (
          SELECT 1 FROM corrections AS c2
          WHERE c2.entidad = 'stage_incidents' AND c2.entidad_id = OLD.id AND c2.rowid > c.rowid
        )
        AND (
          (c.campo = 'cantidad'
            AND OLD.estado IN ('pendiente', 'rechazada')
            AND NEW.estado IS OLD.estado
            AND c.valor_anterior = CAST(OLD.cantidad AS TEXT)
            AND c.valor_nuevo = CAST(NEW.cantidad AS TEXT))
          OR (c.campo = 'estado' AND NEW.estado = 'corregida' AND NEW.cantidad = 0)
        )
    );
END;
--> statement-breakpoint
CREATE TRIGGER stage_incidents_decision_inmutable
BEFORE UPDATE ON stage_incidents
WHEN OLD.estado <> 'pendiente' AND (
  NEW.decidida_por IS NOT OLD.decidida_por
  OR NEW.decidida_at IS NOT OLD.decidida_at
  OR NEW.motivo_decision IS NOT OLD.motivo_decision
  OR NEW.reponer_desde_inicio IS NOT OLD.reponer_desde_inicio
)
BEGIN
  SELECT RAISE(ABORT, 'la decisión de una novedad no cambia');
END;
--> statement-breakpoint
CREATE TRIGGER stage_incidents_inmutables
BEFORE UPDATE ON stage_incidents
WHEN NEW.id IS NOT OLD.id
  OR NEW.order_id IS NOT OLD.order_id
  OR NEW.etapa IS NOT OLD.etapa
  OR NEW.tipo_id IS NOT OLD.tipo_id
  OR NEW.descripcion IS NOT OLD.descripcion
  OR NEW.corrige_a IS NOT OLD.corrige_a
  OR NEW.reportado_por IS NOT OLD.reportado_por
  OR NEW.client_created_at IS NOT OLD.client_created_at
  OR NEW.server_received_at IS NOT OLD.server_received_at
  OR NEW.created_at IS NOT OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'los datos reportados de una novedad de etapa no cambian');
END;
--> statement-breakpoint
CREATE TRIGGER stage_incidents_insercion_valida
BEFORE INSERT ON stage_incidents
BEGIN
  SELECT RAISE(ABORT, 'id de novedad de etapa no es un UUID en minúsculas')
  WHERE length(NEW.id) <> 36 OR NEW.id GLOB '*[^0-9a-f-]*';
  SELECT RAISE(ABORT, 'una novedad de etapa nace pendiente, sin decisión y con version 1')
  WHERE NEW.estado IS NOT 'pendiente' OR NEW.version IS NOT 1 OR NEW.correccion_id IS NOT NULL;
  SELECT RAISE(ABORT, 'ORDEN_CERRADA')
  WHERE (SELECT o.estado FROM mfg_orders AS o WHERE o.id = NEW.order_id) IS NOT 'abierta';
  SELECT RAISE(ABORT, 'ETAPA_FUERA_DE_RUTA')
  WHERE NOT EXISTS (
    SELECT 1 FROM mfg_orders AS o JOIN route_steps AS s ON s.ruta = o.ruta
    WHERE o.id = NEW.order_id AND s.etapa = NEW.etapa
  );
  SELECT RAISE(ABORT, 'INGENIERIA_SIN_PIEZAS')
  WHERE NEW.etapa = 'ingenieria' AND NEW.cantidad <> 0;
  SELECT RAISE(ABORT, 'el tipo de novedad del sistema solo se usa en la recepción')
  WHERE NEW.etapa <> 'recepcion'
    AND (SELECT t.sistema FROM incident_types AS t WHERE t.id = NEW.tipo_id) = 1;
  SELECT RAISE(ABORT, 'NOVEDAD_NO_RECHAZADA')
  WHERE NEW.corrige_a IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM stage_incidents AS v
    WHERE v.id = NEW.corrige_a
      AND v.estado = 'rechazada'
      AND v.order_id = NEW.order_id
      AND v.etapa = NEW.etapa
      AND v.reportado_por = NEW.reportado_por
  );
END;
--> statement-breakpoint
CREATE TRIGGER stage_incidents_no_delete
BEFORE DELETE ON stage_incidents
BEGIN
  SELECT RAISE(ABORT, 'stage_incidents no admite DELETE: se usan estados');
END;
--> statement-breakpoint
CREATE TRIGGER stage_incidents_orden_cerrada
BEFORE UPDATE ON stage_incidents
WHEN (SELECT o.estado FROM mfg_orders AS o WHERE o.id = OLD.order_id) IS NOT 'abierta'
BEGIN
  SELECT RAISE(ABORT, 'ORDEN_CERRADA');
END;
--> statement-breakpoint
CREATE TRIGGER stage_incidents_transicion
BEFORE UPDATE OF estado ON stage_incidents
WHEN NEW.estado IS NOT OLD.estado
BEGIN
  SELECT RAISE(ABORT, 'NOVEDAD_NO_PENDIENTE')
  WHERE NEW.estado IN ('aprobada', 'rechazada') AND OLD.estado <> 'pendiente';
  SELECT RAISE(ABORT, 'NOVEDAD_NO_RECHAZADA')
  WHERE NEW.estado = 'corregida' AND OLD.estado <> 'rechazada';
  SELECT RAISE(ABORT, 'transición de novedad de etapa no permitida')
  WHERE NEW.estado = 'pendiente';
  SELECT RAISE(ABORT, 'AUTOAPROBACION')
  WHERE NEW.estado IN ('aprobada', 'rechazada') AND NEW.decidida_por IS OLD.reportado_por;
  SELECT RAISE(ABORT, 'PERMISO_DENEGADO')
  WHERE NEW.estado IN ('aprobada', 'rechazada') AND NOT EXISTS (
    SELECT 1 FROM users AS u WHERE u.id = NEW.decidida_por AND u.rol = 'admin' AND u.activo = 1
  );
  SELECT RAISE(ABORT, 'una novedad rechazada se corrige con una nueva novedad o por corrección')
  WHERE NEW.estado = 'corregida'
    AND NOT EXISTS (SELECT 1 FROM stage_incidents AS c WHERE c.corrige_a = OLD.id)
    AND NOT (
      NEW.correccion_id IS NOT OLD.correccion_id
      AND NEW.cantidad = 0
      AND EXISTS (
        SELECT 1 FROM corrections AS c
        WHERE c.id = NEW.correccion_id
          AND c.entidad = 'stage_incidents'
          AND c.entidad_id = OLD.id
          AND c.campo = 'estado'
          AND c.valor_anterior = 'rechazada'
          AND c.valor_nuevo = 'corregida'
      )
    );
END;
--> statement-breakpoint
CREATE TRIGGER stage_incidents_version
BEFORE UPDATE ON stage_incidents
WHEN NEW.version IS NOT OLD.version + 1
BEGIN
  SELECT RAISE(ABORT, 'todo cambio de una novedad de etapa debe incrementar version en 1');
END;
--> statement-breakpoint
CREATE TRIGGER stage_reports_conservacion_insert
AFTER INSERT ON stage_reports
WHEN EXISTS (
  SELECT 1 FROM stage_balance AS b WHERE b.order_id = NEW.order_id AND b.en_proceso < 0
)
BEGIN
  SELECT RAISE(ABORT, 'CONSERVACION_ETAPA');
END;
--> statement-breakpoint
CREATE TRIGGER stage_reports_conservacion_update
AFTER UPDATE OF buenas ON stage_reports
BEGIN
  SELECT RAISE(ABORT, 'CONSERVACION_ETAPA')
  WHERE EXISTS (
    SELECT 1 FROM stage_balance AS b WHERE b.order_id = NEW.order_id AND b.en_proceso < 0
  );
  SELECT RAISE(ABORT, 'ASIGNACION_EXCEDE_RECIBIDO')
  WHERE NEW.etapa = 'recepcion'
    AND COALESCE((SELECT sum(a.cantidad) FROM po_allocations AS a WHERE a.order_id = NEW.order_id), 0)
      > COALESCE((SELECT sum(r.buenas) FROM stage_reports AS r
                  WHERE r.order_id = NEW.order_id AND r.etapa = 'recepcion'), 0);
END;
--> statement-breakpoint
CREATE TRIGGER stage_reports_inmutable
BEFORE UPDATE ON stage_reports
BEGIN
  SELECT RAISE(ABORT, 'un reporte de etapa es inmutable')
  WHERE NEW.id IS NOT OLD.id
    OR NEW.order_id IS NOT OLD.order_id
    OR NEW.etapa IS NOT OLD.etapa
    OR NEW.tipo IS NOT OLD.tipo
    OR NEW.fin IS NOT OLD.fin
    OR NEW.plano IS NOT OLD.plano
    OR NEW.modelo IS NOT OLD.modelo
    OR NEW.molde IS NOT OLD.molde
    OR NEW.reportado_por IS NOT OLD.reportado_por
    OR NEW.client_created_at IS NOT OLD.client_created_at
    OR NEW.server_received_at IS NOT OLD.server_received_at
    OR NEW.created_at IS NOT OLD.created_at;
  SELECT RAISE(ABORT, 'las buenas de un reporte de etapa solo cambian por corrección')
  WHERE (NEW.buenas IS NOT OLD.buenas OR NEW.correccion_id IS NOT OLD.correccion_id)
    AND (
      NEW.correccion_id IS OLD.correccion_id
      OR NOT EXISTS (
        SELECT 1 FROM corrections AS c
        WHERE c.id = NEW.correccion_id
          AND c.entidad = 'stage_reports'
          AND c.entidad_id = OLD.id
          AND c.campo = 'buenas'
          AND c.valor_anterior = CAST(OLD.buenas AS TEXT)
          AND c.valor_nuevo = CAST(NEW.buenas AS TEXT)
          AND NOT EXISTS (
            SELECT 1 FROM corrections AS c2
            WHERE c2.entidad = 'stage_reports' AND c2.entidad_id = OLD.id AND c2.rowid > c.rowid
          )
      )
    );
  SELECT RAISE(ABORT, 'ORDEN_CERRADA')
  WHERE (SELECT o.estado FROM mfg_orders AS o WHERE o.id = OLD.order_id) IS NOT 'abierta';
END;
--> statement-breakpoint
CREATE TRIGGER stage_reports_insercion_valida
BEFORE INSERT ON stage_reports
BEGIN
  SELECT RAISE(ABORT, 'id de reporte de etapa no es un UUID en minúsculas')
  WHERE length(NEW.id) <> 36 OR NEW.id GLOB '*[^0-9a-f-]*';
  SELECT RAISE(ABORT, 'un reporte de etapa nace sin corrección')
  WHERE NEW.correccion_id IS NOT NULL;
  SELECT RAISE(ABORT, 'ORDEN_CERRADA')
  WHERE (SELECT o.estado FROM mfg_orders AS o WHERE o.id = NEW.order_id) IS NOT 'abierta';
  SELECT RAISE(ABORT, 'ETAPA_FUERA_DE_RUTA')
  WHERE NOT EXISTS (
    SELECT 1 FROM mfg_orders AS o JOIN route_steps AS s ON s.ruta = o.ruta
    WHERE o.id = NEW.order_id AND s.etapa = NEW.etapa
  );
  SELECT RAISE(ABORT, 'ETAPA_SIN_ENTRADAS')
  WHERE NEW.tipo = 'inicio' AND COALESCE((
    SELECT b.entradas FROM stage_balance AS b WHERE b.order_id = NEW.order_id AND b.etapa = NEW.etapa
  ), 0) <= 0;
  SELECT RAISE(ABORT, 'INGENIERIA_SIN_PIEZAS')
  WHERE NEW.etapa = 'ingenieria' AND NEW.buenas <> 0;
  SELECT RAISE(ABORT, 'INGENIERIA_INCOMPLETA')
  WHERE NEW.etapa = 'ingenieria' AND NEW.tipo = 'avance' AND NEW.fin = 1
    AND (NEW.plano IS NOT 1 OR NEW.modelo IS NOT 1 OR NEW.molde IS NOT 1);
  SELECT RAISE(ABORT, 'ETAPA_NO_INICIADA')
  WHERE NEW.tipo = 'avance' AND NEW.etapa <> 'recepcion' AND NOT EXISTS (
    SELECT 1 FROM stage_reports AS r
    WHERE r.order_id = NEW.order_id AND r.etapa = NEW.etapa AND r.tipo = 'inicio'
  );
END;
--> statement-breakpoint
CREATE TRIGGER stage_reports_no_delete
BEFORE DELETE ON stage_reports
BEGIN
  SELECT RAISE(ABORT, 'stage_reports no admite DELETE: se corrige con una corrección');
END;
--> statement-breakpoint
CREATE TRIGGER corrections_aplica_mfg_orders_purchase_order_id
AFTER INSERT ON corrections
WHEN NEW.entidad = 'mfg_orders' AND NEW.campo = 'purchase_order_id'
BEGIN
  UPDATE mfg_orders
  SET purchase_order_id = NULLIF(NEW.valor_nuevo, ''), correccion_id = NEW.id,
      version = version + 1, updated_at = NEW.created_at
  WHERE id = NEW.entidad_id;
END;
--> statement-breakpoint
-- ADR 0046: familia de material del producto (NULL = sin familia). No se reescriben los productos
-- existentes: se clasifican con la acción "Clasificar automáticamente" del coordinador.
ALTER TABLE `products` ADD `familia` text CHECK (familia IS NULL OR familia IN ('acero', 'hierro_gris', 'nodular', 'inoxidable', 'acero_manganeso', 'alto_cromo'));
--> statement-breakpoint
-- ADR 0050: una asignación exige el PDF de la orden de compra efectivamente subido.
DROP TRIGGER po_allocations_orden_compra_habilitada;
--> statement-breakpoint
CREATE TRIGGER po_allocations_orden_compra_habilitada
BEFORE INSERT ON po_allocations
BEGIN
  SELECT RAISE(ABORT, 'ORDEN_COMPRA_SIN_PDF')
  WHERE (SELECT po.pdf_subido FROM purchase_order_lines AS l
         JOIN purchase_orders AS po ON po.id = l.purchase_order_id WHERE l.id = NEW.line_id) IS NOT 1;
  SELECT RAISE(ABORT, 'ORDEN_COMPRA_CERRADA')
  WHERE (SELECT po.estado FROM purchase_order_lines AS l
         JOIN purchase_orders AS po ON po.id = l.purchase_order_id WHERE l.id = NEW.line_id) = 'cerrada';
END;
