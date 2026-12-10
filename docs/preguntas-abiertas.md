# Preguntas abiertas

Cada pregunta lleva el **supuesto aplicado** mientras el cliente no responda. Los supuestos son los más conservadores posibles: no perder datos de planta y no dar más permisos de los necesarios.

## De la especificación (sección 12)

| # | Pregunta | Supuesto aplicado en la v1 |
|---|---|---|
| P1 | S9: ¿qué pasa si solo hay un jefe y él registra consumos? ¿Puede el admin validar en ese caso? | El admin **no** valida (tabla de permisos). El consumo queda pendiente hasta que lo valide otro jefe. La cola del jefe lo muestra como "Registrado por usted: requiere otro jefe". |
| P2 | S10: ¿cómo se corrige un consumo ya aprobado que resultó erróneo? | No se corrige en la v1. El servidor rechaza `corrige_a` que apunte a un consumo que no esté `rechazado` (código `CORRECCION_INVALIDA`). |
| P3 | ¿El jefe puede editar sus propios consumos pendientes? | No (la tabla de permisos dice ❌). Responde `PERMISO_DENEGADO`. |
| P4 | S11: ¿hay otras conversiones de unidades necesarias, por ejemplo densidades l↔kg para resinas? | Solo `kg↔g` y `l↔ml`. Cualquier otra combinación con el plan responde `UNIDAD_INCOMPATIBLE`. |
| P5 | ¿Cuántas tablets y usuarios hay por turno? ¿Las tablets se comparten entre turnos? | Se asume tablet compartida entre turnos (el caso más exigente) y se implementan las reglas de la sección 5. |
| P6 | ¿Se requiere firma o PIN adicional para que el jefe apruebe? | No. Se pide una confirmación en pantalla y se registra en auditoría con usuario, dispositivo y hora. |
| P7 | Retención de datos personales y de evidencias (Ley 1581 de 2012). | No se borra nada desde la app (regla de trazabilidad). Los backups en R2 se retienen 90 días. La retención de evidencias y datos personales queda pendiente de definición del cliente; ver `docs/despliegue.md`. |
| P8 | ¿Se deben importar órdenes o materiales desde un ERP existente? | No en la v1. Se crean desde la app (admin y jefe). |

## Detectadas por el orquestador

