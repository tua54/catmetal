# Catmetal · Seguimiento de producción por etapas

Versión del 15/11/2026 (exportada del documento revisado con el cliente; aún sin marcas de aprobación).

Este documento describe cómo funcionará el software de seguimiento de producción de Catmetal, para que lo aprueben o lo corrijan antes de empezar el desarrollo. En las tablas de reglas y de puntos por confirmar, marque cada fila como Aprobado o Corregir y escriba su comentario.

## Objetivo y alcance

El software registrará el avance de cada orden de producción por sus etapas (fundición, mecanizado y alistamiento), con las cantidades buenas, las novedades y su aprobación. Así se sabrá en todo momento cuántas piezas de cada lote están listas, cuántas están detenidas y a qué órdenes de cliente se asignaron.

Incluye en esta versión:

- Órdenes de producción creadas por el coordinador de logística: producto, cantidad, fecha de entrega y ruta de etapas.
- Registro de cada etapa por los supervisores: inicio, fin, piezas buenas y piezas rechazadas.
- Registro de novedades y su aprobación o rechazo por el administrador.
- Subórdenes automáticas, ligadas a la orden original, para corregir las piezas rechazadas.
- Órdenes de compra de clientes registradas a mano con su PDF adjunto, y asignación de piezas a ellas.
- Recepción de la producción terminada por el coordinador de logística.
- Catálogo de productos, con carga desde la base de Excel.
- Indicadores básicos de eficiencia y de rechazos.
- Historial completo de cambios (quién, qué y cuándo), sin borrar nada.

Queda para una versión posterior: el registro del consumo de materias primas por orden y la conexión automática con el ERP.

## Roles

Habrá tres perfiles. Cada persona entra con su propio usuario y todo lo que registra queda a su nombre.

| Rol | Qué hace | Qué no hace |
| --- | --- | --- |
| Supervisor | Recibe la orden de producción (cantidades, código de pieza y material) y ejecuta el proceso. Registra inicio y fin de cada etapa, piezas buenas y piezas rechazadas, e informa las novedades. Define los tipos de novedad. Cualquier supervisor puede reportar cualquier etapa. | No crea órdenes ni aprueba novedades. |
| Coordinador de logística | Crea las órdenes de producción con fecha de entrega, codificación y cantidades. Coordina las etapas. Analiza los rechazos para hacer correcciones. Define por cuáles etapas pasa cada orden. Crea los productos nuevos cuando el cliente pide una referencia nueva, modifica sus características y carga el peso de los materiales. Registra las órdenes de compra de los clientes. Confirma la recepción de la producción e informa novedades al recibir. | No aprueba novedades. |
| Administrador | Revisa todo el proceso y su ejecución, con el estado de toda la producción. Aprueba o rechaza todas las novedades y rechazos. Corrige datos mediante correcciones auditadas. Crea y desactiva usuarios. | No reporta producción ni novedades. |

Reglas de control: nadie aprueba una novedad que él mismo reportó. Cuando el administrador corrige un dato, queda registrado el valor anterior, el nuevo, quién lo cambió y por qué; nada se borra.

## Conceptos

| Término | Significado en el software |
| --- | --- |
| Producto | Pieza que fabrica Catmetal, con código, cliente, descripción, material y peso. La crea el coordinador de logística cuando el cliente pide una referencia nueva, y él mismo la modifica y carga el peso de los materiales. |
| Orden de producción (lote) | La crea el coordinador de logística: producto, cantidad, fecha de entrega y las etapas por las que pasará (ruta). |
| Ruta | Las etapas por las que pasa la orden: Fundición → Mecanizado → Alistamiento, o Fundición → Alistamiento. |
| Etapa | Cada proceso de la ruta. Un supervisor registra su inicio, su fin, las piezas buenas y las rechazadas. |
| Rechazo o novedad | Piezas con un problema, de uno de los tipos que definen los supervisores. Quedan detenidas hasta que el administrador decida. |
| Suborden | Orden que el software crea sola, ligada a la original, cuando el administrador aprueba un rechazo. Sirve para corregir esas piezas. |
| Orden de compra | Pedido del cliente, que llega en PDF. El coordinador de logística la registra a mano, adjunta el PDF y le asigna piezas recibidas. |
| Eficiencia | Piezas buenas sobre piezas fabricadas, por etapa, producto, supervisor y período. |
| Orden cerrada | La orden original y todas sus subórdenes terminaron. |

