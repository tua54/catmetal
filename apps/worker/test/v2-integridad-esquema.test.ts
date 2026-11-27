// F1.2 (ADR 0030 a 0038): esquema de la producción por etapas en la D1 local real. Catálogo de rutas,
// CHECK, inmutabilidades, "nada se borra", fotos, órdenes de compra e importación. Las invariantes
// de flujo (conservación, novedades, cierre, asignaciones y correcciones) están en
// v2-integridad-flujo.test.ts.
import { ETAPAS, ID_TIPO_NOVEDAD_DIFERENCIA_RECEPCION, RUTAS, uuidv7 } from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { ahora } from './fixtures-db';
import {
  crearCompra,
  crearEscena,
  crearNovedad,
  crearProducto,
  crearTipo,
  ejecutar,
  fila,
  producir,
  sentenciaAsignacion,
  sentenciaOrden,
  todas,
  valoresOrden,
  valoresProducto,
} from './v2-fixtures';

const SHA = 'b'.repeat(64);

describe('route_steps: catálogo fijo de rutas (ADR 0032)', () => {
  it('tiene las 14 rutas (7 y 7 con Ingeniería) con sus pasos en orden y recepción al final', async () => {
    const pasos = await todas<{
      ruta: string;
      etapa: string;
      posicion: number;
      anterior: string | null;
    }>('SELECT ruta, etapa, posicion, anterior FROM route_steps ORDER BY ruta, posicion');
    // 19 pasos de las 7 rutas base y 26 de las 7 rutas con Ingeniería (migración 0015, ADR 0048).
    expect(pasos).toHaveLength(45);
    for (const ruta of RUTAS) {
      const esperados = [...ruta.split(','), 'recepcion'];
      const deLaRuta = pasos.filter((p) => p.ruta === ruta);
      expect(
        deLaRuta.map((p) => p.etapa),
        ruta,
      ).toEqual(esperados);
      expect(deLaRuta.map((p) => p.posicion)).toEqual(esperados.map((_, i) => i + 1));
      expect(deLaRuta.map((p) => p.anterior)).toEqual([null, ...esperados.slice(0, -1)]);
    }
  });

  it('no admite INSERT, UPDATE ni DELETE', async () => {
    const t = ahora();
    await expect(
      ejecutar(
        `INSERT INTO route_steps (ruta, etapa, posicion, anterior, created_at, updated_at)
         VALUES ('fundicion', 'mecanizado', 9, NULL, ?, ?)`,
        t,
        t,
      ),
    ).rejects.toThrow(/route_steps es un catálogo fijo/);
    await expect(
      ejecutar(
        "UPDATE route_steps SET posicion = 9 WHERE ruta = 'fundicion' AND etapa = 'fundicion'",
      ),
    ).rejects.toThrow(/route_steps es un catálogo fijo/);
    await expect(ejecutar("DELETE FROM route_steps WHERE ruta = 'fundicion'")).rejects.toThrow(
      /route_steps no admite DELETE/,
    );
  });
});

describe('nada se borra (ADR 0030)', () => {
  it('ninguna tabla v2 admite DELETE', async () => {
    // Una fila en cada tabla para que el trigger BEFORE DELETE tenga sobre qué dispararse.
    const e = await crearEscena();
    await producir(e.orden, 'fundicion', 100, e.a.supervisor);
    const tipo = await crearTipo(e.a.supervisor);
    const novedad = await crearNovedad(e.orden, 'fundicion', tipo, 5, e.a.supervisor);
    const t = ahora();
    await ejecutar(
      `INSERT INTO incident_photos (id, incident_id, storage_key, mime, tamano_bytes, sha256, created_at, updated_at)
       VALUES (?, ?, ?, 'image/jpeg', 100, ?, ?, ?)`,
      uuidv7(),
      novedad,
      `fotos/${uuidv7()}`,
      SHA,
      t,
      t,
    );
    await crearCompra(e.producto.id, e.a.coordinador);
    const lote = uuidv7();
    await ejecutar(
      `INSERT INTO import_batches (id, nombre_archivo, huella, total_filas, nuevas, cambian, sin_cambios, errores, creado_por, created_at, updated_at)
       VALUES (?, 'productos.csv', ?, 1, 1, 0, 0, 0, ?, ?, ?)`,
      lote,
      uuidv7().replaceAll('-', '').padEnd(64, '0').slice(0, 64),
      e.a.coordinador,
      t,
      t,
    );
    await ejecutar(
      `INSERT INTO import_rows (id, batch_id, numero_fila, codigo, clase, created_at, updated_at)
       VALUES (?, ?, 4, 'AAA-XXX-0001', 'nueva', ?, ?)`,
      uuidv7(),
      lote,
      t,
      t,
    );
    for (const tabla of [
      'products',
      'incident_types',
      'mfg_orders',
      'stage_reports',
      'stage_incidents',
      'incident_photos',
      'purchase_orders',
      'purchase_order_lines',
      'import_batches',
      'import_rows',
    ]) {
      await expect(ejecutar(`DELETE FROM ${tabla}`), tabla).rejects.toThrow(
        new RegExp(`${tabla} no admite DELETE`),
      );
    }
  });
});

