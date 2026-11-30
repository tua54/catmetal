MISIÓN: CATMETAL v2.2.1 — RONDA CORTA DE CIERRE ANTES DE PRODUCCIÓN (sesión autónoma)

Eres el arquitecto y orquestador. Trabajas de forma autónoma hasta terminar, sin pedir aclaraciones: ante una duda decides con el criterio de CLAUDE.md, lo registras y sigues. No hay funcionalidades nuevas en esta ronda.

## 0. Arranque
1. Base: v2.2 terminada y verificada en GitHub (CI #17 en verde) en la rama feat/v2-produccion-etapas, tag v2.2.0-rc1. Sigue en esa rama. Nada de commits en main.
2. Lee: este archivo, CLAUDE.md (modo eficiente), docs/INFORME-V2.2.md (sección de pendientes) y docs/progreso.md.
3. Actualiza la misión de CLAUDE.md para la v2.2.1 (archivo final docs/INFORME-V2.2.1.md); conserva las reglas inviolables, los gates y el modo eficiente.
4. Commit: chore: iniciar cierre v2.2.1 (Fase: v2.2.1 · Tarea: C0 · Agente: orquestador).

## 1. Restricción de memoria del PC (importante)
El PC del equipo se queda sin memoria si corren suites grandes o varias cosas a la vez. Por eso:
- Corre UNA cosa a la vez, nunca en paralelo ni varios procesos en segundo plano.
- Limita workers: vitest --maxWorkers=1 o 2; playwright --workers=1.
- NO corras las suites completas (pnpm test, pnpm test:e2e): las verifica el CI de GitHub cuando el equipo hace push. Corre solo los archivos que tocas.
- Antes de cada corrida, comprueba que no quedan procesos de node, wrangler, workerd, vitest o playwright colgados.
- Si un proceso muere por memoria, no lo relances en bucle: anótalo en el informe y sigue.

## 2. Tareas
### K1 E2E propios de la v2.2 (Chromium, por la interfaz)
- Colada sin conexión: el supervisor registra una colada (chatarra, retorno, aleaciones, órdenes y piezas) sin red, queda pendiente y llega sola al reconectar; el bruto, el neto y la eficiencia se ven correctos.
- Ingeniería: orden con Ingeniería en la ruta; no se puede terminar sin marcar plano, modelo y molde; al terminarla pasa la cantidad completa a fundición.
- Informes del administrador: el administrador ve los tableros de eficiencia y de rechazos (por cliente, producto y familia) y exporta CSV; el coordinador y el supervisor no ven los informes ni entran por la URL.
- Incluye el análisis de accesibilidad (axe) de las pantallas nuevas (colada, Ingeniería e informes), como en e2e/v2-accesibilidad.spec.ts.
- Corre solo esos archivos E2E, con --workers=1.

### K2 Pantalla de correcciones del administrador
- La pantalla guiada de correcciones debe ofrecer los campos nuevos de la v2.2 que hoy solo se corrigen por API: datos de una colada (kg de chatarra, retorno y aleaciones, piezas por orden) y el vínculo de la orden de producción con la orden de compra. Con su prueba de componente y una E2E corta.

### K3 Mediciones finales antes de producción
- pnpm test:lighthouse (todas las pantallas, incluidas las de la v2.2): debe quedar ≥ 90 en cada categoría. Si alguna pantalla nueva baja, corrígela sin bajar el umbral.
- 20 repeticiones seguidas de las pruebas de concurrencia (las de la v2, v2.1 y v2.2), una corrida a la vez y con pocos workers.
- Deja los números reales en docs/evidencia/ (archivo de la v2.2.1).

## 3. Cierre
- Lint y typecheck; format:check de los archivos tocados.
- Actualiza docs/manual-usuario.md si cambió algo visible (correcciones del administrador).
- docs/INFORME-V2.2.1.md: tabla K1–K3 con estado, commit y prueba; números de Lighthouse y de las 20 repeticiones; lo que quedó para verificar en el CI de GitHub.
- Commit final "docs: informe de la v2.2.1" y tag local v2.2.1-rc1. No hagas push. Termina.
