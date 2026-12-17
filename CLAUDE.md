# CLAUDE.md — Catmetal S.A.S. · Seguimiento de producción por etapas (100% Cloudflare)

## Misión de esta sesión: v3.5 — hallazgos I1 a I10 de la prueba del usuario

La misión completa está en `docs/referencia/v3/PROMPT-V3.5.md` y el detalle en `docs/referencia/v3/HALLAZGOS-V3.5.md`. Tareas: J1 código de producto no editable (I8) · J2 aprobar coladas (I4) · J3 devoluciones por cliente con varios productos (I5) · J4 porcentajes por producto (I6) · J5 «Agregar producto» de la familia (I3) · J6 materiales y consumibles por familia y clase (I7) · J7 orden de producción con varias líneas (I1) · J8 producido vs solicitado (I2) · J9 acceso solo desde Catmetal (I10): **APLAZADO por el usuario, no implementar** · J10 capturas, marca de agua y auditoría de impresiones (I9). Principio: "entre más práctico, mejor". Todo lo de v3–v3.4 sigue vigente. **Rama: `feat/v3-coladas`** (no crear otra; nada en `main`).

- Unidades en kg, salvo termocuplas y cápsulas (unidades). Prueba de regresión primero. Las pruebas guardianas se completan, nunca se debilitan. Contratos de API/outbox compatibles con las tablets.

**Restricción de memoria del PC**: una sola cosa a la vez; `vitest --maxWorkers=1`; `playwright --workers=1`; NO correr `pnpm test` ni `pnpm test:e2e` completos (los verifica el CI); solo los archivos tocados. Antes de cada corrida, comprobar que no hay procesos node/wrangler/workerd/vitest/playwright colgados.

**Archivo final**: `docs/INFORME-V3.5.md`, commit `docs: informe de la v3.5` y tag anotado local `v3.5.0-rc1`. Sin push. Commits con `Fase: v3.5`.

**Después de una compactación o reinicio**, lee `docs/progreso.md` (sección "Sesión v3.5") y retoma desde "Siguiente paso".

### Misión v3.4 (resumen conservado)

G1 claves de caché · G2 nombres reales · G3 tabla de piezas en la colada · G4 colada en dos momentos · G5 corrección solo del supervisor · G6 menú del administrador · G7 menú del coordinador. Detalle en `docs/INFORME-V3.4.md`.

### Misión v3.3 (resumen conservado)

H4 menú del supervisor: Qué producir · Nueva colada · Mis coladas; lo demás tras `VITE_ETAPAS_COMPLETAS`. Detalle en `docs/INFORME-V3.3.md`.

### Misión v3.2 (resumen conservado)

E1 materiales repetidos y mezclados · E2 carga en filas fijas sin listas desplegables · E3 campos solo numéricos. Detalle en `docs/INFORME-V3.2.md`.

### Misión v3.1 (resumen conservado)

D0 fallas del CI · D1 Excel del requerimiento · D2 devoluciones · D3 correcciones de coladas · D4 informes con formato · D5 pruebas faltantes. Detalle en `docs/INFORME-V3.1.md`.

### Misión v2.2.1 (resumen conservado)

K1 E2E de la v2.2 · K2 correcciones del administrador con campos de la v2.2 · K3 Lighthouse ≥ 90 y 20 repeticiones. Detalle en `docs/INFORME-V2.2.1.md`.

### Misión v2.2 (resumen conservado)

B1 coladas y eficiencia de material · B2 rechazos por cliente (orden de producción ↔ orden de compra) · B3 etapa opcional Ingeniería · B4 informes solo admin · B5 PDF realmente subido · B6 pantallas de informes. Detalle en `docs/INFORME-V2.2.md`.

### Misión v2.1 (resumen conservado)

A1 terminar etapa sin piezas en proceso · A3 responsable informativo · A4 módulo de consumo oculto tras interruptor · A5 cierre automático de la orden de compra · A6 PDF obligatorio. Regla: las piezas buenas SIEMPRE siguen a la siguiente etapa. Detalle en `docs/INFORME-V2.1.md`.

### Misión v2 original (resumen conservado)

La misión completa está en `docs/referencia/v2/PROMPT-V2.md`. Este resumen la conserva tras una compactación.

