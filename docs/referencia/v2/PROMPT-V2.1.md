MISIÓN: CATMETAL v2.1 — AJUSTES TRAS LAS PRUEBAS DEL USUARIO (sesión autónoma)

Eres el arquitecto y orquestador. Trabajas de forma autónoma hasta terminar, sin pedir aclaraciones: ante una duda decides con el criterio de CLAUDE.md, lo registras (ADR o docs/preguntas-abiertas.md) y sigues.

## 0. Arranque
1. Base: la v2 está terminada en la rama feat/v2-produccion-etapas (tag v2.0.0-rc1, informe docs/INFORME-V2.md). Sigue en esa misma rama. Nada de commits en main.
2. Lee: este archivo, CLAUDE.md (incluido el modo eficiente), docs/INFORME-V2.md, docs/progreso.md, docs/manual-usuario.md.
3. Actualiza la sección de misión de CLAUDE.md para la v2.1 (archivo final docs/INFORME-V2.1.md); conserva intactas las reglas inviolables, los gates y el modo eficiente.
4. Commit: chore: iniciar ajustes v2.1 (Fase: v2.1 · Tarea: C0 · Agente: orquestador).

## 1. Ajustes pedidos por el usuario tras probar la v2 en local
Regla de negocio reafirmada por el usuario: las piezas buenas SIEMPRE siguen a la siguiente etapa, en cualquier estado, aunque haya piezas con novedad.

### A1 (defecto) Cerrar una etapa sin piezas en proceso
Escenario real: orden PRUEBA-1, 1000 piezas, ruta fundición → mecanizado → alistamiento. Fundición y mecanizado terminadas con 1000 buenas. En alistamiento el supervisor reportó 900 buenas y 100 con novedad; el administrador aprobó y se creó la suborden PRUEBA-1-S1. Resultado: las 900 llegaron a recepción (entradas 900, pendiente del coordinador), pero alistamiento quedó "En proceso" con en proceso 0, y el supervisor no puede cerrarla: si registra una entrega de 900 con "Última entrega (fin)" recibe "Las piezas no cuadran… Disponible: 0".
Corrige:
- El supervisor puede marcar el fin de una etapa sin entregar piezas cuando no le quedan en proceso (acción "Terminar etapa", o entrega de 0 con fin permitida). Si el reporte con novedad ya deja en proceso = 0, ofrece marcar fin en ese mismo reporte.
- El formulario de entrega muestra el disponible real y no permite enviar más de lo disponible; el mensaje de error dice en lenguaje claro dónde están las piezas (por ejemplo, "Las 900 buenas ya pasaron a recepción").
- En la orden original, las piezas cuya novedad fue aprobada no se muestran como "Detenidas" sino como "En suborden PRUEBA-1-S1" (con enlace), y la orden original indica que espera a su suborden.
- Evidencia adicional: después, el coordinador registró la recepción de las 900 y "Recepción" quedó Terminada (entradas 900, buenas 900), mientras "Alistamiento" sigue "En proceso" con 100 "Detenidas" y en proceso 0. Una etapa con en proceso 0 cuyas detenidas ya pasaron a una suborden aprobada debe poder quedar Terminada (o mostrarse como "Terminada · 100 en suborden"); no debe verse "En proceso" detrás de una etapa siguiente ya terminada.
- Prueba de regresión primero (API y E2E) con la novedad en la ÚLTIMA etapa de la ruta y también en la primera; luego la corrección.

### A2 (confirmado, sin cambios) Etapa de inicio de la suborden
El usuario confirmó que en la prueba eligió "Reponer desde el inicio", así que la suborden PRUEBA-1-S1 arrancó en fundición correctamente. No es un defecto: no cambies este comportamiento. Solo marca A2 como "confirmado por el usuario" en el informe.