describe('products', () => {
  it('código normalizado, textos acotados, peso positivo y ruta habitual válida', async () => {
    const a = await crearEscena();
    const casos: [Record<string, string | number | null>, RegExp][] = [
      [{ codigo: 'buj-1' }, /products_codigo_normalizado/],
      [{ codigo: ' BUJ-1' }, /products_codigo_normalizado/],
      [{ cliente: '   ' }, /products_cliente_valido/],
      [{ peso_kg: 0 }, /products_peso_positivo/],
      [{ ruta_habitual: 'mecanizado,fundicion' }, /products_ruta_habitual_valida/],
      [{ activo: 2 }, /products_activo_booleano/],
    ];
    for (const [extra, error] of casos) {
      const v = valoresProducto(a.a.coordinador, extra);
      const columnas = Object.keys(v);
      await expect(
        ejecutar(
          `INSERT INTO products (${columnas.join(', ')}) VALUES (${columnas.map(() => '?').join(', ')})`,
          ...Object.values(v),
        ),
        JSON.stringify(extra),
      ).rejects.toThrow(error);
    }
  });

  it('todo cambio incrementa version en 1 y el creador no cambia', async () => {
    const e = await crearEscena();
    const id = e.producto.id;
    await expect(
      ejecutar("UPDATE products SET descripcion = 'Otra' WHERE id = ?", id),
    ).rejects.toThrow(/incrementar version en 1/);
    await ejecutar(
      "UPDATE products SET descripcion = 'Otra', version = version + 1 WHERE id = ?",
      id,
    );
    await expect(
      ejecutar(
        'UPDATE products SET creado_por = ?, version = version + 1 WHERE id = ?',
        e.a.admin,
        id,
      ),
    ).rejects.toThrow(/el id, el creador y la fecha de creación de un producto no cambian/);
  });
});

describe('incident_types', () => {
  it('la 0011 siembra el tipo de sistema "Diferencia en recepción", con su auditoría', async () => {
    expect(
      await fila(
        'SELECT nombre, exige_foto, activo, sistema, creado_por FROM incident_types WHERE id = ?',
        ID_TIPO_NOVEDAD_DIFERENCIA_RECEPCION,
      ),
    ).toEqual({
      nombre: 'Diferencia en recepción',
      exige_foto: 0,
      activo: 1,
      sistema: 1,
      creado_por: null,
    });
    const auditoria = await fila<{
      accion: string;
      actor_id: string | null;
      datos_despues: string;
    }>(
      "SELECT accion, actor_id, datos_despues FROM audit_log WHERE entidad = 'incident_types' AND entidad_id = ?",
      ID_TIPO_NOVEDAD_DIFERENCIA_RECEPCION,
    );
    expect(auditoria?.accion).toBe('seed');
    expect(auditoria?.actor_id).toBeNull();
    expect(JSON.parse(auditoria?.datos_despues ?? '{}')).toMatchObject({
      sistema: true,
      activo: true,
      exige_foto: false,
    });
  });

  it('el tipo de sistema no se desactiva, no se renombra y nadie crea otro', async () => {
    await expect(
      ejecutar(
        'UPDATE incident_types SET activo = 0, version = version + 1 WHERE id = ?',
        ID_TIPO_NOVEDAD_DIFERENCIA_RECEPCION,
      ),
    ).rejects.toThrow(/el tipo de novedad del sistema no se modifica/);
    await expect(
      ejecutar(
        "UPDATE incident_types SET nombre = 'Otro', version = version + 1 WHERE id = ?",
        ID_TIPO_NOVEDAD_DIFERENCIA_RECEPCION,
      ),
    ).rejects.toThrow(/el tipo de novedad del sistema no se modifica/);
    const t = ahora();
    await expect(
      ejecutar(
        `INSERT INTO incident_types (id, nombre, nombre_normalizado, sistema, created_at, updated_at)
         VALUES (?, 'Sistema 2', 'sistema 2', 1, ?, ?)`,
        uuidv7(),
        t,
        t,
      ),
    ).rejects.toThrow(/un tipo de novedad nuevo no es de sistema/);
  });

  it('un tipo normal se desactiva incrementando version; el nombre normalizado es único', async () => {
    const e = await crearEscena();
    const tipo = await crearTipo(e.a.supervisor);
    await ejecutar(
      'UPDATE incident_types SET activo = 0, version = version + 1 WHERE id = ?',
      tipo,
    );
    const nombre = await fila<{ nombre_normalizado: string }>(
      'SELECT nombre_normalizado FROM incident_types WHERE id = ?',
      tipo,
    );
    const t = ahora();
    await expect(
      ejecutar(
        `INSERT INTO incident_types (id, nombre, nombre_normalizado, creado_por, created_at, updated_at)
         VALUES (?, 'Repetido', ?, ?, ?, ?)`,
        uuidv7(),
        nombre?.nombre_normalizado ?? '',
        e.a.supervisor,
        t,
        t,
      ),
    ).rejects.toThrow(/UNIQUE constraint failed: incident_types\.nombre_normalizado/);
  });
});

