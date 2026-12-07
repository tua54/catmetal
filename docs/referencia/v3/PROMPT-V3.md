MISIÓN: CATMETAL v3 — EL SOFTWARE GIRA ALREDEDOR DE LA COLADA (sesión autónoma)

Eres el arquitecto y orquestador. Trabajas de forma autónoma hasta terminar, sin pedir aclaraciones: ante una duda decides con el criterio de CLAUDE.md, lo registras (ADR o docs/preguntas-abiertas.md) y sigues.

## 0. Arranque
1. Base: la rama feat/v2-produccion-etapas (v2, v2.1, v2.2 y v2.2.1). Crea la rama feat/v3-coladas desde ella y trabaja solo ahí. Nada de commits en main.
2. Lee: este archivo (que contiene todos los requisitos), docs/referencia/v3/requisitos-v3.md si existe (exportación del documento "Catmetal · Flujo de coladas (v3)"), CLAUDE.md (modo eficiente), docs/INFORME-V2.2.md, docs/INFORME-V2.2.1.md y docs/progreso.md.
3. Actualiza la misión de CLAUDE.md para la v3 (archivo final docs/INFORME-V3.md); conserva las reglas inviolables, los gates y el modo eficiente.
4. Commit: chore: iniciar v3 de coladas (Fase: v3 · Tarea: C0 · Agente: orquestador). Incluye este archivo.

## 1. Restricción de memoria del PC
- Una cosa a la vez; vitest --maxWorkers=1 o 2; playwright --workers=1.
- No corras las suites completas (pnpm test, pnpm test:e2e): las verifica el CI de GitHub cuando el equipo hace push. Corre solo los archivos que tocas.
- Antes de cada corrida, comprueba que no queden procesos de node, wrangler, workerd, vitest o playwright colgados. Si algo muere por memoria, anótalo y sigue.

## 2. Requisitos (confirmados por el usuario, 2026-12-07)
El centro del software deja de ser la orden de producción y pasa a ser la COLADA (etapa de fundición).
- Mismos tres perfiles: coordinador de logística, supervisor y administrador.
- Mismas etapas (ingeniería, fundición, mecanizado, alistamiento), pero por ahora solo se registra fundición (las coladas). Las demás etapas se van a registrar más adelante: sus pantallas se ocultan detrás de un interruptor por etapa que el administrador puede encender, sin borrar código, datos ni pruebas (ADR y docs/desviaciones.md). Diseña el modelo para que, al encender una etapa, las piezas buenas de las coladas pasen como entrada de la siguiente etapa de la ruta del producto (y la orden de producción solo se cumpla al terminar su última etapa activa). Con las demás etapas apagadas, la orden se cumple con las piezas buenas de fundición. Prueba de API que encienda mecanizado y verifique ese paso.
- Unidades: todo en kg, excepto termocuplas y cápsulas de análisis (unidades).

### V1 Requerimiento de producción (coordinador)
- Planilla con estas columnas: N° interno (texto libre: OC-77677, WP-VENTAS-01/12/2026, 868…), prioridad (1, 2, 3), cliente, código de producto (búsqueda en la base; descripción, material, familia, clase y peso unitario salen de la base), unidades, peso total (calculado), fecha máxima de entrega, observación.
- Se llena a mano o se importa desde Excel con las mismas columnas (vista previa, errores, confirmación, idempotente).
- Código de orden de producción: el sistema lo crea automáticamente para cada línea; el coordinador lo puede modificar (único, auditado).
- Avance por línea: las piezas BUENAS de las coladas se descuentan solas de las líneas que piden ese producto, en este orden: prioridad 1, 2, 3; luego fecha de entrega más cercana; luego la línea más antigua. El sobrante queda como inventario del producto y se usa en la siguiente línea que lo pida.
- Flujo con el cliente: las órdenes de compra de los clientes (con su PDF obligatorio, módulo que ya existe) son la base. Al guardar una orden de compra del cliente (manual o por Excel), el sistema genera automáticamente la orden de producción: una línea por cada línea de la orden de compra (producto, cantidad, fecha de entrega, prioridad), ligada a ella y con su código de orden de producción automático (editable). El coordinador revisa y puede ajustar o anular líneas (con motivo y auditoría); también puede seguir creando órdenes de producción manuales (por ejemplo, para inventario) sin orden de compra. Las piezas buenas de las coladas cumplen las órdenes de producción solas; y el coordinador asigna las piezas producidas a la orden de compra del cliente (reutiliza asignaciones y el cierre automático de la orden de compra de la v2.1). Supuesto: el sistema propone la asignación a la orden de compra de la que nació cada orden de producción y el coordinador confirma o cambia.
- Impresión y descarga sin duplicados: las órdenes de producción nacen en estado "nueva". Cuando el coordinador de logística las imprime o descarga (PDF o Excel), las que salen en ese lote pasan a "activa" (en producción), con fecha, usuario y número de lote, en el mismo db.batch() que la auditoría. Por defecto, imprimir o descargar trae solo las "nuevas", así el lote siguiente no repite las que ya se están trabajando. Puede reimprimir a propósito una orden o un lote anterior (botón aparte, marcado "COPIA"), sin cambiar estados. Filtro por estado en la lista. Pruebas: dos descargas seguidas, la segunda sin las ya activas; dos descargas simultáneas no pueden sacar la misma orden (prueba determinista).
- Indicador al montar las órdenes: neto a producir (unidades × peso unitario) y bruto estimado (neto ÷ eficiencia), por familia, clase y total; ejemplo: 16 t netas ≈ 21 t brutas con 76 %. Supuesto: la eficiencia es la real de cada clase en los últimos 3 meses (eficiencia de buenas); sin historial, un valor por defecto de 75 % configurable por el administrador por clase.
- Semáforo por fecha de entrega con el mismo umbral del consolidado (rojo: vencida o vence en 5 días o menos; verde: a tiempo) y exportación a Excel.
- Consolidado diario en Excel: mismo formato de la planilla, más el código de orden de producción y lo producido ese día (buenas, malas, kg y coladas). Solo las líneas con producción ese día.