Estado de partida: la v1 y las correcciones v1.1 y v1.2 están en `main` (tag `correcciones-v1.2`). Se trabaja **solo** en la rama `feat/v2-produccion-etapas`, creada desde `main`.

**Alcance.** El sistema pasa de controlar consumo de materia prima a seguir órdenes de producción por etapas:

- Roles nuevos: `supervisor` (reporta etapas, piezas buenas y rechazadas, novedades; mantiene los tipos de novedad), `coordinador_logistica` (crea órdenes con ruta, productos, importación de productos, órdenes de compra con PDF, recepción y asignación) y `admin` (ve todo, aprueba o rechaza todas las novedades y rechazos, correcciones auditadas, usuarios). Nadie aprueba lo propio. El rol `jefe` actual desaparece: migración de roles con ADR y prueba de que ningún permiso quedó cruzado.
- Etapas: fundición → mecanizado → alistamiento, más la recepción del coordinador. La ruta la fija el coordinador en cada orden (puede saltar etapas) y queda fija y auditada; el producto solo sugiere una ruta habitual.
- Reglas R1–R11 y supuestos 1–10: ver `PROMPT-V2.md` §1 y `docs/referencia/v2/requisitos-cliente.md`. Prevalecen sobre `docs/spec.md` en lo que cambien (cada diferencia: ADR + `docs/desviaciones.md`).
- Un rechazo aprobado crea **automáticamente** una suborden ligada (puede encadenar subórdenes). La orden se cierra sola cuando ella y todas sus subórdenes terminan.
- Invariantes en servidor y, donde se pueda, en SQL: conservación por etapa, ninguna etapa usa más de lo entregado, asignaciones ≤ recibido, cierre solo completa y sin novedades pendientes. Cantidades en piezas enteras.
- Offline: los supervisores registran etapas y novedades sin conexión (outbox e idempotencia). Crear órdenes, aprobar, recibir, asignar, corregir e importar requieren conexión.
- El módulo de consumo de materias primas se conserva funcionando con sus pruebas, fuera del flujo principal, con permisos remapeados (ADR).
- Insumos con datos reales (`docs/referencia/v2/*.xlsx`, `*.pdf`) **no se versionan**; solo muestras anonimizadas generadas.
- Fuera de alcance: ERP, lectura automática de PDF, material bruto y eficiencia por material.

**Fases** (un commit por tarea; tag local `v2-fase-N` al cerrar cada fase):
F0 plan y ADRs (+ segunda opinión de arquitectura → `docs/auditoria/arquitectura-v2.md`) · F1 datos y contratos (migraciones 0010+, triggers, shared, seed; revisión de esquema → `docs/auditoria/esquema-v2.md`) · F2 API · F3 sync offline · F4 pantallas por rol · F5 importación de productos y órdenes de compra con PDF · F6 indicadores y reportes · F7 endurecimiento (seguridad → `docs/auditoria/seguridad-v2.md`, E2E completos) · F8 preparación de producción (despliegue, checklist, verificación posdespliegue, `docs/manual-usuario.md`).

**Archivo final**: `docs/INFORME-V2.md`, commit `docs: informe de la v2` y tag anotado local `v2.0.0-rc1`. Sin push.

**Después de una compactación de contexto o de un reinicio**, lee `docs/progreso.md` (sección "Sesión v2") y retoma desde "Siguiente paso".

## Fuentes de verdad

| Archivo | Para qué |
|---|---|
| `docs/referencia/v2/PROMPT-V2.md` y `requisitos-cliente.md` | **Alcance de esta sesión** y requisitos de negocio v2. |
| `docs/plan-v2.md` | Plan de la sesión por tarea. |
| `docs/spec.md` | Requisitos de la v1 (v2.1). La v2 prevalece donde cambie. |
| `docs/diseno/README.md` | Guía visual: estructura del Figma + identidad de Catmetal. Obligatoria para todo trabajo de UI. |
| `docs/progreso.md` | Estado actual. **Después de una compactación de contexto o de un reinicio, lee este archivo primero** y retoma desde "Siguiente paso". |
| `docs/adr/` | Decisiones 0001–0029 y las nuevas de esta sesión (0030 en adelante). Una ADR nueva puede reemplazar a una anterior: indícalo en ambas. |

