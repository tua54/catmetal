# Manual de usuario — Seguimiento de producción por etapas · Catmetal S.A.S.

Este manual explica el trabajo diario de cada rol. Los nombres de botones y campos son los que muestra la aplicación en esta versión.

## 1. Conceptos básicos

- **Orden de producción**: lleva un código o lote, un producto, una cantidad y una fecha de entrega. El coordinador de logística define su **ruta**: las etapas por las que pasa (fundición, mecanizado, alistamiento; puede saltar etapas). La ruta queda fija.
- **Etapas**: fundición → mecanizado → alistamiento, más la **recepción** del coordinador. Una etapa puede durar varios días y entregar por partes: la siguiente etapa arranca con lo ya entregado.
- **Piezas buenas y novedades**: el supervisor registra las piezas buenas de cada entrega y, si hay un problema, una **novedad** con su tipo, las piezas detenidas, una descripción y fotos. Las piezas de una novedad quedan detenidas hasta que el administrador decide.
- **Subórdenes**: si el administrador aprueba una novedad con piezas, el sistema crea solo una **suborden** ligada a la orden original (`<orden>-S1`, `-S2`…) para reponer esas piezas. Una suborden puede tener sus propias novedades y subórdenes. En la orden original esas piezas se muestran como **"en suborden"** (con enlace a la suborden), ya no como detenidas, y la orden indica que **espera a su suborden**.
- **Las piezas buenas siempre siguen**: aunque en una entrega haya piezas con novedad, las buenas pasan a la etapa siguiente.
- **Supervisor responsable**: cada orden puede tener un supervisor responsable. Es **solo informativo**: se muestra en el tablero, en la orden y en los indicadores, pero **cualquier supervisor puede reportar cualquier etapa**.
- **Cierre**: una orden se cierra sola cuando ella y todas sus subórdenes están completas. Una orden cerrada ya no se modifica.
- **Sin conexión**: los **supervisores** pueden registrar etapas y novedades sin internet; el registro queda en la tablet y se envía solo al volver la conexión. Crear órdenes, aprobar, recibir, asignar, corregir e importar **requieren conexión**.
- Nada se borra: todo cambio queda auditado (quién, cuándo, qué había antes).

## 2. Supervisor

Menú: **Tablero de planta** y **Tipos de novedad**. (El módulo anterior de consumo de materia prima está oculto; el equipo técnico puede reactivarlo si hace falta.) **Sincronización** se abre al tocar la píldora de estado de la tablet.

**Tablero de planta.** Lista las "Órdenes abiertas en planta" con el saldo de cada etapa (entradas, buenas, detenidas, en proceso). Use **Buscar orden** para encontrar una y el filtro **Órdenes** para ver solo **Mis órdenes (soy responsable)** o **Todas**. Cada tarjeta muestra el **Responsable** si la orden tiene uno. Si aparece un aviso de datos viejos o de registros pendientes de enviar, conecte la tablet y pulse **Actualizar tablero**.

**Iniciar una etapa.** En la orden, abra **Registrar etapa** de la etapa que le toca y pulse **Iniciar etapa**. Solo se puede iniciar si la etapa anterior ya entregó piezas (o es la primera de la ruta). Si dos personas la inician a la vez, queda un solo inicio.

**Registrar un avance.** Escriba las **Piezas buenas entregadas** (números enteros). Active **Última entrega de esta etapa** cuando termine la etapa y pulse **Guardar reporte**. El sistema no deja registrar más piezas de las que hay en la etapa; si ocurre, explica dónde están las piezas (por ejemplo, "Las 900 buenas ya pasaron a Recepción") y no guarda nada. Si el reporte deja la etapa sin piezas en proceso, el sistema le ofrece **Marcar como última entrega**.

**Terminar una etapa sin piezas en proceso.** Cuando ya no quedan piezas en la etapa (por ejemplo, las buenas ya pasaron y las demás están en una suborden), la etapa sigue "En proceso" hasta que usted la termine: abra **Terminar etapa** (aparece en lugar de **Registrar**) y pulse **Terminar etapa**. Se registra una entrega de 0 piezas con la marca de fin. Una etapa sin piezas en proceso cuya etapa siguiente ya terminó se muestra como terminada.

**Registrar una novedad.** En el mismo avance (active **¿Hay una novedad en esta entrega?**) o por separado con **Registrar solo una novedad**: elija el **Tipo de novedad**, las **Piezas detenidas** (0 si solo es un aviso), la **Descripción** y las fotos (máx. 5 MB cada una; JPG, PNG o WEBP; la foto se recomprime y pierde sus metadatos). Pulse **Guardar novedad**. Algunos tipos piden foto: si no la agrega, el registro se envía igual y el administrador verá "falta foto".

