# ADR 0046 — Familias de material

- Estado: aceptado
- Fecha: 2026-11-27
- Fase: v2.2 (B1)
- Relacionadas: ADR 0045 (coladas), ADR 0035 (importación de productos).

## Contexto

El texto libre de `products.material` ("ACERO AL CARBONO", "HIERRO GRIS FC250", "SS 304"…) no sirve para agrupar. Una colada es de una sola familia y las órdenes que se vacían en ella deben serlo.

## Opciones consideradas

1. Normalizar el texto libre: frágil.
2. Catálogo de materiales aparte: más pantallas de las pedidas.
3. **Columna `products.familia` (6 valores fijos o NULL = "sin familia") con regla automática por palabras clave y corrección manual auditada.**

## Decisión

Opción 3 (migración `0015`, `ADD COLUMN` con CHECK). Familias: `acero`, `hierro_gris`, `nodular`, `inoxidable`, `acero_manganeso`, `alto_cromo`.

- Regla pura en `@catmetal/shared` (`familiaDeMaterial`): normaliza (sin tildes, mayúsculas) y busca palabras clave **de la más específica a la más general** (alto cromo, manganeso, inoxidable, nodular/dúctil, hierro/gris, acero).
- Se aplica al **crear** o **importar** un producto y con "Clasificar automáticamente" (coordinador), que solo completa los productos sin familia (nunca pisa una familia puesta a mano).
- El coordinador corrige la familia de un producto (auditado, versión optimista). Texto irreconocible: "sin familia", listado para completarlo.
- La migración **no** reescribe los productos existentes (evita tocar `version` y auditoría en SQL): tras desplegar se corre la clasificación una vez (pendiente humano).
- Las coladas guardan su propia familia; cambiar la del producto no las altera.

## Consecuencias

La regla puede equivocarse: por eso es corregible, auditada y la lista "sin familia" fuerza la revisión.

## Cómo revertir

Ignorar `familia` (queda NULL) y retirar la validación de familia de la colada.
