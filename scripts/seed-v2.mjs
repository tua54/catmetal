// Seed de la v2 (F1.4): producción por etapas. Lo llama scripts/seed.mjs después de los datos base;
// también lo ejecuta la prueba del Worker contra la D1 real con todos sus triggers, así que si el
// seed viola una invariante, la prueba falla.
//
// Escena (todo inventado; los productos son los de scripts/generar-muestras-v2.mjs):
// - OP-2026-1000: 1000 bujes, ruta completa. Fundición 1000; mecanizado 900 buenas y 100 rechazadas
//   (novedad aprobada por el admin) → suborden OP-2026-1000-S1 en curso; alistamiento 900. Quedan
//   900 piezas esperando la recepción del coordinador.
// - OP-2026-1001: ruta corta fundición → alistamiento, 200 piezas, recibida, cerrada y asignada a la
//   orden de compra OC-0001 (con su PDF de muestra).
// - OP-2026-1002: orden con un rechazo aprobado en fundición (repuesta desde fundición: pérdida).
// v2.2: cada orden se fabrica para una orden de compra (cliente); OP-2026-1003 incluye la etapa de
// Ingeniería (plano, modelo y molde terminados); coladas con varias órdenes por colada y varias
// coladas por orden (ADR 0045); rechazos atribuidos a clientes (ADR 0047).
//
// Idempotente como el seed base: ids fijos, INSERT … SELECT … WHERE NOT EXISTS, cambios de estado condicionados
// al estado anterior y auditoría con NOT EXISTS (accion = 'seed', actor NULL).
//
// Node puro; funciona en Windows y Linux. Los usuarios y sus ids son los de scripts/seed.mjs.

import { createHash } from 'node:crypto';
import { ORDEN_COMPRA_MUESTRA, PRODUCTOS_MUESTRA, generarPdf } from './generar-muestras-v2.mjs';

const id = (grupo, n) => `019a3000-${grupo}-7000-8000-${String(n).padStart(12, '0')}`;

/** Ids de los usuarios del seed base (scripts/seed.mjs: grupo 0001). */
export const USUARIOS_SEED = {
  admin: id('0001', 1),
  coordinador: id('0001', 2),
  supervisor1: id('0001', 3),
  supervisor2: id('0001', 4),
};

/** Bucket local de evidencias (apps/worker/wrangler.jsonc, entorno por defecto). */
export const BUCKET_LOCAL_EVIDENCIAS = 'mp-evidencias-local';

const GRUPO = {
  producto: '0020',
  tipo: '0021',
  orden: '0022',
  reporte: '0023',
  novedad: '0024',
  compra: '0025',
  linea: '0026',
  asignacion: '0027',
  colada: '0028',
  ordenColada: '0029',
  auditoria: '0030',
};

/** Familia de material de los productos de muestra (la regla automática de @catmetal/shared, ADR 0046). */
const FAMILIA_DE_MATERIAL = {
  'Hierro nodular GGG50': 'nodular',
  'Hierro gris GG25': 'hierro_gris',
  'Acero fundido 1045': 'acero',
};

const RUTA_COMPLETA = 'fundicion,mecanizado,alistamiento';

function literal(valor) {
  if (valor === null) {
    return 'NULL';
  }
  if (typeof valor === 'number') {
    if (!Number.isFinite(valor)) {
      throw new Error(`Número no válido en el seed: ${valor}`);
    }
    return String(valor);
  }
  return `'${String(valor).replaceAll("'", "''")}'`;
}

/** Columnas booleanas y clave por tabla (van como true/false en el JSON de auditoría). */
const TABLAS = {
  products: { booleanos: ['activo'], orderId: null },
  incident_types: { booleanos: ['exige_foto', 'activo', 'sistema'], orderId: null },
  mfg_orders: { booleanos: [], orderId: 'id' },
  stage_reports: { booleanos: ['fin', 'plano', 'modelo', 'molde'], orderId: 'order_id' },
  heats: { booleanos: [], orderId: null },
  heat_orders: { booleanos: [], orderId: 'order_id' },
  stage_incidents: { booleanos: ['reponer_desde_inicio'], orderId: 'order_id' },
  purchase_orders: { booleanos: ['pdf_subido'], orderId: null },
  purchase_order_lines: { booleanos: [], orderId: null },
  po_allocations: { booleanos: [], orderId: 'order_id' },
};