**Novedad rechazada.** Aparece como "Por corregir" con el motivo del administrador. Abra **Corregir novedad**, arregle los datos y pulse **Enviar corrección**; las piezas siguen detenidas hasta que se decida.

**Tipos de novedad.** Esta sección requiere conexión. El supervisor crea, edita y desactiva tipos (por ejemplo "Rebaba" o "Poros"). El tipo "Diferencia en recepción" es del sistema y no se modifica.

**Sincronización.** Muestra los registros guardados en la tablet: pendiente, enviado o rechazado con su motivo. Un registro rechazado no se pierde: vuelva a registrarlo con el saldo vigente.

## 3. Coordinador de logística

Menú: **Órdenes de producción**, **Tablero de etapas y rechazos**, **Productos**, **Órdenes de compra**, **Indicadores**. Todo requiere conexión, salvo ver lo ya cargado.

- **Productos.** **Crear producto** (código, cliente, descripción, material, peso en kg) y modifique sus características. Cada cambio queda auditado y **no altera órdenes ya creadas** (la orden guarda una copia). El producto solo sugiere una ruta habitual.
- **Importar productos.** En Productos, **Importar desde Excel o CSV**: elija el archivo (.xlsx o .csv) con las columnas CODIGO, CLIENTE, DESCRIPCION, MATERIAL y PESO. Verá una vista previa (nuevos, cambian, sin cambios, errores) en la tabla "Filas de la importación"; revise y pulse **Aplicar importación** (o **Elegir otro archivo**). Los códigos repetidos y los pesos inválidos salen como error. La importación nunca desactiva productos ni toca órdenes; repetirla no duplica nada.
- **Crear órdenes.** **Nueva orden**: elija el producto, la **Cantidad (piezas)**, la **Fecha de entrega**, el **Código / lote de la orden**, la **Ruta** y, si quiere, el **Supervisor responsable (opcional)**. Pulse **Crear orden**. Una vez creada, la ruta no cambia.
- **Detalle de la orden.** Abra **Ver detalle** para ver las etapas, las novedades y las subórdenes de la orden. En **Supervisor responsable** puede **Cambiar responsable** (queda auditado) o quitarlo; es solo informativo. Las piezas de novedades aprobadas aparecen como "+ N en suborden" con el enlace a la suborden.
- **Tablero de etapas y rechazos.** Siga cada orden por etapa y analice las novedades y subórdenes.
- **Recepción.** En el detalle de la orden, **Registrar recepción**: escriba las **Piezas recibidas** (puede ser por partes) y pulse **Guardar recepción**. Si llegan menos de las entregadas, active **Declarar una diferencia como novedad** (tipo "Diferencia en recepción", con **Piezas faltantes**, descripción y foto): el administrador decide.
- **Órdenes de compra.** **Nueva orden de compra**: **Número**, **Cliente**, **Fecha de la orden**, líneas (producto, descripción, cantidad) y el **PDF (obligatorio)**; luego **Crear orden de compra**. Sin PDF el sistema no la crea ("Adjunte el PDF de la orden de compra."). El sistema no lee el PDF: se guarda como respaldo y se baja con **Descargar PDF**. Si la subida del PDF falla, la orden ya quedó creada: use **Reintentar subida del PDF**. Las órdenes de compra anteriores sin PDF aparecen como **Falta PDF** y no admiten asignaciones hasta que use **Adjuntar PDF** en su detalle (queda auditado).
- **Estado de la orden de compra.** **Abierta** (sin asignaciones), **Parcial** (con asignaciones, pero falta cantidad en alguna línea) y **Cerrada**. Se cierra **sola** cuando todas sus líneas tienen asignada exactamente la cantidad pedida; una orden cerrada no acepta más asignaciones. Si el administrador corrige una asignación y vuelve a faltar cantidad, la orden se reabre sola (Parcial). La lista tiene un filtro por **Estado**.
- **Asignar.** En el detalle de la orden de compra, **Asignar piezas de la línea** y escriba la **Cantidad a asignar** (piezas recibidas de una orden de producción). No se puede asignar más de lo recibido ni más de lo que pide la línea.
- **Indicadores.** Eficiencia (% de piezas buenas), rechazos por tipo, tiempos por etapa, cumplimiento de la fecha de entrega y avance por orden (con su responsable) y por orden de compra (con su estado); se pueden filtrar por **Supervisor responsable** y cada sección se exporta con **Exportar CSV**.

