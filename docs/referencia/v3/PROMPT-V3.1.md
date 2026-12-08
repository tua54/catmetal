MISIÓN: CATMETAL v3.1 — COMPLETAR LO QUE QUEDÓ PENDIENTE DE LA v3 (sesión autónoma)

Eres el arquitecto y orquestador. Trabajas de forma autónoma hasta terminar, sin pedir aclaraciones: ante una duda decides con el criterio de CLAUDE.md, lo registras (ADR o docs/preguntas-abiertas.md) y sigues.

## 0. Arranque
1. Sigue en la rama feat/v3-coladas (no crees otra). Nada de commits en main.
2. Lee: este archivo, docs/referencia/v3/PROMPT-V3.md (requisitos completos de la v3), docs/INFORME-V3.md, CLAUDE.md (modo eficiente) y docs/progreso.md.
3. Actualiza la misión de CLAUDE.md a la v3.1 (archivo final docs/INFORME-V3.1.md); conserva reglas, gates y modo eficiente.
4. Tarea D0 (primero): corrige las 3 fallas del CI de la v3 descritas en docs/evidencia/ci-v3.md (auditoría fuera de auditar.ts en dominio/requerimiento.ts; rutas nuevas faltantes en la lista CSRF y en la matriz de permisos). Son pruebas guardianas: se completan, nunca se debilitan. Verifica corriendo solo esos tres archivos de prueba con --maxWorkers=1 y haz commit antes de seguir con D1.
5. Commit: chore: iniciar v3.1 (Fase: v3.1 · Tarea: D0 · Agente: orquestador). Incluye este archivo.

## 1. Restricción de memoria del PC
- Una cosa a la vez; vitest --maxWorkers=1 o 2; playwright --workers=1.
- No corras las suites completas (pnpm test, pnpm test:e2e): las verifica el CI de GitHub. Corre solo los archivos que tocas.
- Antes de cada corrida, comprueba que no queden procesos de node, wrangler, workerd, vitest o playwright colgados.

## 2. Pendientes a completar (todo lo de PROMPT-V3.md sigue vigente)
### D1 Excel del requerimiento
- Importación desde Excel de la planilla del coordinador (mismas columnas de V1): vista previa con errores por fila, confirmación, idempotente (reimportar el mismo archivo no duplica). Las líneas importadas reciben su código de orden de producción automático.
- Exportación a Excel de la lista de órdenes (respeta filtros y semáforo).
- Consolidado diario en Excel (V1): mismo formato de la planilla más código de orden de producción y lo producido ese día (buenas, malas, kg, coladas); solo líneas con producción ese día; selector de fecha.
- Reutiliza la librería de Excel que ya use el proyecto; si no hay ninguna adecuada, elige una liviana que funcione en Workers o genera en el navegador (ADR).

### D2 Pantalla de devoluciones (coordinador)
- Lista de devoluciones con filtros (cliente, orden de compra, producto, fecha, estado de reposición).
- Formulario: orden de compra obligatoria (búsqueda), producto de sus líneas, cantidad (muestra lo entregado y lo ya devuelto; no deja pasar el tope), motivo, fecha, evidencia opcional (foto o PDF).
- Al guardar, muestra la orden de reposición creada (marcada "Devolución") con enlace; anular con motivo.
- Indicador de devoluciones visible para coordinador y administrador.

### D3 Pantallas de corrección de coladas
- Supervisor: en una colada cerrada del mes, botón "Solicitar corrección" con el formulario de la colada editable y motivo.
- Administrador: bandeja de correcciones pendientes con vista antes/después resaltando cambios; aprobar o rechazar con motivo. Fuera del mes, reabrir (solo admin).
- Las coladas con corrección pendiente se marcan en listas e informes.

### D4 Informes del administrador con formato (V5)
- Reemplaza el JSON en bruto por pantallas legibles: filtros de período (mes por defecto y rango), familia, clase, cuba, producto y cliente.
- Secciones con tablas y totales: por colada (bruto, neto bueno, neto malo, dos eficiencias), totales por período con reparto por clase, consumo de materiales (con coladas, piezas y kg netos resultantes), campañas por cuba, costo de reproceso, rechazos del coordinador, devoluciones con costo de reposición no cobrable, sinterización aparte.
- Gráficos simples donde ayuden (barras por clase, tendencia por mes), accesibles (texto alternativo o tabla).
- Cada sección exportable a Excel.
- Formato de números colombiano (miles con punto, decimales con coma), kg y t según magnitud, porcentajes con un decimal.

### D5 Pruebas que faltaron
- E2E con --workers=1 y axe: orden automática desde la orden de compra, impresión sin duplicados (segunda descarga sin las activas, reimpresión marcada COPIA), consolidado del supervisor en rojo (≤ 5 días) y del coordinador con desglose, aprobación con reproceso y rechazo, devolución con reposición, corrección con aprobación del admin, informes con exportación, importación Excel con errores.
- Prueba determinista de concurrencia: dos devoluciones simultáneas no superan lo entregado; dos lotes de impresión simultáneos no sacan la misma orden; dos asignaciones simultáneas al cliente no superan el inventario disponible.
- Justifica en docs/desviaciones.md el cambio del tope de operaciones R2 (a 60) en fase6-cron-continuacion con la medición real de cuántas operaciones agrega cada tabla nueva; si se puede, calcula el tope a partir del número de tablas en vez de un número fijo.

## 3. Reglas técnicas
- Reglas inviolables de CLAUDE.md. Migraciones nuevas hacia adelante; auditoría en el mismo db.batch(); nada se borra.
- Prueba de regresión primero en cada ítem. ADR breve solo para decisiones nuevas.
- Sin cambios a lógica de negocio ya aprobada salvo para corregir fallas (registra cada una en el informe).

## 4. Cierre
- Lint, typecheck y format:check de lo tocado; E2E nuevos con --workers=1.
- Actualiza docs/manual-usuario.md (con las pantallas nuevas), docs/desviaciones.md y docs/progreso.md.
- docs/INFORME-V3.1.md: tabla D0–D5 con estado, commit, prueba y ADR; lo que queda para el CI; pendientes humanos.
- Commit final "docs: informe de la v3.1" y tag local v3.1.0-rc1. No hagas push. Termina.
