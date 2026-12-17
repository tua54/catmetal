// Seed de la v3 (la colada como centro). Lo llama scripts/seed.mjs después del seed v2 y también lo
// ejecuta la prueba del Worker contra la D1 real con todos sus triggers: si viola una invariante, falla.
//
// Escena (inventada; usa los productos y la orden de compra OC-0002 del seed v2):
// - Productos de las tres familias clasificados (nodular/ferrítico, gris/CL20, aceros/inox 304) y uno de
//   otra clase de gris (CL30).
// - Cuatro coladas del día anterior: nodular (aprobada), gris (con reproceso y rechazo, aprobada),
//   aceros con sinterización (aprobada) y gris CL30 (cerrada, pendiente de aprobar).
// - Requerimiento de cuatro líneas con prioridades y fechas distintas (una vencida: semáforo rojo).
// - Entrega al cliente de la OC-0002, una devolución y su reposición.
// Idempotente: ids fijos y INSERT … SELECT … WHERE NOT EXISTS; los cambios de estado dependen del anterior.
// Node puro; funciona en Windows y Linux.

import { USUARIOS_SEED } from './seed-v2.mjs';

const id = (grupo, n) => `019a3000-${grupo}-7000-8000-${String(n).padStart(12, '0')}`;
const P = (n) => id('0020', n); // productos del seed v2 (n = índice + 1)
const lit = (v) =>
  v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replaceAll("'", "''")}'`;