## 4. Administrador

Menú: **Tablero general**, **Aprobaciones**, **Correcciones**, **Historial**, **Usuarios**, **Órdenes de compra** e **Indicadores** (ambas en solo lectura) . El módulo de consumo de materia prima anterior (Materiales, Asignaciones, Tolerancia y Validación de consumos) está oculto. Requiere conexión.

- **Aprobaciones (cola de novedades).** Revise cada novedad (fotos, cantidad y tipo; filtre por Pendientes, Aprobadas, Rechazadas, Corregidas o Todas). **Aprobar** abre un diálogo: si la novedad tiene piezas nace la suborden; active **Reponer desde el inicio** (con su motivo) para que la suborden empiece por la primera etapa de la ruta en vez de la etapa donde se detectó; confirme con **Confirmar aprobación**. **Rechazar**: escriba el **Motivo del rechazo** y pulse **Confirmar rechazo**; vuelve al autor. Nadie aprueba lo propio.
- **Tablero general** de toda la producción: órdenes abiertas por etapa, vencidas, subórdenes y novedades por aprobar.
- **Correcciones.** Para arreglar un dato elija **Dato a corregir** (cantidad o fecha de entrega de una orden, piezas de un reporte, cantidad de una novedad, línea de compra o asignación; desde la v2.2 también la **orden de compra (cliente)** de una orden de producción —se elige de la lista o se quita el vínculo—), la orden, el **Valor actual**, el **Valor nuevo** y el **Motivo de la corrección**; pulse **Registrar corrección**. Queda registrada con quién y por qué; si el dato cambió mientras tanto, el sistema avisa y debe repetirla. También puede liberar una novedad rechazada cuyo autor ya no puede corregirla.
- **Corregir una colada (v2.2).** En **Tipo de orden** elija **Colada (carga al horno)**, luego la **Colada** y el dato: kg de **chatarra**, **retorno** o **aleaciones** (coma o punto, hasta 3 decimales) o las **piezas** de una de sus órdenes. El servidor rechaza la corrección si el neto pasara a superar el bruto; los informes se recalculan solos.
- **Responsable de una orden.** Desde el detalle de una orden (**Tablero general** → orden) también puede cambiar el supervisor responsable; es solo informativo.
- **Historial.** Lista de acciones auditadas (quién, cuándo, qué había antes).
- **Usuarios.** Cree y desactive usuarios y asigne su rol (supervisor, coordinador de logística o administrador). Cada persona usa su propia cuenta.

## 5. Preguntas frecuentes

- **Registré algo sin conexión y no aparece en el tablero del administrador.** Se envía al volver el internet; revise **Sincronización** en la tablet.
- **El sistema dice que la etapa no tiene entradas.** La etapa anterior aún no entregó piezas (puede que otra tablet no haya sincronizado).
- **No puedo registrar más piezas.** La suma de buenas y detenidas no puede pasar de las que hay en la etapa; revise el saldo (el mensaje dice dónde están las piezas).
- **La etapa sigue "En proceso" pero no tiene piezas.** Use **Terminar etapa** (ver la sección del supervisor).
- **No encuentro "Consumo de materia prima".** El módulo anterior está oculto desde la v2.1; el equipo técnico puede reactivarlo.
- **No puedo asignar a una orden de compra.** Puede estar **Cerrada** (ya tiene todo asignado) o con **Falta PDF**.
- **Se cerró una orden que esperaba abierta.** Se cierra sola cuando todo está completo; para un ajuste, el administrador usa una corrección (en una orden cerrada solo se corrigen compras y asignaciones).
- **La aplicación pide actualizar.** Hay una versión nueva obligatoria: cargue la aplicación con conexión; sus registros pendientes se conservan.

## v2.2: coladas, Ingeniería e informes

