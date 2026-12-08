// v3.1 · D3: pantallas de corrección de coladas — solicitud del supervisor (mes / reabrir del admin) y
// bandeja del administrador con antes/después resaltado.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProveedorAvisos } from '../../components/ui';

const estado = vi.hoisted(() => ({ permisos: ['produccion.reportar'] as string[] }));
vi.mock('../../auth', () => ({
  useSesion: (sel: (e: { permisos: string[] }) => unknown) => sel({ permisos: estado.permisos }),
  clienteApi: {},
}));
const hoy = new Date().toISOString().slice(0, 10);
const renglon = { id: 'r1', product_id: 'p1', producto_codigo: 'P-1', buenas: 10, malas: 2 };
const api = vi.hoisted(() => ({
  poursCerradas: vi.fn(),
  solicitarCorreccion: vi.fn(() => Promise.resolve({})),
  correccionesPendientes: vi.fn(),
  decidirCorreccion: vi.fn(() => Promise.resolve({})),
}));
vi.mock('../../features/v3/api', () => ({ apiV3: api }));

import { ColadasPage } from './ColadasPage';
import { CorreccionesColadasPage } from './CorreccionesColadasPage';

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

beforeEach(() => {
  vi.clearAllMocks();
  estado.permisos = ['produccion.reportar'];
  api.poursCerradas.mockResolvedValue([
    {
      id: 'c-mes',
      fecha: hoy,
      numero: 1,
      identificador: 'HOY · C1',
      cuba: 'hierro_300',
      clase: 'cl20',
      aprobacion: 'aprobada',
      correccion_pendiente: 0,
      renglones: [renglon],
    },
    {
      id: 'c-viejo',
      fecha: '2020-01-05',
      numero: 2,
      identificador: '2020 · C2',
      cuba: 'hierro_300',
      clase: 'cl20',
      aprobacion: 'aprobada',
      correccion_pendiente: 0,
      renglones: [renglon],
    },
    {
      id: 'c-pend',
      fecha: hoy,
      numero: 3,
      identificador: 'HOY · C3',
      cuba: 'hierro_300',
      clase: 'cl20',
      aprobacion: 'pendiente',
      correccion_pendiente: 1,
      renglones: [renglon],
    },
  ]);
});

describe('ColadasPage', () => {
  it('el supervisor solo corrige las del mes y las pendientes se marcan', async () => {
    montar(<ColadasPage />);
    const tabla = await screen.findByRole('table', { name: /coladas cerradas/i });
    expect(within(tabla).getAllByRole('button', { name: 'Solicitar corrección' })).toHaveLength(1);
    expect(
      within(tabla).queryByRole('button', { name: 'Reabrir y corregir' }),
    ).not.toBeInTheDocument();
    expect(within(tabla).getByText('Corrección pendiente')).toBeInTheDocument();
  });

  it('el administrador puede reabrir una colada de otro mes', async () => {
    estado.permisos = ['correcciones.registrar'];
    montar(<ColadasPage />);
    const tabla = await screen.findByRole('table', { name: /coladas cerradas/i });
    expect(within(tabla).getByRole('button', { name: 'Reabrir y corregir' })).toBeInTheDocument();
  });

  it('envía los renglones editados con el motivo', async () => {
    montar(<ColadasPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Solicitar corrección' }));
    const buenas = screen.getByLabelText('Buenas de P-1');
    await userEvent.clear(buenas);
    await userEvent.type(buenas, '12');
    const enviar = screen.getByRole('button', { name: 'Enviar corrección' });
    expect(enviar).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/motivo de la corrección/i), 'Conteo mal anotado');
    await userEvent.click(enviar);
    expect(api.solicitarCorreccion).toHaveBeenCalledWith('c-mes', 'Conteo mal anotado', [
      { id: 'r1', product_id: 'p1', buenas: 12, malas: 2 },
    ]);
  });
});

describe('CorreccionesColadasPage', () => {
  beforeEach(() => {
    api.correccionesPendientes.mockResolvedValue([
      {
        id: 'k1',
        pour_id: 'c-mes',
        motivo: 'Conteo',
        estado: 'pendiente',
        solicitada_por: 'u',
        created_at: '',
        antes: [{ id: 'r1', product_id: 'p1', buenas: 10, malas: 2 }],
        despues: [{ id: 'r1', product_id: 'p1', buenas: 12, malas: 2 }],
      },
    ]);
  });
  it('resalta lo que cambió y aprueba', async () => {
    montar(<CorreccionesColadasPage />);
    const tabla = await screen.findByRole('table', { name: /cambios de la corrección/i });
    const cambiadas = tabla.querySelectorAll('[data-cambio="si"]');
    expect(cambiadas).toHaveLength(1);
    expect(cambiadas[0]?.textContent).toContain('12');
    await userEvent.click(screen.getByRole('button', { name: 'Aprobar' }));
    expect(api.decidirCorreccion).toHaveBeenCalledWith('c-mes', true, undefined);
  });
  it('rechazar exige motivo', async () => {
    montar(<CorreccionesColadasPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Rechazar' }));
    const confirmar = screen.getByRole('button', { name: 'Confirmar rechazo' });
    expect(confirmar).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Motivo del rechazo'), 'No coincide');
    await userEvent.click(confirmar);
    expect(api.decidirCorreccion).toHaveBeenCalledWith('c-mes', false, 'No coincide');
  });
});