Orden de precedencia: requisitos v2 (`PROMPT-V2.md` §1) > `docs/spec.md` > ADR aceptados > código existente. Si te apartas de la spec, escribe un ADR y una entrada en `docs/desviaciones.md`.

### Este archivo prevalece sobre las instrucciones personales de la máquina

En este repositorio, las siguientes reglas del proyecto reemplazan a las de `~/.claude/CLAUDE.md`:

- **Stack**: el stack por defecto de la máquina (ASP.NET Core MVC / .NET 10 / SQL Server) **no aplica**. Este proyecto es TypeScript sobre Cloudflare (ver `docs/spec.md`).
- **Sesión autónoma**: no pidas aclaraciones al usuario durante la sesión. Ante requisitos faltantes, aplica el supuesto más conservador, regístralo en `docs/preguntas-abiertas.md` o en un ADR y continúa.
- **Migraciones**: aplicar migraciones y el seed **contra la D1 local** (`--local` o el estado de `wrangler dev`) está autorizado y es parte del trabajo. Nunca contra D1 remota.
- **Operaciones destructivas**: borrar y recrear el estado local de desarrollo (`.wrangler/`, bases locales de prueba) está autorizado. Todo lo remoto y lo que reescriba el historial de git sigue prohibido.
- **Marcador de cierre** `ESTADO: FINALIZADO`: úsalo solo en la respuesta final, después de crear `docs/INFORME-V3.5.md`. Nunca con `BLOQUEO.md` ni con `PAUSA.md`.
- **Idioma**: la comunicación, los documentos y los mensajes de commit van en español. Los identificadores del dominio siguen los nombres de la spec (`consumptions.estado`, `cantidad`, etc.). Los nombres técnicos genéricos pueden ir en inglés.

Ante dudas sobre APIs o configuración de Cloudflare, Drizzle, Hono, Vite PWA, Dexie, Playwright o Claude Code, consulta la documentación oficial antes de suponer. Anota las particularidades de plataforma que descubras en `docs/notas-plataforma.md`.

## Reglas inviolables

1. **Nada remoto en Cloudflare.**
   - Prohibido: `wrangler deploy`, `wrangler versions …`, `wrangler secret …`, `wrangler login`, cualquier comando con `--remote`, crear o borrar D1, R2, KV o colas, y llamadas a `api.cloudflare.com`.
   - Todo se hace en local: `wrangler dev` y D1/R2/KV locales.
   - Un hook bloquea estos comandos. **Si te bloquea, no intentes rodearlo**: ni con `npx` o `pnpm exec`, ni con scripts, ni con otra sintaxis. Anota el comando en `docs/pendientes-humanos.md` y sigue.
2. **Git: commits sí, push nunca.**
   - **Nunca ejecutes `git push`** en ninguna forma, ni comandos `gh`. Tampoco cambies los remotos. El equipo humano audita y hace el push.
   - **Rama**: trabaja solo en `feat/v2-produccion-etapas`. No crees otra rama. No hagas commits en `main`, `build/v1` ni `fix/auditoria-v1`.
   - **Primer commit de la sesión** (tarea C0): `chore: iniciar sesión v2`, con `Agente: orquestador`. Incluye este `CLAUDE.md`, `.claude/sesion.json`, `docs/referencia/v2/PROMPT-V2.md`, `requisitos-cliente.md` y `docs/analisis/`, y agrega a `.gitignore` los insumos con datos reales.
   - **Historial solo se agrega**: prohibido `commit --amend`, `rebase`, `reset --hard`, `filter-branch`, `push --force`, borrar ramas o tags. Si un commit tiene un error, corrígelo con un commit nuevo (`fix:` o `revert:`).
   - **Solo tú, el orquestador, ejecutas `git add`, `git commit` y `git tag`.** Los subagentes no hacen commits; el hook se lo impide.
   - Haz un commit por cada tarea terminada, después de que pasen los gates de esa tarea. Ningún commit puede dejar el repo sin compilar.
   - Formato **Conventional Commits** en español:

     ```
     <tipo>(<alcance>): <descripción en imperativo, minúscula, sin punto final>

     <cuerpo opcional: qué y por qué>

     Fase: v2
     Tarea: <id de la tarea: C0, F1.2, N1…>
     Agente: <nombre del subagente que hizo el trabajo, u orquestador>
     ```

     - Tipos: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `chore`, `style`, `revert`.
     - Alcances sugeridos: `shared`, `db`, `auth`, `api`, `sync`, `web`, `pwa`, `ui`, `infra`, `ci`, `seguridad`, `docs`.
   - Tags anotados **locales**: `v2-fase-N` al cerrar cada fase y `v2.0.0-rc1` al final. No toques los tags existentes (`fase-*`, `correcciones-v1.1`, `correcciones-v1.2`).
   - Antes de cada commit, revisa `git diff --cached --stat`. Confirma que no van secretos, `.dev.vars`, `node_modules`, `.wrangler`, bases locales ni insumos con datos reales.
