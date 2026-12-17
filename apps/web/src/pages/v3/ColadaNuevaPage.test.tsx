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
        cat('c2', 'clase', 'cl30', 'CL30', 'gris', 1, null),
        cat('f3', 'familia', 'aceros', 'Aceros', null, 2, null),
        cat('c3', 'clase', 'inox_304', 'Inoxidable 304', 'aceros', 0, null),
        cat('m1', 'material', 'chatarra_hr', 'chatarra HR', 'nodular', 0),
        cat('m2', 'material', 'grafito', 'grafito', 'nodular', 1),
        cat('m3', 'material', 'chatarra_hr', 'chatarra HR', 'gris', 0),
        cat('m4', 'material', 'retorno', 'retorno', 'gris', 1),
        cat('k1', 'consumible', 'termocuplas', 'Termocuplas', 'gris', 0, 'und'),
      ]),
    // v3.5 (I3): productos de la familia, de cualquier clase (incluso sin orden de producción).
    productosFamilia: (familia: string) =>
      Promise.resolve(
        familia === 'gris'
          ? [
              {
                product_id: 'p1',
                codigo: 'P-1',
                descripcion: 'Rodillo',
                familia: 'gris',
                clase: 'cl20',
                peso_kg: 2.5,
              },
              {
                product_id: 'p2',
                codigo: 'P-2',
                descripcion: 'Tapa',
                familia: 'gris',
                clase: 'cl30',
                peso_kg: 4,
              },
              {
                product_id: 'p9',
                codigo: 'P-9',
                descripcion: 'Brida suelta',
                familia: 'gris',
                clase: 'cl30',
                peso_kg: 3,
              },
            ]
          : [],
      ),
    consolidado: () =>
      Promise.resolve([
        {
          product_id: 'p1',
          codigo: 'P-1',
          familia: 'gris',
          clase: 'cl20',
          peso_kg: 2.5,
          pendientes: 30,
          descripcion: 'Rodillo',
          fecha_mas_cercana: '2026-12-12',
          semaforo: 'rojo',
        },
        {
          product_id: 'p2',
          codigo: 'P-2',
          familia: 'gris',
          clase: 'cl30',
          peso_kg: 4,
          pendientes: 8,
          descripcion: 'Tapa',
          fecha_mas_cercana: '2027-01-30',
          semaforo: 'verde',
        },
        {
          product_id: 'p3',
          codigo: 'P-3',
          familia: 'nodular',
          clase: 'ferritico',
          peso_kg: 1,
          pendientes: 5,
          descripcion: 'Buje',
          fecha_mas_cercana: '2027-01-30',
          semaforo: 'verde',
        },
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
    await u.type(await screen.findByRole('textbox', { name: 'Buenas de P-1' }), '5');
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
    const buenas = await screen.findByRole('textbox', { name: 'Buenas de P-1' });
    await u.type(buenas, 'ed3,7');
    expect(buenas).toHaveValue('37');
  });
});

