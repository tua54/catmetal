# Hallazgos de la prueba del usuario sobre la v3.4 (para la v3.5)

Fecha: 2026-12-15. Principio vigente: "entre más práctico, mejor". Cada hallazgo lleva prueba de regresión primero. Prevalece sobre HALLAZGOS-V3.2.md donde choque (en especial I3 sobre H5-bis).

## I1 Requerimiento: la orden de producción es UNA orden con varias líneas
- Decisión del usuario: un código de orden de producción por requerimiento (cliente + orden de compra), y cada producto es una línea numerada: OP-0012-1, OP-0012-2… (hoy cada línea tiene su propio código). Migración hacia adelante que agrupe las líneas existentes sin perder datos ni códigos ya impresos (los códigos viejos quedan como referencia y se siguen encontrando en la búsqueda).
- La orden de producción creada automáticamente desde la orden de compra (v3 V1) también sale como una sola orden con sus líneas.
- Impresión y descarga (v3, sin duplicados) por orden completa; el estado "nueva/activa" va en la orden.
- "Nueva línea": el **cliente** se elige de una lista desplegable (clientes existentes, con búsqueda), no se escribe. Si la orden ya tiene cliente, las líneas lo heredan.
- Cada línea muestra la **descripción del producto** (no solo el código) y las **etapas** que lleva ese producto (su ruta: Ingeniería, Fundición, Mecanizado, Alistamiento, marcadas), aunque hoy solo esté encendida Fundición.

## I2 Tabla de producido vs solicitado
- En el requerimiento (coordinador), en la orden de producción y en el Excel: por línea, **Solicitado · Producido bueno · Malas · Pendiente · % cumplido**, con la descripción del producto. Totales por orden. El producido sale de las coladas aprobadas (y muestra aparte lo "por aprobar").

## I3 Colada: además de los pendientes, agregar cualquier producto de la familia (corrige H5-bis)
- Se mantienen las filas automáticas de los productos pendientes (H5-bis), PERO se vuelve a permitir **"Agregar producto"** para piezas que no tienen orden de producción en el sistema: buscador por código o descripción sobre la base de productos de la **misma familia** de la colada, de **cualquier clase** (ejemplo del usuario: colada de nodular que sale 180 kg ferrítico y 20 kg perlítico: dos clases, una familia).
- Las piezas sin orden quedan como inventario del producto (sobrante) y se cuentan en la clase de su producto (reparto por clase de V5).
- Productos de otra familia no aparecen en el buscador.
- Si el producto no existe en la base, el supervisor no lo crea: la pantalla dice "Pida al coordinador crear el producto".

## I4 Aprobar coladas (coordinador)
- Mostrar la **descripción** de cada producto junto al código.
- Los botones **Rechazar** y **Reproceso** "salen mal" (reporte del usuario, sin más detalle): reproducir con el seed (colada cerrada con 2 productos) y revisar: que abran un formulario claro con cantidad (≤ piezas buenas disponibles del renglón), tipo y motivo obligatorio; que el resultado se vea al instante (piezas aprobadas, en reproceso, rechazadas) y que no se pueda pasar de lo producido; textos y estados con nombres reales. Prueba E2E del flujo completo (aprobar parte, reproceso de parte, rechazo de parte, recuperar reproceso).

## I5 Devoluciones: por cliente, con varios productos
- Hoy solo deja elegir la orden de compra y un producto. Nuevo flujo:
  1. Elegir el **cliente** (desplegable con búsqueda), o buscar directo una orden de compra (que fija su cliente).
  2. Aparece la lista de **productos entregados a ese cliente** (de sus órdenes de compra), con lo entregado y lo ya devuelto. Se pueden marcar **varios productos** en la misma devolución; cada fila: producto con descripción, orden de compra (si el producto se entregó en varias, el coordinador elige cuál; si es una sola, queda sola), cantidad devuelta (≤ entregado − ya devuelto, validado también en el servidor).
  3. Datos comunes una sola vez: fecha, motivo, evidencia opcional (foto o PDF) y observación.
- Al guardar, una devolución con varias líneas genera **una orden de reposición con varias líneas** (coherente con I1), marcada como devolución. Cada línea queda ligada a su orden de compra; el indicador y el costo de reposición se calculan por línea y por cliente.
- Anular sigue siendo con motivo, por devolución completa o por línea. Contrato compatible: las devoluciones de un solo producto ya guardadas se leen como devoluciones de una línea. Concurrencia: dos devoluciones simultáneas no pasan de lo entregado (prueba determinista).

## I6 Informes del administrador: porcentajes por producto
- En la sección por producto: piezas y kg buenos y malos con **% bueno** y **% malo** (sobre lo producido), también en el Excel.

## I7 Configuración: materiales de carga y consumibles
- El administrador puede **agregar**, **activar** y **desactivar** materiales de carga y consumibles, y elegir a qué **familias y clases** aplica cada uno (un material puede aplicar a varias). Nunca se borran (desactivar). La carga de la colada (filas fijas, H1) muestra solo los activos que aplican a la familia y clase elegidas, en el orden configurado. Auditoría de cada cambio.

## I8 Productos: el código no se edita
- Confirmado: el código de un producto NO se puede modificar una vez creado (servidor y pantalla). Si está mal, se desactiva y se crea otro. Prueba en la API (400 o 409 al intentar cambiarlo) y en la pantalla (campo de solo lectura en la edición).

## I9 Registro de capturas de pantalla (best effort)
- Pedido del usuario: si un usuario toma un pantallazo, dejar log con la hora.
- Límite técnico (registrarlo en el informe y en el manual): una aplicación web NO puede detectar de forma confiable los pantallazos del sistema operativo (recortes de Windows, botones de Android/iPad, fotos con el celular). Solo puede notar la tecla Imprimir Pantalla cuando la ventana de la app tiene el foco en un computador.
- Implementar: (a) registrar en la auditoría la pulsación de Imprimir Pantalla (usuario, pantalla, hora) cuando se detecte; (b) **marca de agua** discreta con el usuario y la fecha y hora en las pantallas de informes, órdenes de compra y devoluciones, para que cualquier captura lleve quién y cuándo; (c) registrar en la auditoría cada impresión y cada descarga de Excel o PDF (si alguna aún no se registra). Funciona sin conexión (se encola).

## I10 Acceso solo desde Catmetal — APLAZADO (no implementar en la v3.5)
- Decisión del usuario (2026-12-15): la IP ya está validada, pero esta mejora se hará cuando él lo indique (probablemente con el despliegue). No tocar código ni documentación por esto en la v3.5; el texto de abajo queda como referencia para después.
- Recomendación del arquitecto (la más práctica): restringir en Cloudflare con una regla de WAF por la **IP pública fija** de Catmetal (sin código, se configura al desplegar) y, como segunda capa, una variable `IPS_PERMITIDAS` en el Worker que rechace con una página clara ("Este sistema solo se usa desde la red de Catmetal") cualquier petición fuera de esas IP. Vacía en local y en pruebas = sin restricción.
- Implementar la segunda capa en el Worker con pruebas (IP permitida, no permitida, variable vacía, IPv4 en IPv6) y documentar en `docs/despliegue.md` cómo crear la regla de WAF y cómo averiguar la IP. Las tablets sin conexión siguen guardando en su cola; sincronizan al volver a la red de Catmetal.
- Pendiente humano: confirmar con el proveedor de internet que la IP es fija y entregarla.