/** Inserción, sentencias intermedias (cambios de estado) y auditoría con el estado final. */
function sentenciasDe(tabla, fila, idAuditoria, intermedias = []) {
  const { booleanos, orderId } = TABLAS[tabla];
  const columnas = Object.keys(fila);
  const insercion =
    `INSERT INTO ${tabla} (${columnas.join(', ')})\n` +
    // INSERT … SELECT … WHERE NOT EXISTS y no ON CONFLICT: los triggers BEFORE INSERT corren antes
    // del conflicto y, al repetir el seed, rechazarían filas que ya existen (p. ej. ORDEN_CERRADA).
    `SELECT ${columnas.map((c) => literal(fila[c])).join(', ')}\n` +
    `WHERE NOT EXISTS (SELECT 1 FROM ${tabla} WHERE id = ${literal(fila.id)});`;
  const pares = columnas.map((c) =>
    booleanos.includes(c)
      ? `'${c}', json(CASE WHEN ${c} THEN 'true' ELSE 'false' END)`
      : `'${c}', ${c}`,
  );
  const auditoria =
    'INSERT INTO audit_log (\n' +
    '  id, entidad, entidad_id, accion, order_id, actor_id, device_id, datos_antes, datos_despues,\n' +
    '  client_at, server_at, alerta_reloj, created_at, updated_at\n' +
    ')\n' +
    `SELECT ${literal(idAuditoria)}, '${tabla}', id, 'seed', ${orderId ?? 'NULL'}, NULL, NULL, NULL,\n` +
    `  json_object(${pares.join(', ')}),\n` +
    '  NULL, created_at, 0, created_at, created_at\n' +
    `FROM ${tabla} WHERE id = ${literal(fila.id)}\n` +
    `  AND NOT EXISTS (SELECT 1 FROM audit_log WHERE id = ${literal(idAuditoria)});`;
  return [insercion, ...intermedias, auditoria];
}

/**
 * Construye el SQL del seed v2. `ahora` fija todas las fechas (relativas, en el pasado), así dos
 * corridas con el mismo `ahora` generan el mismo SQL.
 */
