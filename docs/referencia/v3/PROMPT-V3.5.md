MISIÓN: CATMETAL v3.5 — HALLAZGOS I1 A I9 DE LA PRUEBA DEL USUARIO (sesión autónoma)

Eres el arquitecto y orquestador. Trabajas de forma autónoma hasta terminar, sin pedir aclaraciones: ante una duda decides con el criterio de CLAUDE.md y con el principio del usuario ("entre más práctico, mejor"), lo registras y sigues.

## 0. Arranque
1. Sigue en la rama feat/v3-coladas. Nada de commits en main.
2. Lee: este archivo, docs/referencia/v3/HALLAZGOS-V3.5.md (I1 a I10, detalle completo), HALLAZGOS-V3.2.md, PROMPT-V3.md, docs/INFORME-V3.4.md, CLAUDE.md (modo eficiente) y docs/progreso.md.
3. Actualiza la misión de CLAUDE.md a la v3.5 (archivo final docs/INFORME-V3.5.md).
4. Commit: chore: iniciar v3.5 (Fase: v3.5 · Tarea: J0 · Agente: orquestador). Incluye este archivo y HALLAZGOS-V3.5.md.
5. Antes de I1, revisa el resultado del CI más reciente si el humano lo dejó en docs/evidencia/ (en especial e2e v3-colada y v2-recepcion-compras de la v3.4) y corrige lo que falle (tarea J0b).

## 1. Restricción de memoria del PC
- Una cosa a la vez; vitest --maxWorkers=1 o 2; playwright --workers=1. No corras suites completas (las corre el CI). Sin procesos colgados.

## 2. Tareas, en este orden (prueba de regresión primero; un commit por tarea)
- J1 = I8 código de producto no editable (pequeña).
- J2 = I4 aprobar coladas: descripción y botones de rechazo y reproceso (reproducir la falla primero).
- J3 = I5 devoluciones por cliente, con varios productos en la misma devolución y una orden de reposición con varias líneas (si J7 aún no existe, deja la reposición lista para agruparse y complétalo en J7).
- J4 = I6 porcentajes por producto en informes.
- J5 = I3 "Agregar producto" de la misma familia en la colada.
- J6 = I7 configuración de materiales y consumibles por familia y clase.
- J7 = I1 orden de producción con varias líneas, cliente desplegable, descripción y etapas (incluye migración; ADR).
- J8 = I2 tabla de producido vs solicitado (pantalla y Excel).
- J9 = I10 acceso solo desde Catmetal: APLAZADO por el usuario. NO implementar en esta sesión.
- J10 = I9 registro de capturas (best effort), marca de agua y auditoría de impresiones y descargas.

## 3. Reglas técnicas
- Reglas inviolables de CLAUDE.md. Migraciones hacia adelante; auditoría con los helpers de auditar.ts en el mismo db.batch(); nada se borra.
- Pruebas guardianas (matriz de permisos, CSRF, auditoría estática) se completan, nunca se debilitan.
- Contratos de API y del outbox compatibles con lo que ya está en las tablets (versiona y prueba).
- Si una tarea grande no alcanza, déjala marcada como no resuelta en el informe y sigue con la siguiente.

## 4. Cierre
- Lint, typecheck y format:check de lo tocado; E2E de los tres perfiles con --workers=1 (Chromium) y axe.
- Actualiza docs/manual-usuario.md y docs/progreso.md.
- docs/INFORME-V3.5.md: tabla J1–J10 con estado, commit y prueba (J9 aplazado por el usuario); supuestos nuevos; lo que queda para el CI y para el humano.
- Commit final "docs: informe de la v3.5" y tag local v3.5.0-rc1. No hagas push. Termina.
