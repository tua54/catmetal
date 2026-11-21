// F3.2 (ADR 0034 y 0038, AR-10, AR-15): outbox de las escrituras de planta, fotos de novedades de
// etapa y tablero guardado por usuario. Solo IndexedDB real (fake-indexeddb): sin red.

import { uuidv7 } from '@catmetal/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import {
  aplicarResultados,
  borrarDatosDeUsuario,
  contarEvidenciasPendientes,
  puedeBorrarDatosDeUsuario,
  siguienteLote,
} from './outbox';
import {
  corregirNovedadEtapaLocal,
  fotosIncidenteListasParaSubir,
  registrarEtapaLocal,
  registrarNovedadEtapaLocal,
} from './outbox-planta';
import {
  fotoDe,
  guardarPerfil,
  limpiarDb,
  novedadEtapaServidor,
  ordenTablero,
  resultado,
  tableroServidor,
} from './pruebas/fabricas';
import { guardarTablero, leerTablero } from './tablero-planta';

const ANA = uuidv7();
const BETO = uuidv7();
const ORDEN = uuidv7();
const TIPO = uuidv7();

beforeEach(async () => {
  await limpiarDb();
  await guardarPerfil(ANA, 'Ana Gómez');
  await guardarPerfil(BETO, 'Beto Ruiz');
});

