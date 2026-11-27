# ADR 0048 — Etapa opcional de Ingeniería

- Estado: aceptado
- Fecha: 2026-11-27
- Fase: v2.2 (B3)
- Relacionadas: ADR 0030 y 0032 (rutas), 0033 (subórdenes), 0038 (AR-12, permisos por etapa).

## Contexto

Antes de fundir hace falta tener plano, modelo y molde. El cliente quiere seguirlo como una etapa más, opcional y primera de todas.

## Decisión

- Etapa `ingenieria`, **primera** de la ruta y opcional (el coordinador decide al crear la orden). Rutas: las 7 anteriores y las mismas 7 precedidas de `ingenieria` (14). No existe una ruta solo de Ingeniería.
- Es una etapa común: la registra el supervisor (`produccion.reportar`, mutación `etapa.reportar`, también sin conexión): `inicio`, `avance` con `fin` y novedades.
- Lista de verificación: `stage_reports.plano`, `modelo`, `molde` (0/1; solo en reportes de Ingeniería; cada avance repite el estado de los tres). **No se puede terminar (`fin`) sin los tres** (`INGENIERIA_INCOMPLETA`, en el servidor y por trigger).
- **No cuenta piezas**: sus `buenas` son 0. En `stage_balance`, Ingeniería tiene `entradas = cantidad` y, al terminar, `buenas = cantidad`; la etapa siguiente recibe entonces **la cantidad completa**. Mientras no termine, la siguiente tiene 0 entradas y no puede iniciar (R5).
- Una novedad en Ingeniería (p. ej. molde dañado) sigue el ciclo normal (bloquea el cierre mientras esté pendiente), con **cantidad 0** (no hay piezas que detener); por eso nunca crea suborden.
- Las subórdenes **nunca incluyen Ingeniería**: "reponer desde el inicio" arranca en la primera etapa productiva de la raíz (plano, modelo y molde ya existen).
- Migración `0015`: SQLite no permite cambiar un CHECK, así que se reconstruyen `route_steps`, `mfg_orders`, `stage_reports`, `stage_incidents` y `corrections` (procedimiento de la migración 0010) y se recrean la vista `stage_balance` y todos los triggers que los mencionan.

## Consecuencias

- Se revisó todo lo que asumía "fundición es la primera etapa": rutas, saldos, subórdenes, tablero, indicadores y pantallas.
- Sube `VERSION_CLIENTE` (etapa y campos nuevos en el tablero y el outbox).

## Cómo revertir

No crear órdenes con Ingeniería; las rutas anteriores siguen válidas. No se borran etapas ni datos.
