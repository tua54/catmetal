// v3.1 · D2: pantalla de devoluciones — lista con filtros y estado de reposición, tope visible y
// formulario solo para quien gestiona órdenes de compra.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProveedorAvisos } from '../../components/ui';

const permisos = vi.hoisted(() => ({ lista: ['ordenes_compra.ver', 'ordenes_compra.gestionar'] }));
vi.mock('../../auth', () => ({
  useSesion: (sel: (e: { permisos: string[] }) => unknown) => sel({ permisos: permisos.lista }),
  clienteApi: {},
}));
const base = {
  purchase_order_id: 'oc1',
  anulada_motivo: null,
  req_line_id: null,
  req_codigo: 'OP-00009',
  tiene_evidencia: 0,
  estado: 'registrada',
};
vi.mock('../../features/v3/api', () => ({
  apiV3: {
    devoluciones: () =>
      Promise.resolve([
        {
          ...base,
          id: 'd1',
          numero_oc: 'OC-1',
          cliente: 'ACME',
          codigo: 'P-1',
          cantidad: 4,
          motivo: 'dimension',
          fecha: '2026-12-01',
          repuestas: 0,
          reposicion: 'pendiente',
        },
        {
          ...base,
          id: 'd2',
          numero_oc: 'OC-2',
          cliente: 'BETA',
          codigo: 'P-2',
          cantidad: 5,
          motivo: 'porosidad',
          fecha: '2026-12-02',
          repuestas: 5,
          reposicion: 'repuesta',
        },
      ]),
    indicadorDevoluciones: () =>
      Promise.resolve({
        piezas_devueltas: 9,
        kg_devueltos: 20,
        pct_sobre_entregado: 3.5,
        reposiciones_pendientes: 1,
        reposiciones_cumplidas: 1,
        costo_reposicion_no_cobrable: 120000,
      }),
    catalogos: () =>
      Promise.resolve([
        {
          id: '1',
          tipo: 'motivo_devolucion',
          clave: 'dimension',
          nombre: 'Dimensión',
          familia: null,
          unidad: null,
          activo: 1,
        },
      ]),
    disponibles: () =>
      Promise.resolve([
        {
          product_id: 'p1',
          codigo: 'P-1',
          descripcion: 'Buje',
          entregado: 8,
          devuelto: 3,
          disponible: 5,
        },
      ]),
    lineas: () => Promise.resolve([]),
    crearDevolucion: vi.fn(),
    anularDevolucion: vi.fn(),
    subirEvidencia: vi.fn(),
  },
}));
vi.mock('../../features/compras/api', () => ({
  crearApiCompras: () => ({
    listar: () =>
      Promise.resolve({
        ordenes_compra: [{ id: 'oc1', numero: 'OC-1', cliente: 'ACME' }],
        siguiente_cursor: null,
      }),
  }),
}));

import { DevolucionesPage } from './DevolucionesPage';

function montar() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={cliente}>
      <MemoryRouter>
        <ProveedorAvisos>
          <DevolucionesPage />
        </ProveedorAvisos>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  permisos.lista = ['ordenes_compra.ver', 'ordenes_compra.gestionar'];
});

describe('DevolucionesPage', () => {
  it('lista las devoluciones con su estado de reposición y el indicador del mes', async () => {
    montar();
    const tabla = await screen.findByRole('table', { name: /devoluciones del cliente/i });
    expect(within(tabla).getByText('ACME')).toBeInTheDocument();
    expect(within(tabla).getByText(/Sin reponer/)).toBeInTheDocument();
    expect(within(tabla).getByText(/Repuesta/)).toBeInTheDocument();
    expect(await screen.findByText('Piezas devueltas')).toBeInTheDocument();
  });

  it('filtra por estado de reposición', async () => {
    montar();
    await screen.findByRole('table', { name: /devoluciones del cliente/i });
    await userEvent.selectOptions(screen.getByLabelText('Reposición'), 'repuesta');
    const tabla = screen.getByRole('table', { name: /devoluciones del cliente/i });
    expect(within(tabla).queryByText('ACME')).not.toBeInTheDocument();
    expect(within(tabla).getByText('BETA')).toBeInTheDocument();
  });

  it('el administrador ve la lista y el indicador, pero no el formulario', async () => {
    permisos.lista = ['ordenes_compra.ver'];
    montar();
    await screen.findByRole('table', { name: /devoluciones del cliente/i });
    expect(screen.queryByText('Registrar devolución')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('Piezas devueltas')).toBeInTheDocument();
    });
  });

  it('el coordinador ve el formulario con la orden de compra obligatoria', async () => {
    montar();
    expect(await screen.findByRole('combobox', { name: /orden de compra/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Registrar devolución' })).toBeDisabled();
  });

  it('v3.2 · la cantidad de piezas no admite letras ni decimales', async () => {
    montar();
    await screen.findByRole('combobox', { name: /orden de compra/i });
    const cantidad = screen.getByRole('textbox', { name: /^Cantidad .piezas./ });
    await userEvent.type(cantidad, 'ed4,5');
    expect(cantidad).toHaveValue('45');
  });
});
