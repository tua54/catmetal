// v3.2 · E1–E3: «Nueva colada» muestra solo los materiales de la familia elegida, sin repetidos y
// sin listas desplegables; peso bruto en vivo; confirmación al cambiar de familia; solo números.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ContextoSincronizacion } from '../../app/contexto-sincronizacion';
import { ProveedorAvisos } from '../../components/ui';
import { ColadaNuevaPage } from './ColadaNuevaPage';

vi.mock('../../auth', () => ({
  useSesion: (sel: (e: { usuario: { id: string } }) => unknown) => sel({ usuario: { id: 'u1' } }),
  clienteApi: {},
}));
const guardadas = vi.hoisted(() => ({ lista: [] as unknown[] }));
vi.mock('../../datos/outbox-planta', () => ({
  registrarColada3Local: (_u: string, e: unknown) => {
    guardadas.lista.push(e);
    return Promise.resolve({});
  },
}));
const cat = (
  id: string,
  tipo: string,
  clave: string,
  nombre: string,
  familia: string | null,
  orden: number,
  unidad: string | null = 'kg',
) => ({ id, tipo, clave, nombre, familia, unidad, activo: 1, orden });
vi.mock('../../features/v3/api', () => ({
  apiV3: {
    catalogos: () =>
      Promise.resolve([
        cat('f1', 'familia', 'nodular', 'Hierro nodular', null, 0, null),
        cat('f2', 'familia', 'gris', 'Hierro gris', null, 1, null),
        cat('b1', 'cuba', 'hierro_300', 'Hierro 300', null, 0, null),
        cat('c1', 'clase', 'cl20', 'CL20', 'gris', 0, null),
        cat('m1', 'material', 'chatarra_hr', 'chatarra HR', 'nodular', 0),
        cat('m2', 'material', 'grafito', 'grafito', 'nodular', 1),
        cat('m3', 'material', 'chatarra_hr', 'chatarra HR', 'gris', 0),
        cat('m4', 'material', 'retorno', 'retorno', 'gris', 1),
        cat('k1', 'consumible', 'termocuplas', 'Termocuplas', 'gris', 0, 'und'),
      ]),
    consolidado: () =>
      Promise.resolve([
        { product_id: 'p1', codigo: 'P-1', clase: 'cl20', pendientes: 30, descripcion: 'x' },
      ]),
  },
}));

function pantalla() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ContextoSincronizacion
        value={{
          sincronizarAhora: () => Promise.reject(new Error('no')),
          cambioLocal: () => undefined,
          refrescarTablero: () => Promise.reject(new Error('no')),
        }}
      >
        <MemoryRouter>
          <ProveedorAvisos>
            <ColadaNuevaPage />
          </ProveedorAvisos>
        </MemoryRouter>
      </ContextoSincronizacion>
    </QueryClientProvider>,
  );
}

async function elegir(u: ReturnType<typeof userEvent.setup>, etiqueta: string, valor: string) {
  await waitFor(() =>
    expect(
      screen.getByLabelText<HTMLSelectElement>(etiqueta).querySelector(`option[value="${valor}"]`),
    ).not.toBeNull(),
  );
  await u.selectOptions(screen.getByLabelText(etiqueta), valor);
}

beforeEach(() => {
  guardadas.lista.length = 0;
});

describe('Nueva colada · carga en filas fijas', () => {
  it('muestra solo los materiales de la familia elegida, sin repetidos', async () => {
    const u = userEvent.setup();
    pantalla();
    await elegir(u, 'Familia', 'gris');
    expect(screen.getAllByRole('textbox', { name: 'chatarra HR' })).toHaveLength(1);
    expect(screen.getByRole('textbox', { name: 'retorno' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'grafito' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Termocuplas' })).toBeInTheDocument();
    // La carga no usa listas desplegables: solo cuba, familia y clase.
    expect(screen.getAllByRole('combobox')).toHaveLength(3);
  });

  it('al cambiar de familia con kg escritos pide confirmación y limpia la carga', async () => {
    const u = userEvent.setup();
    pantalla();
    await elegir(u, 'Familia', 'gris');
    await u.type(screen.getByRole('textbox', { name: 'retorno' }), '40');
    await u.selectOptions(screen.getByLabelText('Familia'), 'nodular');
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('textbox', { name: 'retorno' })).toHaveValue('40');
    await u.selectOptions(screen.getByLabelText('Familia'), 'nodular');
    await u.click(screen.getByRole('button', { name: 'Cambiar y limpiar' }));
    expect(screen.getByRole('textbox', { name: 'grafito' })).toHaveValue('');
    expect(screen.queryByRole('textbox', { name: 'retorno' })).toBeNull();
  });

  it('guarda solo lo escrito (vacío y 0 no se guardan) y no deja guardar sin kg', async () => {
    const u = userEvent.setup();
    pantalla();
    await elegir(u, 'Familia', 'gris');
    await elegir(u, 'Cuba', 'hierro_300');
    await elegir(u, 'Clase', 'cl20');
    await u.type(await screen.findByRole('textbox', { name: 'Buenas · P-1' }), '5');
    await u.click(screen.getByRole('button', { name: 'Guardar colada' }));
    expect(await screen.findByText(/al menos un material/i)).toBeInTheDocument();
    expect(guardadas.lista).toHaveLength(0);

    await u.type(screen.getByRole('textbox', { name: 'chatarra HR' }), '120,5');
    await u.type(screen.getByRole('textbox', { name: 'retorno' }), '0');
    await u.type(screen.getByRole('textbox', { name: 'Termocuplas' }), '2');
    await u.click(screen.getByRole('button', { name: 'Guardar colada' }));
    await waitFor(() => expect(guardadas.lista).toHaveLength(1));
    expect((guardadas.lista[0] as { cargas: unknown[] }).cargas).toEqual([
      { tipo: 'material', clave: 'chatarra_hr', cantidad: 120.5, unidad: 'kg' },
      { tipo: 'consumible', clave: 'termocuplas', cantidad: 2, unidad: 'und' },
    ]);
  });

  it('las piezas no admiten letras ni decimales', async () => {
    const u = userEvent.setup();
    pantalla();
    await elegir(u, 'Familia', 'gris');
    await elegir(u, 'Clase', 'cl20');
    const buenas = await screen.findByRole('textbox', { name: 'Buenas · P-1' });
    await u.type(buenas, 'ed3,7');
    expect(buenas).toHaveValue('37');
  });
});