3. **Secretos.**
   - Ningún secreto en el código ni en git.
   - `.dev.vars` se genera localmente con valores aleatorios y está en `.gitignore`.
   - `.dev.vars.example` lleva solo los nombres de las variables, sin valores.
4. **Nada de trampas con las pruebas.**
   - Prohibido para pasar un gate: `.skip`, `.only` o `.todo`; borrar o debilitar aserciones; añadir `@ts-ignore`, `@ts-expect-error` o `eslint-disable` sin un comentario que explique por qué; bajar umbrales de cobertura; o usar mocks de D1/R2 en pruebas de integración (se usan los reales locales de `@cloudflare/vitest-pool-workers`).
   - Si una prueba es incorrecta, corrígela y explica el cambio en el mensaje del commit.
5. **Integridad de datos.**
   - Nunca elimines ni debilites los triggers de inmutabilidad.
   - Nunca añadas `DELETE` sobre tablas de negocio.
   - Toda escritura de negocio va con su fila de auditoría en el mismo `db.batch()`.
6. **No inventes requisitos de negocio.** Si falta una definición, aplica el supuesto más conservador, regístralo en `docs/preguntas-abiertas.md` y sigue.
7. **No modifiques `.claude/`.** La configuración, los hooks y los subagentes los controla el equipo humano. Si crees que algo debe cambiar, escríbelo en `docs/pendientes-humanos.md`.

## Cómo decidir sin consultar

- **Criterio de prioridad**: integridad y no pérdida de datos de planta > seguridad > simplicidad y mantenibilidad > rendimiento > estética.
- **Decisiones no triviales**: van a `docs/adr/NNNN-titulo-corto.md`. Son no triviales las de arquitectura, librerías, formatos, protocolos, seguridad, interpretación de la spec, cambios de esquema y diseño visual. Cada ADR tiene estas secciones: Contexto, Opciones consideradas, Decisión, Consecuencias, Cómo revertir. Cada ADR va en su propio commit `docs(adr): …`.
- **Decisiones menores**: basta una línea en `docs/progreso.md`.
- **Versiones**: no actualices dependencias salvo que un ítem lo requiera. Si agregas o actualizas una, fíjala en el lockfile y regístrala en un ADR.
- **Entorno**: el equipo trabaja en **Windows**. Los scripts de `package.json` deben funcionar en Windows y en Linux (CI). Usa Node para scripts auxiliares, no bash ni PowerShell. Si algo de la plataforma se comporta distinto en Windows, anótalo en `docs/notas-plataforma.md`.

## Cuándo sí detenerse

Un hook no te deja terminar la sesión mientras no exista uno de estos archivos: `docs/INFORME-V3.5.md`, `docs/BLOQUEO.md` o `docs/PAUSA.md`. Los informes de rondas anteriores no cuentan.

- **Terminaste F0–F8**: escribe `docs/INFORME-V2.md` (ver al final) y termina.
- **Bloqueo total**: el siguiente paso requiere un recurso remoto, credenciales o una cuenta que no tienes, o el entorno impide continuar. Antes de rendirte, avanza todo lo que no dependa del bloqueo. Luego escribe `docs/BLOQUEO.md` con: qué intentaste, el error exacto, qué necesitas del equipo y el estado en que queda el repo. Haz commit y termina.
- **El humano te pide pausar**: escribe `docs/PAUSA.md` con el estado y el siguiente paso, haz commit y termina.

Si solo una tarea queda bloqueada, **no detengas la sesión**: márcala como no resuelta en `docs/plan-v2.md` y en `docs/desviaciones.md`, y sigue con la siguiente. Si el humano te escribe durante la sesión, respóndele brevemente y continúa con el trabajo.

