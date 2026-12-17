// v3.5 · J6 (I7): el administrador elige a qué clases aplica cada material o consumible, su orden y
// si aplica también a otra familia; la carga de la colada solo muestra los que aplican a la clase.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProveedorAvisos } from '../../components/ui';
import { materialesDeFamilia } from '../../features/coladas/carga';

const api = vi.hoisted(() => ({
  catalogos: vi.fn(),
  costos: vi.fn(() => Promise.resolve([])),
  guardarCatalogo: vi.fn(() => Promise.resolve({})),
  crearCosto: vi.fn(),
  interruptores: vi.fn(() => Promise.resolve([])),
  fijarInterruptor: vi.fn(),
}));
vi.mock('../../features/v3/api', () => ({ apiV3: api }));

import { ConfiguracionPage } from './ConfiguracionPage';

const item = (
  tipo: string,
  clave: string,
  nombre: string,
  familia: string,
  extra: Record<string, unknown> = {},
) => ({
  id: `${tipo}-${clave}-${familia}`,
  tipo,
  clave,
  nombre,
  familia,
  unidad: tipo === 'consumible' ? 'und' : 'kg',
  valor: null,
  orden: 0,
  activo: 1,
  clases: null,
  ...extra,
});
const CATALOGO = [
  item('clase', 'cl20', 'CL20', 'gris', { valor: 75, unidad: null }),
  item('clase', 'cl30', 'CL30', 'gris', { valor: 75, unidad: null }),
  item('material', 'chatarra_hr', 'Chatarra HR', 'gris', { orden: 10 }),
  item('material', 'ferrocromo', 'Ferrocromo', 'gris', { orden: 20, clases: ['cl30'] }),
];

function montar() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={cliente}>
      <MemoryRouter>
        <ProveedorAvisos>
          <ConfiguracionPage />
        </ProveedorAvisos>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.catalogos.mockResolvedValue(CATALOGO);
});

describe('Configuración · materiales por clase (I7)', () => {
  it('muestra a qué clases aplica cada material y guarda el cambio', async () => {
    montar();
    await userEvent.selectOptions(await screen.findByLabelText('Familia que se configura'), 'gris');
    const cl20 = await screen.findByRole('checkbox', { name: 'Ferrocromo aplica a CL20' });
    expect(cl20).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Ferrocromo aplica a CL30' })).toBeChecked();
    // Chatarra HR aplica a todas.
    expect(screen.getByRole('checkbox', { name: 'Chatarra HR aplica a CL20' })).toBeChecked();
    await userEvent.click(cl20);
    // Con las dos marcadas vuelve a «todas las clases» (null).
    expect(api.guardarCatalogo).toHaveBeenLastCalledWith(
      expect.objectContaining({ clave: 'ferrocromo', clases: null }),
    );
    await userEvent.click(screen.getByRole('checkbox', { name: 'Chatarra HR aplica a CL30' }));
    expect(api.guardarCatalogo).toHaveBeenLastCalledWith(
      expect.objectContaining({ clave: 'chatarra_hr', clases: ['cl20'] }),
    );
  });

  it('el orden se cambia con subir y bajar, sin empates', async () => {
    montar();
    await userEvent.selectOptions(await screen.findByLabelText('Familia que se configura'), 'gris');
    await userEvent.click(await screen.findByRole('button', { name: 'Subir Ferrocromo' }));
    await waitFor(() => expect(api.guardarCatalogo).toHaveBeenCalledTimes(2));
    const llamadas = api.guardarCatalogo.mock.calls as unknown as [
      { clave: string; orden: number },
    ][];
    expect(llamadas.map(([c]) => [c.clave, c.orden])).toEqual([
      ['ferrocromo', 10],
      ['chatarra_hr', 20],
    ]);
  });

  it('un material puede aplicarse también a otra familia', async () => {
    montar();
    await userEvent.selectOptions(await screen.findByLabelText('Familia que se configura'), 'gris');
    await userEvent.selectOptions(
      await screen.findByLabelText('Agregar Chatarra HR a otra familia'),
      'nodular',
    );
    expect(api.guardarCatalogo).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tipo: 'material',
        clave: 'chatarra_hr',
        familia: 'nodular',
        activo: true,
      }),
    );
  });
});

describe('La carga solo ofrece lo que aplica a la clase', () => {
  const cat = CATALOGO as unknown as Parameters<typeof materialesDeFamilia>[0];
  it('filtra por clase en el orden configurado', () => {
    expect(materialesDeFamilia(cat, 'material', 'gris', 'cl20').map((m) => m.clave)).toEqual([
      'chatarra_hr',
    ]);
    expect(materialesDeFamilia(cat, 'material', 'gris', 'cl30').map((m) => m.clave)).toEqual([
      'chatarra_hr',
      'ferrocromo',
    ]);
    // Sin clase elegida se ven los de la familia.
    expect(materialesDeFamilia(cat, 'material', 'gris').map((m) => m.clave)).toHaveLength(2);
  });
});