### V1b Consolidado de lo pendiente (supervisor al entrar y coordinador)
- Al entrar a su módulo de producción, el supervisor ve primero un consolidado de lo que falta producir, agrupado por producto (sin mostrar órdenes ni clientes): producto (código y descripción), familia, clase, piezas pendientes (suma de lo que falta en todas las líneas abiertas), kg netos pendientes (piezas × peso unitario) y la fecha de entrega más cercana.
- Ordenado por la fecha de entrega más cercana. En rojo las filas con entrega vencida o que vence en 5 días o menos (calculado en hora de Bogotá).
- Filtro por familia y clase; botón para pasar a Nueva colada.
- El coordinador ve el mismo consolidado (mismas columnas, mismo rojo) en su tablero, y además puede desplegar cada producto para ver las órdenes de producción y órdenes de compra que lo componen.
- Indicador del día (coordinador y administrador, arriba de su tablero): PRODUCIDO HOY (coladas del día, piezas buenas, piezas malas, kg netos buenos, kg brutos cargados y eficiencia de buenas) frente a PENDIENTE POR PRODUCIR (piezas y kg netos pendientes, y cuántas líneas están en rojo). Desglosado por familia y clase, con total. "Hoy" en hora de Bogotá; con selector de fecha para ver otro día. Se actualiza al registrar cada colada (incluye coladas abiertas, marcadas como "en curso"). El supervisor no lo ve. Pruebas de API del cálculo y de permisos.
- Un solo endpoint/consulta para ambos roles; el supervisor recibe la versión sin órdenes. Pruebas de API (permisos por rol, cálculo de pendientes, umbral de 5 días con fechas límite) y E2E con axe para ambos roles.

### V2 Colada · Parte 1: datos y carga (supervisor)
- Fecha (hoy, automática) y número de colada del día (1, 2, 3…). Identificador: fecha + número (por ejemplo 07/12/2026 · C3), único.
- Cuba: hierro 300 kg, acero 300 kg, hierro 500 kg, acero 500 kg (catálogo editable por el administrador). Sin aviso de capacidad.
- Casilla "¿Colada de sinterización?": abre una campaña nueva de esa cuba (supuesto: la campaña se cuenta por cuba).
- Familia: hierro nodular, hierro gris, aceros (solo tres).
- Clase según la familia:
  - Nodular: ferrítico, ferrítico-perlítico, perlítico.
  - Gris: CL20, CL30, CL40.
  - Aceros: inoxidables 304, 316, HH, HK; bajo carbono 1020, 1025, 1030, 1035, 1040, 1045; alto cromo 11 %, 14 %, 18 %; manganeso C1, B2; aleados 4140, 4340, 8620.
- Carga en kg; el formulario muestra solo los materiales de la familia elegida:
  - Nodular: chatarra HR, chatarra CR, retorno, grafito, ferrosilicio, liga (nodulizante), inoculante, cobre, estaño.
  - Gris: chatarra HR, chatarra CR, chatarra inoxidable, retorno, grafito, ferrosilicio, ferromanganeso, inoculante, cobre, estaño.
  - Aceros: chatarra HR, chatarra inoxidable, retorno, grafito, ferrosilicio, ferromanganeso AC, ferromanganeso BC, ferrocromo AC, ferrocromo BC, ferroníquel, níquel puro, ferromolibdeno, cobre, aluminio, calciosilicio.
