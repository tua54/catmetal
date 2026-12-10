// v3.4 · G7 + H9: el Tablero del coordinador muestra el indicador del día, el consolidado y, en rojo,
// las coladas de días anteriores que siguen sin piezas.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  indicadorDia: vi.fn(),
  consolidado: vi.fn(() => Promise.resolve([])),
  catalogos: vi.fn(() =>
    Promise.resolve([
      {
        id: '1',
        tipo: 'cuba',
        clave: 'hierro_300',
        nombre: 'Hierro 300 kg',
        familia: null,
        unidad: null,
        activo: 1,
      },
    ]),
  ),
}));
vi.mock('../../features/v3/api', () => ({ apiV3: api }));

import { TableroCoordinadorPage } from './TableroCoordinadorPage';

function montar() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={cliente}>
      <MemoryRouter>
        <TableroCoordinadorPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const indicador = (sinPiezas: unknown[]) => ({
  fecha: '2026-12-10',
  producido: {
    total: { coladas: 3, buenas: 120, malas: 4, kg_buenos: 640, kg_bruto: 900 },
    coladas_en_curso: 1,
  },
  pendiente: { piezas: 50, kg_netos: 210, lineas_en_rojo: 2, piezas_devolucion: 5 },
  coladas_sin_piezas: sinPiezas,
});

describe('Tablero del coordinador', () => {
  it('muestra el indicador del día y el consolidado sin «Nueva colada»', async () => {
    api.indicadorDia.mockResolvedValue(indicador([]));
    montar();
    const dl = await screen.findByText('Kg buenos de hoy');
    expect(within(dl.closest('dl')!).getByText('640')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Pendientes por producto' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Nueva colada' })).toBeNull();
    expect(screen.queryByText('Colada sin piezas de ayer')).toBeNull();
  });

  it('avisa en rojo la colada sin piezas de ayer', async () => {
    api.indicadorDia.mockResolvedValue(
      indicador([
        {
          id: 'p',
          fecha: '2026-12-09',
          numero: 4,
          cuba: 'hierro_300',
          familia: 'gris',
          clase: 'cl20',
        },
      ]),
    );
    montar();
    expect(await screen.findByText('Colada sin piezas de ayer')).toBeInTheDocument();
    expect(await screen.findByText(/2026-12-09 · C4 · Hierro 300 kg/)).toBeInTheDocument();
  });
});
