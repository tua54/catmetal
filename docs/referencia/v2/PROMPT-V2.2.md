MISIÓN: CATMETAL v2.2 — EFICIENCIA DE MATERIAL, RECHAZOS POR CLIENTE, ETAPA DE INGENIERÍA E INFORMES SOLO PARA EL ADMINISTRADOR (sesión autónoma)

Eres el arquitecto y orquestador. Trabajas de forma autónoma hasta terminar, sin pedir aclaraciones: ante una duda decides con el criterio de CLAUDE.md, lo registras (ADR o docs/preguntas-abiertas.md) y sigues.

## 0. Arranque
1. Base: v2.1 terminada en la rama feat/v2-produccion-etapas (tag v2.1.0-rc1, informe docs/INFORME-V2.1.md). Sigue en esa misma rama. Nada de commits en main.
2. Lee: este archivo, CLAUDE.md (incluido el modo eficiente), docs/INFORME-V2.1.md, docs/progreso.md, docs/manual-usuario.md.
3. Pendiente heredado de la v2.1: corre la suite completa del worker (pnpm test) y deja todo en verde antes de empezar (sin debilitar aserciones).
4. Actualiza la misión de CLAUDE.md para la v2.2 (archivo final docs/INFORME-V2.2.md); conserva intactas las reglas inviolables, los gates y el modo eficiente.
5. Commit: chore: iniciar ajustes v2.2 (Fase: v2.2 · Tarea: C0 · Agente: orquestador).

## 1. Requisitos (confirmados por el usuario y el cliente, 2026-11-27)
El foco es la EFICIENCIA de material, no los costos (el costo queda fuera).

### B1 Coladas, peso bruto, peso neto y eficiencia
- Nueva entidad "colada" (carga al horno). La registra el supervisor (permitido sin conexión, por el outbox, como los reportes de etapa): fecha y hora, familia de material, kg de chatarra, kg de retorno y kg de aleaciones. Peso bruto = chatarra + retorno + aleaciones (ejemplo: 200 + 50 + 5 = 255 kg).
- En la misma colada el supervisor indica qué órdenes de producción se vaciaron y cuántas piezas de cada una. Una orden puede tener varias coladas y una colada puede servir a varias órdenes (muchos a muchos).
- Una colada es de una sola familia de material; las órdenes que se vacían en ella deben ser de esa familia (validación en el servidor).
- Peso neto = piezas × peso neto por pieza. La columna PESO de la base de productos (peso del producto en la app) ES el peso neto de la pieza terminada en kg (confirmado). La orden guarda una copia del peso del producto al crearse (ya existe la copia de datos del producto: úsala).
- Eficiencia de la colada = neto de todas sus piezas ÷ bruto. Diferencia = retorno/alimentaciones.
- Eficiencia por orden, producto, cliente y período: el bruto de cada colada se reparte entre sus órdenes en proporción al peso neto de sus piezas.
- NO hay metas ni eficiencia esperada: solo se registra y se muestra la eficiencia real.
- Familias de material: acero, hierro gris, nodular, inoxidable, acero al manganeso, alto cromo. Agrupa el texto libre de MATERIAL de cada producto en una familia (regla automática por palabras clave + el coordinador puede corregir la familia del producto, auditado). Productos sin familia reconocible quedan "sin familia" y se listan para que el coordinador los complete.
- Producción del mes = lo fundido ese mes (fecha de la colada).
- Validaciones que ayudan a detectar errores de pesaje: kg no negativos, bruto > 0, neto de la colada ≤ bruto (si no, error claro), y aviso (no bloqueo) si la eficiencia sale fuera de un rango plausible (por ejemplo < 30 % o > 95 %).
- Correcciones de una colada: por corrección auditada (regla R11), nunca borrando.

### B2 Rechazos por cliente, producto y material
- Al crear la orden de producción, el coordinador indica para qué orden de compra (y por tanto para qué cliente) se fabrica. Es opcional: sin orden de compra, la orden queda "sin cliente" (inventario o varios clientes). Las subórdenes heredan el vínculo. Cambiarlo es una corrección auditada.
- El cliente de los informes sale de esa orden de compra (no del producto).
- Rechazos en kg (piezas × peso neto) y en % (kg rechazados ÷ kg fundidos) por cliente, producto, familia de material y período, con dos cifras: "rechazado" (toda pieza con novedad aprobada) y "perdido" (lo repuesto desde fundición, chatarra). Ejemplo del cliente: a un cliente se le fundieron 7 t y se rechazó 1 t.

