// F7.1: regresiones de la revisión de seguridad v2 (docs/auditoria/seguridad-v2.md).
//  - S-v2-01: el tablero de planta con más de 100 órdenes abiertas (límite de 100 parámetros por
//    sentencia de D1) respondía 500.
//  - S-v2-02: un supervisor no ve las novedades ni las fotos que reportó otro supervisor.
import { type DetalleOrdenProduccion, type TableroPlanta, uuidv7 } from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { exports } from 'cloudflare:workers';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { sha256Hex } from '../src/dominio/evidencias';
import { BASE, cabecerasCliente, ORIGEN } from './auth-helpers';
import { jpeg } from './fase2-consumos-helpers';
import { api, esperarError } from './fase2-helpers';
import { type Actores, crearActores, nuevaOrden, nuevoProducto } from './v2-helpers';

vi.setConfig({ testTimeout: 180_000, hookTimeout: 60_000 });

let a: Actores;

beforeAll(async () => {
  a = await crearActores();
});

describe('S-v2-01: el tablero con más de 100 órdenes abiertas', () => {
  it('responde con todas las órdenes y sus saldos (150 abiertas)', async () => {
    const p = await nuevoProducto(a);
    const ahora = new Date().toISOString();
    // Las órdenes se insertan directo (con todos los triggers) para no hacer 150 llamadas.
    const sentencias = Array.from({ length: 150 }, (_, i) => {
      const id = uuidv7();
      return env.DB.prepare(
        `INSERT INTO mfg_orders (id, codigo, product_id, producto_codigo, producto_cliente,
           producto_descripcion, producto_material, producto_peso_kg, cantidad, fecha_entrega, ruta,
           parent_id, raiz_id, origen_novedad_id, estado, cerrada_at, creada_por, version,
           created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 10, '2027-12-31', 'fundicion', NULL, ?, NULL, 'abierta',
           NULL, ?, 1, ?, ?)`,
      ).bind(
        id,
        `BULK-${String(i)}-${id.slice(-8)}`,
        p.id,
        p.codigo,
        p.cliente,
        p.descripcion,
        p.material,
        p.peso_kg,
        id,
        a.coordinador.usuario.id,
        ahora,
        ahora,
      );
    });
    await env.DB.batch(sentencias);
    const r = await api('/plant/board', { token: a.supervisor.token });
    expect(r.status).toBe(200);
    const tablero = await r.json<TableroPlanta>();
    expect(tablero.ordenes.length).toBeGreaterThanOrEqual(150);
    expect(tablero.ordenes.every((o) => o.saldos.length === 2)).toBe(true);
  });
});

async function subir(token: string, id: string, bytes: Uint8Array): Promise<Response> {
  const headers = cabecerasCliente({ Origin: ORIGEN });
  headers.set('Content-Type', 'image/jpeg');
  headers.set('Authorization', `Bearer ${token}`);
  return exports.default.fetch(
    new Request(`${BASE}/api/v1/incident-photos/${id}`, { method: 'PUT', headers, body: bytes }),
  );
}

describe('S-v2-02: visibilidad de novedades y fotos entre supervisores', () => {
  it('el detalle de la orden y la foto solo muestran al supervisor lo que reportó él', async () => {
    const otro = await crearActores();
    const o = await nuevaOrden(a, 50);
    const bytes = jpeg(300);
    const fotoId = uuidv7();
    const novedadId = uuidv7();
    const r = await api(`/mfg-orders/${o.id}/incidents`, {
      token: a.supervisor.token,
      body: {
        id: novedadId,
        tipo_id: a.tipo.id,
        etapa: 'fundicion',
        cantidad: 0,
        descripcion: 'Texto del supervisor A',
        client_created_at: new Date().toISOString(),
        fotos: [
          {
            id: fotoId,
            mime: 'image/jpeg',
            tamano_bytes: bytes.byteLength,
            sha256: await sha256Hex(bytes),
          },
        ],
      },
    });
    expect(r.status).toBe(201);
    expect((await subir(a.supervisor.token, fotoId, bytes)).status).toBe(200);

    const detalle = (token: string) =>
      api(`/mfg-orders/${o.id}`, { token }).then((x) => x.json<DetalleOrdenProduccion>());
    // El autor, el coordinador y el administrador la ven; el otro supervisor no.
    expect((await detalle(a.supervisor.token)).novedades).toHaveLength(1);
    expect((await detalle(a.coordinador.token)).novedades).toHaveLength(1);
    expect((await detalle(a.admin.token)).novedades).toHaveLength(1);
    const ajena = await detalle(otro.supervisor.token);
    expect(ajena.novedades).toEqual([]);
    expect(JSON.stringify(ajena)).not.toContain('Texto del supervisor A');
    expect(JSON.stringify(ajena)).not.toContain(fotoId);
    // Los saldos siguen visibles para todos (necesarios para reportar).
    expect(ajena.saldos.length).toBeGreaterThan(0);

    // La foto: el autor y los roles de gestión sí; el otro supervisor recibe 404.
    expect((await api(`/incident-photos/${fotoId}`, { token: a.supervisor.token })).status).toBe(
      200,
    );
    expect((await api(`/incident-photos/${fotoId}`, { token: a.admin.token })).status).toBe(200);
    await esperarError(
      await api(`/incident-photos/${fotoId}`, { token: otro.supervisor.token }),
      404,
      'NO_ENCONTRADO',
    );
  });
});
