# ADR 0040 — Actualizar `hono` a 4.13.16 por avisos de seguridad

- Estado: aceptado
- Fecha: 2026-11-22
- Fase: v2 (F7)
- Relacionadas: revisión de seguridad v2 (`docs/auditoria/seguridad-v2.md`, S-v2-03).

## Contexto

`pnpm audit --prod` reportaba 5 avisos (4 moderados y 1 bajo) en `hono` 4.13.14, que llega al Worker y a `@hono/zod-validator`. La revisión concluyó que no eran explotables aquí (no se usa `hono/csrf`, `validator('form')`, `hono/css` ni `mount()`; el aviso del RegExpRouter no se reprodujo y todas las rutas exigen sesión e ids UUID v7), pero el parche está en el mismo minor.

## Opciones consideradas

1. Dejarlo como riesgo aceptado. Barato, pero deja el gate de `pnpm audit` en rojo sin necesidad.
2. **Subir a `hono` 4.13.16 exacta** (parche del mismo minor).
3. Subir al último 4.13.x. Más cambios de los necesarios.

## Decisión

Opción 2: `hono` 4.13.16 fijada exacta en `apps/worker/package.json` y en `pnpm-lock.yaml`. Tras el cambio, `pnpm audit --prod` informa "No known vulnerabilities found" y las suites de shared, web y worker pasan completas.

## Consecuencias

- El gate de auditoría queda en limpio sin justificaciones pendientes.
- `@hono/zod-validator` 0.9.1 se queda igual (usa el `hono` del workspace).

## Cómo revertir

Volver a `hono` 4.13.14 en `apps/worker/package.json` y regenerar el lockfile; los avisos reaparecen.