- Consumibles por unidad: termocuplas (las tres familias), cápsulas de análisis (nodular y gris), y un renglón "Adicional (si aplica)" con nombre, cantidad y unidad (las tres familias).
- Las listas de materiales por familia y de clases son catálogos configurables por el administrador, no constantes en el código.
- Peso bruto = suma de los kg de la carga (los consumibles no suman).

### V3 Colada · Parte 2: qué se produjo (supervisor)
- Renglones: código de producto (lista con búsqueda por código o descripción), piezas buenas, piezas malas (si aplica). Una observación general de la colada.
- Muestra al lado peso unitario, kg buenos y kg malos.
- Una colada puede sacar varios productos, incluso de otra clase. El supervisor no ve ni elige órdenes: la asignación a las líneas del requerimiento es automática (V1).
- Las piezas malas son las novedades (no hay paso aparte).
- Funciona sin conexión (outbox, idempotente), como las mutaciones de planta actuales.

### V3b Aprobación del inventario por el coordinador
- Las piezas que el supervisor registra en una colada entran como inventario "pendiente de aprobación".
- El coordinador ve una bandeja de coladas por aprobar (contador en su tablero), revisa productos, buenas, malas y kg, y por cada renglón puede: aprobar las piezas buenas; rechazar piezas (todas o parte) eligiendo el tipo y un motivo; o devolver la colada al supervisor solo por error de datos (corrige y queda otra vez pendiente).
- Dos tipos de rechazo del coordinador:
  - REPROCESO: las piezas pasan a "en reproceso". Generan solo costo: costo de reproceso = kg en reproceso × costo de producción por kg vigente. No afectan la eficiencia. Cuando el coordinador las da por recuperadas (todas o parte), vuelven como buenas disponibles; las que no se recuperan las puede pasar a rechazo.
  - RECHAZO: piezas perdidas, definitivo. No se puede hacer nada con ellas ni con esa parte de la colada (inmutable). Suman al indicador de rechazos (piezas y kg por producto, clase, familia y cliente de la línea) y restan del neto bueno en la eficiencia de buenas.
- Costo de producción por kg: catálogo del administrador por familia y clase, con fecha de vigencia (el costo de un reproceso usa el vigente en la fecha de la colada; cambiarlo no altera meses pasados).
- Solo al aprobar, las piezas buenas quedan "disponibles" y se pueden asignar a la orden de compra del cliente. Nada pendiente se puede asignar (validación en la API, no solo en la pantalla).
- Para no producir de más, el avance de las líneas y el consolidado del supervisor descuentan lo registrado aunque esté por aprobar, mostrándolo aparte como "por aprobar". El indicador del día distingue aprobado y por aprobar.
- Una colada se aprueba cuando está cerrada (supuesto). Una corrección posterior aprobada por el administrador (V4) actualiza el inventario; si ya se asignó al cliente más de lo que queda, se bloquea y se avisa al coordinador.
- Auditoría en el mismo db.batch(). Pruebas de API: no se puede asignar inventario pendiente, solo el coordinador aprueba, devolución y reenvío, reproceso (costo con el valor vigente, recuperación parcial, paso a rechazo), rechazo definitivo inmutable y su efecto en la eficiencia, y la corrección que deja inventario negativo.

### V3c Devoluciones del cliente (coordinador de logística)
- Módulo "Devoluciones" del coordinador: registra lo que devuelve el cliente con orden de compra OBLIGATORIA, producto (de las líneas de esa orden de compra), cantidad devuelta, motivo (catálogo editable por el administrador), fecha y evidencia opcional (foto o PDF en R2).
- Validación en la API: la cantidad devuelta no puede exceder lo entregado (asignado) en esa orden de compra para ese producto, menos lo ya devuelto. Concurrencia: dos devoluciones simultáneas no pueden pasarse de lo entregado (prueba determinista).
- Al guardar la devolución, el sistema genera automáticamente una orden de producción de reposición por la misma cantidad, con su código automático, ligada a la devolución y a la orden de compra, y MARCADA COMO DEVOLUCIÓN (tipo de orden: normal | devolución). El coordinador ajusta fecha y prioridad; también puede marcar como devolución una orden creada a mano, pero solo enlazándola a una devolución registrada.
- Para el supervisor es transparente: no ve el tipo; registra coladas y las piezas buenas cumplen la orden de reposición como cualquier otra (mismo orden de descuento de V1, misma aprobación de V3b).
- Reposición: el coordinador asigna las piezas repuestas a la misma orden de compra, sin cobro. La devolución baja lo entregado de la orden de compra; si esa orden estaba cerrada, pasa a "en reposición" y se vuelve a cerrar sola cuando se repone todo.
- Costo de reposición no cobrable = kg netos repuestos × costo de producción por kg vigente en la fecha de la colada (mismo catálogo de V3b).
- Indicador de devoluciones (coordinador y administrador; el supervisor no lo ve): piezas y kg devueltos, porcentaje sobre lo entregado, por cliente, producto, clase, familia y motivo; reposiciones pendientes y cumplidas; costo de reposición no cobrable por período. En el indicador del día, en el consolidado del coordinador y en los informes, la producción de órdenes de devolución se muestra separada de la producción normal (los totales la incluyen). Exportable a Excel.
- Auditoría en el mismo db.batch(); nada se borra (una devolución mal registrada se anula con motivo). Pruebas de API: OC obligatoria, tope de lo entregado, generación de la orden de reposición, transparencia para el supervisor, cálculo del costo y permisos.

