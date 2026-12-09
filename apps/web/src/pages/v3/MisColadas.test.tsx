// v3.3 · H4: «Mis coladas» (abiertas arriba, cerradas abajo) y «Qué producir» (filtro de familia → Nueva colada).
import { diaBogota } from '@catmetal/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProveedorAvisos } from '../../components/ui';

vi.mock('../../auth', () => ({
  useSesion: (sel: (e: { permisos: string[]; usuario: { id: string } }) => unknown) =>
    sel({ permisos: ['produccion.reportar'], usuario: { id: 'u1' } }),
  clienteApi: {},
}));
vi.mock('../../app/contexto-sincronizacion', () => ({
  useSincronizacion: () => ({ cambioLocal: vi.fn() }),
}));
const cerrarLocal = vi.hoisted(() => vi.fn(() => Promise.resolve({ id: 'a1' })));
vi.mock('../../datos/outbox-planta', () => ({ cerrarColada3Local: cerrarLocal }));
const hoy = diaBogota(new Date().toISOString());
const renglon = { id: 'r1', product_id: 'p1', producto_codigo: 'P-1', buenas: 10, malas: 2 };
const api = vi.hoisted(() => ({
  poursAbiertas: vi.fn(),
  poursCerradas: vi.fn(),
  editarRenglones: vi.fn(() => Promise.resolve({})),
  solicitarCorreccion: vi.fn(() => Promise.resolve({})),
  consolidado: vi.fn(),
}));
vi.mock('../../features/v3/api', () => ({ apiV3: api }));

import { ConsolidadoPage } from './ConsolidadoPage';
import { MisColadasPage } from './MisColadasPage';

function montar(ui: React.ReactElement) {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={cliente}>
      <MemoryRouter>
        <ProveedorAvisos>{ui}</ProveedorAvisos>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const colada = (id: string, estado: string) => ({
  id,
  fecha: hoy,
  numero: 1,
  identificador: `HOY · ${id}`,
  cuba: 'hierro_300',
  familia: 'gris',
  clase: 'cl20',
  estado,
  aprobacion: 'pendiente',
  correccion_pendiente: 0,
  renglones: [renglon],
});

beforeEach(() => {
  vi.clearAllMocks();
  api.poursAbiertas.mockResolvedValue([colada('a1', 'abierta')]);
  api.poursCerradas.mockResolvedValue([colada('c1', 'cerrada')]);
  api.consolidado.mockResolvedValue(
    ['gris', 'nodular'].map((familia, i) => ({
      product_id: `p${String(i)}`,
      codigo: `COD-${familia}`,
      descripcion: '',
      familia,
      clase: 'cl20',
      peso_kg: 1,
      pendientes: 5,
      pendientes_devolucion: 0,
      kg_pendientes: 5,
      por_aprobar: 0,
      fecha_mas_cercana: hoy,
      semaforo: 'verde',
    })),
  );
});

describe('Mis coladas', () => {
  it('muestra arriba las abiertas del día y abajo las cerradas con su corrección', async () => {
    montar(<MisColadasPage />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Mis coladas' })).toBeVisible();
    const abiertas = (await screen.findByText('Abiertas de hoy')).closest('section') as HTMLElement;
    expect(await within(abiertas).findByText(/HOY · a1/)).toBeVisible();
    expect(within(abiertas).getByRole('button', { name: 'Continuar' })).toBeVisible();
    expect(within(abiertas).getByRole('button', { name: 'Cerrar colada' })).toBeVisible();
    expect(api.poursAbiertas).toHaveBeenCalledWith(hoy);
    expect(await screen.findByRole('button', { name: 'Solicitar corrección' })).toBeVisible();
  });

  it('Continuar guarda las piezas editadas y Cerrar colada usa la cola local', async () => {
    const u = userEvent.setup();
    montar(<MisColadasPage />);
    await u.click(await screen.findByRole('button', { name: 'Continuar' }));
    const buenas = screen.getByLabelText(/Buenas · P-1/);
    await u.clear(buenas);
    await u.type(buenas, '12');
    await u.click(screen.getByRole('button', { name: 'Guardar piezas' }));
    expect(api.editarRenglones).toHaveBeenCalledWith('a1', [
      { id: 'r1', product_id: 'p1', buenas: 12, malas: 2 },
    ]);
    await u.click(screen.getByRole('button', { name: 'Cerrar colada' }));
    expect(cerrarLocal).toHaveBeenCalledWith('u1', 'a1');
  });
});

describe('Qué producir', () => {
  it('Nueva colada lleva la familia elegida en el filtro', async () => {
    const u = userEvent.setup();
    montar(<ConsolidadoPage />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Qué producir' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Nueva colada' })).toHaveAttribute(
      'href',
      '/supervisor/coladas/v3',
    );
    await u.selectOptions(await screen.findByLabelText('Familia'), 'nodular');
    expect(screen.getByRole('link', { name: 'Nueva colada' })).toHaveAttribute(
      'href',
      '/supervisor/coladas/v3?familia=nodular',
    );
    expect(screen.queryByText('COD-gris')).not.toBeInTheDocument();
    expect(screen.getByText('COD-nodular')).toBeVisible();
  });
});
