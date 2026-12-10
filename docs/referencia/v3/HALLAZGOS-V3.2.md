# Hallazgos de la prueba del usuario sobre la v3.1 (para la v3.2)

Fecha: 2026-12-08. Cada hallazgo lleva prueba de regresión primero.

## H1 Nueva colada · Carga: sin lista desplegable
- Hoy la carga se llena eligiendo el material en un select y escribiendo los kg al lado, renglón por renglón.
- Cambio: al elegir la familia, mostrar TODOS los materiales de esa familia como una lista fija (una fila por material, en el orden del catálogo), cada uno con su campo de kg al frente. Los que se dejen vacíos o en 0 no se guardan. Lo mismo para los consumibles (unidades) y el renglón "Adicional (si aplica)" con nombre, cantidad y unidad.
- Total de peso bruto visible abajo, actualizándose al escribir.
- Si se cambia la familia con kg ya escritos, pedir confirmación antes de limpiar.
- Pensado para tablet: filas cómodas al tacto, teclado numérico.

- Confirmado por el usuario (2026-12-08): lo más simple posible para el operario. Forma exacta:

```
Chatarra HR        [      ] kg
Chatarra CR        [      ] kg
Retorno            [      ] kg
Grafito            [      ] kg
…
Peso bruto total:  0 kg
```

  Todo en kg, salvo termocuplas y cápsulas de análisis, que van en unidades (mismo formato, con "und" al lado). Nada de listas desplegables en la carga ni en los consumibles; nada de botones para "agregar renglón" de material.

## H2 Nueva colada · La lista de materiales sale repetida y mezclada
- El select muestra los materiales de aceros y luego otra vez chatarra HR, chatarra CR, chatarra inoxidable, retorno… (se mezclan familias y se repiten nombres).
- Corregir: solo los materiales de la familia elegida, sin duplicados (revisar la consulta del catálogo y la semilla de catalog_items de la migración 0017: posible duplicado de filas o filtro por familia que no aplica). Prueba de API: el catálogo de cada familia trae exactamente la lista de PROMPT-V3.md, sin repetidos.

## H3 Campo de kilogramos acepta letras
- Se pudo escribir "ed" en Kilogramos.
- Confirmado por el usuario: todos los campos son solo un número, sin letras. Corregir: solo números con coma o punto decimal en kg (hasta 3 decimales) y enteros en unidades y piezas, inputmode="decimal", mensaje claro si el valor no es válido; no se puede guardar con valores inválidos. Revisar todos los campos numéricos de la colada (carga, consumibles, buenas, malas) y de las demás pantallas v3.

## H4 (v3.3) Menú del supervisor: solo lo de la colada
Por ahora hay un solo supervisor y solo se registra fundición. Hoy su menú mezcla v2 y v3: "Tablero de planta" (inicio), "Registrar colada" (la de la v2.2), "Nueva colada" (v3), "Coladas cerradas", "Pendientes" y "Tipos de novedad".
- Menú nuevo del supervisor, en este orden: **Qué producir** (el consolidado de pendientes de V1b, que es la pantalla de inicio al entrar), **Nueva colada** (v3), **Mis coladas** (las del día abiertas para seguir llenando o cerrar, y las cerradas con "Solicitar corrección").
- Ocultar (sin borrar código, datos ni pruebas; detrás del interruptor de etapas/módulos del administrador): Tablero de planta, Registrar colada de la v2.2, Tipos de novedad (en la v3 las piezas malas son la novedad) y Consumo de materia prima. Si alguien entra por la dirección vieja, redirige a "Qué producir".
- Sin asignación de supervisores: todas las órdenes y coladas son visibles para cualquier supervisor por defecto; la asignación de supervisores y el "responsable" de la v2 se ocultan en las pantallas del coordinador y del administrador mientras las demás etapas estén apagadas. No cambiar los permisos del servidor (ya permiten a cualquier supervisor registrar coladas); solo la navegación.
- Actualizar las pruebas de rutas y navegación (rutas.test, navegación accesible, E2E del supervisor) para el menú nuevo sin bajar lo que verifican; las pruebas de las pantallas ocultas siguen corriendo con el interruptor encendido.

