# ADR 0064 — Informes del administrador con formato, filtros y Excel por sección

- Estado: aceptado · Fecha: 2026-12-08 · Fase: v3.1 (D4) · Relacionadas: 0049, 0053, 0060

## Contexto
La pantalla de informes de la v3 mostraba el JSON en bruto.

## Decisión
- `GET /reports/v3` acepta `familia`, `clase`, `cuba` y `producto` (además del rango); se aplican a las coladas aprobadas **antes** de calcular el reparto, de modo que totales, tablas y eficiencias son coherentes entre sí. Con `producto` se conservan las coladas que lo incluyen (los demás productos de esa colada siguen en el reparto del bruto) y la tabla de productos muestra solo el elegido. Se agrega `por_mes` (tendencia).
- `GET /reports/returns` acepta `cliente`. El filtro de cliente solo aplica a devoluciones: la producción no conoce al cliente.
- Cifras: `formatearMasa` (kg < 1000, t desde 1000; coma decimal y punto de miles aun con 4 cifras) y `formatearPorcentaje` (un decimal) en `@catmetal/shared`.
- Secciones con `SeccionTabla` (tabla accesible, totales, Excel con las cifras sin formato) y gráficos de barras SVG con `role="img"` y resumen en texto; la tabla de cada sección es la alternativa.

## Consecuencias
Los filtros por clase usan la clase de la colada, no la del producto. Cada sección baja un Excel propio.

## Cómo revertir
Volver a la pantalla anterior; los parámetros nuevos son opcionales.
