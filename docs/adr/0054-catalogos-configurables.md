# ADR 0054 — Catálogos configurables de la colada

Estado: aceptado · v3

## Contexto
Cubas, clases por familia, materiales y consumibles por familia, costos por kg, motivos de devolución y eficiencia por defecto no deben ser constantes del código.

## Opciones consideradas
1) Constantes en shared. 2) Tablas de catálogo con CRUD del administrador y semilla en la migración.

## Decisión
Opción 2: `foundry_vats`, `material_classes`, `charge_items` + `family_charge_items`, `production_costs` (con vigencia), `return_reasons`. Las familias son tres fijas (hierro nodular, hierro gris, aceros). Los productos reciben `familia3` y `class_id` (la migración 0017 mapea las seis familias de la v2.2).

## Consecuencias
Una clase o material desactivado deja de ofrecerse pero se conserva en lo histórico.

## Cómo revertir
Volver a constantes leyendo la semilla.
