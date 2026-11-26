# ADR 0041 — Supervisor responsable de una orden, solo informativo

- Estado: aceptado
- Fecha: 2026-11-26
- Fase: v2.1 (A3)
- Relacionadas: ADR 0031 (roles) y 0032 (R3: cualquier supervisor reporta cualquier etapa).

## Contexto

Tras probar la v2 el usuario pidió poder indicar quién es el supervisor a cargo de cada orden, sin quitarle a los demás supervisores la posibilidad de reportar (R3). Decisión del usuario: opción C (solo informativo).

## Opciones consideradas

1. Asignación exclusiva (solo el responsable reporta): contradice R3.
2. Tabla de asignaciones muchos a muchos: más estructura de la que hace falta.
3. **Una columna opcional `mfg_orders.responsable_id`** (un responsable por orden), solo informativa.

## Decisión

Opción 3. Migración `0013` (`ADD COLUMN responsable_id`, FK a `users`, índice) y triggers de la `0014` (el responsable es un supervisor activo; en una suborden se hereda del padre sin revalidar). Permiso nuevo `ordenes_produccion.asignar_responsable` para coordinador y administrador. `POST /mfg-orders/:id/responsible` (con `version`, auditoría `orden_produccion.responsable` en el mismo batch, sin escribir si no cambia nada), `GET /mfg-orders/supervisors`, filtro `responsable` en la lista y en los indicadores, y `responsables` (id y nombre) en el tablero. La PWA lo muestra en la tarjeta del tablero, el detalle y los indicadores; el tablero del supervisor filtra "Mis órdenes" o "Todas". Ninguna regla de permisos de reporte cambia.

## Consecuencias

- Un responsable por orden; reasignarlo audita antes y después.
- La suborden hereda el responsable del padre al crearse (no se revalida si el supervisor se desactivó después).
- El responsable es informativo: no filtra ni bloquea el reporte de etapas.

## Cómo revertir

Dejar de usar la columna (queda en NULL) y ocultar los controles; si se quiere retirar, una migración que reconstruya `mfg_orders` (precedente ADR 0010) o ignorar la columna.
