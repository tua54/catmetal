/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment -- las respuestas JSON de la API se leen sin tipar en esta prueba de contrato */
// v3.5 · J6 (I7): materiales y consumibles de la carga por familia y clase, con orden y auditoría.
import { beforeAll, describe, expect, it } from 'vitest';
import { api, auditoriaDesde, esperarError, json, ultimoSeq } from './fase2-helpers';
import { type Actores, crearActores } from './v2-helpers';

let a: Actores;
const clave = `mat_${Math.random().toString(36).slice(2, 8)}`;
const guardar = (cuerpo: Record<string, unknown>, token = a.admin.token) =>
  api('/catalogs', { token, body: cuerpo });
const lista = async () =>
  await (await api('/catalogs', { token: a.supervisor.token })).json<any[]>();

beforeAll(async () => {
  a = await crearActores();
});

describe('catálogo de carga por familia y clase', () => {
  it('un material nuevo aplica a varias familias y, en una, solo a algunas clases', async () => {
    const seq = await ultimoSeq();
    const gris = await guardar({
      tipo: 'material',
      clave,
      nombre: 'Ferroaleación nueva',
      familia: 'gris',
      unidad: 'kg',
      clases: ['cl20'],
      orden: 5,
    });
    expect(gris.status).toBe(201);
    expect((await gris.json<any>()).clases).toEqual(['cl20']);
    expect(
      (
        await guardar({
          tipo: 'material',
          clave,
          nombre: 'Ferroaleación nueva',
          familia: 'nodular',
          unidad: 'kg',
        })
      ).status,
    ).toBe(201);
    const items = (await lista()).filter((i) => i.clave === clave);
    expect(items.map((i) => [i.familia, i.clases, i.activo])).toEqual(
      expect.arrayContaining([
        ['gris', ['cl20'], 1],
        ['nodular', null, 1],
      ]),
    );
    const filas = await auditoriaDesde(seq);
    expect(filas.map((f) => f.accion)).toEqual(['catalogo.crear', 'catalogo.crear']);
    expect(json(filas[0]!.datos_despues)?.clases).toBe('cl20');
  });

  it('desactivar y reactivar conserva las clases; nada se borra; el orden se cambia', async () => {
    const off = await guardar({
      tipo: 'material',
      clave,
      nombre: 'Ferroaleación nueva',
      familia: 'gris',
      unidad: 'kg',
      activo: false,
    });
    expect(off.status).toBe(201);
    let fila = (await lista()).find((i) => i.clave === clave && i.familia === 'gris');
    expect(fila).toMatchObject({ activo: 0, clases: ['cl20'] });
    await guardar({
      tipo: 'material',
      clave,
      nombre: 'Ferroaleación nueva',
      familia: 'gris',
      unidad: 'kg',
      clases: ['cl20', 'cl30'],
      orden: 1,
    });
    fila = (await lista()).find((i) => i.clave === clave && i.familia === 'gris');
    expect(fila).toMatchObject({ activo: 1, clases: ['cl20', 'cl30'], orden: 1 });
    // «Todas las clases» se pide con null.
    await guardar({
      tipo: 'material',
      clave,
      nombre: 'Ferroaleación nueva',
      familia: 'gris',
      unidad: 'kg',
      clases: null,
    });
    fila = (await lista()).find((i) => i.clave === clave && i.familia === 'gris');
    expect(fila.clases).toBeNull();
  });

  it('una clase de otra familia o un tipo que no admite clases se rechaza', async () => {
    await esperarError(
      await guardar({
        tipo: 'material',
        clave,
        nombre: 'Ferroaleación nueva',
        familia: 'gris',
        unidad: 'kg',
        clases: ['inox_304'],
      }),
      422,
      'CLASE_NO_ES_DE_FAMILIA',
    );
    await esperarError(
      await guardar({ tipo: 'cuba', clave: 'cuba_x', nombre: 'Cuba X', clases: ['cl20'] }),
      400,
      'VALIDACION',
    );
  });

  it('solo el administrador cambia el catálogo', async () => {
    await esperarError(
      await guardar(
        { tipo: 'material', clave, nombre: 'x', familia: 'gris', unidad: 'kg', clases: ['cl20'] },
        a.coordinador.token,
      ),
      403,
      'PERMISO_DENEGADO',
    );
  });
});