describe('mfg_orders: inserción, CHECK e inmutabilidad', () => {
  it('cantidad entera positiva, fecha de entrega válida y ruta de la lista', async () => {
    const e = await crearEscena();
    const casos: [Record<string, string | number | null>, RegExp][] = [
      [{ cantidad: 9.5 }, /mfg_orders_cantidad_valida/],
      [{ cantidad: 'diez' }, /mfg_orders_cantidad_valida/],
      [{ cantidad: 0 }, /mfg_orders_cantidad_valida/],
      [{ fecha_entrega: '2026-02-30' }, /mfg_orders_fecha_entrega_valida/],
      [{ fecha_entrega: '15/12/2026' }, /mfg_orders_fecha_entrega_valida/],
      [{ ruta: 'alistamiento,fundicion' }, /mfg_orders_ruta_valida/],
    ];
    for (const [extra, error] of casos) {
      await expect(
        sentenciaOrden(valoresOrden(e.producto, e.a.coordinador, extra)).run(),
        JSON.stringify(extra),
      ).rejects.toThrow(error);
    }
  });

  it('AR-08: una orden raíz no puede terminar en -S seguido de dígitos', async () => {
    const e = await crearEscena();
    for (const codigo of ['OP-1-S1', 'OP-1-s12', 'L-S0']) {
      await expect(
        sentenciaOrden(valoresOrden(e.producto, e.a.coordinador, { codigo })).run(),
        codigo,
      ).rejects.toThrow(/mfg_orders_codigo_reservado/);
    }
    for (const codigo of ['OP-1-S', 'OP-1-S1A', 'OP-S1-2', `LOTE-${uuidv7().slice(-6)}`]) {
      await sentenciaOrden(valoresOrden(e.producto, e.a.coordinador, { codigo })).run();
    }
  });

  it('nace abierta, con version 1 y con la copia exacta del producto', async () => {
    const e = await crearEscena();
    await expect(
      sentenciaOrden(
        valoresOrden(e.producto, e.a.coordinador, { producto_descripcion: 'Otra' }),
      ).run(),
    ).rejects.toThrow(/la copia del producto de la orden no coincide/);
    await expect(
      sentenciaOrden(valoresOrden(e.producto, e.a.coordinador, { version: 2 })).run(),
    ).rejects.toThrow(/nace abierta y con version 1/);
    // La raíz es su propia raíz; una "suborden" sin novedad no cumple el árbol.
    await expect(
      sentenciaOrden(valoresOrden(e.producto, e.a.coordinador, { raiz_id: e.orden })).run(),
    ).rejects.toThrow(/mfg_orders_arbol_coherente/);
  });

  it('ruta, producto, copia y árbol son inmutables; version sube en 1', async () => {
    const e = await crearEscena();
    await expect(
      ejecutar(
        "UPDATE mfg_orders SET ruta = 'fundicion', version = version + 1 WHERE id = ?",
        e.orden,
      ),
    ).rejects.toThrow(/los datos fijos de una orden de producción no cambian/);
    await expect(
      ejecutar(
        "UPDATE mfg_orders SET producto_material = 'Acero', version = version + 1 WHERE id = ?",
        e.orden,
      ),
    ).rejects.toThrow(/los datos fijos de una orden de producción no cambian/);
    await expect(
      ejecutar('UPDATE mfg_orders SET updated_at = updated_at WHERE id = ?', e.orden),
    ).rejects.toThrow(/incrementar version en 1/);
  });

  it('la copia del producto no cambia cuando cambia el producto', async () => {
    const e = await crearEscena();
    await ejecutar(
      "UPDATE products SET descripcion = 'Buje nuevo', version = version + 1 WHERE id = ?",
      e.producto.id,
    );
    expect(await fila('SELECT producto_descripcion FROM mfg_orders WHERE id = ?', e.orden)).toEqual(
      { producto_descripcion: 'Buje de bronce' },
    );
  });
});

