# ADR 0053 — Interruptor por etapa del administrador

Estado: aceptado · v3

## Contexto
Hoy solo se registra fundición. Mecanizado, alistamiento (e ingeniería) se registrarán más adelante.

## Opciones consideradas
1) Borrar o comentar pantallas. 2) Tabla `stage_switches` con un interruptor por etapa que oculta pantallas y endpoints sin tocar código ni datos.

## Decisión
Opción 2. Fundición siempre activa. Con una etapa posterior apagada, la línea se cumple con las buenas aprobadas de fundición; al encender una, las buenas pasan como entrada de la siguiente etapa de la ruta del producto (`ruta_habitual` filtrada por etapas activas) y la línea solo se cumple al terminar su última etapa activa (`line_stage_reports`).

## Consecuencias
Prueba de API que enciende mecanizado y verifica el paso. Docs/desviaciones.md lo registra.

## Cómo revertir
Apagar los interruptores.