## Flujo de trabajo

Diagrama (en el documento original): Crear orden (coordinador de logística) → Fundición (supervisor) → Mecanizado (supervisor; se salta si la ruta no lo lleva) → Alistamiento (supervisor) → Recepción (coordinador de logística) → Órdenes de compra (asigna el coordinador). Desde cualquier etapa y desde la recepción, las piezas rechazadas o con novedad quedan detenidas y pasan al administrador, que aprueba o rechaza. Un rechazo aprobado abre una suborden ligada a la orden original. La orden original se cierra cuando todas sus subórdenes terminan.

Los supervisores reportan cada etapa: las piezas buenas siguen y las rechazadas quedan detenidas hasta que el administrador decida. Un rechazo aprobado abre una suborden ligada que corrige esas piezas. El coordinador de logística confirma la recepción y asigna las piezas a las órdenes de compra.

## Ejemplo paso a paso: 1000 bujes

Una orden de 1000 bujes con ruta Fundición → Mecanizado → Alistamiento. Las fechas son ilustrativas.

| Día | Quién | Qué registra en el software | Estado |
| --- | --- | --- | --- |
| 13/11 | Coordinador de logística | Crea la orden: buje, 1000 piezas, fecha de entrega, ruta de tres etapas. | Creada |
| 13/11 | Supervisor | Inicia y termina fundición: 1000 buenas. | En proceso |
| 14/11 | Supervisor (cualquiera) | Inicia y termina mecanizado: 900 buenas y 100 rechazadas, con su tipo de novedad. | En proceso, rechazo pendiente |
| 14/11 | Administrador | Aprueba el rechazo. El software crea una suborden de 100 piezas ligada a la original. | Original abierta, suborden creada |
| 15/11 | Supervisor | Inicia y termina alistamiento de las 900. | En proceso |
| 15/11 | Coordinador de logística | Confirma la recepción de 900 piezas y las asigna a órdenes de compra. | 900 recibidas y asignadas |
| Después | Supervisores y coordinador | Ejecutan la suborden de 100 piezas y el coordinador recibe esas piezas. | Suborden terminada: la original se cierra |

La orden original sigue abierta hasta que la suborden de las 100 piezas termine, aunque las 900 ya estén entregadas.

## Reglas acordadas

| # | Regla | Visto bueno | Comentario |
| --- | --- | --- | --- |
| R1 | El coordinador de logística crea cada orden de producción con producto, cantidad, fecha de entrega y ruta. |  |  |
| R2 | La ruta puede saltar etapas: no todas las piezas pasan por mecanizado. |  |  |
| R3 | Cualquier supervisor puede reportar cualquier etapa: inicio, fin, piezas buenas y piezas rechazadas. |  |  |
| R4 | Las piezas buenas siguen a la siguiente etapa; las rechazadas quedan detenidas. |  |  |
| R5 | Una etapa no puede iniciar sin piezas entregadas por la etapa anterior. |  |  |
| R6 | Informan novedades los supervisores (en producción) y el coordinador de logística (en la recepción). |  |  |
| R7 | El administrador aprueba o rechaza todas las novedades y rechazos. Nadie aprueba una novedad propia. |  |  |
| R8 | Un rechazo aprobado crea automáticamente una suborden, ligada a la orden original, por la cantidad rechazada. |  |  |
| R9 | La orden original no se cierra hasta que todas sus subórdenes terminen. |  |  |
| R10 | El coordinador de logística confirma la recepción de la producción terminada y la asigna a órdenes de compra. |  |  |
| R11 | Nada se borra. El administrador corrige con registros auditados: valor anterior, valor nuevo, quién y por qué. |  |  |

