/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return -- las respuestas JSON de la API se leen sin tipar en esta prueba de contrato */
// v3.5 · J7 (I1, ADR 0069): una orden de producción por requerimiento, con sus productos como líneas
// numeradas (OP-0012-1, OP-0012-2…), desde el requerimiento, desde la orden de compra y desde una
// devolución; agregar una línea a una orden existente.
import { uuidv7 } from '@catmetal/shared';
import { env, exports } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { api, esperarError } from './fase2-helpers';
import { PDF_PRUEBA, subirPdfPrueba } from './v2-pdf';
import { type Actores, crearActores, nuevoProducto } from './v2-helpers';

let a: Actores;
let p1: { id: string; codigo: string };
let p2: { id: string; codigo: string };
void exports;

const linea = (producto: { id: string }, extra: Record<string, unknown> = {}) => ({
  id: uuidv7(),
  prioridad: 2,
  cliente: 'CLI-J7',
  product_id: producto.id,
  unidades: 5,
  fecha_entrega: '2099-01-01',
  ...extra,
});
const crear = (lineas: Record<string, unknown>[], extra: Record<string, unknown> = {}) =>
  api('/req-lines', { token: a.coordinador.token, body: { lineas, ...extra } });
const lista = async () =>
  await (await api('/req-lines', { token: a.coordinador.token })).json<any[]>();

beforeAll(async () => {
  a = await crearActores();
  p1 = await nuevoProducto(a, { peso_kg: 2 });
  p2 = await nuevoProducto(a, { peso_kg: 3 });
});

describe('orden de producción con varias líneas', () => {
  it('un requerimiento con dos clientes crea una orden por cliente, con sus líneas numeradas', async () => {
    const l1 = linea(p1, { cliente: 'CLI-J7-A' });
    const l2 = linea(p2, { cliente: 'CLI-J7-A' });
    const l3 = linea(p1, { cliente: 'CLI-J7-B' });
    expect((await crear([l1, l2, l3])).status).toBe(201);
    const todas = await lista();
    const por = (id: string) => todas.find((x) => x.id === id);
    expect(por(l1.id).orden_codigo).toBe(por(l2.id).orden_codigo);
    expect(por(l3.id).orden_codigo).not.toBe(por(l1.id).orden_codigo);
    expect([por(l1.id).linea, por(l2.id).linea, por(l3.id).linea]).toEqual([1, 2, 1]);
    expect(por(l2.id).codigo).toBe(`${por(l1.id).orden_codigo}-2`);
    // La línea trae lo que la pantalla necesita: descripción y etapas del producto.
    expect(por(l1.id)).toHaveProperty('producto_descripcion');
    expect(por(l1.id)).toHaveProperty('ruta');
  });

  it('agrega una línea a una orden existente (mismo cliente) con el siguiente número', async () => {
    const l1 = linea(p1, { cliente: 'CLI-J7-C' });
    await crear([l1]);
    const orden = (await lista()).find((x) => x.id === l1.id).orden_codigo as string;
    const nueva = linea(p2, { cliente: 'CLI-J7-C' });
    expect((await crear([nueva], { orden_codigo: orden })).status).toBe(201);
    const otra = linea(p2, { cliente: 'CLI-J7-C' });
    expect((await crear([otra], { orden_codigo: orden })).status).toBe(201);
    const todas = await lista();
    expect(todas.filter((x) => x.orden_codigo === orden).map((x) => [x.linea, x.codigo])).toEqual([
      [1, `${orden}-1`],
      [2, `${orden}-2`],
      [3, `${orden}-3`],
    ]);
    // De otro cliente no entra; una orden que no existe tampoco.
    await esperarError(
      await crear([linea(p1, { cliente: 'OTRO' })], { orden_codigo: orden }),
      422,
      'LINEA_DE_OTRO_CLIENTE',
    );
    await esperarError(
      await crear([linea(p1, { cliente: 'CLI-J7-C' })], { orden_codigo: 'OP-9999' }),
      404,
      'NO_ENCONTRADO',
    );
  });

  it('la base impide una línea de otro cliente en la misma orden y cambiar la orden de una línea', async () => {
    const l1 = linea(p1, { cliente: 'CLI-J7-D' });
    await crear([l1]);
    const fila = (await lista()).find((x) => x.id === l1.id);
    await expect(
      env.DB.prepare(
        `INSERT INTO req_lines (id, codigo, orden_codigo, linea, prioridad, cliente, product_id, unidades, fecha_entrega, estado, tipo, creada_por, version, created_at, updated_at)
         SELECT ?, 'X-1', ?, 9, 2, 'OTRO', product_id, 1, fecha_entrega, 'nueva', 'normal', creada_por, 1, created_at, updated_at FROM req_lines WHERE id = ?`,
      )
        .bind(uuidv7(), fila.orden_codigo, l1.id)
        .run(),
    ).rejects.toThrow(/LINEA_DE_OTRO_CLIENTE/);
    await expect(
      env.DB.prepare(
        "UPDATE req_lines SET orden_codigo = 'OP-1', version = version + 1 WHERE id = ?",
      )
        .bind(l1.id)
        .run(),
    ).rejects.toThrow(/no cambian/);
  });

  it('una orden de compra con dos productos genera UNA orden de producción con dos líneas', async () => {
    const r = await api('/purchase-orders', {
      token: a.coordinador.token,
      body: {
        numero: `OC-${uuidv7().slice(-10)}`,
        cliente: 'CLI-J7-OC',
        fecha: '2027-07-01',
        lineas: [
          { product_id: p1.id, descripcion: 'Buje', cantidad: 4 },
          { product_id: p2.id, descripcion: 'Tapa', cantidad: 6 },
        ],
        pdf: PDF_PRUEBA.meta,
      },
    });
    expect(r.status).toBe(201);
    const oc = (await r.json<any>()).orden_compra.id as string;
    await subirPdfPrueba(a.coordinador.token, oc);
    const generadas = (await lista()).filter((x) => x.purchase_order_id === oc);
    expect(generadas).toHaveLength(2);
    expect(new Set(generadas.map((x) => x.orden_codigo)).size).toBe(1);
    expect(generadas.map((x) => x.linea).sort()).toEqual([1, 2]);
    expect(generadas[0].codigo).toMatch(/^OP-\d{4}-[12]$/);
  });
});