## H5 (v3.4) "Qué se produjo" solo ofrece productos pendientes de la clase elegida
- En Nueva colada, si la clase no tiene líneas pendientes sale "No hay productos pendientes de esta clase." y no se puede guardar ("Registre piezas de al menos un producto"). Causa: `pages/v3/ColadaNuevaPage.tsx` arma la lista con el consolidado filtrado por clase (`pend.data.filter(p => p.clase === clase)`).
- Va contra PROMPT-V3.md (V3): el producto se busca en TODA la base de productos por código o descripción, y una colada puede sacar productos de otra clase (reparto por clase) o sin pedido (el sobrante queda como inventario).
- Corregir: buscador de productos sobre toda la base activa (código o descripción, funciona sin conexión con los productos sincronizados). Al abrir, sugerir arriba los pendientes de la familia/clase elegida (con piezas pendientes y la fecha, en rojo si ≤ 5 días), pero permitir agregar cualquier producto con "Agregar producto". Cada renglón: producto, buenas, malas, peso unitario, kg buenos y kg malos; quitar renglón. Si el producto es de otra clase, mostrar una nota ("se contará en la clase X").
- Recordatorio del usuario (2026-12-09): una colada puede sacar UNO O VARIOS productos. La sección debe verse como una tabla clara, una fila por producto, con encabezados una sola vez arriba (no repetir el código en cada etiqueta como hoy: "Buenas · ENG-BYC-0002"):

```
Producto                         Buenas   Malas   Kg buenos   Kg malos
ENG-BYC-0002 · <descripción>     [   ]    [   ]     0 kg        0 kg   [Quitar]
CAR-AZA-0006 · <descripción>     [   ]    [   ]     0 kg        0 kg   [Quitar]
[+ Agregar producto]
Total: piezas buenas 0 · kg buenos 0 · kg malos 0
```

  Los sugeridos (pendientes de la clase) aparecen ya como filas listas para llenar; las que se dejen vacías no se guardan. "Agregar producto" abre el buscador sobre toda la base. Un mismo producto no puede quedar dos veces en la misma colada.
- Pruebas: colada con producto sin pedido (queda como inventario), con producto de otra clase y sin conexión; E2E con axe.

## H6 (v3.4) Menú del administrador: quitar las pantallas de la v2
- Hoy el administrador ve: Tablero general, Aprobaciones, Correcciones (corrige datos de órdenes de producción de la v2), Historial, Usuarios, Órdenes de compra, Devoluciones, Informes y otra "Correcciones" (la de coladas de la v3). El usuario confirma que el administrador no usa "Correcciones" de órdenes de la v2; el menú confunde (dos "Correcciones").
- Menú nuevo del administrador, en este orden: **Informes** (inicio), **Correcciones de coladas** (bandeja antes/después de la v3), **Devoluciones** (indicador), **Órdenes de compra** (solo consulta), **Historial** (auditoría), **Usuarios**, **Configuración** (catálogos de materiales y clases, costos de producción por kg, eficiencia por defecto por clase, interruptores de etapas si existen en pantalla).
- Ocultar, sin borrar código, datos ni pruebas, detrás del mismo interruptor de la v3.3 (`VITE_ETAPAS_COMPLETAS`): Tablero general, Aprobaciones (novedades por etapa de la v2) y Correcciones de órdenes de la v2. Las direcciones viejas redirigen a Informes. Si alguna de esas pantallas tiene una función que la v3 todavía necesita, se conserva dentro de la sección nueva que corresponda y se registra en el informe.
- Dos pestañas de informes: "Informes" (los de la v2.2: toneladas por orden de producción, etapas) e "Informes de coladas" (los de la v3, V5). Quedan en UNA sola pestaña "Informes" con el contenido de la v3 (D4 de la v3.1: por colada, totales por clase, consumo de materiales, campañas, reproceso, rechazos, devoluciones, Excel). Si algún indicador de la v2.2 sigue teniendo sentido con coladas (toneladas brutas y netas del mes, eficiencia, retorno), se incorpora como sección dentro de la misma pantalla; el resto se oculta tras el interruptor.
- "Coladas cerradas" en el menú del administrador pasa a llamarse "Coladas" (consulta de solo lectura de todas las coladas: abiertas, cerradas, aprobadas, con filtros por fecha, familia, clase y cuba), sin "Solicitar corrección" (ver H7).
- No cambiar permisos del servidor. Actualizar las pruebas de navegación del admin sin debilitarlas.

## H7 (v3.4) "Solicitar corrección" lo ve el administrador y no debería
- El administrador ve "Coladas cerradas" (bajo la navegación de coordinador: Órdenes de compra, Devoluciones) con el botón "Solicitar corrección" y el formulario de corrección. Según V4, la corrección la SOLICITA el supervisor y la APRUEBA el administrador; el administrador no debe solicitar.
- Corregir: "Solicitar corrección" solo en "Mis coladas" del supervisor. El administrador ve las coladas en solo lectura (detalle completo: carga, consumibles, piezas, aprobación del coordinador) y, en su bandeja "Correcciones de coladas", aprueba o rechaza con el antes/después. Fuera del mes, el administrador puede "Reabrir" (V4), que es otra acción y se conserva.
- Verifica también el servidor: si hoy permite que el administrador cree una solicitud de corrección, restringirlo al supervisor (prueba en la matriz de permisos, completándola, no debilitándola) y registrarlo como corrección de una falla.
- La solicitud del supervisor debe permitir corregir toda la colada, no solo piezas: carga (kg en filas fijas, como H1), consumibles, piezas buenas y malas, y observación; el administrador ve el antes/después de todo.

