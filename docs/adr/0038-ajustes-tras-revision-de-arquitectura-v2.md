# ADR 0038 — Ajustes de diseño de la v2 tras la revisión de arquitectura

- Estado: aceptado
- Fecha: 2026-11-15
- Fase: v2 (F0.3)
- Enmienda: ADR 0030, 0031, 0032, 0033, 0034, 0035, 0036 y 0037. Donde este ADR y aquellos difieran, **prevalece este**.
- Fuente: `docs/auditoria/arquitectura-v2.md` (veredicto "aprobar con cambios", hallazgos AR-01 a AR-16).

## Contexto

La segunda opinión de arquitectura encontró 4 hallazgos altos (AR-01 a AR-04), 8 medios y 4 bajos. Los altos y medios se corrigen antes de implementar; los bajos se incorporan porque son baratos.

## Opciones consideradas

Para cada hallazgo, aceptar el cambio recomendado, aceptar una variante más simple o registrarlo como pregunta abierta. Se eligió la opción de menor riesgo para los datos de planta (criterio de `CLAUDE.md`).

## Decisión

| Hallazgo | Decisión |
|---|---|
| AR-01 (alta) recepción sin cierre y diferencia ambigua | **Recepción con la misma forma que un `avance`** (S1): el coordinador registra `recibidas` y, si quiere, una novedad con `cantidad` **declarada** (tipo de sistema "Diferencia en recepción" u otro). Nada se calcula a escondidas. La interfaz, cuando el coordinador marca "última entrega", propone como diferencia el `en_proceso` de la recepción. Se elimina la regla automática del ADR 0032. |
| AR-02 (alta) orden circular al corregir una novedad | La vista `stage_balance` **no cuenta** en `detenidas` una `rechazada` que ya tiene una novedad con `corrige_a = id` (S5). Orden del batch: INSERT de la novedad nueva (marca) → UPDATE de la anterior a `corregida` (dependiente de la marca). El trigger de transición `rechazada → corregida` exige que exista la novedad que la corrige. Prueba con una corrección que **sube** la cantidad hasta el límite exacto. |
| AR-03 (alta) `fin` rechaza datos offline | **`fin` es declarativo** (S2): se guarda y nunca es motivo de rechazo. `terminada` = tiene un `fin` y `en_proceso = 0` (ya era derivado). Desaparece `ETAPA_ANTERIOR_NO_TERMINADA`. En el mismo batch se inserta primero la novedad y después el reporte. |
| AR-04 (alta) importación por trozos no atómica | **Aplicación en un solo batch con sentencias por conjuntos** (S3): `INSERT INTO products … SELECT … FROM import_rows …`, `UPDATE … WHERE version = vista` y auditoría `INSERT INTO audit_log … SELECT … FROM products WHERE escritura_id = ?` dentro de `auditar.ts` (una marca por sentencia). Las filas cuyo producto cambió se marcan `conflicto` en el mismo batch. Atómica, idempotente y O(1) batches. |
| AR-05 (media) reconstrucción de `users` | Orden: `PRAGMA defer_foreign_keys = on` → `DROP TRIGGER` del validador de consumos → `users_new` → copia con `CASE` → `DROP TABLE users` → `RENAME` → índices, `users_no_delete` y el trigger del validador (ahora `admin`) → `PRAGMA foreign_key_check` en la prueba. Filas `usuario.rol_migrado` con id y fechas ISO de 24 caracteres generadas en SQL, respetando `audit_log_seq_*`. `scripts/restauracion-nucleo.mjs` mapea `jefe → coordinador_logistica` al restaurar backups anteriores a la v2. |
| AR-06 (media) trigger de correcciones frágil | `BEFORE INSERT ON corrections` aborta con `CORRECCION_DESACTUALIZADA` si el valor actual no es `valor_anterior` o el estado no lo permite; `AFTER INSERT` aplica. Columna `correccion_id` en cada tabla corregible: el UPDATE fija `correccion_id = NEW.id` y la excepción de inmutabilidad exige que `correccion_id` cambie a la corrección recién insertada con esos valores (una corrección no se reutiliza). Columnas de piezas con `CHECK (typeof(col) = 'integer')` y `CAST` en el trigger. La principal del plan de corrección se comprueba con `porPkNueva`/`filasEsperadas`, no con `meta.changes`. Un trigger por (entidad, campo). |
| AR-07 (media) asignado > recibido tras corregir | Los triggers de UPDATE de `stage_reports` y de cantidades de `stage_incidents` en `recepcion` comprueban también `Σ po_allocations ≤ recibidas`. Prueba específica. |
| AR-08 (media) reponer en suborden de suborden; colisión de código | "Reponer desde el inicio" usa la ruta de la **raíz** (`raiz_id`). El patrón de código `-S<n>` queda reservado: `CHECK` en `mfg_orders` (una orden sin `parent_id` no puede terminar en `-S` seguido de dígitos) y la validación del formulario lo rechaza. |
| AR-09 (media) casos sin salida | (1) Corrección del administrador sobre `stage_incidents.estado` con la única transición `rechazada → corregida` y `cantidad` a 0 en la misma corrección: libera la orden si el autor ya no puede corregir. (2) "Piezas perdidas sin reponer": **no se implementa**; queda como pregunta abierta P38, con el diseño preparado (indicador futuro `genera_suborden`). |
| AR-10 (media) rechazos evitables offline | (a) `inicio` **idempotente por (orden, etapa)**: si ya existe, responde `aplicada` sin escribir (se guarda la mutación); la hora de inicio para indicadores es `min(client_created_at)`. Desaparece `ETAPA_YA_INICIADA` como rechazo. (b) Una novedad con un tipo desactivado se acepta; una novedad sin foto con un tipo que la exige se acepta y queda marcada `falta_foto` (derivado) en la cola del administrador, que decide. `FOTO_OBLIGATORIA` solo se usa en la interfaz, no como rechazo del servidor. |
| AR-11 (media) enums cerrados | El cliente v3 parsea `code`, `resultado` y los tipos de cambio de las respuestas de push y pull con tolerancia (valor desconocido → rechazo genérico o se ignora), antes de instalar tablets. |
| AR-12 (media) permisos por etapa y por recurso | `produccion.reportar` solo sobre `ETAPAS_PRODUCTIVAS`; `recepcion.registrar` solo sobre `recepcion` (pruebas de 403). Permiso nuevo `ordenes_compra.ver` (coordinador y admin) para el detalle y la descarga del PDF, en `permisos-matriz`. |
| AR-13 (baja) importación | Solo se deduplican lotes `validado`; un lote ya aplicado se informa y se permite otro. Topes del lector sobre bytes **reales** descomprimidos (flujo de `fflate`), por entrada y total. Lectura en un Web Worker. |
| AR-14 (baja) pull de consumo | La ventana del pull filtra en SQL las entidades conocidas, avanzando el cursor hasta el `seq` revisado; si no es barato, se mide con el seed. |
| AR-15 (baja) fotos de mutaciones rechazadas | La cola de subida descarta y registra las fotos de mutaciones `rechazada`; la cola del administrador muestra "foto pendiente de subir". |
| AR-16 (baja) cascada de cierre | Tope de profundidad 10 (`MAX_PROFUNDIDAD_SUBORDENES`, error `PROFUNDIDAD_MAXIMA`) y prueba de cierre en cascada de 3 niveles en un batch. |

Códigos de error resultantes: se quitan `ETAPA_ANTERIOR_NO_TERMINADA` y `ETAPA_YA_INICIADA` (como rechazos); `FOTO_OBLIGATORIA` queda solo para la interfaz; se agregan `PROFUNDIDAD_MAXIMA` y `CODIGO_RESERVADO`.

## Consecuencias

- Menos rechazos de datos de planta sin conexión (AR-03, AR-10) y menos reglas especiales (AR-01).
- La importación es atómica y cabe en el presupuesto de consultas.
- El esquema gana `correccion_id` en las tablas corregibles y `CHECK` de enteros en las columnas de piezas.

## Cómo revertir

Cada fila es independiente: restaurar la regla del ADR original correspondiente.
