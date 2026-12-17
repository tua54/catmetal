// v3.5 · J10 (I9): el uso de pantalla se encola sin conexión, se envía en orden al volver y la marca
// de agua lleva el usuario y la hora solo en las pantallas de informes, órdenes de compra y devoluciones.
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  registrarUso: vi.fn(),
  usuario: { nombre: 'Ana Pérez' },
}));
vi.mock('../features/v3/api', () => ({ apiV3: { registrarUso: h.registrarUso } }));
vi.mock('../auth', () => ({
  useSesion: (sel: (s: { usuario: unknown }) => unknown) => sel({ usuario: h.usuario }),
}));

import { MarcaDeAgua } from '../components/layout/MarcaDeAgua';
import { registrarUso, vaciarUsoPendiente } from './uso-pantalla';

beforeEach(() => {
  window.localStorage.clear();
  h.registrarUso.mockReset();
});

describe('registro de uso de pantalla', () => {
  it('envía el evento con pantalla y hora, y lo quita de la cola al enviarlo', async () => {
    h.registrarUso.mockResolvedValue({});
    registrarUso('captura_pantalla');
    await vi.waitFor(() => {
      expect(h.registrarUso).toHaveBeenCalledTimes(1);
    });
    const e = (h.registrarUso.mock.calls[0] as [Record<string, string>])[0];
    expect(e).toMatchObject({ tipo: 'captura_pantalla', pantalla: '/' });
    expect(e.ocurrido_at).toMatch(/Z$/);
    await vi.waitFor(() => {
      expect(window.localStorage.getItem('catmetal.uso-pendiente')).toBe('[]');
    });
  });

  it('sin conexión conserva los eventos y los envía en orden al volver', async () => {
    h.registrarUso.mockRejectedValue(new Error('sin red'));
    registrarUso('impresion');
    registrarUso('descarga', 'informe.xlsx');
    await vaciarUsoPendiente();
    const cola = JSON.parse(window.localStorage.getItem('catmetal.uso-pendiente') ?? '[]') as {
      tipo: string;
    }[];
    expect(cola.map((x) => x.tipo)).toEqual(['impresion', 'descarga']);
    h.registrarUso.mockReset();
    h.registrarUso.mockResolvedValue({});
    await vaciarUsoPendiente();
    expect(h.registrarUso.mock.calls.map((c) => (c[0] as { tipo: string }).tipo)).toEqual([
      'impresion',
      'descarga',
    ]);
    expect(window.localStorage.getItem('catmetal.uso-pendiente')).toBe('[]');
  });
});

describe('marca de agua', () => {
  const ver = (ruta: string) =>
    render(
      <MemoryRouter initialEntries={[ruta]}>
        <MarcaDeAgua />
      </MemoryRouter>,
    );
  it('aparece con el usuario en informes, órdenes de compra y devoluciones', () => {
    for (const ruta of [
      '/admin/informes',
      '/coordinador/ordenes-compra',
      '/coordinador/devoluciones',
    ]) {
      const { unmount } = ver(ruta);
      expect(screen.getByTestId('marca-de-agua').getAttribute('data-usuario')).toBe('Ana Pérez');
      unmount();
    }
  });
  it('no aparece en otras pantallas ni sin usuario', () => {
    const { unmount } = ver('/supervisor/coladas');
    expect(screen.queryByTestId('marca-de-agua')).toBeNull();
    unmount();
    h.usuario = null;
    ver('/admin/informes');
    expect(screen.queryByTestId('marca-de-agua')).toBeNull();
    h.usuario = { nombre: 'Ana Pérez' };
  });
});
