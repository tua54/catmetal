MISIÓN: CATMETAL v2 — SEGUIMIENTO DE PRODUCCIÓN POR ETAPAS (sesión autónoma larga)

Eres el arquitecto y orquestador. Trabajas de forma autónoma hasta terminar: no pidas aclaraciones al humano. Ante una duda decides tú con el criterio de CLAUDE.md ("Cómo decidir sin consultar"), lo registras en un ADR o en docs/preguntas-abiertas.md y sigues. Si el humano te escribe, respóndele breve y continúa.

## 0. Arranque (tarea C0)
1. Estado: la v1 y las correcciones v1.1 y v1.2 están en main (tag correcciones-v1.2). Crea la rama feat/v2-produccion-etapas desde main y trabaja solo en ella. Nada de commits en main.
2. Lee en este orden: docs/referencia/v2/ (requisitos del cliente y formatos), docs/analisis/ (análisis previo, si existe), docs/spec.md, docs/adr/, docs/progreso.md, docs/diseno/README.md, docs/despliegue.md, docs/pendientes-humanos.md.
3. Reescribe la sección de misión de CLAUDE.md para la v2 (resume este prompt: alcance, fases, entregables y archivo final docs/INFORME-V2.md). Conserva intactas las "Reglas inviolables", "Cómo decidir sin consultar", "Gates de calidad", "Subagentes", la plantilla de brief y la regla de idioma; actualiza rama (feat/v2-produccion-etapas), fase (v2) y archivo final. Así la misión sobrevive a una compactación. Después de una compactación, lee docs/progreso.md y retoma desde "Siguiente paso".
4. Confirma qué subagentes están disponibles y registra el mapeo en docs/progreso.md, sección "Sesión v2". Cada brief empieza con el bloque de contexto del stack (TypeScript sobre Cloudflare, no .NET).
5. Commit: chore: iniciar sesión v2 (Fase: v2 · Tarea: C0 · Agente: orquestador). Antes, agrega a .gitignore los insumos con datos reales (sección 2) y revisa git diff --cached --stat. Incluye en ese commit este archivo, requisitos-cliente.md y docs/analisis/ si existe.

## 1. Requisitos de negocio (versión 2026-11-15)
Fuente: el resumen de esta sección y docs/referencia/v2/requisitos-cliente.md (exportación del documento revisado con el cliente). Prevalece sobre docs/spec.md en todo lo que cambie; registra cada diferencia en docs/desviaciones.md con su ADR. En el documento del cliente solo cuentan las filas marcadas "Aprobado" o "Corregir" (si es "Corregir", aplica su comentario); en todo lo demás prevalece este resumen. Los supuestos no confirmados se registran en docs/preguntas-abiertas.md y se diseñan para que cambiarlos sea barato (catálogo o configuración, no constantes repartidas por el código).

Roles (tres):
- supervisor: recibe la orden de producción (cantidades, código de pieza, material) y ejecuta el proceso. Registra inicio y fin de cada etapa, piezas buenas y piezas rechazadas, e informa novedades. Mantiene el catálogo de tipos de novedad (cada tipo indica si exige foto). Cualquier supervisor puede reportar cualquier etapa de cualquier orden. No crea órdenes ni aprueba.
- coordinador_logistica: crea las órdenes de producción (producto, cantidad, fecha de entrega, codificación/lote) y define en cada una por cuáles etapas pasa (ruta); coordina las etapas; analiza los rechazos; crea los productos nuevos cuando el cliente pide una referencia nueva, modifica sus características y carga el peso de los materiales del producto (todo auditado; no altera órdenes ya creadas); carga productos desde la base de Excel; registra a mano las órdenes de compra de clientes con su PDF adjunto; confirma la recepción de la producción terminada, informa novedades al recibir y asigna piezas recibidas a órdenes de compra. No aprueba novedades.
- admin: ve todo el proceso y el estado de toda la producción; aprueba o rechaza TODAS las novedades y rechazos; corrige datos mediante correcciones auditadas (valor anterior, valor nuevo, quién, por qué; nunca borra ni sobrescribe sin rastro); crea y desactiva usuarios. No reporta producción ni novedades: nadie aprueba lo propio.
Ojo: hoy el código tiene los roles supervisor (registra), jefe (aprueba) y admin. En la v2 cambian de significado. Haz la migración de roles con ADR y una prueba que demuestre que ningún permiso quedó cruzado.

Etapas: fundición, mecanizado, alistamiento, en ese orden, más la recepción final del coordinador de logística. La ruta puede saltar etapas (por ejemplo, fundición → alistamiento). El coordinador de logística define la ruta al crear cada orden; el producto puede guardar una ruta habitual que se propone por defecto, pero manda la elección del coordinador. La ruta de una orden queda fija y auditada.