export function construirSqlV2(ahora = new Date()) {
  const hace = (horas) => new Date(ahora.getTime() - horas * 3600_000).toISOString();
  const dia = (diasDesdeHoy) =>
    new Date(ahora.getTime() + diasDesdeHoy * 86400_000).toISOString().slice(0, 10);
  const U = USUARIOS_SEED;

  const sentencias = [];
  const conteos = {};
  let n = 0;
  // La auditoría de una fila que cambia después de insertarse (la orden que se cierra al final) se
  // difiere para que refleje el estado final, como las demás.
  const finales = [];
  const agregar = (tabla, fila, intermedias = [], diferirAuditoria = false) => {
    n += 1;
    conteos[tabla] = (conteos[tabla] ?? 0) + 1;
    const [insercion, ...resto] = sentenciasDe(tabla, fila, id(GRUPO.auditoria, n), intermedias);
    sentencias.push(insercion);
    if (diferirAuditoria) {
      finales.push(resto.pop());
    }
    sentencias.push(...resto);
  };
  const marcas = (haceHoras) => ({ created_at: hace(haceHoras), updated_at: hace(haceHoras) });

  // ---- Productos -------------------------------------------------------------------------------
  const productos = PRODUCTOS_MUESTRA.map((p, i) => ({
    id: id(GRUPO.producto, i + 1),
    codigo: p.codigo,
    cliente: p.cliente,
    descripcion: p.descripcion,
    material: p.material,
    peso_kg: p.peso,
    ruta_habitual: p.ruta_habitual,
    familia: FAMILIA_DE_MATERIAL[p.material] ?? null,
    activo: 1,
    version: 1,
    creado_por: U.coordinador,
    ...marcas(200),
  }));
  for (const p of productos) {
    agregar('products', p);
  }

  // ---- Tipos de novedad (el de sistema "Diferencia en recepción" lo crea la migración 0011) -----
  const tipos = [
    ['Rechazo por dimensión', 0],
    ['Porosidad', 1],
    ['Grieta', 1],
    ['Falta de material', 0],
    ['Defecto de acabado', 0],
    ['Pieza dañada en manipulación', 0],
  ].map(([nombre, exigeFoto], i) => ({
    id: id(GRUPO.tipo, i + 1),
    nombre,
    nombre_normalizado: nombre
      .normalize('NFD')
      .replace(new RegExp(`[${String.fromCharCode(0x300)}-${String.fromCharCode(0x36f)}]`, 'g'), '')
      .toLowerCase(),
    exige_foto: exigeFoto,
    activo: 1,
    sistema: 0,
    creado_por: U.supervisor1,
    version: 1,
    ...marcas(190),
  }));
  for (const t of tipos) {
    agregar('incident_types', t);
  }
  const TIPO_DIMENSION = tipos[0].id;

  // ---- Órdenes de compra con su PDF (v2.2: van antes que las órdenes, que se vinculan a ellas) ----
  const pdf = generarPdf();
  const pdfSha256 = createHash('sha256').update(pdf).digest('hex');
  const oc = ORDEN_COMPRA_MUESTRA;
  const compras = [
    {
      n: 1,
      numero: oc.numero,
      cliente: oc.cliente,
      fecha: oc.fecha,
      fecha_envio: oc.fecha_envio,
      producto: productos[1],
      descripcion: oc.linea.descripcion,
      cantidad: oc.linea.cantidad,
      unidad: oc.linea.unidad,
      precio: oc.linea.precio,
    },
    {
      n: 2,
      numero: 'OC-0002',
      cliente: 'Fundiciones del Valle S.A.S.',
      fecha: dia(-30),
      fecha_envio: null,
      producto: productos[0],
      descripcion: productos[0].descripcion,
      cantidad: 1300,
      unidad: 'und',
      precio: 18500,
    },
    {
      n: 3,
      numero: 'OC-0003',
      cliente: 'Metalúrgica Andina Ltda.',
      fecha: dia(-25),
      fecha_envio: null,
      producto: productos[2],
      descripcion: productos[2].descripcion,
      cantidad: 600,
      unidad: 'und',
      precio: 42000,
    },
  ];
  const clavesPdf = [];
  const idCompra = (n_) => id(GRUPO.compra, n_);
  for (const c of compras) {
    const compraId = idCompra(c.n);
    const clave = `ordenes-compra/${compraId}`;
    clavesPdf.push(clave);
    const tCompra = hace(100 - c.n);
    agregar(
      'purchase_orders',
      {
        id: compraId,
        numero: c.numero,
        cliente: c.cliente,
        fecha: c.fecha,
        fecha_envio: c.fecha_envio,
        observaciones: 'Orden de compra de muestra (datos inventados)',
        creada_por: U.coordinador,
        pdf_storage_key: clave,
        pdf_tamano_bytes: pdf.length,
        pdf_sha256: pdfSha256,
        pdf_subido: 0,
        pdf_subido_at: null,
        created_at: tCompra,
        updated_at: tCompra,
      },
      [
        `UPDATE purchase_orders SET pdf_subido = 1, pdf_subido_at = ${literal(tCompra)} ` +
          `WHERE id = ${literal(compraId)} AND pdf_subido = 0;`,
      ],
    );
    agregar('purchase_order_lines', {
      id: id(GRUPO.linea, c.n),
      purchase_order_id: compraId,
      product_id: c.producto.id,
      descripcion: c.descripcion,
      cantidad: c.cantidad,
      unidad: c.unidad,
      precio_unitario: c.precio,
      correccion_id: null,
      created_at: tCompra,
      updated_at: tCompra,
    });
  }

  // ---- Órdenes ---------------------------------------------------------------------------------
  const copia = (p) => ({
    product_id: p.id,
    producto_codigo: p.codigo,
    producto_cliente: p.cliente,
    producto_descripcion: p.descripcion,
    producto_material: p.material,
    producto_peso_kg: p.peso_kg,
  });
  const orden = (n_, codigo, producto, cantidad, entrega, ruta, haceHoras, compraN = null) => ({
    id: id(GRUPO.orden, n_),
    codigo,
    ...copia(producto),
    cantidad,
    fecha_entrega: entrega,
    ruta,
    parent_id: null,
    raiz_id: id(GRUPO.orden, n_),
    origen_novedad_id: null,
    estado: 'abierta',
    cerrada_at: null,
    creada_por: U.coordinador,
    purchase_order_id: compraN === null ? null : idCompra(compraN),
    version: 1,
    correccion_id: null,
    ...marcas(haceHoras),
  });
  const O1 = orden(1, 'OP-2026-1000', productos[0], 1000, dia(14), RUTA_COMPLETA, 80, 2);
  const O2 = orden(2, 'OP-2026-1001', productos[1], 200, dia(7), 'fundicion,alistamiento', 78, 1);
  const O3 = orden(3, 'OP-2026-1002', productos[2], 500, dia(21), 'fundicion,mecanizado', 12, 3);
  // v2.2 (ADR 0048): con la etapa de Ingeniería en la ruta, para la orden de compra OC-0002.
  const O5 = orden(
    5,
    'OP-2026-1003',
    productos[0],
    100,
    dia(28),
    'ingenieria,fundicion,mecanizado',
    6,
    2,
  );

  // Reportes y novedades de una orden, en orden cronológico (los triggers validan cada inserción).
  let nReporte = 0;
  const reporte = (orderId, etapa, tipo, buenas, fin, por, haceHoras, elementos = null) => {
    nReporte += 1;
    const t = hace(haceHoras);
    return {
      id: id(GRUPO.reporte, nReporte),
      order_id: orderId,
      etapa,
      tipo,
      buenas,
      fin: fin ? 1 : 0,
      plano: elementos === null ? null : elementos[0],
      modelo: elementos === null ? null : elementos[1],
      molde: elementos === null ? null : elementos[2],
      reportado_por: por,
      client_created_at: t,
      server_received_at: t,
      correccion_id: null,
      created_at: t,
      updated_at: t,
    };
  };

  agregar('mfg_orders', O1);
  const S = U.supervisor1;
  const S2 = U.supervisor2;
  // Fundición: 1000 buenas.
  agregar('stage_reports', reporte(O1.id, 'fundicion', 'inicio', 0, false, S, 72));
  agregar('stage_reports', reporte(O1.id, 'fundicion', 'avance', 600, false, S, 60));
  agregar('stage_reports', reporte(O1.id, 'fundicion', 'avance', 400, true, S, 50));
  // Mecanizado: 900 buenas y 100 rechazadas.
  agregar('stage_reports', reporte(O1.id, 'mecanizado', 'inicio', 0, false, S2, 48));
  agregar('stage_reports', reporte(O1.id, 'mecanizado', 'avance', 500, false, S2, 40));
  agregar('stage_reports', reporte(O1.id, 'mecanizado', 'avance', 400, true, S2, 30));
  const tNovedad = hace(30);
  const novedad1 = {
    id: id(GRUPO.novedad, 1),
    order_id: O1.id,
    etapa: 'mecanizado',
    tipo_id: TIPO_DIMENSION,
    cantidad: 100,
    descripcion: '100 bujes fuera de tolerancia en el diámetro interior',
    estado: 'pendiente',
    corrige_a: null,
    reponer_desde_inicio: 0,
    decidida_por: null,
    decidida_at: null,
    motivo_decision: null,
    reportado_por: S2,
    client_created_at: tNovedad,
    server_received_at: tNovedad,
    version: 1,
    correccion_id: null,
    created_at: tNovedad,
    updated_at: tNovedad,
  };
  const tDecision = hace(24);
  agregar('stage_incidents', novedad1, [
    // El admin aprueba el rechazo (R7): solo si sigue pendiente, para que el seed sea idempotente.
    "UPDATE stage_incidents SET estado = 'aprobada', decidida_por = " +
      `${literal(U.admin)}, decidida_at = ${literal(tDecision)}, version = 2, ` +
      `updated_at = ${literal(tDecision)} WHERE id = ${literal(novedad1.id)} AND estado = 'pendiente';`,
  ]);
  // Suborden automática por el rechazo aprobado (R8): mismas piezas, mismo producto y entrega, y
  // la ruta desde la etapa donde se rechazó.
  const subordenId = id(GRUPO.orden, 4);
  const suborden = {
    id: subordenId,
    codigo: 'OP-2026-1000-S1',
    ...copia(productos[0]),
    cantidad: 100,
    fecha_entrega: O1.fecha_entrega,
    ruta: 'mecanizado,alistamiento',
    parent_id: O1.id,
    raiz_id: O1.id,
    origen_novedad_id: novedad1.id,
    estado: 'abierta',
    cerrada_at: null,
    creada_por: U.admin,
    purchase_order_id: O1.purchase_order_id,
    version: 1,
    correccion_id: null,
    created_at: tDecision,
    updated_at: tDecision,
  };
  agregar('mfg_orders', suborden);
  agregar('stage_reports', reporte(suborden.id, 'mecanizado', 'inicio', 0, false, S2, 23));
  agregar('stage_reports', reporte(suborden.id, 'mecanizado', 'avance', 60, false, S2, 20));
  // Alistamiento de la orden principal: 900 buenas, pendientes de recepción.
  agregar('stage_reports', reporte(O1.id, 'alistamiento', 'inicio', 0, false, S, 28));
  agregar('stage_reports', reporte(O1.id, 'alistamiento', 'avance', 500, false, S, 20));
  agregar('stage_reports', reporte(O1.id, 'alistamiento', 'avance', 400, true, S, 10));

  // Orden corta recibida, cerrada y asignada.
  agregar('mfg_orders', O2, [], true);
  agregar('stage_reports', reporte(O2.id, 'fundicion', 'inicio', 0, false, S, 70));
  agregar('stage_reports', reporte(O2.id, 'fundicion', 'avance', 200, true, S, 62));
  agregar('stage_reports', reporte(O2.id, 'alistamiento', 'inicio', 0, false, S2, 58));
  agregar('stage_reports', reporte(O2.id, 'alistamiento', 'avance', 200, true, S2, 52));
  agregar('stage_reports', reporte(O2.id, 'recepcion', 'avance', 200, false, U.coordinador, 48));

  // ---- Coladas (ADR 0045): varias órdenes por colada y varias coladas por orden ------------------
  // Neto = piezas × peso del producto; bruto = chatarra + retorno + aleaciones (ejemplo: 200+50+5).
  // La de la orden corta debe ir antes de su cierre (una colada solo vacía órdenes abiertas).
  let nColada = 0;
  const colada = (haceHoras, familia, chatarra, retorno, aleaciones, ordenes) => {
    nColada += 1;
    const tColada = hace(haceHoras);
    const coladaId = id(GRUPO.colada, nColada);
    agregar('heats', {
      id: coladaId,
      fecha_hora: tColada,
      familia,
      chatarra_kg: chatarra,
      retorno_kg: retorno,
      aleaciones_kg: aleaciones,
      registrada_por: S,
      client_created_at: tColada,
      server_received_at: tColada,
      version: 1,
      correccion_id: null,
      created_at: tColada,
      updated_at: tColada,
    });
    ordenes.forEach(([ordenId, piezas], i) => {
      agregar('heat_orders', {
        id: id(GRUPO.ordenColada, nColada * 10 + i + 1),
        heat_id: coladaId,
        order_id: ordenId,
        piezas,
        correccion_id: null,
        created_at: tColada,
        updated_at: tColada,
      });
    });
  };
  // Hierro gris (productos[1]: 4,2 kg por pieza).
  colada(70, 'hierro_gris', 1000, 150, 50, [[O2.id, 200]]);

  // ---- Asignación de lo recibido a la orden de compra ----------------------------------------------
  const lineaId = id(GRUPO.linea, 1);
  const tAsignacion = hace(46);
  agregar('po_allocations', {
    id: id(GRUPO.asignacion, 1),
    line_id: lineaId,
    order_id: O2.id,
    cantidad: 200,
    asignada_por: U.coordinador,
    correccion_id: null,
    created_at: tAsignacion,
    updated_at: tAsignacion,
  });
  // Cierre de la orden corta: completa (200 recibidas) y sin novedades pendientes (R9).
  const tCierre = hace(45);
  sentencias.push(
    `UPDATE mfg_orders SET estado = 'cerrada', cerrada_at = ${literal(tCierre)}, version = 2, ` +
      `updated_at = ${literal(tCierre)} WHERE id = ${literal(O2.id)} AND estado = 'abierta';`,
  );

  // ---- Rechazo aprobado en fundición: lo repuesto desde fundición es pérdida (ADR 0047) ---------
  agregar('mfg_orders', O3);
  agregar('stage_reports', reporte(O3.id, 'fundicion', 'inicio', 0, false, S, 11));
  agregar('stage_reports', reporte(O3.id, 'fundicion', 'avance', 200, false, S, 9));
  const tNovedad2 = hace(8);
  const novedad2 = {
    id: id(GRUPO.novedad, 2),
    order_id: O3.id,
    etapa: 'fundicion',
    tipo_id: tipos[1].id,
    cantidad: 30,
    descripcion: '30 piezas con porosidad: se repone desde fundición',
    estado: 'pendiente',
    corrige_a: null,
    reponer_desde_inicio: 0,
    decidida_por: null,
    decidida_at: null,
    motivo_decision: null,
    reportado_por: S,
    client_created_at: tNovedad2,
    server_received_at: tNovedad2,
    version: 1,
    correccion_id: null,
    created_at: tNovedad2,
    updated_at: tNovedad2,
  };
  const tDecision2 = hace(7);
  agregar('stage_incidents', novedad2, [
    "UPDATE stage_incidents SET estado = 'aprobada', decidida_por = " +
      `${literal(U.admin)}, decidida_at = ${literal(tDecision2)}, reponer_desde_inicio = 1, version = 2, ` +
      `updated_at = ${literal(tDecision2)} WHERE id = ${literal(novedad2.id)} AND estado = 'pendiente';`,
  ]);
  const suborden2 = {
    id: id(GRUPO.orden, 6),
    codigo: 'OP-2026-1002-S1',
    ...copia(productos[2]),
    cantidad: 30,
    fecha_entrega: O3.fecha_entrega,
    ruta: 'fundicion,mecanizado',
    parent_id: O3.id,
    raiz_id: O3.id,
    origen_novedad_id: novedad2.id,
    estado: 'abierta',
    cerrada_at: null,
    creada_por: U.admin,
    purchase_order_id: O3.purchase_order_id,
    version: 1,
    correccion_id: null,
    created_at: tDecision2,
    updated_at: tDecision2,
  };
  agregar('mfg_orders', suborden2);

  // ---- Orden con la etapa de Ingeniería: terminada, y la fundición ya empezó (ADR 0048) ---------
  agregar('mfg_orders', O5);
  agregar('stage_reports', reporte(O5.id, 'ingenieria', 'inicio', 0, false, S2, 5));
  agregar('stage_reports', reporte(O5.id, 'ingenieria', 'avance', 0, false, S2, 4.5, [1, 1, 0]));
  agregar('stage_reports', reporte(O5.id, 'ingenieria', 'avance', 0, true, S2, 4, [1, 1, 1]));
  agregar('stage_reports', reporte(O5.id, 'fundicion', 'inicio', 0, false, S, 3));
  agregar('stage_reports', reporte(O5.id, 'fundicion', 'avance', 40, false, S, 2));

  // ---- Coladas (ADR 0045): varias órdenes por colada y varias coladas por orden ------------------
  // Nodular (productos[0]: 0,5 kg por pieza): dos órdenes en la primera colada; la orden principal
  // también está en la segunda.
  colada(72, 'nodular', 400, 80, 20, [
    [O1.id, 600],
    [O5.id, 40],
  ]);
  colada(60, 'nodular', 250, 0, 0, [[O1.id, 400]]);
  // Acero (productos[2]: 7,9 kg por pieza): la orden y su suborden de reposición.
  colada(11, 'acero', 600, 90, 10, [[O3.id, 50]]);
  colada(6, 'acero', 300, 20, 5, [
    [O3.id, 20],
    [suborden2.id, 15],
  ]);

  sentencias.push(...finales);

  return {
    sql: `-- Generado por scripts/seed-v2.mjs. Solo D1 LOCAL.\n${sentencias.join('\n')}\n`,
    sentencias,
    conteos,
    ids: {
      ordenes: [O1.id, O2.id, O3.id, subordenId, O5.id, suborden2.id],
      compra: idCompra(1),
      compras: compras.map((c) => idCompra(c.n)),
    },
    pdf: { bytes: pdf, sha256: pdfSha256, clave: clavesPdf[0], claves: clavesPdf },
    auditoria: n,
  };
}
