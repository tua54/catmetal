# Revisión de arquitectura de la v2 (ADR 0030–0037)

- Revisor: `software-architect` (solo lectura), 2026-11-15, rama `feat/v2-produccion-etapas`.
- Fuentes: `docs/referencia/v2/PROMPT-V2.md`, `requisitos-cliente.md`, `docs/plan-v2.md`, ADR 0028 y 0030–0037, `docs/analisis/analisis-previo-v1.3.md`, `apps/worker/src/dominio/{plan,errores-d1}.ts`, `apps/worker/src/sync/{push,pull}.ts`, `migrations/0000`–`0009`, `docs/notas-plataforma.md`.

## Veredicto

**Aprobar con cambios.** El enfoque general es correcto y encaja con lo que ya existe:

- un libro de eventos inmutables con saldos derivados;
- invariantes en triggers como defensa en profundidad;
- la marca de escritura de ADR 0028;
- el push existente para las mutaciones de planta;
- el tablero como foto completa.

Antes de F1 hay que corregir **4 hallazgos altos**:

- **AR-01**: la recepción no tiene cierre, y la diferencia automática da resultados ambiguos con entregas parciales.
- **AR-02**: hay un orden de sentencias imposible al corregir una novedad.
- **AR-03**: la regla de `fin` puede rechazar piezas buenas registradas sin conexión.
- **AR-04**: la importación por trozos no es atómica.

Los hallazgos medios se pueden incorporar a los ADR sin rediseñar nada.

## Comprobación de la conservación

Con la definición de ADR 0030 (`entradas` de la etapa k = `buenas` de la etapa k−1), sumar a lo largo de la ruta da:

`cantidad = recibidas + Σ detenidas + Σ en_proceso`

Por eso el criterio "completa" de ADR 0036 (`cantidad = recibidas + aprobadas`, sin pendientes ni rechazadas) implica `Σ en_proceso = 0` sin chequeo adicional. La afirmación del ADR es correcta. Los hallazgos de abajo tratan sobre todo de transiciones y del orden de las sentencias, no de la fórmula.

## Hallazgos

