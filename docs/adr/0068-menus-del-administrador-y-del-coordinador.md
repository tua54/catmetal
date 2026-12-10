# ADR 0068 — Menús del administrador y del coordinador con la v3 (v3.4, H6 y G7)

Estado: aceptada · Extiende ADR 0065 (menú simple del supervisor) a los otros dos perfiles.

## Contexto

H6: el administrador veía nueve pestañas, con dos «Correcciones» y dos «Informes», y sus pantallas de la v3 vivían bajo la navegación del coordinador. G7: el coordinador conserva pestañas de la v2 (órdenes de producción por etapas, tablero de etapas) que no usa con la v3. Principio de la v3.4: menos pestañas, menos pasos, nada que el perfil no use; sin borrar código, datos ni pruebas.

## Opciones consideradas

1. Borrar las pantallas de la v2: prohibido (se conservan para reactivar las etapas).
2. Un interruptor nuevo por perfil: más configuración sin necesidad.
3. Reusar `VITE_ETAPAS_COMPLETAS` (ADR 0065): apagado, cada perfil ve su menú de la v3; encendido, el menú completo de antes.

## Decisión

Opción 3.

- **Administrador** (apagado): Informes (inicio, en `/admin`; contenido de la v3) · Correcciones de coladas · Coladas (solo lectura, filtros, «Reabrir») · Devoluciones · Órdenes de compra · Historial · Usuarios · Configuración (clases con eficiencia por defecto, materiales, consumibles, costos por kg e interruptores de etapas, que salen del informe). Todo dentro de `/admin`. Tablero general, Aprobaciones, Correcciones de órdenes y los informes de la v2.2 solo se registran con el interruptor; `/admin/novedades`, `/admin/correcciones` y `/admin/informes[/…]` llevan a Informes.
- **Coordinador** (apagado): Tablero (inicio: indicador del día, aviso rojo «Colada sin piezas de ayer» y consolidado) · Órdenes de compra · Requerimiento · Aprobar coladas · Devoluciones · Productos («Productos sin clase» se abre desde Productos). Órdenes de producción, su detalle y creación, Tablero de etapas y rechazos y Pendientes solo con el interruptor; sus direcciones llevan al Tablero.
- Los permisos del servidor no cambian; las rutas nuevas usan los permisos existentes.

## Consecuencias

Las pruebas de navegación de la v2 corren con el interruptor encendido (Vitest) o se saltan cuando está apagado (E2E), como en la v3.3; las nuevas cubren los dos menús. Las rutas `/coordinador/coladas-cerradas`, `/coordinador/correcciones-coladas` y `/coordinador/informes-v3` siguen existiendo.

## Cómo revertir

Compilar con `VITE_ETAPAS_COMPLETAS=true`, o quitar `SECCIONES_V34` de los dos layouts y las ramas `etapas` de `rutas.tsx`.
