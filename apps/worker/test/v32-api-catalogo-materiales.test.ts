// v3.2 · E1 (H2): el catálogo de materiales de cada familia trae exactamente la lista de PROMPT-V3.md,
// en orden y sin repetidos. Causa del hallazgo: el formulario pedía los materiales sin filtrar por
// familia; este archivo fija el contrato del servidor sobre el que el cliente filtra.
import { beforeAll, describe, expect, it } from 'vitest';
import { api } from './fase2-helpers';
import { type Actores, crearActores } from './v2-helpers';

interface Item {
  tipo: string;
  clave: string;
  nombre: string;
  familia: string | null;
  unidad: string | null;
  orden: number;
  activo: number;
}

const ESPERADO: Record<string, string[]> = {
  nodular: [
    'chatarra HR',
    'chatarra CR',
    'retorno',
    'grafito',
    'ferrosilicio',
    'liga (nodulizante)',
    'inoculante',
    'cobre',
    'estaño',
  ],
  gris: [
    'chatarra HR',
    'chatarra CR',
    'chatarra inoxidable',
    'retorno',
    'grafito',
    'ferrosilicio',
    'ferromanganeso',
    'inoculante',
    'cobre',
    'estaño',
  ],
  aceros: [
    'chatarra HR',
    'chatarra inoxidable',
    'retorno',
    'grafito',
    'ferrosilicio',
    'ferromanganeso AC',
    'ferromanganeso BC',
    'ferrocromo AC',
    'ferrocromo BC',
    'ferroníquel',
    'níquel puro',
    'ferromolibdeno',
    'cobre',
    'aluminio',
    'calciosilicio',
  ],
};

let items: Item[];

beforeAll(async () => {
  const a: Actores = await crearActores();
  const r = await api('/catalogs', { token: a.supervisor.token });
  expect(r.status).toBe(200);
  items = await r.json<Item[]>();
});

describe('catálogo de materiales por familia', () => {
  for (const [familia, nombres] of Object.entries(ESPERADO)) {
    it(`${familia}: exactamente su lista, en orden y sin repetidos`, () => {
      const propios = items
        .filter((i) => i.tipo === 'material' && i.familia === familia && i.activo === 1)
        .sort((x, y) => x.orden - y.orden);
      expect(propios.map((i) => i.nombre)).toEqual(nombres);
      expect(new Set(propios.map((i) => i.clave)).size).toBe(propios.length);
      expect(propios.every((i) => i.unidad === 'kg')).toBe(true);
    });
  }

  it('todo material pertenece a una familia (ninguno queda mezclado sin familia)', () => {
    const materiales = items.filter((i) => i.tipo === 'material');
    expect(materiales.every((i) => i.familia !== null)).toBe(true);
    expect(materiales).toHaveLength(Object.values(ESPERADO).flat().length);
  });

  it('los consumibles van en unidades: termocuplas en las tres familias, cápsulas en nodular y gris', () => {
    const cons = items.filter((i) => i.tipo === 'consumible' && i.activo === 1);
    const de = (f: string) => cons.filter((i) => i.familia === f).map((i) => i.clave);
    expect(de('nodular')).toEqual(['termocuplas', 'capsulas']);
    expect(de('gris')).toEqual(['termocuplas', 'capsulas']);
    expect(de('aceros')).toEqual(['termocuplas']);
    expect(cons.every((i) => i.unidad === 'und')).toBe(true);
  });
});