| # | Pregunta | Supuesto aplicado en la v1 |
|---|---|---|
| P9 | ¿Un supervisor ve los consumos de otros supervisores en la misma orden? | Sí, en lectura, para las órdenes que tiene asignadas (lo necesita para ver planeado vs consumido). Solo edita los suyos pendientes. La auditoría detallada solo de lo propio. |
| P10 | ¿Qué pasa con un consumo de un material que no está en el plan de la orden? | Se acepta (no se pierde el dato de planta), sin comparación con el plan: `cantidad_en_unidad_plan` = `cantidad` en la unidad del material, y se marca `requiere_novedad = 1` para que se justifique. |
| P11 | ¿La tolerancia es global o por material/orden? | Global (`settings.tolerancia_pct`), como dice S7. |
| P12 | ¿El jefe puede registrar consumos en cualquier orden o solo en las que supervisa? | En cualquier orden en proceso (la tabla de permisos dice ✅ sin restricción). |
| P13 | ¿Puede un supervisor registrar consumos en una orden `planeada` (no iniciada)? | No: responde `ORDEN_NO_EN_PROCESO`. Las órdenes `finalizada` o `cancelada` sí aceptan registro tardío (regla de conflicto de la sección 6). |
| P14 | ¿Cuántas evidencias por novedad? | Hasta 5 fotos por novedad, 5 MB cada una. |
| P15 | ¿Se puede agregar una novedad a un consumo que ya tiene una? | Sí, se permiten varias novedades por consumo (la tabla `incidents` lo admite). Para aprobar basta con al menos una. |
| P16 | ¿Las órdenes canceladas se pueden reabrir? | No en la v1. No hay endpoint para cancelar en la spec: se añade `POST /orders/:id/cancel` (jefe/admin) solo si se necesita; por ahora no se expone. |
| P17 | Política de contraseñas. | Mínimo 10 caracteres. Sin reglas de composición (NIST SP 800-63B). |
| P18 | ¿Cómo escriben los operarios las cantidades: "1.234" es mil doscientos treinta y cuatro o uno coma dos tres cuatro? | Un único separador que aparece una vez es decimal ("1.234" = 1,234; "125,5" = 125,5). Si aparecen los dos, el último es el decimal. La pantalla de registro muestra la cantidad interpretada antes de guardar. |
| P19 | ¿Cuántas veces se puede corregir un consumo rechazado? | Una sola corrección por consumo rechazado (índice único parcial en `corrige_a`). Si la corrección también se rechaza, se corrige la corrección. |
| P20 | ¿Todos los materiales tienen lote? (p. ej. arena a granel). | `lote` es obligatorio (1–64 caracteres). Si un material no tiene lote, el operario escribe "SIN LOTE". Pendiente de confirmar con el cliente antes de relajar la regla. |
| P21 | ¿Las fotos del iPad (HEIC) se aceptan? | El servidor solo acepta JPEG, PNG y WebP. La PWA recomprime siempre a JPEG o WebP con `browser-image-compression` antes de guardar. |
| P22 | ¿Un supervisor al que le quitan la orden puede seguir editando sus consumos pendientes o justificando novedades de esa orden? | Sí, sobre lo suyo (ADR 0005 regla 2): no se pierden datos de planta. No puede registrar consumos nuevos en esa orden. |
| P23 | ¿Puede el mismo jefe registrar la novedad que exige la tolerancia (S7) y luego aprobar ese consumo? (revisión de seguridad H-09) | Sí en la v1 (la spec permite al jefe registrar novedades y aprobar consumos ajenos); queda en la auditoría. Si el cliente quiere separación de funciones, se exige que la novedad la registre alguien distinto del validador. |
| P24 | Si un supervisor registra offline y, antes de que la tablet sincronice, el jefe lo desasigna de la orden o se desactiva el material, ¿se acepta el consumo? (revisión de la Fase 3, M3) | Supuesto actual (conservador con la autorización): se **rechaza** con `NO_ENCONTRADO`/`MATERIAL_INACTIVO`, el dato queda visible en la tablet con su motivo y guardado en `sync_mutations.payload_json`. Alternativa a decidir por el cliente: aceptarlo como registro tardío si la desasignación o desactivación es posterior a `client_created_at` (con el riesgo de que el reloj del cliente es manipulable). |
| P25 | ¿Se quiere CAPTCHA o un segundo factor para los admin y jefes? (correcciones v1.1, M1) | Supuesto actual: no. El tope global de la ADR 0018 acota las adivinanzas a 20 por 15 min por cuenta desde orígenes desconocidos, unas 1.920 al día, con PBKDF2 de 100.000 iteraciones y mínimo 10 caracteres (P17). Si el cliente lo pide, se agrega un segundo factor para los roles admin y jefe. |
| P26 | Restaurar desde R2 (M4, ADR 0021): ¿qué se hace con las mutaciones rechazadas por un estado posterior al corte? | La restauración las lista en `rechazos_tras_el_corte` (mutation_id, usuario, tipo, código). Supuesto: una persona las revisa y, si corresponde, pide al supervisor que vuelva a registrar. El cliente no reenvía lo que ya recibió como rechazado, pero el dato sigue en su outbox. |
| P27 | Supuestos de la restauración (M4) | (a) No hay backups de producción en `formato: 1` (la v1 no se desplegó), y el script los rechaza. (b) Cada escritura auditada pone en `datos_antes` todas las columnas que cambia; la verificación V4 lo comprueba en las tablas revertibles. (c) Todas las lecturas del backup van a la primaria de D1, sin Sessions API ni réplicas de lectura. |

## Sesión v2 (seguimiento de producción por etapas, 2026-11-15)

Supuestos del documento del cliente (`docs/referencia/v2/requisitos-cliente.md`) aún sin marca "Aprobado" o "Corregir". Se diseñaron para que cambiarlos sea barato (ADR indicado).

