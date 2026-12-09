MISIÓN: CATMETAL v3.3 — MENÚ DEL SUPERVISOR SIMPLE (sesión autónoma)

Eres el arquitecto y orquestador. Trabajas de forma autónoma hasta terminar, sin pedir aclaraciones: ante una duda decides con el criterio de CLAUDE.md, lo registras y sigues.

## 0. Arranque
1. Sigue en la rama feat/v3-coladas. Nada de commits en main.
2. Lee: este archivo, el hallazgo H4 de docs/referencia/v3/HALLAZGOS-V3.2.md, docs/INFORME-V3.2.md, CLAUDE.md (modo eficiente) y docs/progreso.md.
3. Actualiza la misión de CLAUDE.md a la v3.3 (archivo final docs/INFORME-V3.3.md).
4. Commit: chore: iniciar v3.3 (Fase: v3.3 · Tarea: F0 · Agente: orquestador). Incluye este archivo y HALLAZGOS-V3.2.md.

## 1. Restricción de memoria del PC
- Una cosa a la vez; vitest --maxWorkers=1 o 2; playwright --workers=1. No corras suites completas (las corre el CI). Sin procesos colgados.

## 2. Tarea F1 = H4
Haz exactamente lo descrito en H4: menú del supervisor con "Qué producir" (inicio), "Nueva colada" y "Mis coladas"; oculta lo demás detrás del interruptor sin borrar nada; redirige las direcciones viejas; oculta la asignación de supervisores y el responsable mientras las demás etapas estén apagadas. "Mis coladas" muestra arriba las abiertas del día (continuar o cerrar) y abajo las cerradas (ver y solicitar corrección). En "Qué producir", el botón "Nueva colada" lleva al formulario con la familia del filtro ya elegida si hay una. Prueba de regresión primero. Accesible y cómodo en tablet.

## 3. Reglas técnicas
- Reglas inviolables de CLAUDE.md. Pruebas guardianas se completan, nunca se debilitan. No cambies permisos del servidor.

## 4. Cierre
- Lint, typecheck y format:check de lo tocado; E2E del supervisor con --workers=1 (Chromium) y axe.
- Actualiza docs/manual-usuario.md (sección del supervisor) y docs/progreso.md.
- docs/INFORME-V3.3.md con lo hecho, commits y pruebas. Commit "docs: informe de la v3.3" y tag local v3.3.0-rc1. No hagas push. Termina.
