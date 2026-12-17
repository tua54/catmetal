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
