# CI de la v3 (feat/v3-coladas, 2026-12-08)

Lint y tipos: corregidos a mano (seed-v3.d.mts en tsconfig.json; `!` en test/v3-api-requerimiento.test.ts:135).

`pnpm test`: shared 421/421 y web 939/939 en verde. Worker: 3 fallas de 1930 (111 de 114 archivos en verde). Las tres son pruebas guardianas; NO se pueden debilitar (ni editar la expectativa para que acepte lo que hay, ni bajar el conteo, ni excluir rutas): hay que completar lo que falta.

1. `test/correcciones-a1-estatica.test.ts` › "ningún INSERT INTO audit_log fuera de auditar.ts"
   - Falla: `apps/worker/src/dominio/requerimiento.ts` escribe en audit_log directamente.
   - Arreglo: pasar esas escrituras por los helpers de `auditar.ts` (con su CondicionDeEscritura), en el mismo db.batch().

2. `test/fase2-transversal-csrf.test.ts` › "coincide con las rutas no-GET que Hono tiene registradas bajo /api/v1"
   - Faltan en ESCRITURAS las 19 rutas nuevas que cambian estado:
     PATCH /req-lines/:id, POST /catalogs, POST /costs, POST /po-assignments, POST /pours, POST /pours/:id/close, POST /pours/:id/corrections, POST /pours/:id/corrections/decide, POST /pours/:id/decisions, POST /pours/:id/return, POST /req-lines, POST /req-lines/:id/cancel, POST /req-lines/print, POST /returns, POST /returns/:id/cancel, POST /stage-outputs, PUT /pours/:id/items, PUT /product-classes/:id, PUT /stage-switches/:etapa
   - Arreglo: agregarlas a la lista con su caso de origen inválido (403 ORIGEN_INVALIDO sin escribir nada) y su control con Origin correcto; actualizar el conteo esperado (19 → 38) porque crece la lista, no porque se relaje.

3. `test/fase2-transversal-matriz.test.ts` › "las rutas de la tabla son exactamente las de app.routes bajo /api/v1"
   - Faltan filas en la matriz de permisos para 34 rutas nuevas (las 19 de arriba más):
     GET /catalogs, GET /consolidated, GET /costs, GET /day-indicator, GET /inventory, GET /pours, GET /pours/:id, GET /pours/corrections/list, GET /product-classes/missing, GET /reports/returns, GET /reports/v3, GET /req-lines, GET /returns, GET /stage-flow, GET /stage-switches
   - Arreglo: una fila por ruta con los cinco actores (sin_token, supervisor, supervisor_ajeno, coordinador, admin) y la respuesta esperada según los permisos de PROMPT-V3.md (informes solo admin; consolidado supervisor sin órdenes; devoluciones e indicador del día coordinador y admin; aprobación solo coordinador; corrección: solicita supervisor, decide admin; catálogos, costos e interruptores solo admin). Si una ruta resulta con un permiso distinto al de la especificación, se corrige la ruta, no la fila.
