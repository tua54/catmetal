// F3.2: `useTableroPlanta` combina la foto guardada con el outbox y avisa si está truncada o vieja.

import { renderHook, waitFor } from '@testing-library/react';
import { uuidv7 } from '@catmetal/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../datos/db';
import { aplicarResultados, siguienteLote } from '../datos/outbox';
import { registrarEtapaLocal } from '../datos/outbox-planta';
import {
  guardarPerfil,
  limpiarDb,
  ordenTablero,
  resultado,
  tableroServidor,
} from '../datos/pruebas/fabricas';
import { guardarTablero, EDAD_TABLERO_VIEJO_MS } from '../datos/tablero-planta';
import { useTableroPlanta } from './use-tablero-planta';

const ANA = uuidv7();

beforeEach(async () => {
  await limpiarDb();
  await guardarPerfil(ANA, 'Ana');
});

describe('useTableroPlanta', () => {
  it('sin foto guardada no hay tablero', async () => {
    const { result } = renderHook(() => useTableroPlanta(ANA));
    await waitFor(() => expect(result.current.cargando).toBe(false));
    expect(result.current.tablero).toBeNull();
  });

  it('muestra la foto con las mutaciones pendientes aplicadas y avisa de truncado y de foto vieja', async () => {
    const orden = ordenTablero({ cantidad: 50, ruta: 'fundicion' });
    const descargado = new Date(Date.now() - EDAD_TABLERO_VIEJO_MS - 60_000);
    await guardarTablero(ANA, tableroServidor({ ordenes: [orden], truncado: true }), descargado);
    await registrarEtapaLocal(ANA, { order_id: orden.id, etapa: 'fundicion', tipo: 'inicio' });
    await registrarEtapaLocal(ANA, {
      order_id: orden.id,
      etapa: 'fundicion',
      tipo: 'avance',
      buenas: 20,
    });

    const { result } = renderHook(() => useTableroPlanta(ANA));
    await waitFor(() => expect(result.current.tablero).not.toBeNull());
    const saldo = result.current.tablero?.ordenes[0]?.saldos[0];
    expect(saldo).toMatchObject({ buenas: 20, en_proceso: 30, estado: 'en_proceso' });
    expect(result.current.truncado).toBe(true);
    expect(result.current.vieja).toBe(true);
    expect(result.current.pendientes).toBe(2);
    // Lo guardado no se tocó.
    expect((await db.tablero_planta.get(ANA))?.tablero.ordenes[0]?.saldos[0]?.buenas).toBe(0);
  });

  it('una mutación aplicada después de la descarga se sigue mostrando hasta la próxima foto', async () => {
    const orden = ordenTablero({ cantidad: 50, ruta: 'fundicion' });
    await guardarTablero(ANA, tableroServidor({ ordenes: [orden] }), new Date(Date.now() - 10_000));
    await registrarEtapaLocal(ANA, {
      order_id: orden.id,
      etapa: 'fundicion',
      tipo: 'avance',
      buenas: 20,
    });
    const lote = await siguienteLote(ANA);
    await aplicarResultados(ANA, lote, [resultado(lote, 0, { resultado: 'aplicada' })]);

    const { result } = renderHook(() => useTableroPlanta(ANA));
    await waitFor(() => expect(result.current.tablero).not.toBeNull());
    expect(result.current.tablero?.ordenes[0]?.saldos[0]?.buenas).toBe(20);
    expect(result.current.vieja).toBe(false);

    // Una foto nueva (posterior) ya incluye ese avance: no se cuenta dos veces.
    await guardarTablero(ANA, tableroServidor({ ordenes: [orden] }), new Date(Date.now() + 5_000));
    await waitFor(() => expect(result.current.tablero?.ordenes[0]?.saldos[0]?.buenas).toBe(0));
  });
});
