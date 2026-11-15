# ADR 0033 — Ciclo de la novedad, rechazos y subórdenes automáticas

- Estado: aceptado
- Fecha: 2026-11-15
- Fase: v2 (F0)
- Enmendado por: ADR 0038 (ajustes tras la revisión de arquitectura; prevalece donde difiera).
- Relacionadas: 0030, 0032, 0036.

## Contexto

Informan novedades los supervisores (en producción) y el coordinador (en la recepción) (R6). El administrador aprueba o rechaza todas; nadie aprueba una propia (R7). Un rechazo aprobado crea **automáticamente** una suborden ligada a la orden original por la cantidad rechazada; una suborden puede tener rechazos y generar subórdenes (R8). Supuestos 2 (la suborden arranca en la etapa del rechazo; "reponer desde fundición" la arranca en la primera etapa), 3 (una novedad rechazada vuelve a su autor; las piezas siguen detenidas) y 8 (foto opcional salvo los tipos que la exijan).

## Opciones consideradas

1. **Decisión en una tabla aparte e inmutable** (como `validations` del módulo de consumo). Más filas y más uniones en cada lectura.
2. **Decisión en la misma fila de la novedad**, con transiciones protegidas por triggers y la historia completa en `audit_log`. Menos tablas; la decisión es un UPDATE condicionado (`WHERE estado = 'pendiente'`) que sirve de principal para la suborden.

## Decisión

Se adopta la **opción 2** (`stage_incidents`, ADR 0030).

**Estados y transiciones** (trigger de transición; las columnas de la decisión no se pueden cambiar después):

```
pendiente ──aprobar (admin)──▶ aprobada        (terminal)
pendiente ──rechazar (admin)─▶ rechazada ──corregir (autor)──▶ corregida (terminal)
                                                     └─ crea una novedad nueva `pendiente` con corrige_a
```

- **Tipos de novedad** (`incident_types`): los crea y desactiva el supervisor (`tipos_novedad.gestionar`), con `exige_foto`. Hay un tipo de sistema, "Diferencia en recepción" (`sistema = 1`, sin foto obligatoria), que no se puede desactivar ni elegir a mano: lo usa la recepción. Si el tipo exige foto, la novedad debe declarar al menos una foto al crearse (la subida puede llegar después, como en la v1).
- **Cantidad**: piezas detenidas (entero ≥ 0). `cantidad = 0` es una novedad informativa (por ejemplo, una parada de máquina): también la decide el administrador, pero no detiene piezas ni crea suborden.
- **Aprobar** (`novedades.decidir`, solo `pendiente`, nunca la propia): en el mismo batch, el UPDATE a `aprobada` (principal, con marca), su auditoría y, si `cantidad > 0`, la **suborden** (`INSERT … SELECT … WHERE` la marca), con:
  - `parent_id` = la orden de la novedad, `raiz_id` = la raíz de esa orden, `origen_novedad_id` = la novedad (UNIQUE: imposible crear dos);
  - `cantidad` = la de la novedad; copia del producto y `fecha_entrega` de la orden padre;
  - `ruta` = el sufijo de la ruta del padre desde la etapa de la novedad (reproceso), o la ruta completa del padre si el administrador marca `reponer_desde_inicio` (supuesto 2). Una novedad de la etapa `recepcion` siempre repone desde el inicio (las piezas faltantes o dañadas al recibir hay que fabricarlas de nuevo);
  - `codigo` = `<código del padre>-S<n>`, con `n` = número de subórdenes del padre + 1, calculado en la misma sentencia.
- **Rechazar** (`novedades.decidir`, solo `pendiente`, nunca la propia, `motivo_decision` obligatorio de 5 a 500 caracteres): pasa a `rechazada`; las piezas siguen detenidas (cuentan en `detenidas`) y la orden no puede cerrarse (ADR 0036).
- **Corregir** (solo el autor, solo `rechazada`): en un batch, la nueva novedad `pendiente` con `corrige_a` (UNIQUE parcial: una sola corrección por novedad) y el UPDATE de la anterior a `corregida`. La corrección puede cambiar tipo, descripción, fotos y cantidad, siempre que la conservación se cumpla (si baja la cantidad, esas piezas vuelven a `en_proceso` de la etapa). La corrección se puede registrar sin conexión (ADR 0034).
- **Nadie aprueba lo propio**: el Worker responde `AUTOAPROBACION` y un trigger exige `decidida_por <> reportado_por` y que `decidida_por` sea un `admin` activo.

## Consecuencias

- La cola del administrador es `SELECT … WHERE estado = 'pendiente'` (índice parcial).
- La aprobación concurrente del mismo rechazo crea una sola suborden: el segundo UPDATE no aplica (409 `CONFLICTO`) y, aunque aplicara, el UNIQUE de `origen_novedad_id` revierte su batch. Hay prueba determinista con planes sobre el mismo estado.
- Un rechazo de la novedad no "libera" piezas: si las piezas estaban bien, el autor corrige la novedad con cantidad menor o el administrador registra una corrección (ADR 0037).

## Cómo revertir

Mover la decisión a una tabla aparte con una migración que copie `decidida_por`, `decidida_at`, `motivo_decision` y el estado; la suborden sigue ligada por `origen_novedad_id`.