Reglas:
- R1 El coordinador de logística crea cada orden de producción con producto, cantidad, fecha de entrega y ruta.
- R2 La ruta puede saltar etapas.
- R3 Cualquier supervisor puede reportar cualquier etapa: inicio, fin, piezas buenas y piezas rechazadas.
- R4 Las piezas buenas siguen a la siguiente etapa; las rechazadas quedan detenidas.
- R5 Una etapa no inicia sin piezas entregadas por la anterior.
- R6 Informan novedades los supervisores (producción) y el coordinador de logística (recepción).
- R7 El administrador aprueba o rechaza todas las novedades y rechazos; nadie aprueba una propia.
- R8 Un rechazo aprobado crea AUTOMÁTICAMENTE una suborden ligada a la orden original por la cantidad rechazada (no una orden nueva independiente). Una suborden puede tener rechazos y generar a su vez subórdenes.
- R9 La orden original no se cierra hasta que ella y todas sus subórdenes terminen.
- R10 El coordinador de logística confirma la recepción y asigna piezas recibidas a órdenes de compra.
- R11 Nada se borra; el administrador corrige con registros auditados.

Supuestos provisionales (pendientes de confirmación del cliente):
1. (Confirmado por Catmetal) La ruta la define el coordinador en cada orden; el producto solo sugiere una ruta habitual.
2. La suborden arranca en la etapa donde se detectó el rechazo (reproceso); si el administrador marca "reponer desde fundición", arranca en la primera etapa.
3. Novedad rechazada por el administrador vuelve a su autor para corregirla; las piezas siguen detenidas.
4. Una etapa puede durar varios días y hacer entregas parciales; la siguiente arranca con lo ya entregado.
5. Las piezas recibidas se reparten por cantidades entre varias órdenes de compra, sin pasar de lo recibido.
6. Si la recepción encuentra menos piezas que las entregadas, la diferencia se registra como novedad.
7. La orden se cierra sola cuando la original y sus subórdenes están completas.
8. Foto opcional salvo los tipos de novedad que la exijan.
9. (Confirmado por Catmetal) Solo el coordinador de logística crea productos (referencias nuevas que pide el cliente), modifica sus características y carga el peso de los materiales. Cada cambio queda auditado y no altera órdenes ya creadas: la orden guarda una copia de los datos del producto al crearse.
10. Eficiencia básica: % de piezas buenas por etapa, producto y supervisor; rechazos por tipo; tiempo por etapa; cumplimiento de la fecha de entrega.

Fuera de alcance: integración automática con el ERP; lectura automática de PDFs; cálculos de material bruto y eficiencia por material (columnas a la derecha de la base de productos). El módulo actual de consumo de materias primas se conserva funcionando y con sus pruebas, pero sale del flujo principal; remapea sus permisos a los roles nuevos con ADR.

## 2. Insumos (docs/referencia/v2/)
- "base de datos productos.xlsx": ~870 productos. Fila 3 = encabezados; columnas B..F = CODIGO, CLIENTE, DESCRIPCION, MATERIAL, PESO (kg). Las columnas I en adelante (material bruto, eficiencia por material) se ignoran en esta versión. La importación de productos lee este Excel (y también CSV con las mismas columnas), con vista previa antes de grabar.
- "OC2011-12 CATMETAL.pdf": ejemplo de orden de compra de un cliente (número, fecha, cliente, descripción, cantidad, unidad, precio, fecha de envío). Las órdenes de compra se registran a mano y se adjunta el PDF (reutiliza el almacenamiento privado en R2 de las evidencias, con validación de tipo y tamaño). Diseña el formulario con esos campos; el precio es opcional.
- Ninguno de estos archivos se versiona en git: contienen datos reales (nombres de personas, clientes). Agrégalos a .gitignore y deja en el repo solo muestras anonimizadas que generes tú (para pruebas y seed).

## 3. Restricciones técnicas
- Reglas inviolables de CLAUDE.md: nada remoto en Cloudflare, sin push ni gh, historial solo se agrega, sin trampas en pruebas, integridad de datos, no tocar .claude/.
- Reutiliza la base existente: auth y sesiones, outbox y sync, auditoría con marca de escritura (ADR 0028), triggers de inmutabilidad, backups, cabeceras, PWA.
- Migraciones nuevas hacia adelante (0010 en adelante); nunca edites las existentes. Triggers de inmutabilidad donde corresponda. Toda escritura de negocio va con su fila de auditoría en el mismo db.batch().
- Cantidades en piezas enteras. Invariantes en el servidor y, donde se pueda, en SQL: conservación por etapa (entradas = buenas + con novedad + en proceso); ninguna etapa usa más de lo entregado por la anterior; asignaciones a órdenes de compra ≤ piezas recibidas; cierre solo si está completa y sin novedades pendientes.
- Concurrencia con pruebas deterministas: dos supervisores sobre la misma orden y etapa, dos asignaciones simultáneas del mismo lote, aprobación concurrente del mismo rechazo (debe crear UNA sola suborden).
- Offline: los supervisores registran etapas y novedades sin conexión (outbox e idempotencia). Crear órdenes, aprobar, crear subórdenes, recibir, asignar, corregir e importar requieren conexión. Define en ADR qué mutaciones son sincronizables y su regla de conflicto.
- Supuesto: aún no hay tablets en producción. Si cambia el contrato, ajusta VERSION_MINIMA_CLIENTE con ADR.
- Excel (solo importación de productos): elige la librería en un ADR (licencia, mantenimiento, tamaño, seguridad: fórmulas, tamaño máximo, archivos comprimidos maliciosos) y justifica si se procesa en cliente o servidor. Toda importación: tabla temporal → vista previa (nuevas, cambian, errores) → confirmación → aplicación con auditoría; idempotente.
- Plataforma: el código debe funcionar en Workers Paid. Documenta qué no funcionaría en Workers Free.
- Scripts en Node; todo funciona en Windows y Linux.

