MISIÓN: CATMETAL v3.2 — HALLAZGOS DE LA PRUEBA DEL USUARIO (sesión autónoma)

Eres el arquitecto y orquestador. Trabajas de forma autónoma hasta terminar, sin pedir aclaraciones: ante una duda decides con el criterio de CLAUDE.md, lo registras (ADR o docs/preguntas-abiertas.md) y sigues.

## 0. Arranque
1. Sigue en la rama feat/v3-coladas. Nada de commits en main.
2. Lee: este archivo, docs/referencia/v3/HALLAZGOS-V3.2.md (los hallazgos con su detalle), docs/referencia/v3/PROMPT-V3.md (requisitos de la v3), docs/INFORME-V3.1.md, CLAUDE.md (modo eficiente) y docs/progreso.md.
3. Actualiza la misión de CLAUDE.md a la v3.2 (archivo final docs/INFORME-V3.2.md); conserva reglas, gates y modo eficiente.
4. Commit: chore: iniciar v3.2 (Fase: v3.2 · Tarea: E0 · Agente: orquestador). Incluye este archivo y HALLAZGOS-V3.2.md.

## 1. Restricción de memoria del PC
- Una cosa a la vez; vitest --maxWorkers=1 o 2; playwright --workers=1.
- No corras las suites completas (pnpm test, pnpm test:e2e): las verifica el CI de GitHub. Corre solo los archivos que tocas.
- Antes de cada corrida, comprueba que no queden procesos de node, wrangler, workerd, vitest o playwright colgados.

## 2. Tareas (cada hallazgo: prueba de regresión primero)
### E1 = H2 Materiales repetidos y mezclados
Encuentra la causa (catálogo, semilla de la migración 0017, consulta o filtro por familia). Si hay filas duplicadas en la base, corrígelo con una migración nueva hacia adelante que no borre datos de negocio (desactivar duplicados con auditoría, o corregir la consulta). Prueba de API: cada familia trae exactamente su lista de PROMPT-V3.md, en orden y sin repetidos.

### E2 = H1 Carga en filas fijas, sin listas desplegables
Rehaz la sección de carga y consumibles de "Nueva colada" (y de la corrección de colada, que usa el mismo formulario) con la forma exacta de HALLAZGOS-V3.2.md: una fila por material de la familia elegida con su campo al frente; consumibles en unidades con "und"; peso bruto total en vivo; vacío o 0 no se guarda; confirmación al cambiar de familia con datos escritos. Debe seguir funcionando sin conexión (outbox) y con el mismo contrato de API (si cambia, versiona y registra). Accesible: cada campo con su etiqueta (el nombre del material), navegación con Tab en orden, objetivos táctiles grandes.

### E3 = H3 Solo números
Componente único de campo numérico (kg: decimales con coma o punto, hasta 3; unidades y piezas: enteros), inputmode adecuado, bloquea letras, mensaje claro si es inválido, no deja guardar. Úsalo en todos los campos numéricos de la v3 (colada, aprobación, devoluciones, requerimiento, costos). El servidor también rechaza valores inválidos (ya debería; verifícalo con prueba).

### E4 Hallazgos adicionales
Si HALLAZGOS-V3.2.md tiene más hallazgos (H4 en adelante) cuando empieces, resuélvelos con el mismo criterio, uno por commit.

## 3. Reglas técnicas
- Reglas inviolables de CLAUDE.md. Migraciones hacia adelante; auditoría con los helpers de auditar.ts en el mismo db.batch(); nada se borra.
- Las pruebas guardianas (matriz de permisos, CSRF, auditoría estática) se completan, nunca se debilitan.
- Actualiza las pruebas web y E2E existentes que usaban el select de materiales para la nueva forma (sin bajar lo que verifican).

## 4. Cierre
- Lint, typecheck y format:check de lo tocado; E2E de la colada con --workers=1 (Chromium) y axe.
- Actualiza docs/manual-usuario.md (captura o descripción de la nueva carga) y docs/progreso.md.
- docs/INFORME-V3.2.md: tabla E1–E4 con estado, commit y prueba; causa de H2; lo que queda para el CI.
- Commit final "docs: informe de la v3.2" y tag local v3.2.0-rc1. No hagas push. Termina.