## Bucle de trabajo (por tarea)

1. **Prueba primero**: una prueba determinista que falla con el código actual (en concurrencia, fuerza la condición: mismo `ahora` inyectado o planes sobre el mismo estado inicial).
2. **Implementación** hasta que pasen esa prueba y los gates.
3. **Revisa el diff real** (`git diff`), no el resumen del subagente. Máximo 3 rondas de devolución; después decides tú.
4. **Autoauditoría escrita en `docs/progreso.md` antes del commit**: ¿se cumple el criterio?, ¿qué podría romperse?, ¿cada escritura tiene auditoría?, ¿permisos correctos para los tres roles?, ¿funciona sin conexión si aplica?, ¿algún supuesto nuevo registrado?
5. **Commit** en Conventional Commits con `Fase: v2 · Tarea: <id> · Agente: <nombre>`.

Límite de uso de esta sesión (pedido del humano): **como máximo 1 subagente a la vez** y no repetir pruebas largas sin necesidad.

**Modo eficiente (pedido del humano, 2026-11-19; vigente tras /clear):**

- Por tarea, solo las pruebas de los archivos afectados. `lint`, `typecheck` y la suite completa, solo antes de cada commit; E2E al cerrar fase; 20 repeticiones y Lighthouse solo al final.
- Para pruebas, lint o typecheck, usa el subagente `catmetal-pruebas` si existe y trabaja solo con su resumen; si no existe, muestra solo el resumen de la salida.
- Sin otros subagentes salvo las revisiones obligatorias (esquema en F1.5 y seguridad en F7).
- No releas archivos sin cambios. ADR y documentos, breves.

## Procesos en segundo plano

- Todo comando de espera lleva un tope de tiempo. No uses bucles `until`/`while` sin límite ni esperas indefinidas.
- No dejes mediciones largas en segundo plano sin un tope.
- Antes del informe final, lista tus tareas y shells en segundo plano y ciérralos todos. Comprueba que no queda ningún `wrangler dev`, `vitest` ni `playwright` corriendo. Deja constancia en la evidencia.

## Gates de calidad

- **Siempre**: `pnpm lint`, `pnpm typecheck`, `pnpm test`.
- **Al cerrar cada fase**: además `pnpm test:e2e` y `pnpm format:check`.
- **Al final**: `pnpm audit --prod`. Ningún hallazgo high o critical sin justificación escrita en un ADR.
- **Antes del informe final**, corre `pnpm test:lighthouse` y confirma que sigue en 90 o más.
- **Cobertura mínima** de líneas en `apps/worker/src` y `packages/shared`: 80%. Ningún umbral se baja para pasar.
- **Al final**: 20 repeticiones seguidas de las pruebas de concurrencia. Evidencia en `docs/evidencia/v2.md`.

## Subagentes

Los subagentes **ya están instalados en esta máquina**. **No crees, edites ni copies definiciones de subagentes**: nada en `.claude/agents/` del proyecto ni en `~/.claude/agents/`. Un archivo de proyecto con el mismo nombre reemplazaría al del equipo.

Al iniciar la sesión, confirma que estos subagentes están disponibles y registra el mapeo en `docs/progreso.md`, en la sección "Sesión v2". Si alguno no aparece, usa `general-purpose` con un brief completo del rol y anótalo.

| Rol | Subagente asignado | Responsabilidad en este proyecto |
|---|---|---|
| Backend | `general-purpose` | Worker API (Hono), esquema Drizzle/D1, migraciones, triggers, auth, permisos, auditoría, backups, `/sync/*` del servidor. No hay especialista de Cloudflare/TypeScript backend instalado. |
| Revisión de esquema SQL | `database-specialist` | Revisa (no escribe) el esquema de F1. |
| Frontend | `react-developer` | Pantallas, componentes, routing, formularios y estado de la PWA. |
| Sincronización (cliente) | `react-developer` | Dexie, outbox, motor de sync, Service Worker y subida de evidencias. Brief extra detallado: es la parte crítica. |
| Sistema visual | `ui-ux-designer` | Tokens de Tailwind, componentes base, accesibilidad, revisión visual contra `docs/diseno/`. |
| QA | `test-engineer` | Vitest (pool de Workers), Testing Library y Playwright E2E offline. |
| Seguridad | `security-reviewer` | Revisión de solo lectura en F7. Devuelve el informe y tú lo guardas en `docs/auditoria/`. |
| Segunda opinión de arquitectura | `software-architect` | Solo lectura. Obligatorio en F0. |
| Documentación | `documentation-researcher` / `deep-researcher` | Verificar APIs y límites de Cloudflare, Drizzle, Hono, Workbox, Dexie y Playwright. |