| Id | Sev. | ADR | Descripción | Cambio recomendado |
|---|---|---|---|---|
| AR-01 | **Alta** | 0032, 0030, 0036 | **La recepción no tiene "fin" y la diferencia automática es ambigua.** ADR 0032 l.33 crea la novedad "Diferencia en recepción" cuando "recibe menos que lo entregado y la entrega de esa etapa está terminada". Con recepciones parciales (supuesto 4: 900 entregadas, recibidas en tandas de 500 y 400), la primera tanda generaría una diferencia falsa de 400. Si se reciben 890 en una sola tanda **antes** de que alistamiento marque `fin`, no se crea ninguna novedad. Al terminar después la etapa, ninguna escritura crea la diferencia: las 10 piezas quedan para siempre en `en_proceso` de `recepcion` y la orden nunca se completa (R9 y supuesto 7 bloqueados). | Modelar la recepción como cualquier otra etapa: un reporte con `recibidas` y, opcionalmente, una novedad con `cantidad` **declarada por el coordinador** (tipo sistema "Diferencia en recepción"). La interfaz propone `diferencia = en_proceso` cuando el coordinador marca "última entrega". Nada se calcula a escondidas. Así se elimina una regla especial (ver la simplificación S1) y R6 se cumple igual. |
| AR-02 | **Alta** | 0033, 0030 | **El orden de sentencias al corregir una novedad no se puede implementar.** La vista cuenta `rechazada` en `detenidas` (ADR 0030 l.46). Si el batch inserta primero la novedad nueva `pendiente` (como pide `corrige_a`), las dos cuentan a la vez. El trigger de conservación (AFTER por sentencia, no al final del batch) puede abortar en cuanto `nueva + vieja > en_proceso + vieja`. Si en cambio se hace primero el UPDATE `rechazada → corregida` y el trigger de transición exige que exista la corrección (lo natural, como `consumptions_corrige_rechazado` en `0001_triggers.sql:161`), el UPDATE falla. Hay una dependencia circular. | Definir en la vista que una `rechazada` deja de contar en `detenidas` cuando existe una novedad con `corrige_a = id`. Entonces el orden es: INSERT de la nueva (marca) → UPDATE de la vieja a `corregida` (dependiente de la marca). Tiene que haber una prueba con la corrección que **sube** la cantidad hasta el límite exacto. |
| AR-03 | **Alta** | 0032, 0034 | **La regla de `fin` puede rechazar piezas buenas registradas sin conexión.** `fin` es un `avance` con `fin = 1` que exige "etapa anterior terminada" y "`en_proceso = 0` después". Una tablet sin conexión no puede saber eso: el `fin` de la etapa anterior puede no haber sincronizado, u otro supervisor pudo reportar. Si la condición falla, se rechaza **toda** la mutación, incluidas las `buenas`, y es un dato de planta que hay que volver a registrar. Además, en `avance` con rechazadas, si el reporte se inserta antes que la novedad, el chequeo "`en_proceso = 0` después" ve las rechazadas todavía en proceso y falla. | Hacer `fin` **declarativo**: se guarda y nunca es motivo de rechazo. El estado `terminada` ya se deriva como "con `fin` y `en_proceso = 0`" (ADR 0032 l.35), así que no se pierde nada. Si se conserva alguna verificación, debe ir en una sentencia de lectura al final del batch, nunca como condición de inserción. En el mismo batch se inserta primero la novedad y después el reporte. |
| AR-04 | **Alta** | 0035 | **La importación por trozos no es atómica.** El paso 3 hace la transición `validado → aplicado` y luego aplica "por trozos (≤ 50 filas por batch)". Si el Worker muere o falla un trozo (por ejemplo, un `UNIQUE` de `codigo` por otra importación concurrente), el lote queda `aplicado` a medias. El reintento "responde con el lote ya aplicado" y las filas restantes no se aplican nunca. Además, 5000 filas / 50 = 100 batches por petición, por encima de las 50 consultas de Workers Free (`notas-plataforma.md:27`). | Aplicar **en un solo batch** con sentencias por conjuntos: `INSERT INTO products … SELECT … FROM import_rows WHERE batch_id = ? AND clase = 'nueva' AND NOT EXISTS (…)`, `UPDATE … WHERE version = vista` y la auditoría `INSERT INTO audit_log … SELECT … FROM products WHERE escritura_id = ?` (una marca por sentencia, ADR 0028). Es atómico, cuesta O(1) batches y la idempotencia sale gratis. La alternativa es un estado `aplicando` con una marca `aplicada_at` por fila y una reanudación idempotente. El patrón `json_each` ya existe (`dominio/ordenes.ts:306`, citado en el análisis l.368). |
| AR-05 | Media | 0031 | **La reconstrucción de `users` fallará como está descrita.** El trigger `validations_validador_jefe` (`0004_integridad_reforzada_triggers.sql:43-50`) referencia `users`. Con `legacy_alter_table` apagado, `ALTER TABLE users_new RENAME TO users` reescribe y valida todos los triggers del esquema y aborta con "error in trigger …: no such table: main.users" si ese trigger sigue vivo después del `DROP`. También desaparecen con la tabla `users_no_delete` y `users_email_unico`. Las 12 FK entrantes son `ON DELETE no action` (verificado en `0000`/`0007`), así que el DELETE implícito del `DROP` no borra hijos en cascada y `defer_foreign_keys` basta. | Orden: `PRAGMA defer_foreign_keys = on` → `DROP TRIGGER validations_validador_jefe` → crear `users_new` → copiar con `CASE` → `DROP TABLE users` → `RENAME` → recrear el índice, `users_no_delete` y el trigger del validador (ahora `admin`) → `PRAGMA foreign_key_check`. Las filas `usuario.rol_migrado` necesitan `id` UUID v7 y fechas ISO de 24 caracteres generadas en SQL (`strftime('%Y-%m-%dT%H:%M:%fZ','now')`), y deben respetar `audit_log_seq_*`. `scripts/restauracion-nucleo.mjs` debe mapear `jefe → coordinador_logistica` al restaurar un backup anterior a la v2, o fallará el `CHECK`. |
| AR-06 | Media | 0037 | **El trigger de correcciones es frágil.** (a) Detectar "no coincide" después del UPDATE exigiría `changes()` dentro del trigger, que ADR 0028 ya descartó por poco fiable. (b) "Permitir el UPDATE si **existe** una corrección que coincide con el valor anterior y el nuevo" se puede reutilizar: una corrección vieja 100→90 autoriza para siempre cualquier UPDATE futuro 100→90. (c) `valor_nuevo` es TEXT: `SET cantidad = '9.5'` o `'abc'` entra como REAL o TEXT por afinidad. (d) D1 cuenta en `meta.changes` las filas escritas por triggers (`plan.ts:31-34`), así que `cambiosEsperados: 1` fallaría. | (a) Hacer un `BEFORE INSERT ON corrections` que aborte con `CORRECCION_DESACTUALIZADA` si `NOT EXISTS (… WHERE campo = NEW.valor_anterior AND <estado permitido>)`, y un `AFTER INSERT` que aplique. (b) Agregar una columna `correccion_id` en las tablas corregibles: el trigger hace `SET campo = …, correccion_id = NEW.id` y la excepción de inmutabilidad exige `NEW.correccion_id <> OLD.correccion_id` y que sea la corrección recién insertada con esos valores. (c) Usar `CAST` y `CHECK(typeof(cantidad) = 'integer')` en las columnas de piezas. (d) Usar como principal `porPkNueva` o `filasEsperadas`. Se necesitan 6 triggers `WHEN NEW.entidad = … AND NEW.campo = …`, porque no hay SQL dinámico. |
| AR-07 | Media | 0037, 0030 | **La invariante asignado ≤ recibido no se revalida cuando baja lo recibido.** El trigger de asignación es `BEFORE INSERT/UPDATE ON po_allocations`. Corregir a la baja las `buenas` de un reporte de `recepcion` (UPDATE en `stage_reports`) no lo dispara, y se puede quedar con asignado > recibido. | Que el trigger de UPDATE de `stage_reports` (y el de `stage_incidents` de `recepcion`, si aplica) compruebe también `Σ po_allocations(order) ≤ recibidas`. Hace falta una prueba específica. |
| AR-08 | Media | 0033 | **"Reponer desde fundición" en una suborden de una suborden.** ADR 0033 l.34 usa "la ruta completa **del padre**". Si el padre es una suborden de reproceso con ruta `mecanizado,alistamiento`, reponer no arranca en la primera etapa (supuesto 2) ni para la novedad de `recepcion`. Además, el código automático `<padre>-S<n>` puede chocar con un código creado a mano: el `UNIQUE` aborta y ese rechazo **nunca** se puede aprobar. | Usar la ruta de la **raíz** (`raiz_id`) para reponer. Reservar el patrón `-S\d+$` (validación más `CHECK` en las órdenes que no son suborden) o generar el sufijo con un separador que la validación de creación prohíba. |
| AR-09 | Media | 0033, 0036 | **No hay salida para dos casos reales, y no conviene inventarla.** (1) Una novedad `rechazada` cuyo autor ya no puede corregirla (desactivado o ausente) deja piezas detenidas y la orden sin cierre para siempre. La corrección del admin cambia `cantidad` pero no el estado, y una `rechazada` bloquea el cierre aunque tenga 0 piezas. (2) Piezas perdidas que el cliente acepta no reponer: hoy aprobar siempre crea una suborden. Bajar la `cantidad` exige corregir hacia atrás las `buenas` de todas las etapas. | Registrarlos como preguntas abiertas (P-nuevas) y dejar el diseño barato de cambiar. Para (1), un campo corregible `estado` con la única transición `rechazada → corregida` por corrección del admin. Para (2), un indicador `genera_suborden` en la decisión, con el valor por defecto 1. No implementar (2) sin confirmación del cliente. |
| AR-10 | Media | 0034 | **Rechazos evitables de datos de planta sin conexión** (lo mismo que el riesgo R5 del análisis, l.412). (a) Un `inicio` sobre una etapa ya iniciada por otro supervisor responde `ETAPA_YA_INICIADA` y la tablet muestra "No se pudo registrar". Es el caso más común de R3 (dos supervisores en la misma etapa). (b) Un tipo de novedad desactivado, o que pasó a exigir foto mientras la tablet estaba sin conexión, rechaza la novedad y sus piezas. | (a) Un `inicio` duplicado debe dar `aplicada` sin cambios (idempotente por (orden, etapa)); la hora de inicio para los indicadores es `min(client_created_at)`. (b) Evaluar `activo` y `exige_foto` contra el catálogo vigente a la `client_created_at`, guardando `desactivado_at` y el cambio de `exige_foto` con fecha, o al menos tolerar el tipo desactivado y dejar la foto como "pendiente". |
| AR-11 | Media | 0034, 0031 | **Ya se rompe el contrato (versión 3) y no se aprovecha.** El riesgo R1 del análisis (l.408) dice que los enums cerrados de `code`, `resultado` y `tipo` en las respuestas de push y pull atascan a los clientes viejos cuando el servidor agrega valores. La v3 será el primer contrato instalado en tablets. | Abrir esos enums en el cliente v3 (`z.string()` con un valor de respaldo "desconocido", mostrado como rechazo genérico) antes de instalar tablets, para que la v3.1 no necesite otro 426. |
| AR-12 | Media | 0031, 0032 | **Faltan permisos por etapa y por recurso.** `ETAPAS` incluye `recepcion`, y `etapa.reportar` y `novedad_etapa.crear` aceptan `etapa`. La matriz no dice que el supervisor **no** reporte `recepcion` ni que el coordinador solo reporte `recepcion`: habría un permiso cruzado. La descarga del PDF se autoriza "para `ordenes_compra.gestionar` y `admin`" (ADR 0037 l.44), es decir por nombre de rol, fuera de la matriz. | Regla explícita: `produccion.reportar` solo sobre `ETAPAS_PRODUCTIVAS` y `recepcion.registrar` solo sobre `recepcion`, con su prueba de 403. Crear el permiso `ordenes_compra.ver` (coordinador y admin) para el PDF y el detalle, y agregarlo a `permisos-matriz`. |
| AR-13 | Baja | 0035 | (a) La idempotencia por huella devuelve el lote **ya aplicado**: no se puede reimportar el mismo archivo para restaurar valores que alguien cambió a mano. (b) Los tamaños declarados en el ZIP se pueden falsificar. (c) Parsear en el hilo principal congela la pestaña. | (a) Deduplicar solo lotes `validado`; un lote aplicado se informa ("ya aplicado el …") y se permite uno nuevo. (b) Aplicar los topes sobre los bytes **reales** descomprimidos (`Unzip` en flujo de `fflate`, contando por entrada y en total). (c) Usar un Web Worker. `DOMParser` no resuelve entidades externas (XXE cubierto); la expansión de entidades internas solo afecta a la pestaña. |
| AR-14 | Baja | 0030, 0034 | El pull de consumo lee ventanas de 1000 filas de `audit_log` y descarta en memoria las entidades que no conoce (`sync/pull.ts:168-175`, `descriptorDe`). Con mucha actividad v2, cada tablet recorre páginas casi vacías. | Filtrar `entidad IN (<conocidas>)` en el SQL de la ventana, avanzando el cursor hasta `max(seq)` revisado, o aceptarlo y medirlo en el seed de F1.4. |
| AR-15 | Baja | 0034 | Fotos de una novedad cuya mutación fue rechazada: la cola de subida recibirá 404 para siempre. El administrador puede aprobar una novedad con `exige_foto` cuya foto aún no subió. | Que la cola descarte (y registre) las fotos de mutaciones `rechazada`, y que la cola del admin muestre "foto pendiente de subir". |
| AR-16 | Baja | 0036 | Faltan detalles de la cascada de cierre. El plan lee la cadena de ancestros antes del batch, y eso es correcto: cada UPDATE lleva `NOT EXISTS (hijo abierto)` y un batch concurrente que cree una suborden lo invalida por serialización. Pero las subórdenes de recepción reponen desde el inicio y el árbol puede crecer más de lo esperado. | Tope de profundidad documentado (por ejemplo 10) con error claro, y una prueba de cierre en cascada de 3 niveles en un solo batch. |

