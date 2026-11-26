-- v2.1 (ADR 0041 y 0042). Escrita a mano a partir de `drizzle-kit generate` (que dejó el snapshot y
-- el journal): solo `ALTER TABLE … ADD COLUMN` e índices, sin reconstruir ninguna tabla ni tocar
-- triggers (precedente: 0009). Los triggers nuevos van en la 0014.
--
-- A3: `mfg_orders.responsable_id`, supervisor responsable opcional y solo informativo.
-- A5: `purchase_orders.estado` (`abierta`/`cerrada`) y `cerrada_at`. Las órdenes existentes nacen
-- `abierta`; la primera asignación o corrección que las complete las cierra. La coherencia entre
-- `estado` y `cerrada_at` y las transiciones las protegen los triggers de la 0014 (SQLite no
-- permite agregar un CHECK de tabla con ALTER; el CHECK de la columna sí).
ALTER TABLE `mfg_orders` ADD `responsable_id` text REFERENCES users(id);--> statement-breakpoint
CREATE INDEX `mfg_orders_responsable_id` ON `mfg_orders` (`responsable_id`);--> statement-breakpoint
ALTER TABLE `purchase_orders` ADD `estado` text DEFAULT 'abierta' NOT NULL CHECK (estado IN ('abierta', 'cerrada'));--> statement-breakpoint
ALTER TABLE `purchase_orders` ADD `cerrada_at` text;