export function construirSqlV3(ahora = new Date()) {
  const U = USUARIOS_SEED;
  const hace = (h) => new Date(ahora.getTime() - h * 3600_000).toISOString();
  const dia = (d) => new Date(ahora.getTime() + d * 86400_000).toISOString().slice(0, 10);
  const s = [];
  const insertar = (tabla, fila, auditar = false) => {
    const cols = Object.keys(fila);
    s.push(
      `INSERT INTO ${tabla} (${cols.join(', ')}) SELECT ${cols.map((c) => lit(fila[c])).join(', ')} ` +
        `WHERE NOT EXISTS (SELECT 1 FROM ${tabla} WHERE id = ${lit(fila.id)});`,
    );
    if (auditar) {
      const aid = id('0049', s.length);
      s.push(
        `INSERT INTO audit_log (id, entidad, entidad_id, accion, order_id, actor_id, device_id, datos_antes, datos_despues, client_at, server_at, alerta_reloj, created_at, updated_at) ` +
          `SELECT ${lit(aid)}, '${tabla}', id, 'seed', NULL, NULL, NULL, NULL, json_object(${cols.map((c) => `'${c}', ${c}`).join(', ')}), NULL, created_at, 0, created_at, created_at ` +
          `FROM ${tabla} WHERE id = ${lit(fila.id)} AND NOT EXISTS (SELECT 1 FROM audit_log WHERE id = ${lit(aid)});`,
      );
    }
  };

  // Clasificación de productos (datos de productos de la v3).
  const clasificar = (n, familia, clase) =>
    s.push(
      `UPDATE products SET familia3 = ${lit(familia)}, clase = ${lit(clase)}, version = version + 1 WHERE id = ${lit(P(n))} AND clase IS NULL;`,
    );
  clasificar(1, 'nodular', 'ferritico');
  clasificar(2, 'gris', 'cl20');
  clasificar(3, 'aceros', 'inox_304');
  clasificar(6, 'gris', 'cl30');

  // Coladas: nacen abiertas, se cierran y el coordinador decide sobre las buenas.
  const fecha = dia(-1);
  const t0 = hace(30);
  const colada = (
    n,
    familia,
    clase,
    cuba,
    sinter,
    producto,
    buenas,
    malas,
    decisiones,
    aprobar,
  ) => {
    const pid = id('0040', n);
    const item = id('0041', n);
    insertar(
      'pours',
      {
        id: pid,
        fecha,
        numero: n,
        cuba,
        familia,
        clase,
        sinterizacion: sinter,
        campana: 1,
        estado: 'abierta',
        aprobacion: 'pendiente',
        observacion: null,
        motivo_devolucion: null,
        registrada_por: U.supervisor1,
        cerrada_at: null,
        cerrada_por: null,
        aprobada_por: null,
        aprobada_at: null,
        correccion_pendiente: 0,
        client_created_at: t0,
        server_received_at: t0,
        version: 1,
        created_at: t0,
        updated_at: t0,
        escritura_id: null,
      },
      false,
    );
    s.push(
      `INSERT INTO pour_charges (id, pour_id, tipo, clave, nombre, cantidad, unidad, created_at) ` +
        `SELECT ${lit(id('0042', n))}, ${lit(pid)}, 'material', (SELECT clave FROM catalog_items WHERE tipo = 'material' AND familia = ${lit(familia)} ORDER BY orden LIMIT 1), NULL, ${buenas * 12 + 80}, 'kg', ${lit(t0)} ` +
        `WHERE NOT EXISTS (SELECT 1 FROM pour_charges WHERE id = ${lit(id('0042', n))});`,
    );
    s.push(
      `INSERT INTO pour_items (id, pour_id, product_id, buenas, malas, peso_kg, clase_producto, correccion_id, created_at, updated_at) ` +
        `SELECT ${lit(item)}, ${lit(pid)}, id, ${buenas}, ${malas}, peso_kg, clase, NULL, ${lit(t0)}, ${lit(t0)} FROM products WHERE id = ${lit(P(producto))} ` +
        `AND NOT EXISTS (SELECT 1 FROM pour_items WHERE id = ${lit(item)});`,
    );
    const t1 = hace(28);
    s.push(
      `UPDATE pours SET estado = 'cerrada', cerrada_at = ${lit(t1)}, cerrada_por = ${lit(U.supervisor1)}, version = 2, updated_at = ${lit(t1)} WHERE id = ${lit(pid)} AND estado = 'abierta';`,
    );
    decisiones.forEach(([tipo, piezas, motivo], i) => {
      const did = id('0043', n * 10 + i);
      s.push(
        `INSERT INTO pour_decisions (id, item_id, tipo, piezas, motivo, costo_kg, decidida_por, created_at) ` +
          `SELECT ${lit(did)}, ${lit(item)}, ${lit(tipo)}, ${piezas}, ${lit(motivo ?? null)}, NULL, ${lit(U.coordinador)}, ${lit(hace(27))} ` +
          `WHERE NOT EXISTS (SELECT 1 FROM pour_decisions WHERE id = ${lit(did)});`,
      );
    });
    if (aprobar) {
      s.push(
        `UPDATE pours SET aprobacion = 'aprobada', aprobada_por = ${lit(U.coordinador)}, aprobada_at = ${lit(hace(27))}, version = 3, updated_at = ${lit(hace(27))} WHERE id = ${lit(pid)} AND aprobacion = 'pendiente' AND estado = 'cerrada';`,
      );
    }
    const aid = id('0049', 900 + n);
    s.push(
      `INSERT INTO audit_log (id, entidad, entidad_id, accion, order_id, actor_id, device_id, datos_antes, datos_despues, client_at, server_at, alerta_reloj, created_at, updated_at) ` +
        `SELECT ${lit(aid)}, 'pours', id, 'seed', NULL, NULL, NULL, NULL, json_object('id', id, 'fecha', fecha, 'numero', numero, 'cuba', cuba, 'familia', familia, 'clase', clase, 'estado', estado, 'aprobacion', aprobacion), NULL, created_at, 0, created_at, created_at ` +
        `FROM pours WHERE id = ${lit(pid)} AND NOT EXISTS (SELECT 1 FROM audit_log WHERE id = ${lit(aid)});`,
    );
  };
  colada(1, 'nodular', 'ferritico', 'hierro_300', 0, 1, 60, 3, [['aprobar', 60]], true);
  colada(
    2,
    'gris',
    'cl20',
    'hierro_300',
    0,
    2,
    50,
    4,
    [
      ['aprobar', 40],
      ['reproceso', 6, 'Rebabas por revisar'],
      ['rechazo', 4, 'Porosidad'],
    ],
    true,
  );
  colada(3, 'aceros', 'inox_304', 'acero_300', 1, 3, 20, 1, [['aprobar', 20]], true);
  colada(4, 'gris', 'cl30', 'hierro_300', 0, 6, 10, 0, [], false);

  // Requerimiento: cuatro líneas con prioridad y fecha distintas (la segunda ya venció: rojo).
  const linea = (n, prioridad, cliente, producto, unidades, entrega) =>
    insertar(
      'req_lines',
      {
        id: id('0044', n),
        codigo: `OP-${String(n).padStart(4, '0')}-1`,
        orden_codigo: `OP-${String(n).padStart(4, '0')}`,
        linea: 1,
        interno: null,
        prioridad,
        cliente,
        product_id: P(producto),
        unidades,
        fecha_entrega: entrega,
        observacion: null,
        estado: 'nueva',
        tipo: 'normal',
        purchase_order_id: null,
        purchase_order_line_id: null,
        return_id: null,
        lote_id: null,
        lote_at: null,
        lote_por: null,
        anulada_motivo: null,
        creada_por: U.coordinador,
        version: 1,
        created_at: hace(40),
        updated_at: hace(40),
      },
      true,
    );
  linea(1, 1, 'Fundiciones del Valle S.A.S.', 1, 40, dia(20));
  linea(2, 1, 'Metalúrgica Andina Ltda.', 2, 100, dia(-2));
  linea(3, 2, 'Fundiciones del Valle S.A.S.', 3, 25, dia(10));
  linea(4, 3, 'Metalúrgica Andina Ltda.', 6, 30, dia(45));

  // Entrega al cliente (OC-0002 pide el producto 1): asignación, devolución y su reposición.
  const l2 = id('0026', 2);
  const asignar = (n, cantidad, repos, h) =>
    s.push(
      `INSERT INTO po_assignments (id, purchase_order_line_id, product_id, cantidad, reposicion, asignada_por, created_at) ` +
        `SELECT ${lit(id('0045', n))}, ${lit(l2)}, ${lit(P(1))}, ${cantidad}, ${repos}, ${lit(U.coordinador)}, ${lit(hace(h))} ` +
        `WHERE NOT EXISTS (SELECT 1 FROM po_assignments WHERE id = ${lit(id('0045', n))});`,
    );
  asignar(1, 30, 0, 20);
  insertar(
    'customer_returns',
    {
      id: id('0046', 1),
      purchase_order_id: id('0025', 2),
      product_id: P(1),
      cantidad: 2,
      motivo: 'calidad',
      fecha: dia(0),
      evidencia_key: null,
      estado: 'registrada',
      anulada_motivo: null,
      creada_por: U.coordinador,
      version: 1,
      created_at: hace(10),
      updated_at: hace(10),
      escritura_id: null,
    },
    true,
  );
  asignar(2, 2, 1, 5);

  return {
    sql: `-- Generado por scripts/seed-v3.mjs. Solo D1 LOCAL.\n${s.join('\n')}\n`,
    sentencias: s,
  };
}