## Puntos por confirmar

| # | Pregunta | Propuesta | Visto bueno | Comentario |
| --- | --- | --- | --- | --- |
| 1 | ¿La ruta se define por producto o por cada orden? | El coordinador de logística define la ruta al crear cada orden. El producto puede sugerir una ruta habitual para agilizar, pero manda lo que el coordinador elija. | Confirmado por Catmetal |  |
| 2 | ¿Por qué etapas pasa la suborden? | Arranca en la etapa donde se detectó el rechazo (reproceso). Si las piezas no se pueden recuperar, el administrador indica "reponer desde fundición" y la suborden arranca en la primera etapa. |  |  |
| 3 | ¿Qué pasa si el administrador rechaza una novedad? | Vuelve a quien la reportó para que la corrija. Las piezas siguen detenidas mientras tanto. |  |  |
| 4 | ¿Una etapa puede durar varios días o entregar por partes? | Sí. Una etapa puede hacer varias entregas parciales y la siguiente empieza con lo ya entregado. |  |  |
| 5 | ¿Cómo se asignan piezas a órdenes de compra? | Por cantidades: un lote se puede repartir entre varias órdenes de compra, sin pasar de lo recibido. |  |  |
| 6 | ¿Qué pasa si en la recepción llegan menos piezas? | La diferencia se registra como novedad para el administrador. |  |  |
| 7 | ¿Quién cierra la orden? | El software la cierra sola cuando la original y sus subórdenes están completas. |  |  |
| 8 | ¿Se exige foto en las novedades? | Foto opcional. Al crear cada tipo de novedad, el supervisor indica si ese tipo exige foto. |  |  |
| 9 | ¿Quién crea y modifica los productos? | El coordinador de logística: crea las referencias nuevas que pide el cliente, modifica sus características y carga el peso de los materiales. Cada cambio queda en el historial y no altera las órdenes ya creadas. | Confirmado por Catmetal |  |
| 10 | ¿Qué indicadores de eficiencia se ven? | Básicos: porcentaje de piezas buenas por etapa, producto y supervisor; rechazos por tipo; tiempo por etapa; cumplimiento de la fecha de entrega. |  |  |

## Catálogo de productos y uso en tablets

**Catálogo de productos.** El coordinador de logística crea y modifica productos, y puede cargarlos desde la base de Excel de Catmetal (código, cliente, descripción, material y peso). Antes de grabar, el software muestra cuáles son nuevos, cuáles cambian y cuáles tienen errores. Las columnas de material bruto y eficiencia por material quedan para una versión posterior.

**Tablets en planta, con o sin internet.** El software se instala en la tablet como una aplicación desde el navegador (Android o iPad):

- Sin conexión se puede registrar producción y novedades. Todo queda guardado en la tablet y se envía solo al volver la conexión.
- El primer ingreso de cada usuario en una tablet necesita internet.
- Crear órdenes, aprobar novedades, recibir producción y asignar a órdenes de compra necesita conexión, para que todos vean el mismo estado.
- No se deben borrar los datos del navegador de la tablet, porque se perdería lo que aún no se haya enviado.

## Cómo responder y próximos pasos

Por favor revise el documento y responda en él mismo: marque cada regla y cada punto por confirmar como Aprobado o Corregir, y deje comentarios donde haga falta.

Además, necesitamos de Catmetal:

- [ ] Cuántas tablets se usarán y si son Android o iPad.
- [ ] Los reportes que quieren ver (por ejemplo: tiempo por etapa, piezas buenas por área, novedades por tipo, avance por orden de compra).

Con el documento aprobado se pasa al desarrollo, luego a pruebas con datos reales en un entorno de ensayo, y finalmente a producción.
