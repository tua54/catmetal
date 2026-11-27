# ADR 0045 — Coladas, peso bruto y eficiencia de material

- Estado: aceptado
- Fecha: 2026-11-27
- Fase: v2.2 (B1)
- Relacionadas: ADR 0030 (órdenes por etapas), 0034 (sync de planta), 0037 (correcciones), 0046 (familias), 0047 (clientes).

## Contexto

El cliente quiere medir la **eficiencia de material**: cuánto metal cargado al horno termina como pieza buena. La carga al horno (colada) mezcla chatarra, retorno y aleaciones y sirve a una o varias órdenes. No hay metas ni costos: solo la eficiencia real.

## Opciones consideradas

1. Guardar chatarra, retorno y aleaciones en cada orden: no refleja que una colada sirve a varias órdenes.
2. **Entidad `heats` (colada) y tabla puente `heat_orders` (muchos a muchos, con las piezas vaciadas por orden)**, con el bruto repartido por peso neto.
3. Calcular la eficiencia solo por colada: no responde "por orden, producto, cliente".

## Decisión

Opción 2 (migración `0016`).

- `heats`: `fecha_hora` (del dispositivo), `familia` (una sola), `chatarra_kg`, `retorno_kg`, `aleaciones_kg` (≥ 0), `registrada_por`, `version`, `correccion_id`. **Peso bruto = chatarra + retorno + aleaciones** (derivado, no se guarda); debe ser > 0.
- `heat_orders`: (`heat_id`, `order_id`, `piezas ≥ 1`), único por par. Una orden puede estar en varias coladas y una colada sirve a varias órdenes.
- **Peso neto de una fila** = `piezas × producto_peso_kg` de la orden (la copia del producto al crearla). **Neto de la colada** = suma; debe ser ≤ bruto (`NETO_EXCEDE_BRUTO`). Una orden sin peso no se puede vaciar en una colada (`PESO_PRODUCTO_NO_DEFINIDO`).
- **Eficiencia de la colada** = neto ÷ bruto. La diferencia es el retorno/alimentaciones. Aviso (no bloqueo) si queda fuera de 30 %–95 % (`EFICIENCIA_FUERA_DE_RANGO`).
- **Reparto del bruto**: el bruto de cada colada se reparte entre sus órdenes en proporción a su peso neto en esa colada. La eficiencia de una orden, producto, cliente o período es Σ neto ÷ Σ bruto repartido (se agregan numerador y denominador por separado; nunca se promedian porcentajes).
- **Producción del mes** = lo fundido en el mes de `fecha_hora` (hora de Bogotá).
- Las órdenes de una colada deben ser de su familia (ADR 0046), estar abiertas y tener fundición en la ruta (servidor y trigger).
- Correcciones solo por corrección auditada (R11): `heats.{chatarra_kg,retorno_kg,aleaciones_kg}` y `heat_orders.piezas`. Nada se borra.
- La colada viaja por el outbox como mutación `colada.registrar` (idempotente por id), como los reportes de etapa (ADR 0034). Sube la versión mínima del cliente.

## Consecuencias

- Toda cifra de eficiencia es derivada y reproducible desde las tablas; no hay totales almacenados que se desincronicen.
- Una corrección que deje el neto > bruto se rechaza por trigger sin escribir nada.
- Las coladas no se reescriben si el producto cambia de peso: el neto usa la copia de la orden.

## Cómo revertir

Ocultar las pantallas y la ruta; `heats` y `heat_orders` son aditivas y pueden quedar vacías.
