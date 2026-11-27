// F1.4: el seed v2 y las muestras anonimizadas. El SQL del seed se aplica a la D1 local real con todos
// sus triggers (conservación, suborden, cierre, asignaciones): si viola una invariante, falla aquí.
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import {
  ORDEN_COMPRA_MUESTRA,
  PRODUCTOS_MUESTRA,
  generarCsv,
  generarPdf,
  generarXlsx,
} from '../../../scripts/generar-muestras-v2.mjs';
import { USUARIOS_SEED, construirSqlV2 } from '../../../scripts/seed-v2.mjs';
import { fila, todas } from './v2-fixtures';

const AHORA = new Date('2026-11-19T12:00:00.000Z');

describe('muestras anonimizadas (F1.4)', () => {
  it('son deterministas: mismos bytes en cada corrida', () => {
    expect(generarXlsx()).toEqual(generarXlsx());
    expect(generarCsv()).toEqual(generarCsv());
    expect(generarPdf()).toEqual(generarPdf());
  });

  it('los productos son inventados: códigos y clientes genéricos, sin duplicados', () => {
    expect(PRODUCTOS_MUESTRA).toHaveLength(30);
    for (const p of PRODUCTOS_MUESTRA) {
      expect(p.codigo).toMatch(/^[A-Z]{3}-[A-Z]{3}-\d{4}$/);
      expect(p.cliente).toMatch(/^CLI\d$/);
      expect(p.peso === null || p.peso > 0).toBe(true);
    }
    expect(new Set(PRODUCTOS_MUESTRA.map((p) => p.codigo)).size).toBe(30);
    // Hay una fila sin peso (válida) y un material "NA" (válido, supuesto de ADR 0035).
    expect(PRODUCTOS_MUESTRA.some((p) => p.peso === null)).toBe(true);
    expect(PRODUCTOS_MUESTRA.some((p) => p.material === 'NA')).toBe(true);
  });

  it('el CSV lleva BOM, separador ";" y los encabezados del contrato', () => {
    const bytes = generarCsv();
    // El tipo de TextDecoder de Workers no admite ignoreBOM: se comprueba el BOM en los bytes.
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const texto = '﻿' + new TextDecoder('utf-8').decode(bytes);
    expect(texto.startsWith('﻿CODIGO;CLIENTE;DESCRIPCION;MATERIAL;PESO\r\n')).toBe(true);
    expect(texto.trimEnd().split('\r\n')).toHaveLength(31);
    expect(texto).toContain(`${PRODUCTOS_MUESTRA[0]!.codigo};CLI1;`);
  });

  it('el XLSX es un ZIP válido con las partes de una hoja de cálculo', () => {
    const zip = generarXlsx();
    const vista = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    expect(vista.getUint32(0, true)).toBe(0x04034b50);
    const finDirectorio = zip.length - 22;
    expect(vista.getUint32(finDirectorio, true)).toBe(0x06054b50);
    expect(vista.getUint16(finDirectorio + 10, true)).toBe(6);
    const texto = new TextDecoder().decode(zip);
    for (const parte of [
      '[Content_Types].xml',
      'xl/workbook.xml',
      'xl/worksheets/sheet1.xml',
      'xl/sharedStrings.xml',
    ]) {
      expect(texto).toContain(parte);
    }
    // Encabezados en la fila 3 y primer producto en la fila 4.
    expect(texto).toContain('<row r="3">');
    expect(texto).toContain(PRODUCTOS_MUESTRA[0]!.codigo);
    expect(texto).not.toMatch(/<f>/);
  });

  it('el PDF es mínimo y válido: cabecera, xref coherente y fin de archivo', () => {
    const pdf = generarPdf();
    const texto = new TextDecoder('latin1').decode(pdf);
    expect(texto.startsWith('%PDF-1.4')).toBe(true);
    expect(texto.trimEnd().endsWith('%%EOF')).toBe(true);
    const inicioXref = Number(/startxref\n(\d+)\n/.exec(texto)![1]);
    expect(texto.slice(inicioXref, inicioXref + 4)).toBe('xref');
    expect(texto).toContain(ORDEN_COMPRA_MUESTRA.numero);
    expect(pdf.length).toBeLessThan(10 * 1024 * 1024);
  });
});

async function sembrarUsuarios(): Promise<void> {
  const roles = {
    [USUARIOS_SEED.admin]: 'admin',
    [USUARIOS_SEED.coordinador]: 'coordinador_logistica',
    [USUARIOS_SEED.supervisor1]: 'supervisor',
    [USUARIOS_SEED.supervisor2]: 'supervisor',
  };
  const t = AHORA.toISOString();
  await env.DB.batch(
    Object.entries(roles).map(([id, rol]) =>
      env.DB.prepare(
        'INSERT INTO users (id, nombre, email, password_hash, rol, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).bind(
        id,
        `Usuario ${rol}`,
        `${id}@catmetal.test`,
        'pbkdf2-sha256$100000$c2Fs$aGFzaA',
        rol,
        t,
        t,
      ),
    ),
  );
}