describe('producido vs solicitado por línea (J8)', () => {
  it('cada línea trae solicitado, producido, malas y pendiente; las malas se reparten y cuadran', async () => {
    const prod = await nuevoProducto(a, { peso_kg: 1 });
    await env.DB.prepare(
      "UPDATE products SET familia3='gris', clase='cl20', version=version+1 WHERE id=?",
    )
      .bind(prod.id)
      .run();
    const l1 = linea(prod, { cliente: 'CLI-J8', unidades: 10, prioridad: 1 });
    const l2 = linea(prod, { cliente: 'CLI-J8', unidades: 20, prioridad: 2 });
    await crear([l1, l2]);
    const colada = uuidv7();
    const item = uuidv7();
    const r = await api('/pours', {
      token: a.supervisor.token,
      body: {
        id: colada,
        client_created_at: new Date().toISOString(),
        cuba: 'hierro_300',
        familia: 'gris',
        clase: 'cl20',
        cargas: [{ tipo: 'material', clave: 'chatarra_hr', cantidad: 5000, unidad: 'kg' }],
        renglones: [{ id: item, product_id: prod.id, buenas: 12, malas: 4 }],
      },
    });
    expect(r.status).toBe(201);
    await api(`/pours/${colada}/close`, { token: a.supervisor.token, body: {} });
    await api(`/pours/${colada}/decisions`, {
      token: a.coordinador.token,
      body: { decisiones: [{ id: uuidv7(), item_id: item, tipo: 'aprobar', piezas: 9 }] },
    });
    const todas = await lista();
    const x1 = todas.find((x) => x.id === l1.id);
    const x2 = todas.find((x) => x.id === l2.id);
    expect(x1).toMatchObject({ unidades: 10, cumplidas: 10, pendientes: 0 });
    expect(x2).toMatchObject({ unidades: 20, cumplidas: 2, pendientes: 18 });
    expect(x1.malas + x2.malas).toBe(4);
    expect(x1.malas).toBe(1);
    expect(x2.malas).toBe(3);
    expect(x1.por_aprobar + x2.por_aprobar).toBe(3);
  });
});