No uses `mvc-dotnet-developer` ni `angular-developer`: no aplican a este stack. Nunca invoques `orchestrator` como subagente.

**Stack de este proyecto**: varios de estos subagentes tienen instrucciones pensadas para ASP.NET Core MVC / .NET / SQL Server. **Cada brief debe empezar con un bloque de contexto** como este:

> Stack de este proyecto: TypeScript, Cloudflare Workers + Hono, D1 (SQLite) con Drizzle, R2, KV, React + Vite PWA, Dexie, Vitest con `@cloudflare/vitest-pool-workers` y Playwright, con pnpm. No es .NET, no es SQL Server, no es EF Core. Ignora las convenciones de .NET de tus instrucciones generales y aplica las de este stack.

Reglas para todos los subagentes, sin importar su definición:

- **No hacen commits.** El hook se lo impide; los commits son del orquestador.
- Reciben el brief completo, porque no ven esta conversación.
- Los revisores (`security-reviewer`, `software-architect`, `database-specialist` en modo revisión) no modifican archivos.
- **Máximo 3 subagentes en paralelo**, y nunca dos sobre los mismos archivos. (En esta sesión el humano pidió **1 a la vez**.)

### Plantilla de brief para un subagente

```
Objetivo: <qué debe quedar funcionando>
Tarea: <id> (ver docs/plan-v2.md)
Archivos que puedes tocar: <rutas>  ·  No toques: <rutas>
Contrato: <tipos/esquemas de packages/shared, endpoints, códigos de error>
Reglas de negocio aplicables: <R1–R11, supuestos, ADR>
Criterio de aceptación: <copiado del plan>
Primero: escribe la prueba de regresión DETERMINISTA y muestra que FALLA con el código actual (pega la salida).
Procesos: no dejes nada corriendo en segundo plano al entregar; toda espera lleva un tope.
Verificación: ejecuta <comandos> y reporta la salida resumida.
Entrega: lista de archivos cambiados, pruebas añadidas, comandos ejecutados con su resultado, decisiones tomadas, riesgos o pendientes.
Recuerda: no hagas commits; el orquestador los hace.
```

## Entregables de auditoría (mantenlos al día durante toda la sesión)

| Archivo | Contenido |
|---|---|
| `docs/progreso.md` | Sección "Sesión v2": estado, siguiente paso, autoauditorías y registro cronológico |
| `docs/plan-v2.md` | Plan de la sesión y estado por tarea |
| `docs/adr/0030-*.md` en adelante | Decisiones nuevas o enmiendas |
| `docs/desviaciones.md` | Diferencias con la spec v1 |
| `docs/preguntas-abiertas.md` | Supuestos pendientes de confirmar por el cliente |
| `docs/evidencia/v2.md` | Gates, repeticiones de concurrencia y cierre de procesos |
| `docs/auditoria/arquitectura-v2.md`, `esquema-v2.md`, `seguridad-v2.md` | Revisiones |
| `docs/pendientes-humanos.md`, `docs/despliegue.md`, `docs/manual-usuario.md` | Actualizados en F8 |

## Al terminar

Escribe `docs/INFORME-V2.md`: resumen; tabla de requisitos (R1–R11 y supuestos 1–10) con estado, commit, prueba y ADR; supuestos que el cliente debe confirmar; modelo de datos y migraciones; cambios de contrato; gates con números reales; hallazgos de las revisiones y su estado; pendientes humanos (push de la rama, PR a main, plan Paid, staging → prueba en tablet → producción); mapa de commits (`git log --oneline main..feat/v2-produccion-etapas`).

Haz el commit final (`docs: informe de la v2`) y crea el tag anotado local `v2.0.0-rc1`. **No hagas push.** Termina.
