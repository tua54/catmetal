# ADR 0052 — Asignación automática derivada (cascada) de piezas a líneas

Estado: aceptado · v3

## Contexto
Las piezas buenas de las coladas deben cumplir las líneas del requerimiento por prioridad 1, 2, 3; luego fecha de entrega más cercana; luego la más antigua; el sobrante es inventario del producto.

## Opciones consideradas
1) Guardar filas de asignación por colada y línea. 2) Derivar el cumplimiento de cada línea con una cascada pura sobre las piezas contables del producto.

## Decisión
Opción 2: nada se guarda; `cumplida(línea)` sale de repartir las piezas contables del producto (aprobadas + por aprobar) sobre las líneas abiertas en el orden dicho. Así la concurrencia no puede pasarse de lo pedido (la suma de cumplidas ≤ pedido por construcción), las correcciones y rechazos se reflejan solos y no hay estado que reparar.

## Consecuencias
Una línea nueva de mayor prioridad puede tomar piezas que antes cubrían otra (las piezas son fungibles; se documenta). La función es pura y está en `packages/shared`.

## Cómo revertir
Guardar las asignaciones en una tabla a partir del cálculo actual.
