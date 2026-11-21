# Manual de usuario — Seguimiento de producción por etapas · Catmetal S.A.S.

Este manual explica el trabajo diario de cada rol. Los nombres de las pantallas pueden variar un poco según la versión instalada; el flujo es el mismo.

## 1. Conceptos básicos

- **Orden de producción**: lleva un código o lote, un producto, una cantidad y una fecha de entrega. El coordinador de logística define su **ruta**: las etapas por las que pasa (fundición, mecanizado, alistamiento; puede saltar etapas). La ruta queda fija.
- **Etapas**: fundición → mecanizado → alistamiento, más la **recepción** del coordinador. Una etapa puede durar varios días y entregar por partes: la siguiente etapa arranca con lo ya entregado.
- **Piezas buenas y novedades**: el supervisor registra las piezas buenas de cada entrega y, si hay un problema, una **novedad** con su tipo, las piezas detenidas, una descripción y fotos. Las piezas de una novedad quedan detenidas hasta que el administrador decide.
- **Subórdenes**: si el administrador aprueba una novedad con piezas, el sistema crea solo una **suborden** ligada a la orden original (`<orden>-S1`, `-S2`…) para reponer esas piezas. Una suborden puede tener sus propias novedades y subórdenes.
- **Cierre**: una orden se cierra sola cuando ella y todas sus subórdenes están completas. Una orden cerrada ya no se modifica.
- **Sin conexión**: los **supervisores** pueden registrar etapas y novedades sin internet; el registro queda en la tablet y se envía solo al volver la conexión. Crear órdenes, aprobar, recibir, asignar, corregir e importar **requieren conexión**.
- Nada se borra: todo cambio queda auditado (quién, cuándo, qué había antes).

## 2. Supervisor

**Tablero de planta.** Muestra las órdenes abiertas y el saldo de cada etapa (entradas, buenas, detenidas, en proceso). Si aparece un aviso de "datos viejos" o de registros pendientes de enviar, conecte la tablet y pulse **Actualizar**.

**Iniciar una etapa.** Solo se puede iniciar si la etapa ya tiene piezas entregadas por la anterior (o es la primera de la ruta). Si dos personas la inician a la vez, queda un solo inicio.

**Registrar un avance.** Escriba las piezas buenas de esta entrega (números enteros). Marque **última entrega** cuando termine la etapa. El sistema no deja registrar más piezas de las que entraron a la etapa; si ocurre, muestra el error y no guarda nada.

**Registrar una novedad.** En el mismo avance o por separado: elija el tipo, las piezas detenidas (0 si solo es un aviso), describa el problema y agregue fotos (máx. 5 MB cada una; JPG, PNG o WEBP). Algunos tipos piden foto: si no la agrega, el registro se envía igual y el administrador verá "falta foto".

**Novedad rechazada.** Aparece en "Por corregir" con el motivo del administrador. Envíe una corrección con los datos arreglados; las piezas siguen detenidas hasta que se decida.

**Tipos de novedad.** El supervisor crea, edita y desactiva tipos (por ejemplo "Rebaba" o "Poros"). El tipo "Diferencia en recepción" es del sistema y no se modifica.

**Registros sin enviar.** En **Sincronización** vea cada registro: pendiente, enviado o rechazado con su motivo. Un registro rechazado no se pierde: vuelva a registrarlo con el saldo vigente.

## 3. Coordinador de logística

- **Productos.** Cree productos (referencias nuevas), modifique sus características y cargue el peso. Cada cambio queda auditado y **no altera órdenes ya creadas** (la orden guarda una copia). El producto solo sugiere una ruta habitual.
- **Importar productos.** Suba el Excel (`.xlsx`) o CSV con las columnas CODIGO, CLIENTE, DESCRIPCION, MATERIAL y PESO. Verá una **vista previa** (nuevas, cambian, sin cambios, errores); revise y confirme. Los códigos repetidos en el archivo y los pesos inválidos salen como error. La importación nunca desactiva productos ni toca órdenes.
- **Crear órdenes.** Elija el producto, la cantidad, la fecha de entrega, el código/lote y la **ruta**. Una vez creada, la ruta no cambia.
- **Tablero de etapas y rechazos.** Siga cada orden por etapa y analice las novedades y subórdenes.
- **Recepción.** Registre las piezas recibidas (puede ser por partes). Si llegan menos de las entregadas, **declare la diferencia como novedad** (tipo "Diferencia en recepción"): el administrador decide.
- **Órdenes de compra.** Cree la orden (número, cliente, fechas, observaciones, líneas con producto y cantidad) y adjunte el PDF. El sistema no lee el PDF: se guarda como respaldo.
- **Asignar.** Reparta las piezas recibidas entre las líneas de las órdenes de compra. No se puede asignar más de lo recibido ni más de lo que pide la línea.
- **Indicadores.** Eficiencia (% de piezas buenas), rechazos por tipo, tiempos por etapa, cumplimiento de la fecha de entrega y avance por orden y por orden de compra; se pueden exportar a CSV.

## 4. Administrador

- **Cola de novedades.** Revise cada novedad (con fotos, cantidad y tipo). **Aprobar**: nace la suborden (puede marcar "reponer desde fundición" para que empiece por la primera etapa en vez de la etapa donde se detectó). **Rechazar**: escriba el motivo; vuelve al autor. Nadie aprueba lo propio.
- **Tablero general** de toda la producción y su historial de auditoría.
- **Correcciones.** Para arreglar un dato (cantidad o fecha de una orden, piezas de un reporte, cantidad de una novedad, línea de compra o asignación) cree una **corrección**: indique el valor actual, el nuevo y el motivo. Queda registrada con quién y por qué; si el dato cambió mientras tanto, el sistema avisa y debe repetirla. También puede liberar una novedad rechazada cuyo autor ya no puede corregirla.
- **Usuarios.** Cree y desactive usuarios y asigne su rol (supervisor, coordinador de logística o administrador). Cada persona usa su propia cuenta.

## 5. Preguntas frecuentes

- **Registré algo sin conexión y no aparece en el tablero del administrador.** Se envía al volver el internet; revise **Sincronización** en la tablet.
- **El sistema dice que la etapa no tiene entradas.** La etapa anterior aún no entregó piezas (puede que otra tablet no haya sincronizado).
- **No puedo registrar más piezas.** La suma de buenas y detenidas no puede pasar de las que entraron a la etapa; revise el saldo.
- **Se cerró una orden que esperaba abierta.** Se cierra sola cuando todo está completo; para un ajuste, el administrador usa una corrección (en una orden cerrada solo se corrigen compras y asignaciones).
- **La aplicación pide actualizar.** Hay una versión nueva obligatoria: cargue la aplicación con conexión; sus registros pendientes se conservan.
