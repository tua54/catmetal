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
