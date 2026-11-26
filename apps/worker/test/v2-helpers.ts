// Utilidades compartidas por las pruebas v2 de correcciones y concurrencia: escenarios por la API
// real (productos, órdenes, reportes, recepción, órdenes de compra) sobre la D1 local.
import {
  type DetalleOrdenCompra,
  type DetalleOrdenProduccion,
  type OrdenProduccion,
  type Producto,
  type TipoNovedadEtapa,
  uuidv7,
} from '@catmetal/shared';
import { expect } from 'vitest';
import { api, sesion, type SesionDeRol } from './fase2-helpers';

export interface Actores {
  admin: SesionDeRol;
  coordinador: SesionDeRol;
  supervisor: SesionDeRol;
  tipo: TipoNovedadEtapa;
}

export async function crearActores(): Promise<Actores> {
  const [admin, coordinador, supervisor] = await Promise.all([
    sesion('admin'),
    sesion('coordinador_logistica'),
    sesion('supervisor'),
  ]);
  const tipo = await (
    await api('/incident-types', {
      token: supervisor.token,
      body: { nombre: `Defecto ${uuidv7().slice(-12)}`, exige_foto: false },
    })
  ).json<TipoNovedadEtapa>();
  return { admin, coordinador, supervisor, tipo };
}

export async function nuevoProducto(a: Actores): Promise<Producto> {
  const r = await api('/products', {
    token: a.coordinador.token,
    body: {
      codigo: `V2-${uuidv7().slice(-12)}`,
      cliente: 'CLI3',
      descripcion: 'Buje',
      material: 'Bronce',
      peso_kg: 1,
    },
  });
  expect(r.status).toBe(201);
  return r.json<Producto>();
}

export async function nuevaOrden(
  a: Actores,
  cantidad: number,
  ruta = 'fundicion',
  producto?: Producto,
): Promise<OrdenProduccion> {
  const p = producto ?? (await nuevoProducto(a));
  const r = await api('/mfg-orders', {
    token: a.coordinador.token,
    body: {
      codigo: `V2O-${uuidv7().slice(-12)}`,
      product_id: p.id,
      cantidad,
      fecha_entrega: '2027-07-31',
      ruta,
    },
  });
  expect(r.status).toBe(201);
  return r.json<OrdenProduccion>();
}

export async function reportar(
  a: Actores,
  orderId: string,
  cuerpo: Record<string, unknown>,
): Promise<{ status: number; id: string }> {
  const id = uuidv7();
  const r = await api(`/mfg-orders/${orderId}/reports`, {
    token: a.supervisor.token,
    body: { id, client_created_at: new Date().toISOString(), ...cuerpo },
  });
  return { status: r.status, id };
}

/** Inicia la etapa y reporta `buenas` (la etapa queda lista para recibir). */
export async function producir(a: Actores, orderId: string, etapa: string, buenas: number) {
  expect((await reportar(a, orderId, { etapa, tipo: 'inicio' })).status).toBe(201);
  const avance = await reportar(a, orderId, { etapa, tipo: 'avance', buenas, fin: true });
  expect(avance.status).toBe(201);
  return avance.id;
}

export async function recibir(a: Actores, orderId: string, recibidas: number, extra = {}) {
  const id = uuidv7();
  const r = await api(`/mfg-orders/${orderId}/receptions`, {
    token: a.coordinador.token,
    body: { id, recibidas, client_created_at: new Date().toISOString(), ...extra },
  });
  expect(r.status).toBe(201);
  return id;
}

export async function detalle(a: Actores, id: string): Promise<DetalleOrdenProduccion> {
  return (await api(`/mfg-orders/${id}`, { token: a.admin.token })).json<DetalleOrdenProduccion>();
}

/** Línea de orden de compra del producto, con la cantidad pedida. */
export async function nuevaLinea(a: Actores, producto: Producto, cantidad: number) {
  const r = await api('/purchase-orders', {
    token: a.coordinador.token,
    body: {
      numero: `OC-${uuidv7().slice(-10)}`,
      cliente: 'CLI3',
      fecha: '2027-07-01',
      lineas: [{ product_id: producto.id, descripcion: 'Buje', cantidad }],
      pdf: { tamano_bytes: 1000, sha256: 'a'.repeat(64) },
    },
  });
  expect(r.status).toBe(201);
  return (await r.json<DetalleOrdenCompra>()).lineas[0]!.id;
}

export function asignar(a: Actores, lineId: string, orderId: string, cantidad: number) {
  return api('/allocations', {
    token: a.coordinador.token,
    body: { line_id: lineId, order_id: orderId, cantidad },
  });
}