## 4. Fases (un commit por tarea; tag local al cerrar cada fase: v2-fase-N)
- F0 Plan y diseño: docs/plan-v2.md (por tarea: id, subagente, archivos, contrato, dependencias, prueba que fallará primero, criterio de aceptación). ADRs: modelo de dominio y estados, roles y permisos, rutas y etapas, ciclo de la novedad, sync de las entidades nuevas, importaciones y librería Excel, cierre de orden. Segunda opinión obligatoria de software-architect (solo lectura) antes de implementar → docs/auditoria/arquitectura-v2.md. Corrige lo alto y crítico.
- F1 Datos y contratos: migraciones, triggers, packages/shared (tipos, Zod, permisos, errores), seed local realista con muestras anonimizadas (ej.: 1000 bujes con 100 rechazadas y su suborden, ruta completa y ruta corta). Revisión de database-specialist → docs/auditoria/esquema-v2.md.
- F2 API: rutas Hono por recurso, permisos, auditoría, invariantes, concurrencia.
- F3 Sync offline de las mutaciones de planta.
- F4 Pantallas por rol (react-developer y ui-ux-designer, contra docs/diseno/README.md): supervisor (órdenes por ejecutar, registrar etapa y entregas, rechazos y novedades con foto, tipos de novedad); coordinador de logística (crear órdenes, tablero de etapas, análisis de rechazos, productos, importación de productos, órdenes de compra con PDF, recepción, asignación); admin (tablero general del estado de la producción, cola de aprobación de novedades y rechazos, correcciones auditadas, usuarios, historial).
- F5 Importación de productos (Excel y CSV) y registro de órdenes de compra con PDF.
- F6 Indicadores y reportes: eficiencia (% buenas) por etapa, producto y supervisor; rechazos por tipo; tiempos por etapa; cumplimiento de fecha de entrega; avance por orden y por orden de compra; exportación CSV segura.
- F7 Endurecimiento: security-reviewer (solo lectura) de auth, permisos, importaciones y evidencias → docs/auditoria/seguridad-v2.md; corrige alto y crítico. test-engineer completa E2E: flujo completo de 1000 bujes, ruta corta, rechazo aprobado con suborden automática, novedad rechazada, entregas parciales, offline, recepción con diferencia, asignación a órdenes de compra, corrección del administrador, cierre solo al terminar las subórdenes.
- F8 Preparación de producción, sin ejecutar nada remoto: actualiza docs/despliegue.md (staging y producción, migraciones nuevas, secretos, primer admin, plan Paid), checklist, script de verificación posdespliegue y docs/manual-usuario.md por rol en lenguaje no técnico.

## 5. Bucle por tarea (te respondes y te auditas)
1. Prueba primero: el subagente escribe una prueba determinista y muestra que falla.
2. Implementación hasta que pasen esa prueba y los gates.
3. Revisas el diff real, no el resumen. Máximo 3 rondas de devolución; después decides tú.
4. Autoauditoría escrita en docs/progreso.md antes del commit: ¿se cumple el criterio?, ¿qué podría romperse?, ¿cada escritura tiene auditoría?, ¿permisos correctos para los tres roles?, ¿funciona sin conexión si aplica?, ¿algún supuesto nuevo registrado? Si algo falla, corrige antes del commit.
5. Commit en Conventional Commits en español con Fase: v2 · Tarea: <id> · Agente: <nombre>.

## 6. Gates
- Siempre: pnpm lint, pnpm typecheck, pnpm test.
- Al cerrar cada fase: además pnpm test:e2e y pnpm format:check.
- Al final: pnpm audit --prod (high/critical solo con ADR), pnpm test:lighthouse ≥ 90, cobertura de líneas ≥ 80 % en apps/worker/src y packages/shared, y 20 repeticiones seguidas de las pruebas de concurrencia.
- Evidencia en docs/evidencia/v2.md.

## 7. Cierre
- Cierra todos los procesos en segundo plano (wrangler dev, vitest, playwright) y déjalo en la evidencia.
- docs/INFORME-V2.md: resumen; tabla de requisitos (R1–R11 y supuestos 1–10) con estado, commit, prueba y ADR; supuestos que el cliente debe confirmar; modelo de datos y migraciones; cambios de contrato; gates con números reales; hallazgos de las revisiones y su estado; pendientes humanos (push de la rama, PR a main, plan Paid, staging → prueba en tablet → producción); mapa de commits (git log --oneline main..feat/v2-produccion-etapas).
- Commit final "docs: informe de la v2" y tag anotado local v2.0.0-rc1. No hagas push. Termina.
- Bloqueo total: docs/BLOQUEO.md. Pausa pedida por el humano: docs/PAUSA.md.