## Respuestas a las preguntas del brief

1. **Cobertura de R1–R11 y de los supuestos.** Están todos cubiertos en el diseño. Los puntos débiles son:
   - R9 y el supuesto 7 dependen de AR-01 y AR-09;
   - el supuesto 2 depende de AR-08;
   - el supuesto 6 depende de AR-01;
   - R3 en concurrencia depende de AR-10a.
2. **Invariantes.** La conservación es correcta como fórmula. Fallan:
   - el orden de la corrección (AR-02);
   - asignado ≤ recibido ante correcciones (AR-07);
   - el cierre ante recepciones parciales (AR-01).

   "Etapa terminada que recibe más piezas" está bien resuelto, porque el estado es derivado y no hay `UNIQUE` sobre `fin`.
3. **Concurrencia.** Sí lo garantiza: los batches de D1 son atómicos y serializables, y cada caso está cubierto:
   - **Dos reportes**: el trigger de conservación, o el `UNIQUE` parcial del `inicio`.
   - **Dos asignaciones**: un trigger `BEFORE INSERT` que suma dentro del batch.
   - **Doble aprobación**: `UPDATE … WHERE estado = 'pendiente'` con marca, más el `UNIQUE` de `origen_novedad_id`.

   El push vuelve a planificar en cada intento (`push.ts:297-350`), así que un perdedor lee el estado nuevo y queda `rechazada` con su código, no transitorio. Para que la prueba sea determinista, hay que construir dos planes con el mismo `ahora` sobre el mismo estado y ejecutarlos uno tras otro. Los `RAISE` nuevos deben entrar en `CODIGO_POR_TRIGGER` (`errores-d1.ts:18`) o saldrán como `CONFLICTO` genérico.
