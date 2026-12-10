# ADR 0067 — Corrección de toda la colada, solo del supervisor (v3.4, H7)

Estado: aceptada · Enmienda ADR 0057 (y deja sin efecto P52).

## Contexto

H7: la corrección de una colada cerrada solo cubría las piezas, y el administrador también podía pedirla (y aprobar la suya). El usuario pide que solo el supervisor la solicite y que cubra toda la colada: carga (kg en filas fijas), consumibles, piezas buenas y malas y observación. El administrador solo aprueba o rechaza; fuera del mes puede «Reabrir» la colada como acción aparte. `pour_charges` era inmutable (trigger) y tiene índice único `(pour_id, tipo, clave)`.

## Opciones consideradas

1. Borrar y reinsertar las cargas al aprobar: prohibido (sin `DELETE` de negocio).
2. Tabla nueva de cargas corregidas y vista: duplica lecturas en informes y en la colada.
3. Migración 0020 hacia adelante: `pour_charges.correccion_id`, `anulada` y `updated_at`; el trigger se angosta para permitir solo cambiar `cantidad`/`anulada` cuando la fila lleva una corrección **aprobada** de esa colada con el mismo instante (`updated_at`). Mismo patrón que los renglones corregidos.

## Decisión

Opción 3. `POST /pours/:id/corrections` exige `produccion.reportar` (solo supervisor); el cuerpo admite `renglones` (vacío = sin cambio), `cargas` y `observacion` opcionales. `antes_json`/`despues_json` pasan a ser objetos `{renglones, cargas, observacion}` (las filas viejas, arreglos, se leen como solo renglones). Al aprobar: cantidad distinta → `UPDATE`; carga que sobra → `anulada = 1`; carga nueva → `INSERT`; observación → `pours.observacion`. Cada cambio con su auditoría en el mismo batch. Lecturas e informes ignoran `anulada = 1`. Nuevo `POST /pours/:id/reopen` (`correcciones.registrar`) fija `pours.reabierta_at`; termina al decidir la corrección.

## Consecuencias

El administrador ya no solicita (antes 400/201 → ahora 403): corrección de una falla, matriz de permisos completada. Las tablets no envían correcciones por el outbox (requieren conexión), así que el contrato de sync no cambia.

## Cómo revertir

Quitar `requierePermiso('produccion.reportar')` de la ruta y la ruta `/reopen`; las columnas de 0020 pueden quedar sin uso (no se borran migraciones).
