// v3.1 · D3: pantallas de corrección de coladas — solicitud del supervisor (mes / reabrir del admin) y
// bandeja del administrador con antes/después resaltado. v3.4 (H7): solo el supervisor la pide y cubre
// toda la colada; el administrador solo «Reabre» fuera del mes y aprueba o rechaza.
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
const base = {
  cuba: 'hierro_300',
  familia: 'gris',
  clase: 'cl20',
  observacion: null,
  cargas: [
    { tipo: 'material', clave: 'chatarra_hr', cantidad: 800, unidad: 'kg' },
    { tipo: 'consumible', clave: 'termocuplas', cantidad: 2, unidad: 'und' },
  ],
};
const cat = (tipo: string, clave: string, nombre: string, unidad: string, orden: number) => ({
  id: clave,
  tipo,
  clave,
  nombre,
  familia: 'gris',
  unidad,
  valor: null,
  orden,
  activo: 1,
});
const api = vi.hoisted(() => ({
  poursCerradas: vi.fn(),
  catalogos: vi.fn(),
  reabrir: vi.fn(() => Promise.resolve({})),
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
  api.catalogos.mockResolvedValue([
    cat('material', 'chatarra_hr', 'Chatarra HR', 'kg', 0),
    cat('material', 'retorno', 'Retorno', 'kg', 1),
    cat('consumible', 'termocuplas', 'Termocuplas', 'und', 0),
  ]);
  api.poursCerradas.mockResolvedValue([
    {
      id: 'c-mes',
      fecha: hoy,
      numero: 1,
      identificador: 'HOY · C1',
      ...base,
      aprobacion: 'aprobada',
      correccion_pendiente: 0,
      renglones: [renglon],
    },
    {
      id: 'c-viejo',
      fecha: '2020-01-05',
      numero: 2,
      identificador: '2020 · C2',
      ...base,
      aprobacion: 'aprobada',
      correccion_pendiente: 0,
      renglones: [renglon],
    },
    {
      id: 'c-pend',
      fecha: hoy,
      numero: 3,
      identificador: 'HOY · C3',
      ...base,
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

  it('el administrador no solicita: solo reabre una colada de otro mes (H7)', async () => {
    estado.permisos = ['correcciones.registrar'];
    montar(<ColadasPage />);
    const tabla = await screen.findByRole('table', { name: /coladas cerradas/i });
    expect(within(tabla).queryByRole('button', { name: 'Solicitar corrección' })).toBeNull();
    const botones = within(tabla).getAllByRole('button', { name: 'Reabrir' });
    expect(botones).toHaveLength(1);
    await userEvent.click(botones[0]!);
    expect(api.reabrir).toHaveBeenCalledWith('c-viejo');
  });

  it('una colada reabierta deja al supervisor solicitar fuera del mes', async () => {
    api.poursCerradas.mockResolvedValue([
      {
        id: 'c-viejo',
        fecha: '2020-01-05',
        numero: 2,
        identificador: '2020 · C2',
        ...base,
        aprobacion: 'aprobada',
        correccion_pendiente: 0,
        reabierta_at: '2026-12-01T00:00:00.000Z',
        renglones: [renglon],
      },
    ]);
    montar(<ColadasPage />);
    const tabla = await screen.findByRole('table', { name: /coladas cerradas/i });
    expect(within(tabla).getByText('Reabierta')).toBeInTheDocument();
    expect(within(tabla).getByRole('button', { name: 'Solicitar corrección' })).toBeInTheDocument();
  });

  it('corrige toda la colada: carga, consumibles y observación (H7)', async () => {
    montar(<ColadasPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Solicitar corrección' }));
    const chatarra = await screen.findByLabelText(/chatarra hr/i);
    expect(chatarra).toHaveValue('800');
    await userEvent.clear(chatarra);
    await userEvent.type(chatarra, '750');
    await userEvent.type(screen.getByLabelText(/^retorno/i), '40');
    await userEvent.type(screen.getByLabelText('Observación de la colada'), 'Báscula');
    await userEvent.type(screen.getByLabelText(/motivo de la corrección/i), 'Kilos mal leídos');
    await userEvent.click(screen.getByRole('button', { name: 'Enviar corrección' }));
    expect(api.solicitarCorreccion).toHaveBeenCalledWith(
      'c-mes',
      'Kilos mal leídos',
      [{ id: 'r1', product_id: 'p1', buenas: 10, malas: 2 }],
      {
        cargas: [
          { tipo: 'material', clave: 'chatarra_hr', cantidad: 750, unidad: 'kg' },
          { tipo: 'material', clave: 'retorno', cantidad: 40, unidad: 'kg' },
          { tipo: 'consumible', clave: 'termocuplas', cantidad: 2, unidad: 'und' },
        ],
        observacion: 'Báscula',
      },
    );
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
    // Solo cambian las piezas: no se envían carga ni observación.
    expect(api.solicitarCorreccion).toHaveBeenCalledWith(
      'c-mes',
      'Conteo mal anotado',
      [{ id: 'r1', product_id: 'p1', buenas: 12, malas: 2 }],
      {},
    );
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
  it('muestra el antes y el después de la carga y la observación (H7)', async () => {
    api.correccionesPendientes.mockResolvedValue([
      {
        id: 'k2',
        pour_id: 'c-mes',
        motivo: 'Kilos',
        estado: 'pendiente',
        solicitada_por: 'u',
        created_at: '',
        antes: [],
        despues: [],
        antes_cargas: [{ tipo: 'material', clave: 'chatarra_hr', cantidad: 800, unidad: 'kg' }],
        despues_cargas: [{ tipo: 'material', clave: 'chatarra_hr', cantidad: 750, unidad: 'kg' }],
        antes_observacion: null,
        despues_observacion: 'Báscula',
      },
    ]);
    montar(<CorreccionesColadasPage />);
    const tabla = await screen.findByRole('table', { name: /cambios de la carga/i });
    expect(tabla.querySelector('[data-cambio="si"]')?.textContent).toContain('750');
    expect(screen.getByText(/Báscula/)).toBeInTheDocument();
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