- **Registrar colada (supervisor, funciona sin conexión):** menú «Registrar colada». Elija fecha, familia de material, kg de chatarra, retorno y aleaciones, y escriba las piezas vaciadas en cada orden (solo salen órdenes abiertas de esa familia, con fundición y producto con peso). La pantalla muestra bruto (chatarra + retorno + aleaciones), neto, eficiencia y retorno; avisa si la eficiencia sale de 30 %–95 % y no deja guardar si el neto supera el bruto. Las correcciones las hace el administrador.
- **Ingeniería (opcional por orden):** el coordinador la incluye al crear la orden. El supervisor marca plano, modelo y molde; no se termina sin los tres. Al terminar, la cantidad completa pasa a la siguiente etapa. Una novedad de Ingeniería no detiene piezas.
- **Cliente de la orden:** al crear la orden el coordinador puede elegir la orden de compra (cliente); es opcional.
- **Familias de material (coordinador):** Productos → «Clasificar automáticamente» y editar la familia de los productos sin familia.
- **Informes (solo administrador):** Administración → Informes: eficiencia por período (mes por defecto o rango), rechazos por cliente/producto/familia («rechazado» y «perdido»), detalle de coladas y exportación CSV.
- **Órdenes de compra:** para asignar piezas el PDF debe estar subido.

## v3: la colada es el centro

La colada (fundición) ahora es lo que cumple el requerimiento. Las piezas **buenas aprobadas** cumplen solas las líneas del requerimiento del producto, en orden de prioridad, fecha de entrega y antigüedad. Las demás etapas (mecanizado, alistamiento) quedan apagadas hasta que el administrador las encienda. Todo en kilogramos, salvo termocuplas y cápsulas (unidades).

### Supervisor
El menú del supervisor tiene tres opciones, en este orden: **Qué producir** (la pantalla de inicio), **Nueva colada** y **Mis coladas**. El tablero de planta, el registro de colada de la v2.2, los tipos de novedad y el consumo de materia prima quedan ocultos (no se borró nada); si abre una dirección vieja, la app lo lleva a Qué producir. Las órdenes y coladas las ve cualquier supervisor: no hay asignación de supervisores ni «responsable» mientras las demás etapas estén apagadas.

- **Qué producir** (inicio): lo que falta producir por producto, con semáforo (rojo = entrega vencida o a 5 días o menos). Puede filtrar por **Familia**; el botón **Nueva colada** abre el formulario con esa familia ya elegida. No muestra órdenes ni clientes.
- **Mis coladas**: arriba, las **abiertas de hoy**, con **Continuar** (cambiar las piezas buenas y malas; requiere conexión) y **Cerrar colada** (también sin conexión). Abajo, las **cerradas**, con **Solicitar corrección** (dentro del mes; la aprueba el administrador).
- **Nueva colada** (funciona sin conexión): elija cuba, familia y clase e indique la sinterización. Al elegir la familia aparece la **lista fija** de sus materiales, una fila por material con su campo de kg al frente (sin listas desplegables ni botones de agregar):

  ```
  Chatarra HR        [      ] kg
  Chatarra CR        [      ] kg
  Retorno            [      ] kg
  …
  Peso bruto total:  0 kg
  ```

  Los que deje vacíos o en 0 no se guardan. Los **consumibles** (termocuplas y, en nodular y gris, cápsulas de análisis) van en unidades («und»); el renglón **Adicional (si aplica)** lleva nombre, cantidad y unidad. El **peso bruto total** se actualiza al escribir (los consumibles no suman). Si cambia de familia con datos escritos, la pantalla pide confirmación antes de borrarlos. Después escriba las piezas buenas y malas de cada producto pendiente de esa clase. Se envía sola al volver la conexión.
- **Campos numéricos** (colada, devoluciones, requerimiento): solo aceptan números. Los kg admiten coma o punto decimal (hasta 3 decimales); unidades y piezas, enteros. Las letras no se escriben y un valor inválido no deja guardar.
- Una colada abierta se cierra al terminar el día. Si el coordinador la devuelve, usted corrige solo las piezas. Cerrada, un cambio es una **corrección** que aprueba el administrador (el supervisor solo la pide dentro del mes).

### Coordinador
- **Requerimiento**: cree líneas (cliente, producto, unidades, fecha, prioridad). Las órdenes de compra generan sus líneas solas. «Imprimir líneas nuevas» marca un lote para que nunca se impriman dos veces.
- **Coladas por aprobar**: por cada producto decida *Aprobar buenas*, *A reproceso* o *Rechazar*. Solo lo aprobado cumple el requerimiento; el rechazo es definitivo.
- **Pendientes**: el mismo consolidado con el desglose por línea y cliente.
- **Productos sin clase**: complete familia y clase de los productos que aún no la tienen.
- **Devoluciones**: registre lo devuelto por el cliente; se crea sola una línea de reposición.

### Administrador
- **Informes de coladas** (solo el administrador): consumo, cuba, producto, campañas, reproceso con costo y rechazos.
- **Interruptores de etapa**: encienda mecanizado o alistamiento cuando los necesite; al encender, las buenas aprobadas son su entrada y la línea se cumple con la salida de la última etapa encendida. Apagar no borra nada.
- Catálogos (familias, clases, materiales, cubas, motivos) y costos, y la aprobación de las correcciones de coladas.

