# ADR 0031 — Roles y permisos de la v2 y migración del rol `jefe`

- Estado: aceptado
- Fecha: 2026-11-15
- Fase: v2 (F0)
- Enmendado por: ADR 0038 (ajustes tras la revisión de arquitectura; prevalece donde difiera).
- Reemplaza en parte: la tabla de permisos de `docs/spec.md` §3 y `packages/shared/src/permisos.ts`. Enmienda: ADR 0026 (versión mínima del cliente) y el trigger de reglas de validación de la migración 0004.

## Contexto

La v2 define tres roles (`PROMPT-V2.md` §1): `supervisor`, `coordinador_logistica` y `admin`. Hoy existen `supervisor`, `jefe` y `admin`, y el `CHECK` de `users.rol` solo admite esos tres. El rol `jefe` desaparece y los significados cambian: el **administrador** aprueba o rechaza todas las novedades (antes lo hacía el jefe con los consumos) y el **coordinador de logística** crea órdenes, productos y órdenes de compra. El módulo de consumo se conserva y hay que remapear sus permisos. Nadie aprueba lo propio.

La v1 no se desplegó (`docs/pendientes-humanos.md`, P27): no hay usuarios reales ni tablets instaladas.

## Opciones consideradas

1. **Conservar el valor `jefe` en la base y renombrarlo solo en la interfaz.** Sin migración, pero el código y los datos dirían otra cosa que el negocio, y el prompt pide el rol `coordinador_logistica`.
2. **Columna nueva `rol_v2`.** Evita reconstruir `users`, pero deja dos fuentes de verdad.
3. **Reconstruir `users` con el `CHECK` nuevo** (SQLite no permite cambiar un `CHECK`) usando el procedimiento documentado de D1: `PRAGMA defer_foreign_keys = on`, tabla nueva, copia, `DROP`, `RENAME` y triggers recreados. Los usuarios `jefe` pasan a `coordinador_logistica`.

## Decisión

Se adopta la **opción 3** en la migración `0010_roles_v2.sql`:

- `users.rol IN ('supervisor', 'coordinador_logistica', 'admin')`; mismas columnas, índices y triggers (`users_no_delete`), incluida `escritura_id`.
- Copia: `CASE rol WHEN 'jefe' THEN 'coordinador_logistica' ELSE rol END`. Por cada usuario migrado se inserta una fila de `audit_log` `usuario.rol_migrado` (`actor_id` NULL: la hace el sistema) con el rol anterior y el nuevo.
- El trigger de reglas de validación del módulo de consumo exige ahora que quien valida sea `admin` activo (antes `jefe`). Se recrea con el mismo nombre; no se debilita (la regla de no autovalidar se mantiene).
- `ROLES` de `packages/shared/src/dominio.ts` cambia igual.

**Matriz de permisos v2** (`PERMISOS_POR_ROL`, verificada por `permisos-matriz` con la lista exacta, así que ningún permiso queda cruzado):

| Permiso | supervisor | coordinador_logistica | admin |
|---|---|---|---|
| `produccion.ver` (tablero, órdenes, detalle) | ✓ | ✓ | ✓ |
| `produccion.reportar` (inicio, avance, fin, novedades de etapa) | ✓ | – | – |
| `tipos_novedad.gestionar` | ✓ | – | – |
| `ordenes_produccion.gestionar` (crear con ruta) | – | ✓ | – |
| `productos.gestionar` (crear, modificar, importar) | – | ✓ | – |
| `recepcion.registrar` (recibir y novedades al recibir) | – | ✓ | – |
| `ordenes_compra.gestionar` (registrar, PDF, asignar) | – | ✓ | – |
| `novedades.decidir` (aprobar o rechazar novedades y rechazos) | – | – | ✓ |
| `correcciones.registrar` | – | – | ✓ |
| `indicadores.ver` | – | ✓ | ✓ |
| `auditoria.ver_todo` | – | ✓ | ✓ |
| `admin.gestionar` (usuarios, materiales, asignaciones, tolerancia) | – | – | ✓ |
| Módulo de consumo: `ordenes.ver_todas`, `ordenes.gestionar` | – | ✓ | ✓ |
| Módulo de consumo: `consumos.registrar`, `consumos.editar_propio`, `novedades.registrar` | ✓ | – | – |
| Módulo de consumo: `consumos.validar` | – | – | ✓ |

Reglas de datos (no son permisos; las aplica el Worker en cada registro): nadie decide una novedad que reportó (`AUTOAPROBACION`, también por trigger); el administrador no reporta producción ni novedades; el supervisor ve todas las órdenes de producción abiertas (R3), y en el módulo de consumo sigue viendo solo las órdenes asignadas.

**Contrato y versión.** Cambian los enums de rol y de permisos, se agregan códigos de error y tipos de mutación. Como no hay tablets instaladas, se sube `VERSION_CLIENTE` a `3` y `VERSION_MINIMA_CLIENTE` a `"3"` en los tres entornos de `wrangler.jsonc`: un cliente v1 o v2 recibe 426 y conserva su outbox (ADR 0026). Si antes del despliegue apareciera una tablet con la v1, el equipo debe vaciar su outbox antes de actualizar el Worker (`docs/despliegue.md`).

## Consecuencias

- Prueba obligatoria: la matriz exacta por rol y una prueba por permiso nuevo de que los otros dos roles reciben 403.
- Prueba de migración: una base con usuarios `jefe` queda con `coordinador_logistica`, sin perder filas, FKs ni triggers, y con la fila de auditoría.
- Las pantallas del rol `jefe` desaparecen: la cola de validación de consumos pasa al administrador y la gestión de órdenes de materia prima al coordinador.

## Cómo revertir

Una migración nueva que reconstruya `users` con el `CHECK` anterior y mapee `coordinador_logistica` → `jefe`, y restaurar `PERMISOS_POR_ROL`. Las filas de auditoría de la migración quedan como histórico.