describe('registrar etapas y novedades sin conexión', () => {
  it('encola inicio y avance con novedad y 2 fotos: dos mutaciones en orden, fotos pendientes, todo atómico', async () => {
    const inicio = await registrarEtapaLocal(ANA, {
      order_id: ORDEN,
      etapa: 'fundicion',
      tipo: 'inicio',
    });
    const avance = await registrarEtapaLocal(
      ANA,
      {
        order_id: ORDEN,
        etapa: 'fundicion',
        tipo: 'avance',
        buenas: 40,
        fin: false,
        novedad: { tipo_id: TIPO, cantidad: 3, descripcion: 'Poros en la colada' },
      },
      [fotoDe('uno'), fotoDe('dos', 'image/png')],
    );

    const cola = await db.outbox.orderBy('seq_local').toArray();
    expect(cola.map((m) => m.mutation_id)).toEqual([inicio.mutation_id, avance.mutation_id]);
    expect(cola.map((m) => m.tipo)).toEqual(['etapa.reportar', 'etapa.reportar']);
    expect(cola.every((m) => m.estado === 'pendiente' && m.user_id === ANA)).toBe(true);

    const mutacionAvance = cola[1];
    expect(mutacionAvance?.tipo).toBe('etapa.reportar');
    if (mutacionAvance?.tipo !== 'etapa.reportar') {
      throw new Error('tipo inesperado');
    }
    expect(mutacionAvance.payload).toMatchObject({ id: avance.id, order_id: ORDEN, buenas: 40 });
    expect(mutacionAvance.payload.novedad?.id).toBe(avance.novedad_id);
    expect(mutacionAvance.payload.novedad?.fotos).toHaveLength(2);

    const fotos = await db.evidencias.where('user_id').equals(ANA).toArray();
    expect(fotos).toHaveLength(2);
    expect(fotos.every((f) => f.tipo_foto === 'incidente' && f.estado_subida === 'pendiente')).toBe(
      true,
    );
    expect(fotos.every((f) => f.incident_id === avance.novedad_id && f.datos !== null)).toBe(true);
    expect(fotos.every((f) => f.mutation_id === avance.mutation_id)).toBe(true);
    expect(await contarEvidenciasPendientes(ANA)).toBe(2);

    const lote = await siguienteLote(ANA);
    expect(lote.map((m) => m.mutation_id)).toEqual([inicio.mutation_id, avance.mutation_id]);
    const trazas = await db.trazabilidad.where('user_id').equals(ANA).toArray();
    expect(trazas.map((t) => t.accion)).toEqual(['etapa.registrada', 'etapa.registrada']);
  });

  it('una entrada inválida no deja nada a medias (ni mutación ni fotos)', async () => {
    await expect(
      registrarEtapaLocal(
        ANA,
        {
          order_id: ORDEN,
          etapa: 'fundicion',
          tipo: 'avance',
          buenas: -1,
          novedad: { tipo_id: TIPO, cantidad: 1, descripcion: 'x' },
        },
        [fotoDe('uno')],
      ),
    ).rejects.toThrow();
    // Fotos sin novedad: no hay a qué colgarlas.
    await expect(
      registrarEtapaLocal(ANA, { order_id: ORDEN, etapa: 'fundicion', tipo: 'avance', buenas: 1 }, [
        fotoDe('uno'),
      ]),
    ).rejects.toThrow();
    expect(await db.outbox.count()).toBe(0);
    expect(await db.evidencias.count()).toBe(0);
  });

  it('novedad suelta y corrección se encolan con sus fotos', async () => {
    const suelta = await registrarNovedadEtapaLocal(
      ANA,
      { order_id: ORDEN, etapa: 'mecanizado', tipo_id: TIPO, cantidad: 0, descripcion: 'Ruido' },
      [fotoDe('a')],
    );
    const original = novedadEtapaServidor({ order_id: ORDEN });
    const corregida = await corregirNovedadEtapaLocal(
      ANA,
      { corrige_a: original.id, tipo_id: TIPO, cantidad: 1, descripcion: 'Con detalle' },
      [fotoDe('b')],
    );
    const cola = await db.outbox.orderBy('seq_local').toArray();
    expect(cola.map((m) => m.tipo)).toEqual(['novedad_etapa.crear', 'novedad_etapa.corregir']);
    expect(cola.map((m) => m.entidad_id)).toEqual([suelta.id, corregida.id]);
    expect(await contarEvidenciasPendientes(ANA)).toBe(2);
  });

  it('con un inicio en espera, el avance del mismo lote no sale antes (orden FIFO por orden)', async () => {
    const inicio = await registrarEtapaLocal(ANA, {
      order_id: ORDEN,
      etapa: 'fundicion',
      tipo: 'inicio',
    });
    const otra = await registrarEtapaLocal(ANA, {
      order_id: uuidv7(),
      etapa: 'fundicion',
      tipo: 'inicio',
    });
    await registrarEtapaLocal(ANA, {
      order_id: ORDEN,
      etapa: 'fundicion',
      tipo: 'avance',
      buenas: 5,
    });
    const futuro = new Date(Date.now() + 60_000).toISOString();
    await db.outbox.update(inicio.mutation_id, { siguiente_intento_at: futuro });
    const lote = await siguienteLote(ANA);
    // Solo sale la inicio de la otra orden: el avance espera a su inicio.
    expect(lote.map((m) => m.mutation_id)).toEqual([otra.mutation_id]);
  });
});