async function aplicarSeed(): Promise<ReturnType<typeof construirSqlV2>> {
  const seed = construirSqlV2(AHORA);
  await env.DB.batch(seed.sentencias.map((sql: string) => env.DB.prepare(sql)));
  return seed;
}

describe('seed v2 (F1.4)', () => {
  it('se aplica con todos los triggers, deja la escena esperada y es idempotente', async () => {
    await sembrarUsuarios();
    const seed = await aplicarSeed();

    expect(seed.conteos).toMatchObject({
      products: 30,
      incident_types: 6,
      mfg_orders: 6,
      stage_incidents: 2,
      purchase_orders: 3,
      purchase_order_lines: 3,
      po_allocations: 1,
      // v2.2: coladas con varias órdenes por colada y varias coladas por orden.
      heats: 5,
      heat_orders: 7,
    });

    // Orden principal: 1000 bujes, ruta completa, 100 rechazadas en mecanizado.
    const [principal] = await todas<{ id: string; estado: string; cantidad: number }>(
      "SELECT id, estado, cantidad FROM mfg_orders WHERE codigo = 'OP-2026-1000'",
    );
    expect(principal).toMatchObject({ estado: 'abierta', cantidad: 1000 });
    const saldos = await todas<{
      etapa: string;
      entradas: number;
      buenas: number;
      detenidas: number;
      en_proceso: number;
    }>(
      'SELECT etapa, entradas, buenas, detenidas, en_proceso FROM stage_balance WHERE order_id = ? ORDER BY posicion',
      principal!.id,
    );
    expect(saldos).toEqual([
      { etapa: 'fundicion', entradas: 1000, buenas: 1000, detenidas: 0, en_proceso: 0 },
      { etapa: 'mecanizado', entradas: 1000, buenas: 900, detenidas: 100, en_proceso: 0 },
      { etapa: 'alistamiento', entradas: 900, buenas: 900, detenidas: 0, en_proceso: 0 },
      { etapa: 'recepcion', entradas: 900, buenas: 0, detenidas: 0, en_proceso: 900 },
    ]);

    // El rechazo aprobado por el admin creó la suborden ligada (R7, R8).
    const suborden = await fila<{
      cantidad: number;
      ruta: string;
      estado: string;
      parent_id: string;
    }>("SELECT cantidad, ruta, estado, parent_id FROM mfg_orders WHERE codigo = 'OP-2026-1000-S1'");
    expect(suborden).toEqual({
      cantidad: 100,
      ruta: 'mecanizado,alistamiento',
      estado: 'abierta',
      parent_id: principal!.id,
    });
    const novedad = await fila<{ estado: string; decidida_por: string }>(
      "SELECT estado, decidida_por FROM stage_incidents WHERE etapa = 'mecanizado'",
    );
    expect(novedad).toEqual({ estado: 'aprobada', decidida_por: USUARIOS_SEED.admin });

    // Orden corta: recibida, cerrada y asignada a la orden de compra con su PDF declarado.
    const corta = await fila<{ estado: string; cerrada_at: string | null; ruta: string }>(
      "SELECT estado, cerrada_at, ruta FROM mfg_orders WHERE codigo = 'OP-2026-1001'",
    );
    expect(corta).toMatchObject({ estado: 'cerrada', ruta: 'fundicion,alistamiento' });
    expect(corta!.cerrada_at).not.toBeNull();
    const compra = await fila<{ pdf_subido: number; pdf_sha256: string; pdf_storage_key: string }>(
      'SELECT pdf_subido, pdf_sha256, pdf_storage_key FROM purchase_orders WHERE id = ?',
      seed.ids.compra,
    );
    expect(compra).toEqual({
      pdf_subido: 1,
      pdf_sha256: seed.pdf.sha256,
      pdf_storage_key: seed.pdf.clave,
    });
    const asignado = await fila<{ total: number }>(
      'SELECT sum(cantidad) AS total FROM po_allocations',
    );
    expect(asignado!.total).toBe(200);

    // v2.2 (ADR 0048): la orden con Ingeniería la terminó (plano, modelo y molde), pasó la cantidad
    // completa a fundición y esta ya empezó.
    const ing = await todas<{
      etapa: string;
      entradas: number;
      buenas: number;
      en_proceso: number;
    }>(
      "SELECT b.etapa, b.entradas, b.buenas, b.en_proceso FROM stage_balance b JOIN mfg_orders o ON o.id = b.order_id WHERE o.codigo = 'OP-2026-1003' ORDER BY b.posicion",
    );
    expect(ing).toEqual([
      { etapa: 'ingenieria', entradas: 100, buenas: 100, en_proceso: 0 },
      { etapa: 'fundicion', entradas: 100, buenas: 40, en_proceso: 60 },
      { etapa: 'mecanizado', entradas: 40, buenas: 0, en_proceso: 40 },
      { etapa: 'recepcion', entradas: 0, buenas: 0, en_proceso: 0 },
    ]);
    const elementos = await todas<{ fin: number; plano: number; modelo: number; molde: number }>(
      "SELECT r.fin, r.plano, r.modelo, r.molde FROM stage_reports r JOIN mfg_orders o ON o.id = r.order_id WHERE o.codigo = 'OP-2026-1003' AND r.etapa = 'ingenieria' AND r.tipo = 'avance' ORDER BY r.rowid",
    );
    expect(elementos).toEqual([
      { fin: 0, plano: 1, modelo: 1, molde: 0 },
      { fin: 1, plano: 1, modelo: 1, molde: 1 },
    ]);

    // Rechazo aprobado en fundición: la suborden arranca en fundición (pérdida) y hereda el cliente.
    const suborden2 = await fila<{ ruta: string; purchase_order_id: string; cantidad: number }>(
      "SELECT ruta, purchase_order_id, cantidad FROM mfg_orders WHERE codigo = 'OP-2026-1002-S1'",
    );
    expect(suborden2).toEqual({
      ruta: 'fundicion,mecanizado',
      purchase_order_id: seed.ids.compras[2],
      cantidad: 30,
    });

    // Cada orden se fabrica para una orden de compra (cliente); la suborden hereda el de su padre.
    const clientes = await todas<{ codigo: string; cliente: string }>(
      'SELECT o.codigo, po.cliente FROM mfg_orders o JOIN purchase_orders po ON po.id = o.purchase_order_id ORDER BY o.codigo',
    );
    expect(clientes.map((c) => c.codigo)).toEqual([
      'OP-2026-1000',
      'OP-2026-1000-S1',
      'OP-2026-1001',
      'OP-2026-1002',
      'OP-2026-1002-S1',
      'OP-2026-1003',
    ]);
    expect(clientes.find((c) => c.codigo === 'OP-2026-1000-S1')?.cliente).toBe(
      'Fundiciones del Valle S.A.S.',
    );

    // Coladas: bruto = chatarra + retorno + aleaciones; neto = piezas × peso; neto ≤ bruto;
    // varias órdenes por colada y varias coladas por orden.
    const coladas = await todas<{
      id: string;
      familia: string;
      bruto: number;
      neto: number;
      ordenes: number;
    }>(
      `SELECT h.id, h.familia, h.chatarra_kg + h.retorno_kg + h.aleaciones_kg AS bruto,
         sum(x.piezas * o.producto_peso_kg) AS neto, count(*) AS ordenes
       FROM heats h JOIN heat_orders x ON x.heat_id = h.id JOIN mfg_orders o ON o.id = x.order_id
       GROUP BY h.id ORDER BY h.fecha_hora`,
    );
    expect(coladas).toHaveLength(5);
    for (const c of coladas) {
      expect(c.neto).toBeLessThanOrEqual(c.bruto);
      expect(c.neto / c.bruto).toBeGreaterThan(0.3);
      expect(c.neto / c.bruto).toBeLessThan(0.95);
    }
    expect(coladas.some((c) => c.ordenes > 1)).toBe(true);
    const variasColadas = await fila<{ n: number }>(
      'SELECT count(*) AS n FROM (SELECT order_id FROM heat_orders GROUP BY order_id HAVING count(*) > 1)',
    );
    expect(variasColadas!.n).toBeGreaterThanOrEqual(2);
    // Cada colada es de la familia de los productos de sus órdenes.
    const incoherentes = await fila<{ n: number }>(
      'SELECT count(*) AS n FROM heat_orders x JOIN heats h ON h.id = x.heat_id JOIN mfg_orders o ON o.id = x.order_id JOIN products p ON p.id = o.product_id WHERE p.familia IS NOT h.familia',
    );
    expect(incoherentes!.n).toBe(0);

    // Cada fila de negocio del seed lleva su auditoría, con el estado final de la fila.
    const auditoria = await fila<{ n: number }>(
      "SELECT count(*) AS n FROM audit_log WHERE accion = 'seed' AND entidad IN ('products', 'incident_types', 'mfg_orders', 'stage_reports', 'stage_incidents', 'heats', 'heat_orders', 'purchase_orders', 'purchase_order_lines', 'po_allocations') AND id LIKE '019a3000-0030-%'",
    );
    expect(auditoria!.n).toBe(seed.auditoria);
    const auditoriaCorta = await fila<{ datos_despues: string }>(
      "SELECT datos_despues FROM audit_log WHERE entidad = 'mfg_orders' AND entidad_id = ?",
      seed.ids.ordenes[1]!,
    );
    expect(JSON.parse(auditoriaCorta!.datos_despues)).toMatchObject({
      estado: 'cerrada',
      version: 2,
    });

    // Idempotencia: una segunda corrida no cambia nada ni falla.
    const antes = await fila<{ n: number }>('SELECT count(*) AS n FROM audit_log');
    await aplicarSeed();
    const despues = await fila<{ n: number }>('SELECT count(*) AS n FROM audit_log');
    expect(despues!.n).toBe(antes!.n);
    const reportes = await fila<{ n: number }>('SELECT count(*) AS n FROM stage_reports');
    expect(reportes!.n).toBe(seed.conteos.stage_reports);
  });
});
