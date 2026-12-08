# ADR 0063 — Pantalla de devoluciones: disponible por producto y evidencia

- Estado: aceptado · Fecha: 2026-12-08 · Fase: v3.1 (D2) · Relacionadas: 0058, 0062

## Contexto
La v3 solo tenía la API de devoluciones. El coordinador necesita ver lo entregado y lo ya devuelto antes de registrar, subir una foto o PDF opcional y seguir la reposición.

## Decisión
- `GET /returns/available?purchase_order_id=` (coordinador y administrador): por producto de la orden, entregado (asignaciones no de reposición), devuelto (registradas) y disponible; el tope real sigue en el trigger `customer_returns_insercion`.
- `PUT /returns/:id/evidence` (coordinador) y `GET` (coordinador y administrador): JPG, PNG o PDF verificados por sus primeros bytes, ≤ 5 MiB, una sola vez (`EVIDENCIA_YA_SUBIDA`), objeto R2 `devoluciones/{id}`, `evidencia_key` auditada en el mismo batch. El Worker nunca borra objetos.
- `GET /returns` agrega `repuestas`, `reposicion` (pendiente, parcial, repuesta, anulada) y `tiene_evidencia`. Los filtros de la pantalla se aplican en el cliente (tope de 500 filas).
- Pantalla `/coordinador/devoluciones` (el administrador la ve sin formulario) con el indicador del mes (`/reports/returns`).

## Consecuencias
Si el PUT del objeto en R2 ocurre y falla la escritura en D1, queda un objeto huérfano sin referencia (inocuo; se puede reintentar). La anulación sigue bloqueada si ya hay piezas repuestas.

## Cómo revertir
Quitar las tres rutas nuevas y la pantalla; las columnas ya existían (migración 0017).
