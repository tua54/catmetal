// v3.5 · J7 (I1): el requerimiento se ve agrupado por orden de producción, con la descripción y las
// etapas de cada línea; «Nueva línea» elige el cliente de una lista y puede agregar a una orden existente.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProveedorAvisos } from '../../components/ui';

const h = vi.hoisted(() => ({ crearLinea: vi.fn(() => Promise.resolve({})) }));
const linea = (id: string, orden: string, n: number, cliente: string, codigo: string) => ({
  id,
  codigo: `${orden}-${n}`,
  orden_codigo: orden,
  linea: n,
  prioridad: 2,
  cliente,
  producto_codigo: codigo,
  producto_descripcion: `Descripción ${codigo}`,
  ruta: 'fundicion,mecanizado',
  unidades: 10,
  cumplidas: 4,
  por_aprobar: 1,
  malas: 2,
  pendientes: 6,
  fecha_entrega: '2099-01-01',
  estado: 'nueva',
  tipo: 'normal',
});
vi.mock('../../features/v3/api', () => ({
  apiV3: {
    lineas: () =>
      Promise.resolve([
        linea('l1', 'OP-0001', 1, 'Cliente A', 'P-1'),
        linea('l2', 'OP-0001', 2, 'Cliente A', 'P-2'),
        linea('l3', 'OP-0002', 1, 'Cliente B', 'P-1'),
      ]),
    clientesDevolucion: () => Promise.resolve(['Cliente A', 'Cliente B', 'Cliente C']),
    crearLinea: h.crearLinea,
    catalogos: () => Promise.resolve([]),
  },
}));
vi.mock('../../features/logistica/api', () => ({
  crearApiLogistica: () => ({
    productosActivos: () =>
      Promise.resolve([
        { id: 'p1', codigo: 'P-1', descripcion: 'Buje', ruta_habitual: 'fundicion,mecanizado' },
      ]),
  }),
}));
vi.mock('../../features/requerimiento/ConsolidadoDiario', () => ({
  ConsolidadoDiario: () => null,
}));
vi.mock('../../features/requerimiento/ImportarRequerimiento', () => ({
  ImportarRequerimiento: () => null,
}));

import { RequerimientoPage } from './RequerimientoPage';

function montar() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={cliente}>
      <MemoryRouter>
        <ProveedorAvisos>
          <RequerimientoPage />
        </ProveedorAvisos>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Requerimiento por orden de producción (J7)', () => {
  beforeEach(() => {
    h.crearLinea.mockClear();
  });

  it('agrupa las líneas por orden y muestra descripción y etapas', async () => {
    montar();
    expect(await screen.findByText(/Orden OP-0001 · Cliente A · 2 líneas/)).toBeTruthy();
    expect(screen.getByText(/Orden OP-0002 · Cliente B · 1 línea ·/)).toBeTruthy();
    expect(screen.getByText('OP-0001-2')).toBeTruthy();
    expect(screen.getAllByText(/Fundición → Mecanizado/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/· Descripción P-1/).length).toBe(2);
  });

  it('muestra solicitado, producido bueno, malas, pendiente y % por línea, con totales por orden (J8)', async () => {
    montar();
    expect(
      await screen.findByText(/Orden OP-0001 .* Solicitado 20 · Producido 6 · Malas 4/),
    ).toBeTruthy();
    expect(screen.getAllByText('30 %').length).toBe(3);
  });

  it('agrega una línea a una orden existente del cliente elegido', async () => {
    const u = userEvent.setup();
    montar();
    await screen.findByText(/Orden OP-0001/);
    await u.click(screen.getByRole('combobox', { name: /^Cliente/ }));
    await u.click(await screen.findByRole('option', { name: /Cliente A/ }));
    await u.selectOptions(screen.getByLabelText('Orden de producción'), 'OP-0001');
    await u.click(screen.getByRole('combobox', { name: /^Producto/ }));
    await u.click(await screen.findByRole('option', { name: /P-1/ }));
    await u.type(screen.getByLabelText(/^Unidades/), '5');
    await u.type(screen.getByLabelText(/Fecha de entrega/), '2099-02-01');
    await u.click(screen.getByRole('button', { name: 'Agregar línea' }));
    await waitFor(() => {
      expect(h.crearLinea).toHaveBeenCalled();
    });
    const cuerpo = (h.crearLinea.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(cuerpo).toMatchObject({
      orden_codigo: 'OP-0001',
      lineas: [{ cliente: 'Cliente A', product_id: 'p1', unidades: 5 }],
    });
  });
});
