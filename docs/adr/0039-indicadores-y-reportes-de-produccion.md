# ADR 0039 — Indicadores y reportes de producción (supuesto 10)

- Estado: aceptado
- Fecha: 2026-11-21
- Fase: v2 (F6)
- Relacionadas: 0030 (historias en filas de negocio), 0031 (`indicadores.ver`), 0032 (tiempos), 0033 (novedades), 0036 (cierre).

## Contexto

El supuesto 10 pide una "eficiencia básica": % de piezas buenas por etapa, producto y supervisor; rechazos por tipo; tiempo por etapa; cumplimiento de la fecha de entrega. F6 agrega el avance por orden y por orden de compra. Faltan las definiciones exactas, que cambian los números que verá la gerencia.

## Opciones consideradas

1. **% buenas = buenas ÷ (buenas + rechazos aprobados)** de las etapas productivas. Usa solo hechos decididos (lo aprobado por el administrador), no estima.
2. % buenas = buenas ÷ entradas de la etapa. Mezcla piezas todavía en proceso o detenidas y baja artificialmente la cifra de una etapa en curso.
3. Incluir las novedades pendientes como rechazos. Cambia el número cuando el administrador decide.

## Decisión

Opción 1. Definiciones (todas las fechas en `America/Bogota`, UTC−5 sin horario de verano, sobre `client_created_at`, la hora real del evento en planta, ADR 0032):

- **% de piezas buenas** = `buenas ÷ (buenas + rechazadas)` × 100, con una decimal; `null` si el denominador es 0. `buenas` = suma de `stage_reports.buenas` de las etapas productivas; `rechazadas` = suma de `stage_incidents.cantidad` en estado `aprobada` de esas etapas. Se agrupa por etapa, por producto (código de la copia en la orden) y por supervisor (`reportado_por`). La recepción no entra: no es una etapa de producción.
- **Rechazos por tipo**: por tipo de novedad (incluido el de sistema "Diferencia en recepción"): número de novedades, piezas aprobadas, piezas pendientes y número de novedades rechazadas por el administrador.
- **Tiempo por etapa**: por orden y etapa productiva, de `min(client_created_at)` del `inicio` al `max(client_created_at)` de los reportes con `fin`; solo etapas con ambos. Se resume por etapa: órdenes, promedio, mínimo y máximo en horas. El período filtra por el día del último `fin`.
- **Cumplimiento de la fecha de entrega**: de las órdenes raíz cerradas en el período, a tiempo si el día de `cerrada_at` ≤ `fecha_entrega`; más las órdenes raíz abiertas ya vencidas (informativo, no depende del período).
- **Avance por orden**: por orden raíz abierta, `recibidas` (recepción de la raíz y de todas sus subórdenes) ÷ `cantidad` de la raíz. **Avance por orden de compra**: `asignado` ÷ `pedido` por orden y por línea. Ninguno depende del período.
- **Permiso**: `indicadores.ver` (coordinador y administrador). Solo lectura: no escribe ni audita.
- **CSV**: `GET /indicators/export.csv?seccion=…` con el mismo formato seguro de la v1 (UTF-8 con BOM, `;`, CRLF, celdas que empiezan por `=`, `+`, `-` o `@` neutralizadas).

## Consecuencias

- Los números cambian cuando el administrador decide una novedad (pendiente → aprobada): es lo esperado, y la cola de pendientes es visible aparte.
- Con volúmenes de planta (cientos de órdenes) las consultas agregadas por petición bastan; si crecieran, se agregan índices (revisión de esquema E-07).

## Cómo revertir

Quitar las rutas `/indicators/*`: no hay tablas ni escrituras que deshacer.