### A3 (nuevo) Supervisor responsable, solo informativo (decisión del usuario: opción C)
- El coordinador de logística (y el administrador) puede indicar un supervisor responsable opcional por orden de producción al crearla o después, y reasignarlo. Cada cambio queda auditado.
- Es solo informativo: se muestra en el tablero del supervisor, en la orden y en los reportes/indicadores (filtro por responsable). CUALQUIER supervisor sigue pudiendo reportar cualquier etapa (R3 no cambia).
- El tablero del supervisor puede filtrar "Mis órdenes" (donde soy responsable) y "Todas".
- Migración nueva hacia adelante, contrato en packages/shared, ADR breve.

### A4 (decisión del usuario) Ocultar el módulo de consumo de materia prima de la v1
- Quítalo de los menús y de las rutas de la PWA para todos los roles (supervisor, coordinador y administrador).
- No borres código, datos, tablas ni pruebas de negocio: deja el módulo detrás de un interruptor de configuración apagado por defecto (por ejemplo, vars de wrangler.jsonc o settings), documentado, para poder reactivarlo.
- Las rutas API del módulo pueden quedar, pero con el interruptor apagado responden como no disponibles; registra la decisión en un ADR y en docs/desviaciones.md.
- Ajusta las pruebas y E2E que dependían de verlo en el menú (sin debilitar aserciones de otros flujos).

### A5 (nuevo, pedido por el usuario) Cierre automático de la orden de compra
El usuario asignó piezas recibidas a una orden de compra de cliente y pide que, cuando la orden de compra tenga asignado todo lo que pidió el cliente, pase sola a estado cerrada.
- Estados visibles de la orden de compra: Abierta (sin asignaciones), Parcial (con asignaciones, pero falta cantidad en alguna línea) y Cerrada.
- Se cierra automáticamente cuando todas sus líneas tienen asignada exactamente la cantidad pedida, en el mismo db.batch() de la asignación que la completa, con su fila de auditoría.
- Nunca se asigna más de lo pedido por línea (además del tope de lo recibido que ya existe).
- Una orden de compra cerrada no acepta más asignaciones (error claro en español).
- Si una corrección auditada del administrador reduce una asignación y vuelve a faltar cantidad, la orden de compra se reabre sola (Parcial), también auditado.
- Muestra el estado en la lista y en el detalle de órdenes de compra, con filtro por estado, y en los indicadores de avance por orden de compra.
- Concurrencia: dos asignaciones simultáneas que completan la misma línea no pueden pasarse de la cantidad pedida ni dejar la orden en un estado incoherente (prueba determinista).
- Migración hacia adelante si hace falta, contrato en packages/shared, ADR breve. Pruebas de regresión primero.

### A6 (decisión del usuario) PDF obligatorio en la orden de compra
- No se puede crear una orden de compra sin su PDF adjunto: validación en el servidor (que es la que manda) y en el formulario, con mensaje claro en español. Se mantienen las validaciones actuales de tipo y tamaño del PDF.
- Órdenes de compra ya existentes sin PDF (por ejemplo, datos locales de prueba): se marcan "Falta PDF" en la lista y el detalle, con la acción "Adjuntar PDF" para el coordinador (auditada). No admiten asignaciones hasta tener su PDF.
- Actualiza el seed v2 para que todas sus órdenes de compra tengan PDF de muestra.
- Pruebas de regresión primero (API y E2E).

## 2. Cierre
- Gates del modo eficiente; al final: suite completa, E2E completos, format:check, pnpm audit --prod, Lighthouse ≥ 90 y 20 repeticiones de concurrencia.
- Actualiza docs/manual-usuario.md (cerrar etapa, suborden, responsable, módulo oculto) y docs/despliegue.md si hay migración nueva.
- docs/INFORME-V2.1.md: resumen; tabla A1–A6 con estado, commit, prueba y ADR; migraciones; gates con números; pendientes humanos.
- Commit final "docs: informe de la v2.1" y tag local v2.1.0-rc1. No hagas push. Termina.