4. **Viabilidad en D1/SQLite.**
   - Las vistas se pueden usar dentro de cuerpos de trigger.
   - Los triggers anidados (corrección → UPDATE → triggers de inmutabilidad y conservación) funcionan, porque `recursive_triggers` solo afecta al mismo trigger.
   - Un UPDATE condicionado posterior del mismo batch ve el cierre anterior.
   - Hay que respetar 100 parámetros por sentencia (usar `json_each`) y como máximo 5 términos en un `UNION ALL` (`notas-plataforma.md:90`).
   - Los problemas concretos son AR-02, AR-05 y AR-06.
5. **Sync.** Es una buena simplificación frente a la opción 1. Los riesgos están en AR-03, AR-10, AR-11 y AR-15. La idempotencia por `mutation_id` más la regla "mismo id con el mismo contenido = `aplicada`" cubre el caso B2 de `push.ts:333-341`.
6. **Importación.** Ver AR-04 y AR-13. Fórmulas sin evaluar, XXE, rutas con `..` y la neutralización del CSV están bien cubiertos.
7. **Roles.** La matriz es coherente con la de `permisos.ts`: el coordinador hereda `auditoria.ver_todo` y la gestión de órdenes del `jefe`, y el admin pasa a validar consumos. Faltan las reglas por etapa (AR-12). La autoaprobación queda imposible por rol y además la cubre un trigger.