describe('incident_photos (mismo contrato que evidences)', () => {
  it('nace sin subir y solo admite marcarse como subida una vez', async () => {
    const e = await crearEscena();
    await producir(e.orden, 'fundicion', 10, e.a.supervisor);
    const tipo = await crearTipo(e.a.supervisor, true);
    const novedad = await crearNovedad(e.orden, 'fundicion', tipo, 2, e.a.supervisor);
    const t = ahora();
    const id = uuidv7();
    const insertar = (subido: number) =>
      ejecutar(
        `INSERT INTO incident_photos (id, incident_id, storage_key, mime, tamano_bytes, sha256, subido, subido_at, created_at, updated_at)
         VALUES (?, ?, ?, 'image/webp', 2048, ?, ?, ?, ?, ?)`,
        subido === 1 ? uuidv7() : id,
        novedad,
        `fotos/${uuidv7()}`,
        SHA,
        subido,
        subido === 1 ? t : null,
        t,
        t,
      );
    await expect(insertar(1)).rejects.toThrow(/una foto de novedad nace sin subir/);
    await insertar(0);
    await expect(
      ejecutar("UPDATE incident_photos SET mime = 'image/png' WHERE id = ?", id),
    ).rejects.toThrow(/solo admite marcarse como subida/);
    await ejecutar('UPDATE incident_photos SET subido = 1, subido_at = ? WHERE id = ?', t, id);
    await expect(
      ejecutar('UPDATE incident_photos SET subido = 1, subido_at = ? WHERE id = ?', ahora(), id),
    ).rejects.toThrow(/solo admite marcarse como subida/);
  });

  it('mime, tamaño y sha256 válidos', async () => {
    const e = await crearEscena();
    await producir(e.orden, 'fundicion', 10, e.a.supervisor);
    const novedad = await crearNovedad(
      e.orden,
      'fundicion',
      await crearTipo(e.a.supervisor),
      1,
      e.a.supervisor,
    );
    const t = ahora();
    const intentar = (mime: string, tamano: number, sha: string) =>
      ejecutar(
        `INSERT INTO incident_photos (id, incident_id, storage_key, mime, tamano_bytes, sha256, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        uuidv7(),
        novedad,
        `fotos/${uuidv7()}`,
        mime,
        tamano,
        sha,
        t,
        t,
      );
    await expect(intentar('image/gif', 10, SHA)).rejects.toThrow(/incident_photos_mime_valido/);
    await expect(intentar('image/jpeg', 6 * 1024 * 1024, SHA)).rejects.toThrow(
      /incident_photos_tamano_valido/,
    );
    await expect(intentar('image/jpeg', 10, 'A'.repeat(64))).rejects.toThrow(
      /incident_photos_sha256_hex/,
    );
  });
});

describe('purchase_orders y purchase_order_lines (ADR 0037)', () => {
  it('el PDF se declara una vez y se marca subido una vez; el resto es fijo', async () => {
    const e = await crearEscena();
    // Sin PDF declarado: el caso de una orden anterior a la v2.1.
    const { ordenCompra } = await crearCompra(e.producto.id, e.a.coordinador, 500, false);
    await ejecutar(
      'UPDATE purchase_orders SET pdf_storage_key = ?, pdf_tamano_bytes = 1000, pdf_sha256 = ? WHERE id = ?',
      `ordenes-compra/${ordenCompra}`,
      SHA,
      ordenCompra,
    );
    await expect(
      ejecutar(
        'UPDATE purchase_orders SET pdf_sha256 = ? WHERE id = ?',
        'c'.repeat(64),
        ordenCompra,
      ),
    ).rejects.toThrow(/solo admite declarar y marcar subido su PDF/);
    await ejecutar(
      'UPDATE purchase_orders SET pdf_subido = 1, pdf_subido_at = ? WHERE id = ?',
      ahora(),
      ordenCompra,
    );
    await expect(
      ejecutar("UPDATE purchase_orders SET cliente = 'CLI2' WHERE id = ?", ordenCompra),
    ).rejects.toThrow(/solo admite declarar y marcar subido su PDF/);
    await expect(
      ejecutar(
        'UPDATE purchase_orders SET pdf_subido = 0, pdf_subido_at = NULL WHERE id = ?',
        ordenCompra,
      ),
    ).rejects.toThrow(/solo admite declarar y marcar subido su PDF/);
  });

  it('PDF de más de 10 MiB, cliente y número repetidos y cantidad no entera se rechazan', async () => {
    const e = await crearEscena();
    const { ordenCompra, linea } = await crearCompra(e.producto.id, e.a.coordinador, 500, false);
    await expect(
      ejecutar(
        'UPDATE purchase_orders SET pdf_storage_key = ?, pdf_tamano_bytes = ?, pdf_sha256 = ? WHERE id = ?',
        `ordenes-compra/${ordenCompra}`,
        11 * 1024 * 1024,
        SHA,
        ordenCompra,
      ),
    ).rejects.toThrow(/purchase_orders_pdf_declarado/);
    const numero = await fila<{ numero: string }>(
      'SELECT numero FROM purchase_orders WHERE id = ?',
      ordenCompra,
    );
    const t = ahora();
    await expect(
      ejecutar(
        `INSERT INTO purchase_orders (id, numero, cliente, fecha, creada_por, created_at, updated_at)
         VALUES (?, ?, 'CLI1', '2026-11-16', ?, ?, ?)`,
        uuidv7(),
        numero?.numero ?? '',
        e.a.coordinador,
        t,
        t,
      ),
    ).rejects.toThrow(
      /UNIQUE constraint failed: purchase_orders\.cliente, purchase_orders\.numero/,
    );
    await expect(
      ejecutar("UPDATE purchase_order_lines SET descripcion = 'otra' WHERE id = ?", linea),
    ).rejects.toThrow(/una línea de orden de compra es inmutable/);
    await expect(
      ejecutar('UPDATE purchase_order_lines SET cantidad = 10 WHERE id = ?', linea),
    ).rejects.toThrow(/la cantidad de una línea solo cambia por corrección/);
  });
});

describe('po_allocations: inserción', () => {
  it('nace con piezas y el producto de la línea es el de la orden', async () => {
    const e = await crearEscena();
    const otro = await crearProducto(e.a.coordinador);
    const { linea } = await crearCompra(otro.id, e.a.coordinador);
    await expect(sentenciaAsignacion(linea, e.orden, 1, e.a.coordinador).run()).rejects.toThrow(
      /PRODUCTO_NO_COINCIDE/,
    );
    const propia = await crearCompra(e.producto.id, e.a.coordinador);
    await expect(
      sentenciaAsignacion(propia.linea, e.orden, 0, e.a.coordinador).run(),
    ).rejects.toThrow(/una asignación nace con piezas/);
  });
});

describe('importación de productos (ADR 0035; AR-04 y AR-13)', () => {
  async function lote(creadoPor: string, huella: string) {
    const id = uuidv7();
    const t = ahora();
    await ejecutar(
      `INSERT INTO import_batches (id, nombre_archivo, huella, total_filas, nuevas, cambian, sin_cambios, errores, creado_por, created_at, updated_at)
       VALUES (?, 'productos.xlsx', ?, 2, 1, 0, 0, 1, ?, ?, ?)`,
      id,
      huella,
      creadoPor,
      t,
      t,
    );
    return id;
  }
  const aplicar = (id: string, quien: string) =>
    ejecutar(
      "UPDATE import_batches SET estado = 'aplicado', aplicado_por = ?, aplicado_at = ? WHERE id = ?",
      quien,
      ahora(),
      id,
    );

  it('solo validado → aplicado; reaplicar responde IMPORTACION_YA_APLICADA', async () => {
    const e = await crearEscena();
    const huella = 'd'.repeat(63) + '1';
    const id = await lote(e.a.coordinador, huella);
    // AR-13: solo se deduplican los lotes validados.
    await expect(lote(e.a.coordinador, huella)).rejects.toThrow(
      /UNIQUE constraint failed: import_batches\.huella/,
    );
    await aplicar(id, e.a.coordinador);
    await expect(aplicar(id, e.a.coordinador)).rejects.toThrow(/IMPORTACION_YA_APLICADA/);
    // Ya aplicado, el mismo archivo se puede volver a importar.
    await lote(e.a.coordinador, huella);
  });

  it('una fila nace en un lote validado y solo puede pasar de nueva o cambia a conflicto', async () => {
    const e = await crearEscena();
    const id = await lote(e.a.coordinador, 'e'.repeat(63) + '2');
    const t = ahora();
    const fila1 = uuidv7();
    const insertarFila = (filaId: string, numero: number, clase: string, errores: string | null) =>
      ejecutar(
        `INSERT INTO import_rows (id, batch_id, numero_fila, codigo, clase, errores_json, created_at, updated_at)
         VALUES (?, ?, ?, 'AAA-XXX-0001', ?, ?, ?, ?)`,
        filaId,
        id,
        numero,
        clase,
        errores,
        t,
        t,
      );
    await expect(insertarFila(uuidv7(), 3, 'conflicto', null)).rejects.toThrow(
      /nace clasificada en un lote validado/,
    );
    await expect(insertarFila(uuidv7(), 3, 'error', null)).rejects.toThrow(
      /import_rows_errores_coherentes/,
    );
    await insertarFila(fila1, 4, 'nueva', null);
    await insertarFila(uuidv7(), 5, 'error', JSON.stringify({ codigo: 'vacío' }));
    await expect(
      ejecutar("UPDATE import_rows SET clase = 'sin_cambios' WHERE id = ?", fila1),
    ).rejects.toThrow(/solo puede marcarse como conflicto/);
    await ejecutar("UPDATE import_rows SET clase = 'conflicto' WHERE id = ?", fila1);
    await aplicar(id, e.a.coordinador);
    await expect(insertarFila(uuidv7(), 6, 'nueva', null)).rejects.toThrow(
      /nace clasificada en un lote validado/,
    );
  });
});

describe('stage_balance: forma de la vista', () => {
  it('una fila por etapa de la ruta de la orden, con en_proceso = entradas − buenas − detenidas', async () => {
    const e = await crearEscena({ cantidad: 50, ruta: 'fundicion,alistamiento' });
    const filas = await todas<{
      etapa: string;
      posicion: number;
      entradas: number;
      en_proceso: number;
    }>(
      'SELECT etapa, posicion, entradas, en_proceso FROM stage_balance WHERE order_id = ? ORDER BY posicion',
      e.orden,
    );
    expect(filas).toEqual([
      { etapa: 'fundicion', posicion: 1, entradas: 50, en_proceso: 50 },
      { etapa: 'alistamiento', posicion: 2, entradas: 0, en_proceso: 0 },
      { etapa: 'recepcion', posicion: 3, entradas: 0, en_proceso: 0 },
    ]);
    expect(ETAPAS).toContain('recepcion');
  });

  it('EXPLAIN: la conservación de una orden no recorre todas las órdenes', async () => {
    const e = await crearEscena();
    const { results } = await env.DB.prepare(
      'EXPLAIN QUERY PLAN SELECT 1 FROM stage_balance AS b WHERE b.order_id = ? AND b.en_proceso < 0',
    )
      .bind(e.orden)
      .all<{ detail: string }>();
    const plan = results.map((r) => r.detail).join(' | ');
    // La orden se busca por su clave primaria (sin un SCAN de mfg_orders).
    expect(plan).not.toMatch(/SCAN o\b|SCAN mfg_orders/);
    expect(plan, plan).toMatch(/SEARCH (o|mfg_orders) USING INDEX sqlite_autoindex_mfg_orders_1/);
  });
});
