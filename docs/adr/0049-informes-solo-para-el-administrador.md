# ADR 0049 — Informes e indicadores solo para el administrador

- Estado: aceptado
- Fecha: 2026-11-27
- Fase: v2.2 (B4)
- Reemplaza en parte: ADR 0031 (matriz de permisos) y ADR 0039 (indicadores).

## Contexto

Los informes (eficiencia, coladas, toneladas, rechazos, exportación CSV) deben verlos solo el administrador.

## Decisión

`indicadores.ver` pasa a ser solo del rol `admin`. Todas las rutas de informes (`/indicators/*`, `/reports/*` y las exportaciones) lo exigen **en el servidor**, no solo en el menú. El coordinador conserva sus pantallas de trabajo (órdenes, tablero de etapas, saldos por orden, productos e importación, órdenes de compra, recepción y asignaciones) y la auditoría (P34). El supervisor sigue sin informes. La matriz ruta × rol y sus pruebas se actualizan.

## Consecuencias

El coordinador deja de ver la pantalla de indicadores de la v2.

## Cómo revertir

Devolver `indicadores.ver` al coordinador en `permisos.ts`.