| # | Pregunta | Supuesto aplicado en la v2 | Dónde se cambia |
|---|---|---|---|
| S2 | ¿Por qué etapas pasa la suborden? | Desde la etapa del rechazo (reproceso); con "reponer desde fundición", la ruta completa de la orden. | ADR 0033; `dominio` de decisiones |
| S3 | ¿Qué pasa si el administrador rechaza una novedad? | Vuelve a su autor para corregirla; las piezas siguen detenidas y la orden no cierra. | ADR 0033 |
| S4 | ¿Entregas parciales? | Sí; la etapa siguiente inicia con lo ya entregado. | ADR 0032 |
| S5 | ¿Cómo se asigna a órdenes de compra? | Por cantidades, repartiendo entre varias, sin pasar de lo recibido ni de lo pedido en la línea. | ADR 0037 |
| S6 | ¿Recepción con menos piezas? | La diferencia se registra como novedad "Diferencia en recepción" para el administrador. | ADR 0032 |
| S7 | ¿Quién cierra la orden? | El sistema, cuando ella y sus subórdenes están completas. | ADR 0036 |
| S8 | ¿Foto obligatoria? | Opcional, salvo los tipos de novedad marcados "exige foto". | ADR 0033 |
| S10 | ¿Qué indicadores? | % de piezas buenas por etapa, producto y supervisor; rechazos por tipo; tiempo por etapa; cumplimiento de la fecha de entrega; avance por orden y por orden de compra. | F6 |

Supuestos adicionales del orquestador:

| # | Pregunta | Supuesto aplicado en la v2 |
|---|---|---|
| P28 | ¿Existen novedades sin piezas (p. ej., una parada de máquina)? | Sí: novedad con cantidad 0. La decide el administrador igual, pero no detiene piezas ni crea suborden. |
| P29 | Rechazo aprobado en la recepción (faltantes o daño al recibir): ¿por dónde pasa la suborden? | Siempre desde la primera etapa de la ruta (hay que fabricar las piezas de nuevo). |
| P30 | ¿Se pueden cancelar órdenes de producción? | No en la v2 (no se pidió). Una orden mal creada se corrige (cantidad o fecha) por el administrador. |
| P31 | ¿Se puede corregir una orden ya cerrada? | No: las correcciones de cantidades y de fecha solo aplican a órdenes abiertas. Las asignaciones a órdenes de compra sí se corrigen después del cierre. |
| P32 | Al corregir una novedad rechazada, ¿el autor puede cambiar la cantidad? | Sí, si la conservación se cumple; si la baja, esas piezas vuelven a "en proceso" en la etapa. |
| P33 | ¿El supervisor ve los indicadores de eficiencia? | No en la v2: los ven el coordinador y el administrador. |
| P34 | ¿El coordinador ve el historial completo (auditoría)? | Sí, como el antiguo jefe, para analizar rechazos. |
| P35 | ¿Quién valida los consumos de materia prima ahora que no hay jefe? | El administrador (aprueba todas las novedades); los registra el supervisor. |
| P36 | ¿Una etapa puede iniciar con 1 pieza entregada? | Sí: basta con que la anterior haya entregado al menos una pieza (R5). |
| P37 | ¿La hora del evento de etapa es la del dispositivo o la del servidor? | La del dispositivo (`client_created_at`), porque se registra offline; el servidor guarda además la de recepción y marca la diferencia con `alerta_reloj` en la auditoría. |
| P38 | Piezas perdidas o desechadas que el cliente acepta no reponer: ¿se puede aprobar el rechazo sin crear suborden? (AR-09) | No en la v2: todo rechazo aprobado con piezas crea su suborden (R8). El diseño deja preparado un indicador `genera_suborden` para cuando el cliente lo confirme. |
| P39 | Si el autor de una novedad rechazada ya no puede corregirla (desactivado o ausente), ¿quién la cierra? (AR-09) | El administrador, con una corrección auditada que la pasa a `corregida` y deja su cantidad en 0 (las piezas vuelven a "en proceso"). |
| P40 | Orden de compra con el PDF declarado pero aún sin subir (la subida falló y se reintenta): ¿admite asignaciones? (v2.1, A6) | Sí: se exige el PDF **declarado**, no el subido; la subida es el paso siguiente del mismo formulario y se reintenta desde el detalle. Confirmar si debe bloquearse hasta que el archivo esté en el servidor. |
| P41 | Las órdenes de compra anteriores a la v2.1 que ya tenían todo asignado, ¿se cierran solas? (A5) | No: el cierre es el efecto de una asignación o de una corrección. Quedan "Abierta/Parcial" hasta el siguiente cambio; si se quiere, el equipo las cierra con un script. |
| P42 | Una novedad aprobada, ¿en la orden original se muestra "En suborden" aunque la suborden aún no empiece? (A1) | Sí: las piezas de novedades aprobadas se muestran como "en suborden" (con enlace a la suborden) y no como "detenidas". |
| P43 | Una etapa con 0 piezas en proceso cuya etapa siguiente ya terminó, ¿se muestra Terminada? (A1) | Sí, es un estado derivado; el supervisor igual puede marcar el fin con "Terminar etapa" (entrega de 0 con fin). |
| P44 | Cambiar el vínculo con la orden de compra de una orden raíz, ¿cambia sus subórdenes ya creadas? (v2.2, ADR 0047) | No: cada suborden conserva el suyo; el administrador las corrige una a una si hace falta. |
| P45 | "Kg fundidos" para el % de rechazo: ¿bruto o neto? (v2.2) | El bruto repartido por orden (metal cargado al horno). |
| P46 | Una novedad de Ingeniería, ¿detiene piezas? (ADR 0048) | No: siempre 0 piezas; nunca crea suborden. |
| P47 | Productos existentes sin familia al desplegar (ADR 0046) | La migración no los toca; el coordinador corre "Clasificar automáticamente" una vez y completa a mano los que queden. |
| P48 | Producción del mes: ¿por fecha de la colada? | Sí, hora de Bogotá. Sin metas ni eficiencia esperada. |
| P49 | Una colada con eficiencia fuera de 30 %–95 % | Aviso, no bloqueo. |

