# Informe v3.3 · Menú del supervisor simple

Rama `feat/v3-coladas`. Misión: `docs/referencia/v3/PROMPT-V3.3.md` (hallazgo H4). Sin push.

## Qué se hizo
- **Menú del supervisor**: Qué producir (inicio), Nueva colada y Mis coladas. Tablero de planta, Registrar colada v2.2, Tipos de novedad, Pendientes y Consumo quedan ocultos tras el interruptor `VITE_ETAPAS_COMPLETAS` (apagado por defecto; ADR 0065). No se borró código, datos ni pruebas.
- **Direcciones viejas** (`/supervisor/planta/*`, `novedades/*`, `coladas/nueva`, `tipos-novedad`, `pendientes`, `consumo/*`) redirigen a Qué producir; `coladas/cerradas` a Mis coladas.
- **Sin asignación ni responsable** mientras el interruptor esté apagado: se ocultan en nueva orden, detalle de la orden e indicadores del coordinador (la asignación de supervisores del admin ya dependía del módulo de consumo).
- **Mis coladas**: arriba las abiertas del día (Continuar cambia piezas, requiere conexión; Cerrar colada funciona sin conexión por la cola local); abajo las cerradas con Solicitar corrección.
- **Qué producir**: filtro por Familia; el botón Nueva colada abre el formulario con la familia ya elegida.
- Sin cambios de servidor ni de permisos.

## Pruebas
- Regresión primero (rojo 9/9, luego verde): `apps/web/src/lib/menu-supervisor-v33.test.tsx` (tres enlaces, redirecciones, menú completo con el interruptor, árbol de rutas).
- `MisColadas.test.tsx` (abiertas/cerradas, Continuar, Cerrar, filtro de familia).
- Web: 35 archivos, 353 pruebas en verde (coordinador, admin, supervisor, v3, lib, rutas, app). Lint, typecheck y format:check de lo tocado: limpios.
- E2E Chromium, workers=1: `v33-menu-supervisor` (con axe en Qué producir y Mis coladas, 0 graves), `v3-colada`, `v31-flujos` y `v2-permisos` (supervisor) en verde.
- La prueba de navegación del coordinador se completó con «Devoluciones» (faltaba desde la v3.1; no se debilitó nada).

## Para el CI / pendientes
- Las E2E de pantallas ocultas (`v2-rutas-novedades`, `v2-flujo-completo`, `v2-offline`, `v21-ajustes`, `v22-colada-ingenieria-informes` y el axe del tablero) se saltan por defecto y corren con `E2E_ETAPAS_COMPLETAS=true` (mismo patrón que el consumo, ADR 0044). No se ejecutaron en esta sesión: correrlas una vez en el CI.
- `v2-permisos` (coordinador) falla por un selector estricto ajeno a este cambio (dos enlaces «Productos»); pendiente de corregir.
- Suite completa, E2E completos, Lighthouse y 20 repeticiones: del CI.

## Commits
`git log --oneline` de la sesión: `chore: iniciar v3.3`, `chore: misión v3.3 en CLAUDE.md`, `feat(web): menú simple del supervisor…`, `docs: informe de la v3.3`.

Documentación: `docs/manual-usuario.md` (sección del supervisor), `docs/despliegue.md`, `docs/adr/0065-menu-simple-del-supervisor.md`, `docs/progreso.md`.
