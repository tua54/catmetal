# ADR 0062 — Excel del requerimiento: importación, lista de órdenes y consolidado diario

- Estado: aceptado · Fecha: 2026-12-08 · Fase: v3.1 (D1) · Relacionadas: 0035, 0052, 0059

## Contexto
La v3 dejó pendiente importar la planilla del coordinador, exportar la lista de órdenes y bajar el consolidado diario.

## Opciones consideradas
1. Librería nueva de Excel (SheetJS/ExcelJS): descartada por la misma razón del ADR 0035.
2. Leer con el lector propio sobre `fflate` (ya existente) y **escribir con un escritor mínimo** sobre `fflate`, todo en el navegador. Elegida: sin dependencias nuevas.
3. Generar el Excel en el Worker: descartada (CPU y superficie de ataque).

## Decisión
- Lectura y escritura de XLSX en el cliente (`features/requerimiento`). Las celdas de texto con `= + - @` se neutralizan al escribir.
- `POST /req-lines/import` `{filas, confirmar}` (coordinador): el servidor revalida cada fila (producto activo, prioridad 1–3, unidades enteras, fecha válida, cliente), marca **duplicadas** por clave natural (N° interno, producto, prioridad, unidades, fecha, cliente) contra las líneas no anuladas y dentro del archivo, y al confirmar crea solo las nuevas con `crearLineas` (código OP automático, auditoría en el mismo batch). Tope 500 filas. Con `confirmar=false` no escribe.
- `GET /daily-consolidated?fecha=` (coordinador y administrador): lo que cada línea recibió ese día = cascada al cierre del día menos la del día anterior (`contablesPorProducto(db, hasta)`); solo líneas con producción. Malas y coladas son del producto en ese día y se repiten en sus líneas.
- La exportación de la lista de órdenes sale de lo que la pantalla muestra (filtro de estado, semáforo).

## Consecuencias
Idempotencia por clave natural (sin índice único: dos importaciones simultáneas del mismo archivo podrían duplicar; el coordinador es una sola persona y la vista previa lo avisa). Con etapas posteriores encendidas, el consolidado diario sigue la lógica de fundición por fecha de colada.

## Cómo revertir
Quitar las dos rutas y `features/requerimiento`; `contablesPorProducto` sin `hasta` queda igual.