## v3 (la colada como centro)

| # | Pregunta | Supuesto aplicado |
|---|---|---|
| P50 | Fecha de entrega y prioridad de una línea creada desde una orden de compra | Fecha de la línea, o fecha de envío, o fecha de la OC + 30 días; prioridad 2. |
| P51 | «En reposición» de una línea de devolución | Se muestra como parcial. |
| P52 | ¿El administrador puede pedir y aprobar su propia corrección de colada? | ~~Sí~~ **v3.4 (H7, ADR 0067): No.** Solo el supervisor la pide; el administrador aprueba o rechaza y, fuera del mes, «Reabre». |
| P53 | Una colada devuelta por el coordinador | El supervisor edita solo los renglones; las cargas no cambian. |
| P54 | Costo de una reposición | El costo vigente en la fecha de la asignación. |
| P55 | Excel del consolidado y del requerimiento | Exportación en el cliente (sin generador en el servidor). |
| P56 | Cierre automático de coladas | Al terminar el día en Bogotá, en el cron de las 03:00. v3.4 (H9, ADR 0066): una colada sin piezas NO se cierra sola; queda abierta y marcada. Sin piezas, el supervisor la cierra como «Colada sin piezas buenas» con observación. |
| P57 | v3.4 (H5-bis): ¿«Qué se produjo» muestra solo las órdenes activas (impresas) o todas las pendientes? | Todas las pendientes no anuladas (nuevas y activas), las mismas del consolidado «Qué producir»: así el supervisor ve en la colada lo mismo que en su inicio. El descuento a las líneas sigue automático. |
| P58 | v3.4 (H6, G7): ¿dónde quedan los interruptores de etapas, «Productos sin clase» y «Pendientes»? | Interruptores: en Configuración del administrador (salen del informe). «Productos sin clase»: botón dentro de Productos. «Pendientes» del coordinador: dentro de su Tablero, con el indicador del día (ADR 0068). |