// v3.4 · G3 (H5 y H5-bis): los productos salen solos de las órdenes pendientes, en una tabla con
// encabezados una vez; primero la clase elegida y, plegable, las otras clases de la familia.
describe('Nueva colada · qué se produjo (H5-bis)', () => {
  async function preparar(u: ReturnType<typeof userEvent.setup>) {
    pantalla();
    await elegir(u, 'Familia', 'gris');
    await elegir(u, 'Cuba', 'hierro_300');
    await elegir(u, 'Clase', 'cl20');
    await u.type(screen.getByRole('textbox', { name: 'chatarra HR' }), '300');
  }

  it('tabla con encabezados una vez, kg al lado y total abajo; el buscador solo aparece al agregar', async () => {
    const u = userEvent.setup();
    await preparar(u);
    const buenas = await screen.findByRole('textbox', { name: 'Buenas de P-1' });
    expect(screen.getAllByRole('columnheader', { name: 'Buenas' })).toHaveLength(2);
    expect(screen.queryByText(/Buenas · /)).toBeNull();
    // v3.5 (I3) corrige H5-bis: «Agregar producto» vuelve, pero el buscador se abre solo al pedirlo.
    expect(screen.getByRole('button', { name: 'Agregar producto' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /Agregar producto de la familia/ })).toBeNull();
    // Entrega en rojo si vence en 5 días o menos.
    expect(screen.getByText('2026-12-12')).toHaveClass('text-danger-700');
    await u.type(buenas, '4');
    await u.type(screen.getByRole('textbox', { name: 'Malas de P-1' }), '1');
    expect(screen.getByRole('row', { name: /P-1/ })).toHaveTextContent('10 kg');
    expect(screen.getByTestId('total-produccion')).toHaveTextContent(
      'Total: piezas buenas 4 · kg buenos 10 · kg malos 2,5',
    );
  });

  it('las otras clases de la familia van aparte, con nota, y se guardan con su producto', async () => {
    const u = userEvent.setup();
    await preparar(u);
    await u.click(await screen.findByText('Otras clases (1)'));
    expect(screen.getByText('Se contará en la clase CL30')).toBeInTheDocument();
    // La otra familia no aparece.
    expect(screen.queryByText('P-3')).toBeNull();
    await u.type(screen.getByRole('textbox', { name: 'Buenas de P-2' }), '3');
    await u.click(screen.getByRole('button', { name: 'Guardar colada' }));
    await waitFor(() => expect(guardadas.lista).toHaveLength(1));
    const guardada = guardadas.lista[0] as { clase: string; renglones: { product_id: string }[] };
    expect(guardada.clase).toBe('cl20');
    expect(guardada.renglones.map((r) => r.product_id)).toEqual(['p2']);
  });

  it('v3.5 (I3): agrega un producto de la familia sin orden, de otra clase, y lo guarda', async () => {
    const u = userEvent.setup();
    await preparar(u);
    await u.click(await screen.findByRole('button', { name: 'Agregar producto' }));
    const buscador = screen.getByRole('combobox', { name: /Agregar producto de la familia/ });
    await u.type(buscador, 'brida');
    // Los que ya están en la tabla no se ofrecen; el de otra familia nunca aparece.
    expect(screen.queryByRole('option', { name: /P-1/ })).toBeNull();
    await u.click(screen.getByRole('option', { name: /P-9/ }));
    expect(await screen.findByText(/Sin orden de producción/)).toHaveTextContent('CL30');
    await u.type(screen.getByRole('textbox', { name: 'Buenas de P-9' }), '5');
    expect(screen.getByTestId('total-produccion')).toHaveTextContent(
      'piezas buenas 5 · kg buenos 15',
    );
    await u.click(screen.getByRole('button', { name: 'Guardar colada' }));
    await waitFor(() => expect(guardadas.lista).toHaveLength(1));
    const g = guardadas.lista[0] as { renglones: { product_id: string; buenas: number }[] };
    expect(g.renglones).toEqual([{ product_id: 'p9', buenas: 5, malas: 0 }]);
  });

  it('si el producto no existe, la pantalla manda a pedirlo al coordinador', async () => {
    const u = userEvent.setup();
    await preparar(u);
    await u.click(await screen.findByRole('button', { name: 'Agregar producto' }));
    await u.type(screen.getByRole('combobox', { name: /Agregar producto de la familia/ }), 'zzz');
    expect(await screen.findByText(/Pida al coordinador crear el producto/)).toBeInTheDocument();
  });

  it('sin pendientes en la familia lo explica', async () => {
    const u = userEvent.setup();
    pantalla();
    await elegir(u, 'Familia', 'aceros');
    await elegir(u, 'Clase', 'inox_304');
    expect(
      await screen.findByText(/No hay órdenes de producción pendientes para esta familia/),
    ).toBeInTheDocument();
  });

  it('v3.4 (H9): se guarda solo con la carga; las piezas se registran después', async () => {
    const u = userEvent.setup();
    await preparar(u);
    await u.click(screen.getByRole('button', { name: 'Guardar colada' }));
    await waitFor(() => expect(guardadas.lista).toHaveLength(1));
    expect((guardadas.lista[0] as { renglones: unknown[] }).renglones).toEqual([]);
    expect(await screen.findByText(/Falta registrar piezas/)).toBeInTheDocument();
  });
});
