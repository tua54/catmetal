// F2.3: subida y lectura de las fotos de novedades de etapa (R2 local real).
import {
  type DetalleOrdenProduccion,
  type FotoNovedadEtapa,
  type OrdenProduccion,
  type Producto,
  type TipoNovedadEtapa,
  uuidv7,
} from '@catmetal/shared';
import { exports } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { sha256Hex } from '../src/dominio/evidencias';
import { BASE, cabecerasCliente, ORIGEN } from './auth-helpers';
import { jpeg, png } from './fase2-consumos-helpers';
import {
  api,
  auditoriaDesde,
  esperarError,
  sesion,
  type SesionDeRol,
  ultimoSeq,
} from './fase2-helpers';

let admin: SesionDeRol;
let coordinador: SesionDeRol;
let supervisor: SesionDeRol;
let otroSupervisor: SesionDeRol;
let tipo: TipoNovedadEtapa;
let orden: OrdenProduccion;

beforeAll(async () => {
  [admin, coordinador, supervisor, otroSupervisor] = await Promise.all([
    sesion('admin'),
    sesion('coordinador_logistica'),
    sesion('supervisor'),
    sesion('supervisor'),
  ]);
  const producto = await (
    await api('/products', {
      token: coordinador.token,
      body: {
        codigo: `FO-${uuidv7().slice(-12)}`,
        cliente: 'CLI1',
        descripcion: 'Buje',
        material: 'Bronce',
        peso_kg: 1,
      },
    })
  ).json<Producto>();
  tipo = await (
    await api('/incident-types', {
      token: supervisor.token,
      body: { nombre: `Grieta ${uuidv7().slice(-10)}`, exige_foto: true },
    })
  ).json<TipoNovedadEtapa>();
  orden = await (
    await api('/mfg-orders', {
      token: coordinador.token,
      body: {
        codigo: `FO-${uuidv7().slice(-12)}`,
        product_id: producto.id,
        cantidad: 100,
        fecha_entrega: '2027-03-31',
        ruta: 'fundicion',
      },
    })
  ).json<OrdenProduccion>();
});

/** Declara una novedad con una foto y devuelve la foto (bytes incluidos). */
async function declararFoto(mime = 'image/jpeg', bytes: Uint8Array = jpeg(300)) {
  const id = uuidv7();
  const r = await api(`/mfg-orders/${orden.id}/incidents`, {
    token: supervisor.token,
    body: {
      id: uuidv7(),
      tipo_id: tipo.id,
      etapa: 'fundicion',
      cantidad: 0,
      descripcion: 'Grieta en el cuello',
      client_created_at: new Date().toISOString(),
      fotos: [{ id, mime, tamano_bytes: bytes.byteLength, sha256: await sha256Hex(bytes) }],
    },
  });
  expect(r.status).toBe(201);
  return { id, bytes };
}

async function subir(
  token: string,
  id: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<Response> {
  const headers = cabecerasCliente({ Origin: ORIGEN });
  headers.set('Content-Type', contentType);
  headers.set('Authorization', `Bearer ${token}`);
  return exports.default.fetch(
    new Request(`${BASE}/api/v1/incident-photos/${id}`, { method: 'PUT', headers, body: bytes }),
  );
}

describe('fotos de novedades de etapa', () => {
  it('el autor sube la foto, queda auditada y es idempotente', async () => {
    const f = await declararFoto();
    const seq = await ultimoSeq();
    const r = await subir(supervisor.token, f.id, f.bytes, 'image/jpeg');
    expect(r.status).toBe(200);
    expect(await r.json<FotoNovedadEtapa>()).toMatchObject({ id: f.id, subido: true });
    const filas = await auditoriaDesde(seq);
    expect(filas.map((x) => [x.accion, x.order_id])).toEqual([
      ['foto_novedad_etapa.subida', orden.id],
    ]);
    // Misma foto otra vez: 200 sin escribir; otra distinta: 409.
    expect((await subir(supervisor.token, f.id, f.bytes, 'image/jpeg')).status).toBe(200);
    expect(await auditoriaDesde(seq)).toHaveLength(1);
    await esperarError(
      await subir(supervisor.token, f.id, jpeg(301), 'image/jpeg'),
      409,
      'EVIDENCIA_YA_SUBIDA',
    );
  });

  it('una foto de varios cientos de KB pasa el límite general de 64 KB de la API', async () => {
    const f = await declararFoto('image/jpeg', jpeg(400_000));
    const r = await subir(supervisor.token, f.id, f.bytes, 'image/jpeg');
    expect(r.status).toBe(200);
    expect(await r.json<FotoNovedadEtapa>()).toMatchObject({ subido: true });
  });

  it('solo el autor de la novedad sube; otros usuarios → 403; foto desconocida → 404', async () => {
    const f = await declararFoto();
    for (const s of [otroSupervisor, coordinador, admin]) {
      await esperarError(
        await subir(s.token, f.id, f.bytes, 'image/jpeg'),
        403,
        'PERMISO_DENEGADO',
      );
    }
    const r = await subir(supervisor.token, uuidv7(), f.bytes, 'image/jpeg');
    expect(r.status).toBe(404);
  });

  it('el tipo real (magic bytes) debe coincidir con el declarado; no queda subida', async () => {
    const f = await declararFoto('image/jpeg', jpeg(300));
    const r = await subir(supervisor.token, f.id, png(300), 'image/jpeg');
    expect(r.status).toBe(415);
    const d = await (
      await api(`/mfg-orders/${orden.id}`, { token: admin.token })
    ).json<DetalleOrdenProduccion>();
    const foto = d.novedades.flatMap((n) => n.fotos).find((x) => x.id === f.id);
    expect(foto?.subido).toBe(false);
  });

  it('GET: solo una foto subida, con su tipo y sin exponer la clave de R2', async () => {
    const f = await declararFoto();
    expect((await api(`/incident-photos/${f.id}`, { token: admin.token })).status).toBe(404);
    await subir(supervisor.token, f.id, f.bytes, 'image/jpeg');
    const r = await api(`/incident-photos/${f.id}`, { token: admin.token });
    expect(r.status).toBe(200);
    expect(r.headers.get('Content-Type')).toBe('image/jpeg');
    expect(r.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(f.bytes);
    const d = await (
      await api(`/mfg-orders/${orden.id}`, { token: coordinador.token })
    ).json<DetalleOrdenProduccion>();
    expect(JSON.stringify(d)).not.toContain('storage_key');
    expect(JSON.stringify(d)).not.toContain('novedades-etapa/');
  });
});
