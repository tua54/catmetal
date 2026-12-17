// v3.5 · J2 (I4): aprobar coladas muestra la descripción, abre un formulario con piezas y motivo,
// valida el tope y permite recuperar o rechazar lo que está en reproceso.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProveedorAvisos } from '../../components/ui';

const h = vi.hoisted(() => ({
  decidir: vi.fn(() => Promise.resolve({})),
}));
const renglon = (id: string, codigo: string, descripcion: string, extra = {}) => ({
  id,
  product_id: `p-${id}`,
  codigo,
  descripcion,
  buenas: 10,
  malas: 1,
  pendientes: 10,
  aprobadas: 0,
  en_reproceso: 0,
  rechazadas: 0,
  ...extra,
});
const pour = (id: string, renglones: unknown[]) => ({
  id,
  fecha: '2026-12-10',
  numero: 1,
  cuba: 'c1',
  familia: 'nodular',
  clase: 'ferritico',
  estado: 'cerrada',
  aprobacion: 'pendiente',
  renglones,
});
vi.mock('../../features/v3/api', () => ({
  apiV3: {
    pours: (aprobacion: string) =>
      Promise.resolve(
        aprobacion === 'pendiente'
          ? [pour('c1', [renglon('i1', 'P-1', 'Buje largo'), renglon('i2', 'P-2', 'Tapa lateral')])]
          : [pour('c2', [renglon('i3', 'P-3', 'Brida', { pendientes: 0, en_reproceso: 4 })])],
      ),
    decidir: h.decidir,
    catalogos: () => Promise.resolve([]),
  },
}));

import { AprobacionColadasPage } from './AprobacionColadasPage';

function montar() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={cliente}>
      <MemoryRouter>
        <ProveedorAvisos>
          <AprobacionColadasPage />
        </ProveedorAvisos>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  h.decidir.mockClear();
});

describe('Aprobar coladas', () => {
  it('muestra la descripción junto al código y el desglose de cada renglón', async () => {
    montar();
    expect(await screen.findByText(/Buje largo/)).toBeInTheDocument();
    expect(screen.getByText(/Tapa lateral/)).toBeInTheDocument();
    expect(screen.getAllByText(/Por decidir 10/).length).toBeGreaterThan(0);
  });

  it('rechazar abre un formulario: exige motivo y no deja pasar de lo disponible', async () => {
    const usuario = userEvent.setup();
    montar();
    await screen.findByText(/Buje largo/);
    await usuario.click(screen.getAllByRole('button', { name: 'Rechazar' })[0]!);
    const dialogo = screen.getByRole('dialog', { name: /Rechazar piezas/ });
    const piezas = within(dialogo).getByRole('textbox', { name: /Piezas/ });
    expect(piezas).toHaveValue('10');
    await usuario.clear(piezas);
    await usuario.type(piezas, '11');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Confirmar' }));
    expect(await within(dialogo).findByText(/No puede pasar de 10/)).toBeInTheDocument();
    expect(h.decidir).not.toHaveBeenCalled();
    await usuario.clear(piezas);
    await usuario.type(piezas, '3');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Confirmar' }));
    expect(await within(dialogo).findByText('El motivo es obligatorio.')).toBeInTheDocument();
    expect(h.decidir).not.toHaveBeenCalled();
    await usuario.type(within(dialogo).getByRole('textbox', { name: /Motivo/ }), 'Porosidad');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(h.decidir).toHaveBeenCalledTimes(1));
    const [id, decisiones] = h.decidir.mock.calls[0] as unknown as [
      string,
      { item_id: string; tipo: string; piezas: number; motivo?: string }[],
    ];
    expect(id).toBe('c1');
    expect(decisiones[0]).toMatchObject({
      item_id: 'i1',
      tipo: 'rechazo',
      piezas: 3,
      motivo: 'Porosidad',
    });
  });

  it('aprobar parte no pide motivo', async () => {
    const usuario = userEvent.setup();
    montar();
    await screen.findByText(/Buje largo/);
    await usuario.click(screen.getAllByRole('button', { name: 'Aprobar buenas' })[0]!);
    const dialogo = screen.getByRole('dialog', { name: /Aprobar piezas buenas/ });
    expect(within(dialogo).queryByRole('textbox', { name: /Motivo/ })).not.toBeInTheDocument();
    const piezas = within(dialogo).getByRole('textbox', { name: /Piezas/ });
    await usuario.clear(piezas);
    await usuario.type(piezas, '6');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(h.decidir).toHaveBeenCalledTimes(1));
    const decisiones = (h.decidir.mock.calls[0] as unknown as [string, { piezas: number }[]])[1];
    expect(decisiones[0]?.piezas).toBe(6);
  });

  it('las piezas en reproceso se pueden recuperar', async () => {
    const usuario = userEvent.setup();
    montar();
    expect(await screen.findByText('Piezas en reproceso')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Recuperar' }));
    const dialogo = screen.getByRole('dialog', { name: /Recuperar piezas/ });
    expect(within(dialogo).getByRole('textbox', { name: /Piezas/ })).toHaveValue('4');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(h.decidir).toHaveBeenCalledTimes(1));
    const [id, decisiones] = h.decidir.mock.calls[0] as unknown as [
      string,
      { tipo: string; piezas: number }[],
    ];
    expect(id).toBe('c2');
    expect(decisiones[0]).toMatchObject({ tipo: 'recuperar', piezas: 4 });
  });
});
