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
import { PDF_PRUEBA, subirPdfPrueba } from './v2-pdf';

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

export async function nuevoProducto(
  a: Actores,
  extra: Record<string, unknown> = {},
): Promise<Producto> {
  const r = await api('/products', {
    token: a.coordinador.token,
    body: {
      codigo: `V2-${uuidv7().slice(-12)}`,
      cliente: 'CLI3',
      descripcion: 'Buje',
      material: 'Bronce',
      peso_kg: 1,
      ...extra,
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
  extra: Record<string, unknown> = {},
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
      ...extra,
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
      pdf: PDF_PRUEBA.meta,
    },
  });
  expect(r.status).toBe(201);
  const detalle = await r.json<DetalleOrdenCompra>();
  // v2.2 (B5): el PDF debe estar subido para asignar.
  await subirPdfPrueba(a.coordinador.token, detalle.orden_compra.id);
  return detalle.lineas[0]!.id;
}

export function asignar(a: Actores, lineId: string, orderId: string, cantidad: number) {
  return api('/allocations', {
    token: a.coordinador.token,
    body: { line_id: lineId, order_id: orderId, cantidad },
  });
}

/** Orden de compra de un cliente con una línea del producto y su PDF ya subido (v2.2, B5). */
export async function nuevaOrdenCompra(
  a: Actores,
  producto: Producto,
  cantidad: number,
  cliente = 'CLI-OC',
): Promise<{ id: string; linea: string }> {
  const r = await api('/purchase-orders', {
    token: a.coordinador.token,
    body: {
      numero: `OC-${uuidv7().slice(-10)}`,
      cliente,
      fecha: '2027-07-01',
      lineas: [{ product_id: producto.id, descripcion: 'Buje', cantidad }],
      pdf: PDF_PRUEBA.meta,
    },
  });
  expect(r.status).toBe(201);
  const detalle = await r.json<DetalleOrdenCompra>();
  await subirPdfPrueba(a.coordinador.token, detalle.orden_compra.id);
  return { id: detalle.orden_compra.id, linea: detalle.lineas[0]!.id };
}

/** Cuerpo de `POST /heats` con ids nuevos; `extra` pisa cualquier campo. */
export function cuerpoColada(
  ordenes: { order_id: string; piezas: number }[],
  extra: Record<string, unknown> = {},
) {
  return {
    id: uuidv7(),
    fecha_hora: new Date().toISOString(),
    familia: 'acero',
    chatarra_kg: 200,
    retorno_kg: 50,
    aleaciones_kg: 5,
    ordenes: ordenes.map((o) => ({ id: uuidv7(), ...o })),
    client_created_at: new Date().toISOString(),
    ...extra,
  };
}

export function registrarColadaApi(a: Actores, cuerpo: Record<string, unknown>, token?: string) {
  return api('/heats', { token: token ?? a.supervisor.token, body: cuerpo });
}
