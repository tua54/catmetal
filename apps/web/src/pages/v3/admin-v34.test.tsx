// v3.4 · H6: pantallas nuevas del administrador. «Coladas» (solo lectura, filtros, sin «Solicitar
// corrección», con «Reabrir» fuera del mes) y «Configuración» (clases con eficiencia por defecto,
// materiales, consumibles, costos por kg), sobre las rutas que ya existían.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProveedorAvisos } from '../../components/ui';
import { claveDeNombre } from '../../lib/etiquetas';

const api = vi.hoisted(() => ({
  poursTodas: vi.fn(),
  catalogos: vi.fn(),
  reabrir: vi.fn(() => Promise.resolve({})),
  costos: vi.fn(),
  guardarCatalogo: vi.fn(() => Promise.resolve({})),
  crearCosto: vi.fn(() => Promise.resolve({})),
  interruptores: vi.fn(() => Promise.resolve([])),
  fijarInterruptor: vi.fn(),
}));
vi.mock('../../features/v3/api', () => ({ apiV3: api }));

import { ConfiguracionPage } from './ConfiguracionPage';
import { ConsultaColadasPage } from './ConsultaColadasPage';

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
  unidad: null,
  valor: null,
  orden: 0,
  activo: 1,
  ...extra,
});
const CATALOGO = [
  item('clase', 'cl20', 'CL20', 'gris', { valor: 75 }),
  item('clase', 'ferritico', 'Ferrítico', 'nodular', { valor: 70 }),
  item('material', 'chatarra_hr', 'Chatarra HR', 'gris', { unidad: 'kg' }),
  item('consumible', 'termocuplas', 'Termocuplas', 'gris', { unidad: 'und' }),
  item('cuba', 'hierro_300', 'Hierro 300 kg', null as unknown as string),
];
const hoy = new Date().toISOString().slice(0, 10);
const colada = (id: string, fecha: string, familia: string, clase: string, extra = {}) => ({
  id,
  fecha,
  numero: 1,
  identificador: `${fecha} · ${id}`,
  cuba: 'hierro_300',
  familia,
  clase,
  estado: 'cerrada',
  aprobacion: 'aprobada',
  correccion_pendiente: 0,
  reabierta_at: null,
  observacion: 'Sin novedad',
  cargas: [{ tipo: 'material', clave: 'chatarra_hr', cantidad: 800, unidad: 'kg' }],
  renglones: [{ id: 'r', product_id: 'p', codigo: 'P-1', buenas: 10, malas: 1 }],
  ...extra,
});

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
  api.catalogos.mockResolvedValue(CATALOGO);
  api.costos.mockResolvedValue([
    { id: 'k', familia: 'gris', clase: 'cl20', costo_kg: 4500, vigente_desde: '2026-12-01' },
  ]);
  api.poursTodas.mockResolvedValue([
    colada('C1', hoy, 'gris', 'cl20'),
    colada('C2', '2020-01-05', 'gris', 'cl20'),
    colada('C3', hoy, 'nodular', 'ferritico', {
      estado: 'abierta',
      aprobacion: 'pendiente',
      renglones: [],
    }),
  ]);
});

describe('Coladas del administrador (solo lectura)', () => {
  it('lista todas, con nombres, detalle y filtros; sin solicitar corrección', async () => {
    montar(<ConsultaColadasPage />);
    const lista = await screen.findByRole('list', { name: 'Coladas' });
    expect(lista.children).toHaveLength(3);
    expect(within(lista).getAllByText('Hierro 300 kg').length).toBeGreaterThan(0);
    expect(within(lista).getByText('Abierta · falta registrar piezas')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /solicitar corrección/i })).toBeNull();
    expect(within(lista).getAllByText(/Chatarra HR: 800 kg/).length).toBe(3);
    await userEvent.selectOptions(screen.getByLabelText('Familia'), 'nodular');
    expect(screen.getByRole('list', { name: 'Coladas' }).children).toHaveLength(1);
  });

  it('«Reabrir» solo en la cerrada de otro mes', async () => {
    montar(<ConsultaColadasPage />);
    const botones = await screen.findAllByRole('button', { name: /^Reabrir/ });
    expect(botones).toHaveLength(1);
    await userEvent.click(botones[0]!);
    expect(api.reabrir).toHaveBeenCalledWith('C2');
  });
});

describe('Configuración', () => {
  it('cambia la eficiencia por defecto de una clase sin perder sus otros datos', async () => {
    montar(<ConfiguracionPage />);
    await userEvent.selectOptions(await screen.findByLabelText('Familia que se configura'), 'gris');
    const ef = await screen.findByLabelText('Eficiencia de CL20');
    expect(ef).toHaveValue('75');
    await userEvent.clear(ef);
    await userEvent.type(ef, '80');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar eficiencia de CL20' }));
    expect(api.guardarCatalogo).toHaveBeenCalledWith({
      tipo: 'clase',
      clave: 'cl20',
      nombre: 'CL20',
      familia: 'gris',
      valor: 80,
      activo: true,
    });
  });

  it('desactiva un material, agrega uno nuevo y guarda un costo', async () => {
    montar(<ConfiguracionPage />);
    await userEvent.selectOptions(await screen.findByLabelText('Familia que se configura'), 'gris');
    await userEvent.click(await screen.findByRole('button', { name: 'Desactivar Chatarra HR' }));
    expect(api.guardarCatalogo).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tipo: 'material',
        clave: 'chatarra_hr',
        unidad: 'kg',
        activo: false,
      }),
    );
    await userEvent.type(screen.getByLabelText('Nombre'), 'Chatarra Inoxidable 316');
    await userEvent.click(screen.getByRole('button', { name: 'Agregar' }));
    expect(api.guardarCatalogo).toHaveBeenLastCalledWith({
      tipo: 'material',
      clave: 'chatarra_inoxidable_316',
      nombre: 'Chatarra Inoxidable 316',
      familia: 'gris',
      unidad: 'kg',
      activo: true,
    });
    expect(screen.getByText(/^4[.,]?500$/)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Clase del costo'), 'cl20');
    await userEvent.type(screen.getByLabelText('Costo por kg'), '4800');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar costo' }));
    expect(api.crearCosto).toHaveBeenCalledWith(
      expect.objectContaining({ familia: 'gris', clase: 'cl20', costo_kg: 4800 }),
    );
  });

  it('la clave sale del nombre, sin tildes', () => {
    expect(claveDeNombre('Estaño puro')).toBe('estano_puro');
    expect(claveDeNombre('  CL-30 ')).toBe('cl_30');
  });
});
