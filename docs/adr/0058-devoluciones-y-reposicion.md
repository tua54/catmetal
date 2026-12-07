# ADR 0058 — Devoluciones del cliente y órdenes de reposición

Estado: aceptado · v3

## Contexto
Una devolución con orden de compra obligatoria genera una orden de reposición marcada como devolución; el costo de reposición no se cobra.

## Opciones consideradas
1) Solo una nota. 2) Tabla `customer_returns` con tope de lo entregado y línea del requerimiento tipo `devolucion`.

## Decisión
Opción 2. Tope: devuelto ≤ entregado − ya devuelto, comprobado por trigger (carrera segura). La orden de compra cerrada pasa a abierta ("en reposición" se deriva). La devolución mal registrada se anula con motivo, sin borrar. La evidencia opcional reutiliza el mecanismo de PDF/foto en una ronda posterior (ver preguntas abiertas).

## Consecuencias
Cobertura de evidencia diferida.

## Cómo revertir
Anular las devoluciones.
