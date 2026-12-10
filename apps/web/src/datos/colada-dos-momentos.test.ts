// v3.4 · G4 (H9): colada en dos momentos sin conexión. Las piezas («Continuar») y el cierre «sin
// piezas buenas» viajan por el outbox con un payload que el servidor valida (mutacionSchema).
import { mutacionSchema, uuidv7 } from '@catmetal/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import {
  cerrarColada3Local,
  coladasConPiezasEnCola,
  registrarColada3Local,
  registrarPiezasColada3Local,
} from './outbox-planta';
import { guardarPerfil, limpiarDb } from './pruebas/fabricas';

const ANA = uuidv7();
const PRODUCTO = uuidv7();

beforeEach(async () => {
  await limpiarDb();
  await guardarPerfil(ANA, 'Ana Gómez');
});

const enCola = () => db.outbox.where('user_id').equals(ANA).sortBy('seq_local');

describe('colada en dos momentos por la cola local', () => {
  it('carga sin piezas, piezas después y cierre: tres mutaciones válidas en orden', async () => {
    const { id } = await registrarColada3Local(ANA, {
      cuba: 'hierro_300',
      familia: 'gris',
      clase: 'cl20',
      sinterizacion: false,
      cargas: [{ tipo: 'material', clave: 'chatarra_hr', cantidad: 100, unidad: 'kg' }],
      renglones: [],
    });
    expect(await coladasConPiezasEnCola(ANA)).toEqual(new Set());
    await registrarPiezasColada3Local(ANA, id, [{ product_id: PRODUCTO, buenas: 5, malas: 1 }]);
    expect(await coladasConPiezasEnCola(ANA)).toEqual(new Set([id]));
    await cerrarColada3Local(ANA, id);
    const cola = await enCola();
    expect(cola.map((m) => m.tipo)).toEqual([
      'colada3.registrar',
      'colada3.piezas',
      'colada3.cerrar',
    ]);
    for (const m of cola) {
      expect(mutacionSchema.safeParse(m).success).toBe(true);
    }
    const piezas = cola[1]?.payload as { renglones: { id: string }[] };
    expect(piezas.renglones[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('el cierre «sin piezas buenas» lleva la observación', async () => {
    const id = uuidv7();
    await cerrarColada3Local(ANA, id, { sin_piezas: true, observacion: 'Colada fría' });
    const [m] = await enCola();
    expect(m?.payload).toEqual({ id, sin_piezas: true, observacion: 'Colada fría' });
    expect(mutacionSchema.safeParse(m).success).toBe(true);
  });
});