describe('fotos de novedades de etapa', () => {
  it('solo quedan listas para subir cuando su mutación está aplicada', async () => {
    const avance = await registrarEtapaLocal(
      ANA,
      {
        order_id: ORDEN,
        etapa: 'fundicion',
        tipo: 'avance',
        buenas: 1,
        novedad: { tipo_id: TIPO, cantidad: 1, descripcion: 'Rota' },
      },
      [fotoDe('x')],
    );
    expect(await fotosIncidenteListasParaSubir(ANA)).toEqual([]);
    const lote = await siguienteLote(ANA);
    await aplicarResultados(ANA, lote, [resultado(lote, 0, { resultado: 'aplicada' })]);
    const listas = await fotosIncidenteListasParaSubir(ANA);
    expect(listas).toHaveLength(1);
    expect(listas[0]).toMatchObject({ mime: 'image/jpeg' });
    expect(avance.mutation_id).toBe(lote[0]?.mutation_id);
    // Otro usuario no las ve.
    expect(await fotosIncidenteListasParaSubir(BETO)).toEqual([]);
  });

  it('AR-15: las fotos de una mutación rechazada se descartan y se registran; la mutación se conserva', async () => {
    const avance = await registrarEtapaLocal(
      ANA,
      {
        order_id: ORDEN,
        etapa: 'fundicion',
        tipo: 'avance',
        buenas: 1,
        novedad: { tipo_id: TIPO, cantidad: 1, descripcion: 'Rota' },
      },
      [fotoDe('x'), fotoDe('y')],
    );
    const lote = await siguienteLote(ANA);
    await aplicarResultados(ANA, lote, [
      resultado(lote, 0, { resultado: 'rechazada', code: 'CONSERVACION_ETAPA' }),
    ]);
    const mutacion = await db.outbox.get(avance.mutation_id);
    expect(mutacion?.estado).toBe('rechazada');
    expect(mutacion?.error?.code).toBe('CONSERVACION_ETAPA');
    const fotos = await db.evidencias.where('user_id').equals(ANA).toArray();
    expect(fotos.every((f) => f.estado_subida === 'descartada' && f.datos === null)).toBe(true);
    expect(await fotosIncidenteListasParaSubir(ANA)).toEqual([]);
    expect(await contarEvidenciasPendientes(ANA)).toBe(0);
    const eventos = await db.trazabilidad.where('user_id').equals(ANA).toArray();
    expect(eventos.filter((e) => e.accion === 'foto.descartada')).toHaveLength(2);
    // Nada pendiente que impida cerrar sesión, pero la mutación rechazada se conserva.
    expect((await puedeBorrarDatosDeUsuario(ANA)).puede).toBe(true);
    await borrarDatosDeUsuario(ANA);
    expect(await db.outbox.get(avance.mutation_id)).toBeDefined();
  });

  it('un conflicto también descarta las fotos', async () => {
    await registrarNovedadEtapaLocal(
      ANA,
      { order_id: ORDEN, etapa: 'fundicion', tipo_id: TIPO, cantidad: 1, descripcion: 'x' },
      [fotoDe('x')],
    );
    const lote = await siguienteLote(ANA);
    await aplicarResultados(ANA, lote, [
      resultado(lote, 0, { resultado: 'conflicto', code: 'ID_DUPLICADO' }),
    ]);
    const fotos = await db.evidencias.toArray();
    expect(fotos[0]?.estado_subida).toBe('descartada');
  });
});

describe('tablero de planta guardado', () => {
  it('guardar reemplaza la foto completa del usuario', async () => {
    const a = ordenTablero({ codigo: 'A' });
    const b = ordenTablero({ codigo: 'B' });
    await guardarTablero(ANA, tableroServidor({ ordenes: [a, b], truncado: true }));
    await guardarTablero(
      ANA,
      tableroServidor({ ordenes: [b], generado_at: '2026-11-20T16:00:00.000Z' }),
    );
    const fila = await leerTablero(ANA);
    expect(fila?.tablero.ordenes.map((o) => o.codigo)).toEqual(['B']);
    expect(fila?.tablero.truncado).toBe(false);
    expect(fila?.tablero.generado_at).toBe('2026-11-20T16:00:00.000Z');
    expect(await db.tablero_planta.count()).toBe(1);
  });

  it('cada usuario ve solo su foto y cerrar sesión borra la suya sin tocar la del otro', async () => {
    await guardarTablero(ANA, tableroServidor({ ordenes: [ordenTablero({ codigo: 'DE-ANA' })] }));
    await guardarTablero(BETO, tableroServidor({ ordenes: [ordenTablero({ codigo: 'DE-BETO' })] }));
    expect((await leerTablero(BETO))?.tablero.ordenes[0]?.codigo).toBe('DE-BETO');
    await borrarDatosDeUsuario(ANA);
    expect(await leerTablero(ANA)).toBeUndefined();
    expect((await leerTablero(BETO))?.tablero.ordenes[0]?.codigo).toBe('DE-BETO');
  });
});
