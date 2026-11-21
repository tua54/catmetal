// F3.2: el tablero también se refresca cada 60 s, solo con la pestaña visible y con conexión.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { iniciarDisparadores, type Disparadores } from './disparadores';
import { crearStoreEstadoSync, type StoreEstadoSync } from './estado';
import type { ResumenSync } from './motor';

class Emisor extends EventTarget {
  visibilityState: DocumentVisibilityState = 'visible';
}

let estado: StoreEstadoSync;
let documento: Emisor;
let llamadas: number;
let d: Disparadores | null;

function iniciar(conTablero = true): Disparadores {
  d = iniciarDisparadores({
    motor: { sincronizar: () => Promise.resolve({} as ResumenSync) },
    estado,
    hayPendientes: () => Promise.resolve(false),
    ventana: new Emisor(),
    documento,
    serviceWorker: new Emisor(),
    intervaloMs: 600_000,
    esperaMs: 1_000,
    ...(conTablero
      ? {
          refrescarTablero: () => {
            llamadas += 1;
            return Promise.resolve();
          },
        }
      : {}),
  });
  return d;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  estado = crearStoreEstadoSync();
  estado.setState({ conexion: 'en_linea' });
  documento = new Emisor();
  llamadas = 0;
  d = null;
});

afterEach(() => {
  d?.detener();
  vi.useRealTimers();
});

describe('refresco periódico del tablero', () => {
  it('cada 60 s con la pestaña visible y en línea', async () => {
    iniciar();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(llamadas).toBe(1);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(llamadas).toBe(3);
  });

  it('no refresca con la pestaña oculta ni sin conexión', async () => {
    iniciar();
    documento.visibilityState = 'hidden';
    await vi.advanceTimersByTimeAsync(60_000);
    expect(llamadas).toBe(0);
    documento.visibilityState = 'visible';
    estado.setState({ conexion: 'sin_conexion' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(llamadas).toBe(0);
  });

  it('se detiene con `detener` y no corre si no se pasa la función', async () => {
    const disparadores = iniciar();
    disparadores.detener();
    await vi.advanceTimersByTimeAsync(180_000);
    expect(llamadas).toBe(0);
    d = null;
    iniciar(false);
    await vi.advanceTimersByTimeAsync(180_000);
    expect(llamadas).toBe(0);
  });
});