## v3.1: Excel, devoluciones, correcciones e informes

### Coordinador
- **Importar desde Excel** (Requerimiento): suba la planilla (.xlsx con N° interno, Prioridad, Cliente, Código, Unidades, Fecha máxima de entrega, Observación). Verá una vista previa con las filas nuevas, las ya existentes y las que tienen error (con el motivo por fila); confirme para importar solo las válidas. Reimportar el mismo archivo no duplica. Cada línea recibe su código de orden de producción.
- **Descargar Excel**: la lista de órdenes (respeta el filtro y trae el semáforo). **Imprimir líneas nuevas** (PDF) o **descargar líneas nuevas** (Excel) marcan un lote: la segunda vez no salen las ya impresas. Para repetir un lote escriba su número y use **Reimprimir lote (COPIA)**; sale marcado COPIA y no cambia el estado.
- **Pendientes**: elija la fecha y descargue el **consolidado diario** (lo producido ese día por línea). Cada producto muestra el desglose de órdenes y clientes; las devoluciones llevan la marca «Devolución».
- **Devoluciones**: elija la orden de compra, el producto, la cantidad (la pantalla muestra lo entregado y lo ya devuelto y no deja pasar el tope), motivo, fechas y, si quiere, foto o PDF de evidencia. Al guardar se crea la orden de reposición marcada «Devolución». Se puede anular con motivo. Filtros: cliente, orden de compra, producto, fechas y estado de reposición.

### Supervisor
- **Coladas cerradas**: dentro del mes, **Solicitar corrección** abre la colada editable con el motivo; queda pendiente hasta que el administrador la decida y se marca en las listas.

### Administrador
- **Correcciones de coladas**: bandeja con vista antes/después (los cambios resaltados); **Aprobar** o **Rechazar** con motivo. Fuera del mes, solo el administrador reabre.
- **Informes de coladas**: filtros de período (mes por defecto o rango), familia, clase, cuba, producto y cliente (este último, para devoluciones). Secciones con totales: por colada (bruto, neto bueno, neto malo y dos eficiencias), por clase con gráfico, tendencia por mes, consumo de materiales, cubas y campañas, sinterización aparte, productos, costo de reproceso, rechazos y devoluciones con el costo de reposición no cobrable. Cada sección baja a Excel. Números con punto de miles y coma decimal; kg o t según la magnitud; porcentajes con un decimal.

## v3.4: menos pestañas, colada en dos momentos y corrección completa

Principio: lo más práctico para cada perfil. Lo que la v3 no usa queda oculto (no se borró nada) y se reactiva compilando con `VITE_ETAPAS_COMPLETAS=true`. Las direcciones viejas llevan al inicio de cada perfil. En todas las listas se ven los **nombres** del catálogo («Hierro 300 kg», «CL30», «Aprobada»), no las claves internas.

### Supervisor
Menú: **Qué producir** · **Nueva colada** · **Mis coladas**.

- **Nueva colada en dos momentos**: al fundir, guarde la colada solo con cuba, familia, clase, carga y consumibles (sin piezas). Queda abierta en Mis coladas como **Falta registrar piezas** (en rojo si es de un día anterior).
- **Qué se produjo**: la tabla muestra los productos de las **órdenes de producción pendientes** de la clase elegida (sin buscador). Los de otras clases de la misma familia están en **Otras clases** (desplegable). Si no hay nada pendiente, pida al coordinador que cree la orden. La fila de total suma piezas y kg.
- **Continuar** (al desmoldar, también **sin conexión**): escriba las piezas buenas y malas; se envían solas al volver la conexión.
- **Cerrar colada**: exige al menos un producto con piezas o marcar **Colada sin piezas buenas** (todo es pérdida) con una observación obligatoria. El cierre automático de las 3:00 a. m. no cierra una colada sin piezas.
- **Solicitar corrección** (Mis coladas, coladas cerradas): solo el supervisor la pide, dentro del mes, o fuera del mes si el administrador **reabrió** la colada. Corrige **toda la colada**: carga (kg en las mismas filas fijas), consumibles, piezas buenas y malas y observación, con un motivo obligatorio. Queda pendiente hasta que el administrador la decida.

### Coordinador
Menú: **Tablero** (inicio) · **Órdenes de compra** · **Requerimiento** · **Aprobar coladas** · **Devoluciones** · **Productos**.

