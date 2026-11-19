-- Producción por etapas (v2, ADR 0030 a 0038): tablas, índices y CHECK. Generada con
-- `drizzle-kit generate --name produccion_etapas` (solo CREATE TABLE / CREATE INDEX: no reconstruye
-- ninguna tabla) y completada a mano con las filas fijas del final:
--   - `route_steps`: las 7 rutas con sus pasos y `recepcion` al final (ADR 0032);
--   - el tipo de novedad de sistema "Diferencia en recepción" (ADR 0038, AR-01) con su fila de
--     auditoría `seed` (actor NULL, id fijo), igual que la configuración de la 0002.
-- La vista `stage_balance` y los triggers van en la 0012 (ADR 0006).
CREATE TABLE `corrections` (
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
	CONSTRAINT "corrections_campo_valido" CHECK((entidad || '.' || campo) IN ('mfg_orders.cantidad', 'mfg_orders.fecha_entrega', 'stage_reports.buenas', 'stage_incidents.cantidad', 'stage_incidents.estado', 'purchase_order_lines.cantidad', 'po_allocations.cantidad')),
	CONSTRAINT "corrections_motivo_valido" CHECK(length(trim(motivo)) BETWEEN 5 AND 500),
	CONSTRAINT "corrections_valores_distintos" CHECK(valor_anterior <> valor_nuevo),
	CONSTRAINT "corrections_fechas_iso" CHECK((length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z') AND (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z'))
);
--> statement-breakpoint
CREATE INDEX `corrections_entidad_entidad_id` ON `corrections` (`entidad`,`entidad_id`);--> statement-breakpoint
CREATE INDEX `corrections_order_id` ON `corrections` (`order_id`);--> statement-breakpoint
CREATE TABLE `import_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`nombre_archivo` text NOT NULL,
	`huella` text NOT NULL,
	`estado` text DEFAULT 'validado' NOT NULL,
	`total_filas` integer NOT NULL,
	`nuevas` integer NOT NULL,
	`cambian` integer NOT NULL,
	`sin_cambios` integer NOT NULL,
	`errores` integer NOT NULL,
	`creado_por` text NOT NULL,
	`aplicado_por` text,
	`aplicado_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`escritura_id` text,
	FOREIGN KEY (`creado_por`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`aplicado_por`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "import_batches_nombre_valido" CHECK(length(trim(nombre_archivo)) > 0 AND length(nombre_archivo) <= 255),
	CONSTRAINT "import_batches_huella_hex" CHECK(length(huella) = 64 AND huella NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "import_batches_estado_valido" CHECK(estado IN ('validado', 'aplicado')),
	CONSTRAINT "import_batches_contadores_validos" CHECK(typeof(total_filas) = 'integer' AND typeof(nuevas) = 'integer' AND typeof(cambian) = 'integer' AND typeof(sin_cambios) = 'integer' AND typeof(errores) = 'integer' AND nuevas >= 0 AND cambian >= 0 AND sin_cambios >= 0 AND errores >= 0 AND total_filas = nuevas + cambian + sin_cambios + errores),
	CONSTRAINT "import_batches_aplicado_coherente" CHECK((estado = 'validado' AND aplicado_por IS NULL AND aplicado_at IS NULL) OR (estado = 'aplicado' AND aplicado_por IS NOT NULL AND aplicado_at IS NOT NULL)),
	CONSTRAINT "import_batches_fechas_iso" CHECK((length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z') AND (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z') AND (aplicado_at IS NULL OR (length(aplicado_at) = 24 AND aplicado_at GLOB '????-??-??T??:??:??.???Z')))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `import_batches_huella_validado_unico` ON `import_batches` (`huella`) WHERE estado = 'validado';--> statement-breakpoint
CREATE TABLE `import_rows` (
	`id` text PRIMARY KEY NOT NULL,
	`batch_id` text NOT NULL,
	`numero_fila` integer NOT NULL,
	`codigo` text,
	`cliente` text,
	`descripcion` text,
	`material` text,
	`peso_kg` real,
	`clase` text NOT NULL,
	`product_id` text,
	`version_vista` integer,
	`errores_json` text,
	`cambios_json` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`escritura_id` text,
	FOREIGN KEY (`batch_id`) REFERENCES `import_batches`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "import_rows_numero_fila_valido" CHECK(typeof(numero_fila) = 'integer' AND numero_fila >= 1),
	CONSTRAINT "import_rows_clase_valida" CHECK(clase IN ('nueva', 'cambia', 'sin_cambios', 'error', 'conflicto')),
	CONSTRAINT "import_rows_peso_positivo" CHECK(peso_kg IS NULL OR peso_kg > 0),
	CONSTRAINT "import_rows_producto_coherente" CHECK((clase IN ('cambia', 'sin_cambios') AND product_id IS NOT NULL AND version_vista IS NOT NULL) OR (clase IN ('nueva', 'error') AND product_id IS NULL AND version_vista IS NULL) OR clase = 'conflicto'),
	CONSTRAINT "import_rows_errores_coherentes" CHECK((clase = 'error' AND errores_json IS NOT NULL) OR (clase <> 'error' AND errores_json IS NULL)),
	CONSTRAINT "import_rows_errores_json" CHECK(errores_json IS NULL OR json_valid(errores_json)),
	CONSTRAINT "import_rows_cambios_json" CHECK(cambios_json IS NULL OR json_valid(cambios_json)),
	CONSTRAINT "import_rows_fechas_iso" CHECK((length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z') AND (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `import_rows_batch_id_numero_fila_unico` ON `import_rows` (`batch_id`,`numero_fila`);--> statement-breakpoint
CREATE INDEX `import_rows_batch_id_clase` ON `import_rows` (`batch_id`,`clase`);--> statement-breakpoint
CREATE TABLE `incident_photos` (
	`id` text PRIMARY KEY NOT NULL,
	`incident_id` text NOT NULL,
	`storage_key` text NOT NULL,
	`mime` text NOT NULL,
	`tamano_bytes` integer NOT NULL,
	`sha256` text NOT NULL,
	`subido` integer DEFAULT false NOT NULL,
	`subido_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`escritura_id` text,
	FOREIGN KEY (`incident_id`) REFERENCES `stage_incidents`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "incident_photos_mime_valido" CHECK(mime IN ('image/jpeg', 'image/png', 'image/webp')),
	CONSTRAINT "incident_photos_tamano_valido" CHECK(tamano_bytes > 0 AND tamano_bytes <= 5242880),
	CONSTRAINT "incident_photos_sha256_hex" CHECK(length(sha256) = 64 AND sha256 NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "incident_photos_subido_booleano" CHECK(subido IN (0, 1)),
	CONSTRAINT "incident_photos_subido_coherente" CHECK((subido = 0 AND subido_at IS NULL) OR (subido = 1 AND subido_at IS NOT NULL)),
	CONSTRAINT "incident_photos_fechas_iso" CHECK((length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z') AND (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z') AND (subido_at IS NULL OR (length(subido_at) = 24 AND subido_at GLOB '????-??-??T??:??:??.???Z')))
);
--> statement-breakpoint
CREATE INDEX `incident_photos_incident_id` ON `incident_photos` (`incident_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `incident_photos_storage_key_unico` ON `incident_photos` (`storage_key`);--> statement-breakpoint
CREATE TABLE `incident_types` (
	`id` text PRIMARY KEY NOT NULL,
	`nombre` text NOT NULL,
	`nombre_normalizado` text NOT NULL,
	`exige_foto` integer DEFAULT false NOT NULL,
	`activo` integer DEFAULT true NOT NULL,
	`sistema` integer DEFAULT false NOT NULL,
	`creado_por` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`escritura_id` text,
	FOREIGN KEY (`creado_por`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "incident_types_nombre_valido" CHECK(length(trim(nombre)) > 0 AND length(nombre) <= 80),
	CONSTRAINT "incident_types_nombre_normalizado_valido" CHECK(nombre_normalizado = lower(trim(nombre_normalizado)) AND length(nombre_normalizado) > 0),
	CONSTRAINT "incident_types_exige_foto_booleano" CHECK(exige_foto IN (0, 1)),
	CONSTRAINT "incident_types_activo_booleano" CHECK(activo IN (0, 1)),
	CONSTRAINT "incident_types_sistema_booleano" CHECK(sistema IN (0, 1)),
	CONSTRAINT "incident_types_creador" CHECK(sistema = 1 OR creado_por IS NOT NULL),
	CONSTRAINT "incident_types_version_positiva" CHECK(typeof(version) = 'integer' AND version >= 1),
	CONSTRAINT "incident_types_fechas_iso" CHECK((length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z') AND (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `incident_types_nombre_normalizado_unico` ON `incident_types` (`nombre_normalizado`);--> statement-breakpoint
CREATE TABLE `mfg_orders` (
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
	`escritura_id` text,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`parent_id`) REFERENCES `mfg_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`raiz_id`) REFERENCES `mfg_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`creada_por`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "mfg_orders_codigo_valido" CHECK(length(trim(codigo)) > 0 AND length(codigo) <= 60),
	CONSTRAINT "mfg_orders_codigo_reservado" CHECK(parent_id IS NOT NULL OR NOT (rtrim(codigo, '0123456789') <> codigo AND rtrim(codigo, '0123456789') GLOB '*-[Ss]')),
	CONSTRAINT "mfg_orders_cantidad_valida" CHECK(typeof(cantidad) = 'integer' AND cantidad >= 1),
	CONSTRAINT "mfg_orders_ruta_valida" CHECK(ruta IN ('fundicion', 'mecanizado', 'alistamiento', 'fundicion,mecanizado', 'fundicion,alistamiento', 'mecanizado,alistamiento', 'fundicion,mecanizado,alistamiento')),
	CONSTRAINT "mfg_orders_estado_valido" CHECK(estado IN ('abierta', 'cerrada')),
	CONSTRAINT "mfg_orders_cerrada_coherente" CHECK((estado = 'abierta' AND cerrada_at IS NULL) OR (estado = 'cerrada' AND cerrada_at IS NOT NULL)),
	CONSTRAINT "mfg_orders_arbol_coherente" CHECK((parent_id IS NULL AND origen_novedad_id IS NULL AND raiz_id = id) OR (parent_id IS NOT NULL AND origen_novedad_id IS NOT NULL AND raiz_id <> id AND parent_id <> id)),
	CONSTRAINT "mfg_orders_peso_positivo" CHECK(producto_peso_kg IS NULL OR producto_peso_kg > 0),
	CONSTRAINT "mfg_orders_version_positiva" CHECK(typeof(version) = 'integer' AND version >= 1),
	CONSTRAINT "mfg_orders_fecha_entrega_valida" CHECK((length(fecha_entrega) = 10 AND fecha_entrega GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]' AND date(fecha_entrega) = fecha_entrega)),
	CONSTRAINT "mfg_orders_fechas_iso" CHECK((length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z') AND (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z') AND (cerrada_at IS NULL OR (length(cerrada_at) = 24 AND cerrada_at GLOB '????-??-??T??:??:??.???Z')))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mfg_orders_codigo_unico` ON `mfg_orders` (`codigo`);--> statement-breakpoint
CREATE UNIQUE INDEX `mfg_orders_origen_novedad_id_unico` ON `mfg_orders` (`origen_novedad_id`) WHERE origen_novedad_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX `mfg_orders_parent_id` ON `mfg_orders` (`parent_id`);--> statement-breakpoint
CREATE INDEX `mfg_orders_raiz_id` ON `mfg_orders` (`raiz_id`);--> statement-breakpoint
CREATE INDEX `mfg_orders_product_id` ON `mfg_orders` (`product_id`);--> statement-breakpoint
CREATE INDEX `mfg_orders_abiertas_id` ON `mfg_orders` (`id`) WHERE estado = 'abierta';--> statement-breakpoint
CREATE TABLE `po_allocations` (
	`id` text PRIMARY KEY NOT NULL,
	`line_id` text NOT NULL,
	`order_id` text NOT NULL,
	`cantidad` integer NOT NULL,
	`asignada_por` text NOT NULL,
	`correccion_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`escritura_id` text,
	FOREIGN KEY (`line_id`) REFERENCES `purchase_order_lines`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_id`) REFERENCES `mfg_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`asignada_por`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "po_allocations_cantidad_valida" CHECK(typeof(cantidad) = 'integer' AND cantidad >= 0),
	CONSTRAINT "po_allocations_fechas_iso" CHECK((length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z') AND (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z'))
);
--> statement-breakpoint
CREATE INDEX `po_allocations_line_id` ON `po_allocations` (`line_id`);--> statement-breakpoint
CREATE INDEX `po_allocations_order_id` ON `po_allocations` (`order_id`);--> statement-breakpoint
CREATE TABLE `products` (
	`id` text PRIMARY KEY NOT NULL,
	`codigo` text NOT NULL,
	`cliente` text NOT NULL,
	`descripcion` text NOT NULL,
	`material` text NOT NULL,
	`peso_kg` real,
	`ruta_habitual` text,
	`activo` integer DEFAULT true NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`creado_por` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`escritura_id` text,
	FOREIGN KEY (`creado_por`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "products_codigo_normalizado" CHECK(codigo = upper(trim(codigo)) AND length(codigo) > 0 AND length(codigo) <= 60),
	CONSTRAINT "products_cliente_valido" CHECK(length(trim(cliente)) > 0 AND length(cliente) <= 120),
	CONSTRAINT "products_descripcion_valida" CHECK(length(trim(descripcion)) > 0 AND length(descripcion) <= 300),
	CONSTRAINT "products_material_valido" CHECK(length(trim(material)) > 0 AND length(material) <= 120),
	CONSTRAINT "products_peso_positivo" CHECK(peso_kg IS NULL OR peso_kg > 0),
	CONSTRAINT "products_ruta_habitual_valida" CHECK(ruta_habitual IS NULL OR ruta_habitual IN ('fundicion', 'mecanizado', 'alistamiento', 'fundicion,mecanizado', 'fundicion,alistamiento', 'mecanizado,alistamiento', 'fundicion,mecanizado,alistamiento')),
	CONSTRAINT "products_activo_booleano" CHECK(activo IN (0, 1)),
	CONSTRAINT "products_version_positiva" CHECK(typeof(version) = 'integer' AND version >= 1),
	CONSTRAINT "products_fechas_iso" CHECK((length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z') AND (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `products_codigo_unico` ON `products` (`codigo`);--> statement-breakpoint
CREATE TABLE `purchase_order_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`purchase_order_id` text NOT NULL,
	`product_id` text NOT NULL,
	`descripcion` text NOT NULL,
	`cantidad` integer NOT NULL,
	`unidad` text DEFAULT 'und' NOT NULL,
	`precio_unitario` real,
	`correccion_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`escritura_id` text,
	FOREIGN KEY (`purchase_order_id`) REFERENCES `purchase_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "purchase_order_lines_descripcion_valida" CHECK(length(trim(descripcion)) > 0 AND length(descripcion) <= 300),
	CONSTRAINT "purchase_order_lines_cantidad_valida" CHECK(typeof(cantidad) = 'integer' AND cantidad >= 1),
	CONSTRAINT "purchase_order_lines_unidad_valida" CHECK(unidad IN ('kg', 'g', 'l', 'ml', 'und', 'm')),
	CONSTRAINT "purchase_order_lines_precio_no_negativo" CHECK(precio_unitario IS NULL OR precio_unitario >= 0),
	CONSTRAINT "purchase_order_lines_fechas_iso" CHECK((length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z') AND (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z'))
);
--> statement-breakpoint
CREATE INDEX `purchase_order_lines_purchase_order_id` ON `purchase_order_lines` (`purchase_order_id`);--> statement-breakpoint
CREATE INDEX `purchase_order_lines_product_id` ON `purchase_order_lines` (`product_id`);--> statement-breakpoint
CREATE TABLE `purchase_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`numero` text NOT NULL,
	`cliente` text NOT NULL,
	`fecha` text NOT NULL,
	`fecha_envio` text,
	`observaciones` text,
	`creada_por` text NOT NULL,
	`pdf_storage_key` text,
	`pdf_tamano_bytes` integer,
	`pdf_sha256` text,
	`pdf_subido` integer DEFAULT false NOT NULL,
	`pdf_subido_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`escritura_id` text,
	FOREIGN KEY (`creada_por`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "purchase_orders_numero_valido" CHECK(length(trim(numero)) > 0 AND length(numero) <= 60),
	CONSTRAINT "purchase_orders_cliente_valido" CHECK(length(trim(cliente)) > 0 AND length(cliente) <= 120),
	CONSTRAINT "purchase_orders_observaciones_validas" CHECK(observaciones IS NULL OR (length(trim(observaciones)) > 0 AND length(observaciones) <= 1000)),
	CONSTRAINT "purchase_orders_pdf_declarado" CHECK((pdf_storage_key IS NULL AND pdf_tamano_bytes IS NULL AND pdf_sha256 IS NULL) OR (pdf_storage_key IS NOT NULL AND pdf_tamano_bytes > 0 AND pdf_tamano_bytes <= 10485760 AND pdf_sha256 IS NOT NULL)),
	CONSTRAINT "purchase_orders_pdf_sha256_hex" CHECK(pdf_sha256 IS NULL OR (length(pdf_sha256) = 64 AND pdf_sha256 NOT GLOB '*[^0-9a-f]*')),
	CONSTRAINT "purchase_orders_pdf_subido_booleano" CHECK(pdf_subido IN (0, 1)),
	CONSTRAINT "purchase_orders_pdf_subido_coherente" CHECK((pdf_subido = 0 AND pdf_subido_at IS NULL) OR (pdf_subido = 1 AND pdf_subido_at IS NOT NULL AND pdf_storage_key IS NOT NULL)),
	CONSTRAINT "purchase_orders_fechas_dia" CHECK((length(fecha) = 10 AND fecha GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]' AND date(fecha) = fecha) AND (fecha_envio IS NULL OR (length(fecha_envio) = 10 AND fecha_envio GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]' AND date(fecha_envio) = fecha_envio))),
	CONSTRAINT "purchase_orders_fechas_iso" CHECK((length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z') AND (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z') AND (pdf_subido_at IS NULL OR (length(pdf_subido_at) = 24 AND pdf_subido_at GLOB '????-??-??T??:??:??.???Z')))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `purchase_orders_cliente_numero_unico` ON `purchase_orders` (`cliente`,`numero`);--> statement-breakpoint
CREATE UNIQUE INDEX `purchase_orders_pdf_storage_key_unico` ON `purchase_orders` (`pdf_storage_key`) WHERE pdf_storage_key IS NOT NULL;--> statement-breakpoint
CREATE TABLE `route_steps` (
	`ruta` text NOT NULL,
	`etapa` text NOT NULL,
	`posicion` integer NOT NULL,
	`anterior` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`escritura_id` text,
	PRIMARY KEY(`ruta`, `etapa`),
	CONSTRAINT "route_steps_ruta_valida" CHECK(ruta IN ('fundicion', 'mecanizado', 'alistamiento', 'fundicion,mecanizado', 'fundicion,alistamiento', 'mecanizado,alistamiento', 'fundicion,mecanizado,alistamiento')),
	CONSTRAINT "route_steps_etapa_valida" CHECK(etapa IN ('fundicion', 'mecanizado', 'alistamiento', 'recepcion')),
	CONSTRAINT "route_steps_anterior_valida" CHECK(anterior IS NULL OR anterior IN ('fundicion', 'mecanizado', 'alistamiento')),
	CONSTRAINT "route_steps_posicion_valida" CHECK(typeof(posicion) = 'integer' AND posicion >= 1),
	CONSTRAINT "route_steps_fechas_iso" CHECK((length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z') AND (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `route_steps_ruta_posicion_unico` ON `route_steps` (`ruta`,`posicion`);--> statement-breakpoint
CREATE TABLE `stage_incidents` (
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
	CONSTRAINT "stage_incidents_etapa_valida" CHECK(etapa IN ('fundicion', 'mecanizado', 'alistamiento', 'recepcion')),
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
CREATE INDEX `stage_incidents_order_id_etapa` ON `stage_incidents` (`order_id`,`etapa`);--> statement-breakpoint
CREATE UNIQUE INDEX `stage_incidents_corrige_a_unico` ON `stage_incidents` (`corrige_a`) WHERE corrige_a IS NOT NULL;--> statement-breakpoint
CREATE INDEX `stage_incidents_pendientes_id` ON `stage_incidents` (`id`) WHERE estado = 'pendiente';--> statement-breakpoint
CREATE INDEX `stage_incidents_tipo_id` ON `stage_incidents` (`tipo_id`);--> statement-breakpoint
CREATE TABLE `stage_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`etapa` text NOT NULL,
	`tipo` text NOT NULL,
	`buenas` integer DEFAULT 0 NOT NULL,
	`fin` integer DEFAULT false NOT NULL,
	`reportado_por` text NOT NULL,
	`client_created_at` text NOT NULL,
	`server_received_at` text NOT NULL,
	`correccion_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`escritura_id` text,
	FOREIGN KEY (`order_id`) REFERENCES `mfg_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`reportado_por`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "stage_reports_etapa_valida" CHECK(etapa IN ('fundicion', 'mecanizado', 'alistamiento', 'recepcion')),
	CONSTRAINT "stage_reports_tipo_valido" CHECK(tipo IN ('inicio', 'avance')),
	CONSTRAINT "stage_reports_buenas_validas" CHECK(typeof(buenas) = 'integer' AND buenas >= 0),
	CONSTRAINT "stage_reports_fin_booleano" CHECK(fin IN (0, 1)),
	CONSTRAINT "stage_reports_inicio_sin_cantidades" CHECK(tipo <> 'inicio' OR (buenas = 0 AND fin = 0 AND etapa <> 'recepcion')),
	CONSTRAINT "stage_reports_fechas_iso" CHECK((length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z') AND (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z') AND (length(client_created_at) = 24 AND client_created_at GLOB '????-??-??T??:??:??.???Z') AND (length(server_received_at) = 24 AND server_received_at GLOB '????-??-??T??:??:??.???Z'))
);
--> statement-breakpoint
CREATE INDEX `stage_reports_order_id_etapa` ON `stage_reports` (`order_id`,`etapa`);--> statement-breakpoint
CREATE UNIQUE INDEX `stage_reports_inicio_unico` ON `stage_reports` (`order_id`,`etapa`) WHERE tipo = 'inicio';
--> statement-breakpoint
-- Catálogo fijo de rutas (ADR 0032): 19 pasos. Inmutable desde la 0012.
INSERT INTO route_steps (ruta, etapa, posicion, anterior, created_at, updated_at) VALUES
  ('fundicion', 'fundicion', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('fundicion', 'recepcion', 2, 'fundicion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('mecanizado', 'mecanizado', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('mecanizado', 'recepcion', 2, 'mecanizado', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('alistamiento', 'alistamiento', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('alistamiento', 'recepcion', 2, 'alistamiento', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('fundicion,mecanizado', 'fundicion', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('fundicion,mecanizado', 'mecanizado', 2, 'fundicion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('fundicion,mecanizado', 'recepcion', 3, 'mecanizado', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('fundicion,alistamiento', 'fundicion', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('fundicion,alistamiento', 'alistamiento', 2, 'fundicion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('fundicion,alistamiento', 'recepcion', 3, 'alistamiento', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('mecanizado,alistamiento', 'mecanizado', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('mecanizado,alistamiento', 'alistamiento', 2, 'mecanizado', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('mecanizado,alistamiento', 'recepcion', 3, 'alistamiento', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('fundicion,mecanizado,alistamiento', 'fundicion', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('fundicion,mecanizado,alistamiento', 'mecanizado', 2, 'fundicion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('fundicion,mecanizado,alistamiento', 'alistamiento', 3, 'mecanizado', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('fundicion,mecanizado,alistamiento', 'recepcion', 4, 'alistamiento', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
--> statement-breakpoint
-- Tipo de novedad de sistema (ID_TIPO_NOVEDAD_DIFERENCIA_RECEPCION de @catmetal/shared).
INSERT INTO incident_types (id, nombre, nombre_normalizado, exige_foto, activo, sistema, creado_por, version, created_at, updated_at)
VALUES (
  '019a3000-0011-7000-8000-000000000001',
  'Diferencia en recepción',
  'diferencia en recepcion',
  0,
  1,
  1,
  NULL,
  1,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
);
--> statement-breakpoint
INSERT INTO audit_log (
  id, entidad, entidad_id, accion, actor_id, device_id, datos_antes, datos_despues,
  client_at, server_at, alerta_reloj, created_at, updated_at
)
SELECT
  '019a3000-0011-7000-8000-000000000002', 'incident_types', id, 'seed', NULL, NULL, NULL,
  json_object(
    'id', id, 'nombre', nombre, 'nombre_normalizado', nombre_normalizado,
    'exige_foto', json('false'), 'activo', json('true'), 'sistema', json('true'),
    'creado_por', NULL, 'version', version, 'created_at', created_at, 'updated_at', updated_at
  ),
  NULL, created_at, 0, created_at, created_at
FROM incident_types
WHERE id = '019a3000-0011-7000-8000-000000000001';