### V4 Cierre y correcciones
- La colada queda activa todo el día; el supervisor la cierra con "Cerrar colada" o el sistema la cierra sola al terminar el día (hora de Bogotá). Cerrada = solo lectura.
- Dentro del mismo mes, el supervisor puede solicitar la corrección de una colada cerrada (incompleta o con novedad), llenar o corregir los datos, y los cambios quedan pendientes de aprobación del administrador, que ve antes y después y aprueba o rechaza. Los informes usan solo datos aprobados y marcan las coladas con cambios pendientes.
- Fuera del mes, solo el administrador puede reabrir.
- Todo queda auditado (regla de nada se borra).

### V5 Informes (solo el administrador)
- Por colada: bruto, neto de buenas, neto de malas, y DOS eficiencias: neto bueno ÷ bruto y (neto bueno + neto malo) ÷ bruto.
- Cambio de clase: cada pieza cuenta en la clase de SU producto (de la base). Si en una colada de una clase salen piezas de otra clase, su peso se descuenta de la clase de la colada y se suma a la del producto; el bruto (y el consumo de cada material) se reparte en proporción al neto.
- Consumo de materiales: por material y período, kg usados, en qué coladas, y cuántas piezas y kg netos salieron de esas coladas (ejemplo: cobre, noviembre: 100 kg en 12 coladas, 640 piezas, 3,2 t netas). Consumibles en unidades.
- Totales por período (mes por defecto y rango de fechas) desglosados por familia, clase, cuba, producto y cliente del requerimiento; coladas de sinterización separadas.
- Indicador de campañas: coladas por campaña (entre sinterizaciones) de cada cuba, comparando campañas.
- Indicador de costo de reproceso: kg y piezas en reproceso, recuperadas y pasadas a rechazo, y costo total por período, producto, clase y familia.
- Indicador de rechazos del coordinador (aparte de las piezas malas que reporta el supervisor): piezas, kg y porcentaje sobre lo producido, por producto, clase, familia y cliente.
- Todo exportable a Excel.

### Datos de productos
- La base de productos ya trae familia y clase de cada producto (confirmado). Ajusta la importación para leerlas y migra las familias de la v2.2 (seis) a las tres nuevas más su clase (inoxidable, manganeso y alto cromo pasan a aceros con su clase). Los productos sin clase reconocible se listan para que el coordinador la complete.

## 3. Reglas técnicas
- Reglas inviolables de CLAUDE.md. Migraciones nuevas hacia adelante; triggers de coherencia e inmutabilidad; auditoría en el mismo db.batch().
- Reutiliza lo que ya existe de coladas, productos, auditoría, sync y correcciones (v2.2); ADR breve por decisión (colada como centro, catálogos de carga, campañas, asignación automática al requerimiento, flujo de corrección con aprobación, reparto por clase, ocultar etapas).
- Concurrencia: dos coladas simultáneas del mismo producto descontando la misma línea del requerimiento no pueden pasarse de lo pedido; prueba determinista.
- Seed: coladas de ejemplo de las tres familias, una de sinterización, una con piezas de otra clase, un requerimiento con varias líneas y prioridades, una colada con reproceso y rechazo, y una devolución con su orden de reposición.
- Prueba de regresión primero en cada ítem.

## 4. Cierre
- Lint, typecheck y format:check de lo tocado; E2E nuevos de la v3 con --workers=1 (colada completa, sin conexión, cierre y corrección con aprobación, consolidado del supervisor y del coordinador, orden automática desde la orden de compra, impresión sin duplicados, aprobación con reproceso y rechazo, devolución con reposición, informes).
- Actualiza docs/manual-usuario.md, docs/despliegue.md y docs/desviaciones.md.
- docs/INFORME-V3.md: tabla V1, V1b, V2, V3, V3b, V3c, V4 y V5 con estado, commit, prueba y ADR; migraciones; supuestos nuevos; lo que queda para el CI de GitHub; pendientes humanos.
- Commit final "docs: informe de la v3" y tag local v3.0.0-rc1. No hagas push. Termina.
