# ADR 0035 — Importación de productos (Excel y CSV) y librería para leer Excel

- Estado: aceptado
- Fecha: 2026-11-15
- Fase: v2 (F0)
- Enmendado por: ADR 0038 (ajustes tras la revisión de arquitectura; prevalece donde difiera).
- Relacionadas: 0028 (marca), 0030, 0031.

## Contexto

El coordinador carga productos desde "base de datos productos.xlsx" (unas 870 filas; fila 3 = encabezados; columnas B a F = CODIGO, CLIENTE, DESCRIPCION, MATERIAL, PESO en kg; de la I en adelante se ignoran) y desde CSV con las mismas columnas. Toda importación sigue: tabla temporal → vista previa (nuevas, cambian, errores) → confirmación → aplicación con auditoría; idempotente. Hay que elegir la librería de Excel (licencia, mantenimiento, tamaño, seguridad: fórmulas, tamaño máximo, archivos comprimidos maliciosos) y decidir si se procesa en el cliente o en el servidor.

Datos verificados el 2026-11-15 en el registro de npm (`pnpm view`):

| Paquete | Versión | Licencia | Dependencias | Observaciones |
|---|---|---|---|---|
| `xlsx` (SheetJS) | 0.18.5 | Apache-2.0 | 7 | La versión de npm está congelada desde 2022 con avisos conocidos (contaminación de prototipo y ReDoS); las corregidas solo se publican fuera de npm, lo que rompe el lockfile y `pnpm audit`. |
| `exceljs` | 4.4.0 | MIT | 9 (`archiver`, `unzipper`, `jszip`, `tmp`…) | Grande; sin publicación desde 2024; pensado para Node. |
| `read-excel-file` | 9.3.17 | MIT | 4 (`fflate`, `saxen`, `worker-f`, `unzipper-esm`) | Publicado hace 2 días (riesgo de cadena de suministro con una versión tan nueva) y con dependencias poco conocidas. |
| `fflate` | 0.8.3 | MIT | 0 | Descompresor ZIP/DEFLATE muy usado, sin dependencias, ~30 KB, expone el tamaño descomprimido declarado de cada entrada antes de descomprimir. |

## Opciones consideradas

1. SheetJS desde npm: descartada por los avisos sin corregir en npm.
2. `exceljs`: descartada por tamaño y dependencias para una sola hoja de lectura.
3. `read-excel-file`: descartada por ahora por la versión recién publicada y las dependencias poco conocidas.
4. **`fflate` + lector propio mínimo de XLSX**: solo lee `xl/workbook.xml`, sus relaciones, `xl/sharedStrings.xml` y la primera hoja; toma el valor guardado de cada celda (`<v>`, cadenas compartidas o en línea) y **nunca evalúa fórmulas**.

Dónde procesar:

- **Servidor**: un Worker tiene 128 MB de memoria y la CPU por petición contada; descomprimir ZIP arbitrarios ahí agranda la superficie de ataque (bomba ZIP) y el costo.
- **Cliente**: el navegador del coordinador lee el archivo y envía al servidor filas JSON; el servidor **revalida todo** con Zod y nunca confía en el cliente. Un archivo malicioso solo afecta a la pestaña de quien lo abre, y aun así se acota.

## Decisión

- **Librería**: `fflate` 0.8.3, fijada exacta en `apps/web` y en el lockfile, con un lector propio en `apps/web/src/features/importacion/xlsx.ts`.
- **Procesamiento**: lectura en el **cliente**; validación, vista previa y aplicación en el **servidor**.
- **Límites del lector** (constantes en `packages/shared`, cambiarlas es barato): archivo ≤ 5 MiB; como máximo 64 entradas en el ZIP; se rechaza antes de descomprimir cualquier entrada cuyo tamaño declarado supere 20 MiB o cuya razón de compresión supere 100:1, y se corta si el total descomprimido supera 40 MiB; se ignoran entradas que no son las cuatro necesarias; se rechazan rutas con `..`; XML leído con `DOMParser` del navegador (no resuelve entidades externas); como máximo 5000 filas de datos.
- **Fórmulas**: se usa el valor calculado guardado; si una celda de las columnas B–F tiene fórmula sin valor, la fila sale con error. Los textos que empiezan por `=`, `+`, `-` o `@` se guardan como texto y se neutralizan al exportar a CSV (como en la v1).
- **Encabezados**: se busca en las primeras 10 filas la fila con CODIGO, CLIENTE, DESCRIPCION, MATERIAL y PESO (sin tildes ni mayúsculas); las columnas se ubican por el encabezado, no por la letra. CSV: UTF-8 con o sin BOM, separador `;` o `,` detectado en el encabezado, comillas RFC 4180.

**Flujo en el servidor** (`productos.gestionar`, solo en línea):

1. `POST /api/v1/product-imports` con `{nombre_archivo, filas[]}` (≤ 5000 filas, cuerpo ≤ 2 MiB). El servidor calcula la `huella` SHA-256 de las filas normalizadas. Si ya existe un lote con esa huella y sigue sin aplicar, lo devuelve; si ya se aplicó, responde con ese lote (`aplicado`) y no repite nada. Si no, crea `import_batches` (`estado = 'validado'`) e `import_rows` con la clasificación de cada fila: `nueva`, `cambia` (con los campos que cambian y la `version` vista del producto), `sin_cambios` o `error` (mensajes por campo). Códigos repetidos dentro del archivo: error en todas sus filas.
2. `GET /api/v1/product-imports/:id`: la vista previa con los contadores y las filas.
3. `POST /api/v1/product-imports/:id/aplicar`: transición `validado → aplicado` (principal `WHERE estado = 'validado'`, con marca) y, por trozos (≤ 50 filas por batch), los INSERT de las nuevas y los UPDATE de las que cambian, cada uno condicionado a `version` = la vista en la vista previa. Una fila cuyo producto cambió entre la vista previa y la aplicación queda `conflicto` y no se aplica. Cada producto escrito lleva su auditoría (`producto.importar`) con la marca, y el lote la suya. Repetir la aplicación responde con el lote ya aplicado (idempotente).

Normalización: `codigo` en mayúsculas y sin espacios en los extremos; textos sin espacios repetidos; `peso_kg` acepta coma o punto decimal (regla P18) y debe ser > 0, o vacío. "NA" en material es un valor válido. La importación nunca desactiva productos ni toca órdenes existentes (las órdenes guardan su copia del producto).

## Consecuencias

- Un archivo grande se procesa en el navegador sin cargar el Worker; el servidor recibe datos ya acotados y los valida igual que el formulario.
- El lector propio es código a mantener (~200 líneas) con pruebas de: archivo válido, bomba ZIP, fórmulas, cadenas en línea, encabezado desplazado, filas vacías y tamaño máximo.
- Las columnas de material bruto y eficiencia por material se ignoran en esta versión.

## Cómo revertir

Cambiar el lector por otra librería detrás de la misma función `leerFilasXlsx(archivo)`; el contrato con el servidor (filas JSON) no cambia.