## H8 (v3.4) Se muestran claves internas en vez de nombres
- En las listas se ve "hierro_300", "acero_300", "cl30", "inox_304", "ferritico", "aprobada". Deben verse los nombres del catálogo: "Hierro 300 kg", "Acero 300 kg", "CL30", "Inoxidable 304", "Ferrítico", "Aprobada" (con mayúscula y tildes). Revisar todas las pantallas de la v3 (coladas, Mis coladas, bandejas, informes, Excel) y usar una sola función de etiquetas; prueba que ninguna pantalla v3 muestre una clave con guion bajo.

## H9 (v3.4) Colada en dos momentos: carga al fundir, piezas al desmoldar
- Principio del usuario (2026-12-09): "entre más práctico, mejor el software".
- Hoy "Nueva colada" exige registrar piezas de al menos un producto para guardar. En planta, la carga se conoce al fundir y las piezas horas después.
- Cambio: se puede GUARDAR la colada solo con datos, carga y consumibles (sin piezas). Queda abierta y aparece en "Mis coladas" como "Falta registrar piezas". Con "Continuar" el supervisor agrega las piezas buenas y malas cuando desmolda (también sin conexión, por la cola local; hoy "Continuar" requiere conexión: corregirlo). Quien quiera puede llenarlo todo de una vez.
- Para CERRAR la colada sí se exige al menos un producto con piezas (o marcar "Colada sin piezas buenas", que registra todo como pérdida con una observación obligatoria).
- El cierre automático de las 3:00 a. m. no cierra una colada sin piezas: la deja abierta y la marca en rojo en "Mis coladas" y en el tablero del coordinador ("colada sin piezas de ayer").

## Principio general para la v3.4
Lo más práctico para cada perfil: menos pestañas, menos pasos, nombres claros, nada que el perfil no use. Ante una duda de diseño en esta ronda, elegir la opción con menos clics y menos campos, sin perder datos ni auditoría.

## H10 (v3.4) Claves de caché compartidas entre pantallas
- Falla vista por el usuario: al entrar a "Correcciones" (v2) y luego a "Órdenes de compra", esta última mostraba "Algo salió mal" hasta refrescar. Causa: las dos usaban la misma clave de React Query (`CLAVES_COMPRAS.lista('')`), una con `useQuery` y otra con `useInfiniteQuery`; la caché quedaba sin `pages`.
- Ya corregido a mano (2026-12-09) en `apps/web/src/pages/admin/produccion/CorreccionesPage.tsx` con una clave propia. Falta: prueba de regresión (visitar Correcciones y luego Órdenes de compra en la misma sesión de la app sin error) y revisar todo `apps/web/src` buscando otras claves usadas a la vez por `useQuery` y `useInfiniteQuery`; corregirlas y, si se puede, una prueba estática que lo impida.

## H5-bis (v3.4) CORRIGE A H5: sin "Agregar producto"; los productos salen solos de las órdenes de producción
Decisión del usuario (2026-12-10), prevalece sobre lo dicho en H5 donde choque:
- En "Qué se produjo" NO hay botón "Agregar producto" ni buscador. Los productos aparecen SOLOS, tomados de las órdenes de producción que tienen piezas pendientes: una fila por producto, con su pendiente y su fecha de entrega (en rojo si vence en 5 días o menos). El supervisor solo escribe buenas y malas en las filas que salieron de esa colada; las que deje vacías no se guardan.
- Orden de las filas: primero los productos de la clase elegida; debajo, bajo un título plegable "Otras clases", los pendientes de las demás clases de la misma familia (una colada puede sacar piezas de otra clase, V5). Si no hay ningún pendiente, se explica: "No hay órdenes de producción pendientes para esta familia. Pida al coordinador que cree la orden." y se puede guardar la carga igual (H9).
- Si las órdenes "activas" (impresas, v3 V1) existen, son las que se muestran; si se prefiere mostrar todas las pendientes, documentarlo como supuesto. El descuento a las líneas sigue siendo automático (prioridad → fecha → antigüedad).
- Se mantiene la forma de tabla de H5 (encabezados una vez, kg al lado, total abajo), quitando el botón "[+ Agregar producto]" y el "[Quitar]".
