# Revisión del esquema v2 (F1.5)

- Fecha: 2026-11-19. Alcance: `migrations/0010`, `0011`, `0012` y `apps/worker/src/db/schema.ts`.
- Revisor: `general-purpose` con el rol de `database-specialist` (no está instalado), solo lectura.
  Leyó las migraciones, el ADR 0033 y 0038 y `auditar.ts`; **no ejecutó pruebas ni `EXPLAIN`**.
- Veredicto: **sin hallazgos críticos ni altos**; 2 medios y 7 bajos.

## Hallazgos y estado

| Id | Sev. | Hallazgo | Estado |
|---|---|---|---|
| E-01 | Medio | Nada en SQL obligaba a que una novedad aprobada con piezas tuviera su suborden; el cierre habría contado esas piezas como repuestas (pérdida silenciosa). | **Corregido** en `0012` (`mfg_orders_cierre` exige la suborden, `ORDEN_INCOMPLETA`). Prueba en `v2-integridad-flujo.test.ts`. |
| E-02 | Medio | El trigger de suborden no valida `ruta` (sufijo de la del padre o la de la raíz, AR-08) ni `codigo` (`<padre>-S<n>`). | **Riesgo aceptado en SQL**: la validación vive en el dominio (F2.4, con prueba de que la ruta es sufijo o la de la raíz) para no complicar el trigger. |
| E-03 | Bajo | Varios `BEFORE UPDATE` sobre la misma tabla: SQLite no fija el orden, así que un UPDATE que viola dos reglas puede devolver cualquiera de los dos mensajes. | Regla para F2: el dominio comprueba `ORDEN_CERRADA` antes de escribir; las pruebas afirman un código solo si se viola una regla. |
| E-04 | Bajo | Con `order_id` inexistente, el trigger responde `ORDEN_CERRADA` en vez de un error de FK (el dato sigue protegido). | Aceptado; el dominio valida que la orden exista (404). |
| E-05 | Bajo | En sincronización, un `inicio` de una etapa puede llegar antes que los reportes de la etapa anterior (dos tablets) y abortar con `ETAPA_SIN_ENTRADAS`. | **Para F3**: tratar `ETAPA_SIN_ENTRADAS` y `ETAPA_NO_INICIADA` como reintentables (orden por dependencia), no como rechazo final. |
| E-06 | Bajo | Índices parciales sobre `id` (ya es PK) aportan poco. | Revisar con las consultas reales de F2/F6. |
| E-07 | Bajo | Faltan índices por `reportado_por`, `decidida_por`, `client_created_at` y uno cubriente para la vista. | Se añaden cuando F6 los pida (nueva migración). |
| E-08 | Bajo | La vista `stage_balance` repite subconsultas correlacionadas; no se midió el plan. | **Para F7**: `EXPLAIN QUERY PLAN` de `SELECT 1 FROM stage_balance WHERE order_id = ? AND en_proceso < 0`; debe buscar por PK en `mfg_orders`. |
| E-09 | Bajo | (a) La migración 0010 no corre `PRAGMA foreign_key_check`; (b) no hay migración inversa (solo `datos_antes` de la auditoría); (c) el trigger conserva el nombre `validations_validador_jefe`; (d) sesiones o refresh tokens con rol `jefe` podrían seguir vigentes. | (a) y (b) a la verificación posdespliegue y al ADR 0031 en F8; (c) aceptado; (d) **para F2**: el middleware lee el rol de la base y el despliegue revoca los refresh tokens. |

## Comprobado y correcto (según el revisor)

Cierre solo completo; conservación en las cuatro vías (insert y update de reportes y novedades, y
corrección de `mfg_orders.cantidad`); asignaciones ≤ recibido y ≤ línea; suborden única por novedad;
correcciones por trigger con `CORRECCION_DESACTUALIZADA`; no autoaprobación y decisor admin activo;
sin recursión ni falsos positivos por `UPDATE OF`; un trigger `_no_delete` por tabla nueva; migración
0010 con `defer_foreign_keys`; coherencia con `schema.ts` (94 CHECK y 29 índices por nombre) y catálogo
de 19 pasos de rutas. Nota: `products.codigo` no está protegido por `products_inmutables` (probablemente
intencional, porque las órdenes guardan su copia).
