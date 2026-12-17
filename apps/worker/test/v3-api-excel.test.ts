/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument -- las respuestas JSON de la API se leen sin tipar en esta prueba de contrato */
// v3.1 · D1 (ADR 0062): importación del requerimiento desde Excel (vista previa con errores por fila,
// confirmación, idempotente) y consolidado diario (solo líneas con producción ese día).
import { diaBogota, uuidv7 } from '@catmetal/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { api, esperarError } from './fase2-helpers';
import { type Actores, crearActores, nuevoProducto } from './v2-helpers';

let a: Actores;
let prod: { id: string; codigo: string };

const fila = (n: number, extra: Record<string, unknown> = {}) => ({
  numero_fila: n,
  interno: `OC-${uuidv7().slice(-8)}`,
  prioridad: 1,
  cliente: 'CLI-XLS',
  codigo_producto: prod.codigo,
  unidades: 12,
  fecha_entrega: '2099-03-01',
  observacion: null,
  ...extra,
});
const importar = (filas: unknown[], confirmar: boolean, token = a.coordinador.token) =>
  api('/req-lines/import', { token, body: { filas, confirmar } });

beforeAll(async () => {
  a = await crearActores();
  prod = await nuevoProducto(a, { peso_kg: 2 });
});

describe('POST /req-lines/import', () => {
  it('la vista previa marca los errores por fila y no escribe nada', async () => {
    const filas = [
      fila(4),
      fila(5, { codigo_producto: 'NO-EXISTE-XYZ' }),
      fila(6, { prioridad: 7 }),
      fila(7, { unidades: 'abc' }),
      fila(8, { fecha_entrega: '31/02/2099' }),
      fila(9, { cliente: null }),
    ];
    const r = await importar(filas, false);
    expect(r.status).toBe(200);
    const cuerpo = await r.json<any>();
    expect(cuerpo.confirmada).toBe(false);
    expect(cuerpo.resumen).toEqual({ nuevas: 1, duplicadas: 0, errores: 5 });
    expect(cuerpo.filas.map((f: any) => f.estado)).toEqual([
      'nueva',
      'error',
      'error',
      'error',
      'error',
      'error',
    ]);
    expect(cuerpo.filas[1].errores.join(' ')).toMatch(/producto/i);
    const lista = await (await api('/req-lines', { token: a.coordinador.token })).json<any[]>();
    expect(lista.filter((l) => l.cliente === 'CLI-XLS')).toHaveLength(0);
  });

  it('confirmar crea solo las filas válidas, con código automático y auditoría; reimportar no duplica', async () => {
    const filas = [fila(4), fila(5), fila(6, { prioridad: 9 })];
    const r1 = await importar(filas, true);
    expect(r1.status).toBe(201);
    const c1 = await r1.json<any>();
    expect(c1).toMatchObject({ confirmada: true, creadas: 2 });
    const lista = await (await api('/req-lines', { token: a.coordinador.token })).json<any[]>();
    const nuevas = lista.filter((l) => filas.slice(0, 2).some((f) => f.interno === l.interno));
    expect(nuevas).toHaveLength(2);
    expect(nuevas.every((l) => /^OP-\d{4}-\d+$/.test(l.codigo) && l.estado === 'nueva')).toBe(true);

    const r2 = await importar(filas, true);
    expect(r2.status).toBe(200);
    const c2 = await r2.json<any>();
    expect(c2).toMatchObject({ confirmada: true, creadas: 0 });
    expect(c2.resumen).toEqual({ nuevas: 0, duplicadas: 2, errores: 1 });
    const despues = await (await api('/req-lines', { token: a.coordinador.token })).json<any[]>();
    expect(despues).toHaveLength(lista.length);
  });

  it('una fila repetida dentro del mismo archivo cuenta como duplicada', async () => {
    const f = fila(4);
    const r = await importar([f, { ...f, numero_fila: 5 }], false);
    const c = await r.json<any>();
    expect(c.filas.map((x: any) => x.estado)).toEqual(['nueva', 'duplicada']);
  });

  it('solo el coordinador importa (el supervisor y el administrador reciben 403)', async () => {
    for (const token of [a.supervisor.token, a.admin.token]) {
      await esperarError(await importar([fila(4)], false, token), 403, 'PERMISO_DENEGADO');
    }
  });

  it('rechaza un archivo sin filas o con más de 500', async () => {
    expect((await importar([], false)).status).toBe(400);
    const muchas = Array.from({ length: 501 }, (_, i) => fila(i + 4));
    // 400 por el tope de filas o 413 por el tope de tamaño del cuerpo: en ambos casos no se procesa.
    expect([400, 413]).toContain((await importar(muchas, false)).status);
  });
});

describe('GET /daily-consolidated', () => {
  it('solo trae líneas con producción ese día y lo producido (buenas, malas, kg, coladas)', async () => {
    const p2 = await nuevoProducto(a, { peso_kg: 3 });
    const sin = await nuevoProducto(a, { peso_kg: 1 });
    const crear = (product_id: string, interno: string) =>
      api('/req-lines', {
        token: a.coordinador.token,
        body: {
          lineas: [
            {
              id: uuidv7(),
              interno,
              prioridad: 1,
              cliente: 'CLI-DIA',
              product_id,
              unidades: 10,
              fecha_entrega: '2099-05-01',
            },
          ],
        },
      });
    expect((await crear(p2.id, 'DIA-1')).status).toBe(201);
    expect((await crear(sin.id, 'DIA-2')).status).toBe(201);
    const id = uuidv7();
    const r = await api('/pours', {
      token: a.supervisor.token,
      body: {
        id,
        client_created_at: new Date().toISOString(),
        cuba: 'hierro_300',
        familia: 'gris',
        clase: 'cl20',
        cargas: [{ tipo: 'material', clave: 'chatarra_hr', cantidad: 5000, unidad: 'kg' }],
        renglones: [{ id: uuidv7(), product_id: p2.id, buenas: 4, malas: 2 }],
      },
    });
    expect(r.status).toBe(201);
    const hoy = diaBogota(new Date().toISOString());
    const res = await api(`/daily-consolidated?fecha=${hoy}`, { token: a.coordinador.token });
    expect(res.status).toBe(200);
    const filas = await res.json<any[]>();
    const mia = filas.filter((f) => f.interno === 'DIA-1');
    expect(mia).toHaveLength(1);
    expect(mia[0]).toMatchObject({
      codigo_producto: p2.codigo,
      buenas_dia: 4,
      malas_dia: 2,
      kg_dia: 12,
      coladas_dia: 1,
      cliente: 'CLI-DIA',
    });
    expect(mia[0].codigo).toMatch(/^OP-\d{4}-\d+$/);
    expect(filas.some((f) => f.interno === 'DIA-2')).toBe(false);
    const otro = await api('/daily-consolidated?fecha=2000-01-01', { token: a.admin.token });
    expect(await otro.json<any[]>()).toEqual([]);
  });

  it('el supervisor no lo ve y la fecha debe ser válida', async () => {
    await esperarError(
      await api('/daily-consolidated', { token: a.supervisor.token }),
      403,
      'PERMISO_DENEGADO',
    );
    expect(
      (await api('/daily-consolidated?fecha=hoy', { token: a.coordinador.token })).status,
    ).toBe(400);
  });
});