### B3 Etapa de Ingeniería (opcional)
- Nueva etapa "Ingeniería", primera de todas (antes de fundición). Es opcional: el coordinador decide al crear la orden si la ruta la incluye, igual que mecanizado.
- Es una etapa común: la registran los supervisores (inicio, fin y novedades).
- Se marca con tres elementos listos: plano, modelo y molde. No se puede terminar sin los tres marcados (validación en el servidor).
- Al terminarla pasa la cantidad completa de la orden a la siguiente etapa (fundición), sin contar piezas.
- Una novedad en Ingeniería (por ejemplo, molde dañado) sigue el ciclo normal de novedades.
- Revisa todo lo que asume que fundición es la primera etapa (rutas, saldos, subórdenes "reponer desde el inicio", indicadores, sync, pantallas) y ajústalo.

### B4 Informes solo para el administrador
- Los informes e indicadores (eficiencia, coladas, toneladas, rechazos, exportación CSV) solo los ve el administrador. Permiso en el servidor, no solo en el menú.
- El coordinador pierde los informes pero conserva todas sus pantallas de trabajo (órdenes, tablero de etapas, saldos por orden, productos e importación, órdenes de compra, recepción y asignaciones). Los supervisores tampoco ven informes.
- Actualiza la matriz ruta por rol y sus pruebas.

### B5 PDF obligatorio de verdad (supuesto P40 de la v2.1)
- Para asignar piezas a una orden de compra, el PDF debe estar efectivamente subido (no solo declarado). Ajusta el servidor, la pantalla y las pruebas.

### B6 Pantallas del administrador (informes)
- Tablero de eficiencia por período (mes por defecto y rango de fechas): toneladas brutas, toneladas netas, eficiencia, retorno; neto por familia de material; ranking por referencia (piezas, kg neto, kg bruto asignado, eficiencia, familia); por cliente.
- Tablero de rechazos: kg y % "rechazado" y "perdido" por cliente, producto y familia, con ranking de dónde se pierde más.
- Detalle de coladas con sus órdenes y piezas.
- Exportación CSV segura de cada tabla (UTF-8 con BOM, separador ;, neutralizando fórmulas).
- Accesible y legible en tablet, siguiendo docs/diseno/README.md.

## 2. Reglas técnicas
- Reglas inviolables de CLAUDE.md. Migraciones nuevas hacia adelante (0015 en adelante); triggers de inmutabilidad y de coherencia donde corresponda; toda escritura con su auditoría en el mismo db.batch().
- Contratos en packages/shared; ADR breve por decisión (coladas y reparto del bruto, familias de material, vínculo orden de producción → orden de compra, Ingeniería, informes solo admin).
- Sync: la colada es una mutación de planta sincronizable (idempotente); si cambia el contrato, sube VERSION_MINIMA_CLIENTE con ADR.
- Concurrencia: dos coladas simultáneas sobre la misma orden y una corrección de colada concurrente; pruebas deterministas.
- Seed v2: agrega coladas de ejemplo (varias órdenes por colada, varias coladas por orden), una orden con Ingeniería y rechazos atribuidos a clientes.
- Prueba de regresión primero en cada ítem.

## 3. Cierre
- Gates del modo eficiente. Al final: suite completa, E2E de los flujos afectados (coladas, ingeniería, informes, permisos), format:check y pnpm audit --prod. Deja Lighthouse y las 20 repeticiones de concurrencia anotados como pendientes para correrlos una vez antes de producción.
- Actualiza docs/manual-usuario.md (coladas, ingeniería, informes del administrador), docs/despliegue.md (migraciones nuevas) y docs/desviaciones.md.
- docs/INFORME-V2.2.md: resumen; tabla B1–B6 con estado, commit, prueba y ADR; migraciones; cambios de contrato; gates con números; supuestos nuevos; pendientes humanos.
- Commit final "docs: informe de la v2.2" y tag local v2.2.0-rc1. No hagas push. Termina.