- **Tablero**: el **indicador del día** (coladas, kg y piezas buenas de hoy; piezas y kg pendientes; órdenes urgentes; piezas por devolución), un aviso rojo **Colada sin piezas de ayer** con las coladas que siguen sin piezas, y el consolidado de lo que falta producir (antes «Pendientes»).
- **Productos sin clase**: botón dentro de **Productos**.
- Ocultos: Órdenes de producción por etapas (lista, nueva y detalle), Tablero de etapas y rechazos y Pendientes.

### Administrador
Menú: **Informes** (inicio) · **Correcciones de coladas** · **Coladas** · **Devoluciones** · **Órdenes de compra** · **Historial** · **Usuarios** · **Configuración**.

- **Informes**: un solo informe, el de las coladas (antes «Informes de coladas»).
- **Correcciones de coladas**: el administrador **no solicita** correcciones; ve el antes/después de las piezas, de la carga y consumibles (material por material, «nuevo» o «se quita») y de la observación, y **Aprueba** o **Rechaza** con motivo. Al aprobar, lo que sobra de la carga queda anulado (nada se borra) y todo queda en el historial.
- **Coladas**: consulta de solo lectura de todas las coladas (abiertas, cerradas y aprobadas) con filtros por fecha, familia, clase y cuba; al abrir una se ve la carga, los consumibles, las piezas y la observación. Fuera del mes, **Reabrir** deja que el supervisor pida la corrección; la reapertura termina cuando usted decide esa corrección.
- **Configuración**: por familia, las **clases** con su **eficiencia por defecto** (%), los **materiales** (kg) y **consumibles** (unidades) —activar, desactivar o agregar—, el **costo de producción por kg** con fecha de vigencia y los **interruptores de etapas**.
- Ocultos: Tablero general, Aprobaciones, Correcciones de órdenes de la v2 y los informes de la v2.2.

## v3.5: ajustes de la prueba con el cliente

- **Código de producto**: al editar un producto el código se ve pero no se cambia (identifica el producto en todo el sistema).
- **Aprobar coladas**: cada botón (Aprobar buenas, A reproceso, Rechazar) abre un formulario con las piezas (hasta lo disponible) y el motivo cuando hace falta. Se puede repartir una colada: una parte aprobada, otra a reproceso y otra rechazada. Lo que está en reproceso aparece aparte, en «Piezas en reproceso», para recuperarlo (pasa a aprobado) o pasarlo a rechazo.
- **Devoluciones**: se registran por cliente (o buscando su orden de compra) con varios productos en una sola devolución; cada producto con su cantidad. La evidencia y el motivo son comunes. La reposición sale como una sola orden de producción con una línea por producto.
- **Informes**: la tabla por producto muestra buenas, malas y los porcentajes de cada una.
- **Nueva colada, «Agregar producto»**: se pueden añadir productos de la familia que no tienen orden de producción (quedan marcados «Sin orden de producción»); si falta el producto, pida al coordinador crearlo.
- **Configuración (administrador)**: cada material y consumible se asigna a una familia y, opcionalmente, a clases concretas, y se ordena con ↑ / ↓; la colada solo pide los de su familia y clase.
- **Orden de producción con varias líneas**: una orden por cliente (y orden de compra), con una línea por producto: OP-0012-1, OP-0012-2… En «Nueva línea» el cliente se elige de una lista (o se escribe uno nuevo) y se puede agregar a una orden existente de ese cliente. Cada línea muestra la descripción y las etapas del producto. Los códigos de órdenes anteriores se conservan como referencia.
- **Producido contra solicitado**: por línea, Solicitado · Producido bueno · Malas · Pendiente · % cumplido; lo «por aprobar» se muestra aparte y los totales van por orden. El Excel trae las mismas columnas. Las malas son del producto y se reparten entre sus líneas en proporción a lo solicitado.
- **Capturas, impresiones y descargas**: el sistema deja en la auditoría la pulsación de la tecla Imprimir Pantalla (usuario, pantalla y hora), cada impresión y cada descarga de Excel o PDF; sin conexión se guardan y se envían al volver. Las pantallas de informes, órdenes de compra, devoluciones y requerimiento llevan una marca de agua tenue con el usuario y la hora. **Límite técnico**: una aplicación web no puede detectar de forma confiable los pantallazos del sistema operativo (recortes de Windows, botones de la tablet, fotos con el celular); la marca de agua hace que cualquier captura lleve quién y cuándo.
