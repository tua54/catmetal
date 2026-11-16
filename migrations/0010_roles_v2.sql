-- Roles de la v2 (ADR 0031, enmendado por ADR 0038 AR-05): `users.rol` admite `supervisor`,
-- `coordinador_logistica` y `admin`. El rol `jefe` desaparece: sus usuarios pasan a
-- `coordinador_logistica`, con una fila de auditoría `usuario.rol_migrado` por usuario (actor NULL:
-- la hace el sistema). El validador de consumos pasa a ser un `admin` activo.
--
-- Escrita a mano a partir de `drizzle-kit generate --name roles_v2` (que dejó el snapshot y el
-- journal). SQLite no permite cambiar un CHECK: se reconstruye `users` con el procedimiento de D1 y
-- la regla de reconstrucción de la ADR 0010 (el `PRAGMA foreign_keys=OFF` de drizzle-kit no sirve en
-- D1):
--   1. `PRAGMA defer_foreign_keys = on` (las FK que apuntan a `users` se comprueban al confirmar);
--   2. DROP del trigger cuyo cuerpo menciona `users` (`validations_validador_jefe`);
--   3. auditoría de los usuarios que cambian de rol (antes de copiar, con el rol anterior a la vista);
--   4. copia auxiliar `__copia_users`, DROP de `users`, `__new_users` con las mismas columnas
--      (incluida `escritura_id`) y el CHECK nuevo, RENAME, y la copia de vuelta con `CASE` sobre la
--      tabla ya renombrada; DROP de la copia auxiliar;
--   5. el índice único de email, `users_no_delete` y el trigger del validador (mismo nombre, ahora
--      `admin`; la regla de no autovalidar sigue en `validations_reglas`, que no se toca).
-- Por qué la copia va DESPUÉS del RENAME (docs/notas-plataforma.md): con FK diferidas, SQLite lleva
-- un contador de violaciones. El DROP de `users` lo sube por cada fila hija que apunta a un usuario,
-- y solo un INSERT en la tabla padre (ya llamada `users`) lo vuelve a bajar. Si las filas se copian
-- a `__new_users` antes del RENAME (el orden de drizzle-kit), el contador queda en positivo y el
-- COMMIT falla en cuanto hay filas hijas (órdenes, sesiones, auditoría con actor...).
-- `users` no tiene otros índices ni triggers. La prueba apps/worker/test/v2-roles-migracion.test.ts
-- aplica esta migración sobre una base con usuarios `jefe` y verifica filas, FK
-- (`PRAGMA foreign_key_check`), triggers y auditoría.
PRAGMA defer_foreign_keys = on;--> statement-breakpoint
DROP TRIGGER validations_validador_jefe;--> statement-breakpoint
-- Una fila por usuario `jefe`, en orden de id. `seq` lo asigna AUTOINCREMENT (creciente y sin saltos,
-- como exigen `audit_log_seq_creciente` y `audit_log_seq_sin_saltos`). El id es un UUID v7 armado en
-- SQL (48 bits de milisegundos, versión 7, variante 10 y bits aleatorios) y las fechas son ISO de 24
-- caracteres en UTC, como exige `audit_log_fechas_iso`.
INSERT INTO audit_log (
  id, entidad, entidad_id, accion, actor_id, device_id, datos_antes, datos_despues, client_at,
  server_at, alerta_reloj, order_id, created_at, updated_at
)
SELECT
  substr(t.ms_hex, 1, 8) || '-' || substr(t.ms_hex, 9, 4) || '-7'
    || substr(lower(hex(randomblob(2))), 1, 3) || '-'
    || substr('89ab', 1 + (random() & 3), 1) || substr(lower(hex(randomblob(2))), 1, 3) || '-'
    || lower(hex(randomblob(6))),
  'users',
  u.id,
  'usuario.rol_migrado',
  NULL,
  NULL,
  json_object('id', u.id, 'rol', u.rol),
  json_object('id', u.id, 'rol', 'coordinador_logistica'),
  NULL,
  t.ahora,
  0,
  NULL,
  t.ahora,
  t.ahora
FROM users AS u
CROSS JOIN (
  SELECT
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now') AS ahora,
    printf(
      '%012x',
      CAST(strftime('%s', 'now') AS INTEGER) * 1000
        + CAST(substr(strftime('%f', 'now'), 4, 3) AS INTEGER)
    ) AS ms_hex
) AS t
WHERE u.rol = 'jefe'
ORDER BY u.id;--> statement-breakpoint
CREATE TABLE `__copia_users` AS SELECT * FROM `users`;--> statement-breakpoint
DROP TABLE `users`;--> statement-breakpoint
CREATE TABLE `__new_users` (
	`id` text PRIMARY KEY NOT NULL,
	`nombre` text NOT NULL,
	`email` text NOT NULL,
	`password_hash` text NOT NULL,
	`rol` text NOT NULL,
	`activo` integer DEFAULT true NOT NULL,
	`intentos_fallidos` integer DEFAULT 0 NOT NULL,
	`bloqueado_hasta` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`escritura_id` text,
	CONSTRAINT "users_email_minusculas" CHECK(email = lower(email) AND length(trim(email)) > 0),
	CONSTRAINT "users_rol_valido" CHECK(rol IN ('supervisor', 'coordinador_logistica', 'admin')),
	CONSTRAINT "users_activo_booleano" CHECK(activo IN (0, 1)),
	CONSTRAINT "users_intentos_no_negativos" CHECK(intentos_fallidos >= 0),
	CONSTRAINT "users_fechas_iso" CHECK((length(created_at) = 24 AND created_at GLOB '????-??-??T??:??:??.???Z') AND (length(updated_at) = 24 AND updated_at GLOB '????-??-??T??:??:??.???Z') AND (bloqueado_hasta IS NULL OR (length(bloqueado_hasta) = 24 AND bloqueado_hasta GLOB '????-??-??T??:??:??.???Z')))
);
--> statement-breakpoint
ALTER TABLE `__new_users` RENAME TO `users`;--> statement-breakpoint
-- La copia entra en `users` cuando ya es la tabla padre: cada fila insertada descuenta del contador de
-- FK diferidas las filas hijas que la referencian (ver la cabecera).
INSERT INTO `users`("id", "nombre", "email", "password_hash", "rol", "activo", "intentos_fallidos", "bloqueado_hasta", "created_at", "updated_at", "escritura_id")
SELECT "id", "nombre", "email", "password_hash",
  CASE "rol" WHEN 'jefe' THEN 'coordinador_logistica' ELSE "rol" END,
  "activo", "intentos_fallidos", "bloqueado_hasta", "created_at", "updated_at", "escritura_id"
FROM `__copia_users`;--> statement-breakpoint
DROP TABLE `__copia_users`;--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unico` ON `users` (`email`);--> statement-breakpoint
CREATE TRIGGER users_no_delete
BEFORE DELETE ON users
BEGIN
  SELECT RAISE(ABORT, 'users no admite DELETE: se usan estados');
END;
--> statement-breakpoint
-- ADR 0031: solo un admin activo valida consumos (antes, un jefe activo). Mismo nombre que en la 0004.
CREATE TRIGGER validations_validador_jefe
BEFORE INSERT ON validations
WHEN NOT EXISTS (
  SELECT 1 FROM users AS u WHERE u.id = NEW.validado_por AND u.rol = 'admin' AND u.activo = 1
)
BEGIN
  SELECT RAISE(ABORT, 'solo un admin activo valida consumos');
END;