## Simplificaciones que bajan riesgo sin perder requisitos

- **S1**: recepción con la misma forma que un `avance` (recibidas más novedad declarada). Elimina el cálculo automático de la diferencia (AR-01).
- **S2**: `fin` declarativo (AR-03). Quita una familia entera de rechazos y de errores (`ETAPA_ANTERIOR_NO_TERMINADA` deja de bloquear datos).
- **S3**: importación por conjuntos en un solo batch (AR-04). Menos código, atómica y apta para Free.
- **S4**: `inicio` idempotente (AR-10a). Un rechazo menos que explicar en planta.
- **S5**: excluir de `detenidas` las `rechazada` ya corregidas (AR-02). Una línea en la vista en lugar de un orden frágil.

## Fortalezas

- El libro de eventos inmutables con saldos derivados evita los conflictos de versión de los reportes sin conexión y deja la historia en filas de negocio, lo que simplifica los indicadores. La conservación queda demostrable por la suma a lo largo de la ruta.
- `route_steps` con un `CHECK` de 7 rutas da a los triggers la etapa anterior sin lógica de texto. Barato y verificable.
- Reutiliza bien lo ya probado: marca de escritura (ADR 0028), `ejecutarPlan`, push con idempotencia, época, presupuesto y versión mínima, y el flujo de evidencias para fotos y PDF sin borrado (ADR 0024).
- La suborden única por `UPDATE` condicionado más `UNIQUE(origen_novedad_id)` es una doble garantía sencilla y correcta.
- El tablero como foto completa evita el costo y la fragilidad de agregar entidades al pull por cursor (riesgos R2, R6 y R7 del análisis).
- Lector XLSX en el cliente con `fflate` y revalidación completa en el servidor: superficie mínima en el Worker y sin dependencias con avisos.
- Cierre guardado y auditado en el mismo batch, con `cerrada_at` para el cumplimiento de la fecha de entrega y el trigger como defensa en profundidad.
- Se suben juntas `VERSION_CLIENTE` y la mínima, justificado porque no hay tablets instaladas, y se conserva el outbox (ADR 0026).
