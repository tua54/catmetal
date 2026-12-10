MISIÓN: CATMETAL v3.4 — HALLAZGOS H5 A H10 DE LA PRUEBA DEL USUARIO (sesión autónoma)

Eres el arquitecto y orquestador. Trabajas de forma autónoma hasta terminar, sin pedir aclaraciones: ante una duda decides con el criterio de CLAUDE.md y con el principio del usuario ("entre más práctico, mejor": menos clics, menos pestañas, menos campos, sin perder datos ni auditoría), lo registras y sigues.

## 0. Arranque
1. Sigue en la rama feat/v3-coladas. Nada de commits en main.
2. Lee: este archivo, docs/referencia/v3/HALLAZGOS-V3.2.md (H5 a H10 con su detalle), docs/referencia/v3/PROMPT-V3.md (requisitos), docs/INFORME-V3.3.md, CLAUDE.md (modo eficiente) y docs/progreso.md.
3. Actualiza la misión de CLAUDE.md a la v3.4 (archivo final docs/INFORME-V3.4.md).
4. Commit: chore: iniciar v3.4 (Fase: v3.4 · Tarea: G0 · Agente: orquestador). Incluye este archivo, HALLAZGOS-V3.2.md y el arreglo manual de CorreccionesPage.tsx si aún no está en un commit.

## 1. Restricción de memoria del PC
- Una cosa a la vez; vitest --maxWorkers=1 o 2; playwright --workers=1. No corras suites completas (las corre el CI). Sin procesos colgados.

## 2. Tareas (cada una: prueba de regresión primero, un commit por tarea)
- G1 = H10 claves de caché compartidas (prueba y revisión de todo apps/web/src).
- G2 = H8 nombres reales en vez de claves internas (una función de etiquetas; prueba de que ninguna pantalla v3 muestra claves con guion bajo).
- G3 = H5 "Qué se produjo" con buscador sobre toda la base de productos, sugeridos arriba y "Agregar producto".
- G4 = H9 colada en dos momentos (guardar sin piezas, "Falta registrar piezas", Continuar sin conexión, cierre con piezas o "sin piezas buenas", el cierre automático no cierra coladas sin piezas).
- G5 = H7 la corrección la solicita solo el supervisor y cubre toda la colada; el administrador solo aprueba o rechaza (y reabre fuera del mes). Verifica el servidor y completa la matriz de permisos.
- G6 = H6 menú del administrador: Informes · Correcciones de coladas · Coladas · Devoluciones · Órdenes de compra · Historial · Usuarios · Configuración; un solo "Informes"; ocultar las pantallas de la v2 tras VITE_ETAPAS_COMPLETAS con redirección, sin borrar nada.
- G7 Revisión práctica del coordinador con el mismo principio: lista sus pestañas actuales en el informe y oculta (tras el mismo interruptor, sin borrar) las de la v2 que no usa con la v3; su menú debe quedar alrededor de: Tablero (consolidado + indicador del día) · Órdenes de compra · Requerimiento (órdenes de producción, impresión, Excel) · Aprobar coladas · Devoluciones · Productos. Registra lo que ocultaste.

## 3. Reglas técnicas
- Reglas inviolables de CLAUDE.md. Migraciones hacia adelante; auditoría con los helpers de auditar.ts en el mismo db.batch(); nada se borra.
- Pruebas guardianas (matriz de permisos, CSRF, auditoría estática) se completan, nunca se debilitan. Actualiza las pruebas de navegación sin bajar lo que verifican.
- Si cambias un contrato de la API o del outbox, que siga siendo compatible con lo que ya está en las tablets (versiona y prueba).

## 4. Cierre
- Lint, typecheck y format:check de lo tocado; E2E de supervisor, coordinador y administrador con --workers=1 (Chromium) y axe.
- Actualiza docs/manual-usuario.md (los tres perfiles) y docs/progreso.md.
- docs/INFORME-V3.4.md: tabla G1–G7 con estado, commit y prueba; menús finales de los tres perfiles; lo que queda para el CI.
- Commit final "docs: informe de la v3.4" y tag local v3.4.0-rc1. No hagas push. Termina.
