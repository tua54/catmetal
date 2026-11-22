// F4.2a: órdenes de producción del coordinador: lista con filtros y saldos, crear orden (ruta fija,
// validación, código reservado, código duplicado) y detalle. Router, sesión y cliente HTTP reales;
// solo la red se simula con el contrato del Worker.

import {
  crearOrdenProduccionSchema,
  type ListaOrdenesProduccion,
  type ListaProductos,
  type OrdenProduccion,
  type Producto,
} from '@catmetal/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  detalleDe,
  novedad,
  ordenProduccion,
  producto,
  reporte,
  saldosDe,
} from '../../../features/logistica/pruebas/fabricas';
import {
  crearServidorPanel,
  entrarEnLinea,
  errorApi,
  json,
  type ServidorPanel,
} from '../../../features/validacion/pruebas/servidor-panel';
import { reiniciarApp, renderizarApp } from '../../../test/app';

let servidor: ServidorPanel;

beforeEach(async () => {
  await reiniciarApp();
  servidor = crearServidorPanel();
});
afterEach(reiniciarApp);

function ordenConSaldos(base: Partial<OrdenProduccion> = {}) {
  const orden = ordenProduccion(base);
  return {
    ...orden,
    saldos: saldosDe(orden.ruta, {
      fundicion: { entradas: 100, buenas: 60, detenidas: 0, en_proceso: 40, estado: 'en_proceso' },
    }),
  };
}

function servirLista(ordenes: ReturnType<typeof ordenConSaldos>[]) {
  servidor.en('GET', '/mfg-orders', ({ query }) => {
    const estado = query.get('estado');
    const raiz = query.get('raiz');
    const q = query.get('q')?.toLowerCase();
    const filtradas = ordenes.filter(
      (o) =>
        (estado === null || o.estado === estado) &&
        (raiz === null || (raiz === 'true') === (o.parent_id === null)) &&
        (q === undefined || o.codigo.toLowerCase().includes(q)),
    );
    return json({ ordenes: filtradas, siguiente_cursor: null } satisfies ListaOrdenesProduccion);
  });
}

describe('lista de órdenes de producción', () => {
  it('muestra las órdenes abiertas con sus saldos por etapa y marca las vencidas', async () => {
    servirLista([
      ordenConSaldos({ codigo: 'LOTE-001' }),
      ordenConSaldos({ codigo: 'LOTE-002', fecha_entrega: '2020-01-01' }),
    ]);
    await entrarEnLinea(servidor, 'coordinador_logistica');
    renderizarApp('/coordinador');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Órdenes de producción' }),
    ).toBeInTheDocument();
    const lista = await screen.findByRole('list', { name: 'Órdenes de producción' });
    const primera = within(lista).getByRole('listitem', { name: /LOTE-001/ });
    expect(primera).toHaveTextContent('Brida de acero 4 pulgadas');
    expect(primera).toHaveTextContent('Fundición');
    expect(primera).toHaveTextContent('40 en proceso');
    expect(primera).not.toHaveTextContent('Vencida');
    expect(within(lista).getByRole('listitem', { name: /LOTE-002/ })).toHaveTextContent('Vencida');
    expect(
      within(primera).getByRole('link', { name: /Ver detalle de la orden LOTE-001/ }),
    ).toHaveAttribute('href', expect.stringMatching(/^\/coordinador\/produccion\//));
    // Por defecto, solo las abiertas; la pantalla avisa que necesita conexión.
    expect(servidor.peticionesA('GET', '/mfg-orders')[0]?.query.get('estado')).toBe('abierta');
    expect(screen.getByText(/necesita conexión/i)).toBeInTheDocument();
  });

  it('filtra por estado, por raíz o suborden y por búsqueda', async () => {
    servirLista([
      ordenConSaldos({ codigo: 'LOTE-001' }),
      ordenConSaldos({ codigo: 'LOTE-001-S1', parent_id: 'x', estado: 'abierta' }),
      ordenConSaldos({ codigo: 'LOTE-003', estado: 'cerrada' }),
    ]);
    await entrarEnLinea(servidor, 'coordinador_logistica');
    const usuario = userEvent.setup();
    renderizarApp('/coordinador');
    await screen.findByRole('listitem', { name: /LOTE-001-S1/ });

    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Tipo de orden' }), [
      'Solo subórdenes',
    ]);
    await waitFor(() =>
      expect(screen.queryByRole('listitem', { name: /Orden LOTE-001$/ })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('listitem', { name: /LOTE-001-S1/ })).toBeInTheDocument();
    expect(
      servidor.peticionesA('GET', '/mfg-orders').some((p) => p.query.get('raiz') === 'false'),
    ).toBe(true);

    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Tipo de orden' }), ['Todas']);
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Estado' }), ['Cerradas']);
    expect(await screen.findByRole('listitem', { name: /LOTE-003/ })).toBeInTheDocument();

    await usuario.type(screen.getByRole('searchbox', { name: 'Buscar' }), 'lote-003');
    await waitFor(() =>
      expect(
        servidor.peticionesA('GET', '/mfg-orders').some((p) => p.query.get('q') === 'lote-003'),
      ).toBe(true),
    );
  });

  it('sin órdenes ofrece crear la primera', async () => {
    servirLista([]);
    await entrarEnLinea(servidor, 'coordinador_logistica');
    renderizarApp('/coordinador');
    expect(await screen.findByText('No hay órdenes con estos filtros')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Nueva orden' }).length).toBeGreaterThan(0);
  });
});

describe('crear orden de producción', () => {
  const PRODUCTO: Producto = producto({ codigo: 'PR-100', ruta_habitual: 'fundicion,mecanizado' });

  function servirProductos(productos: Producto[] = [PRODUCTO]) {
    servidor.en('GET', '/products', () =>
      json({ productos, siguiente_cursor: null } satisfies ListaProductos),
    );
  }

  async function abrir() {
    await entrarEnLinea(servidor, 'coordinador_logistica');
    const usuario = userEvent.setup();
    const app = renderizarApp('/coordinador/produccion/nueva');
    await screen.findByRole('heading', { level: 1, name: 'Nueva orden de producción' });
    return { usuario, ...app };
  }

  async function elegirProducto(usuario: ReturnType<typeof userEvent.setup>) {
    const combo = await screen.findByRole('combobox', { name: /Producto/ });
    await usuario.click(combo);
    await usuario.click(await screen.findByRole('option', { name: /PR-100/ }));
  }

  it('sugiere la ruta habitual del producto, muestra las etapas y avisa que queda fija', async () => {
    servirProductos();
    const { usuario } = await abrir();
    await elegirProducto(usuario);

    const ruta = screen.getByRole('combobox', { name: /Ruta/ });
    expect(ruta).toHaveValue('fundicion,mecanizado');
    expect(screen.getByText(/ruta habitual de este producto/i)).toBeInTheDocument();
    expect(screen.getByText(/queda fija y auditada/i)).toBeInTheDocument();
    const etapas = screen.getByRole('list', { name: 'Etapas de la ruta' });
    expect(
      within(etapas)
        .getAllByRole('listitem')
        .map((e) => e.textContent),
    ).toEqual(['1Fundición', '2Mecanizado', '3Recepción']);
    // Las 7 rutas válidas.
    expect(within(ruta).getAllByRole('option').length).toBeGreaterThanOrEqual(7);

    // El coordinador elige otra: gana su elección.
    await usuario.selectOptions(ruta, ['Fundición → Mecanizado → Alistamiento']);
    expect(
      within(screen.getByRole('list', { name: 'Etapas de la ruta' })).getAllByRole('listitem'),
    ).toHaveLength(4);
  });

  it('crea la orden con el cuerpo del contrato y abre su detalle', async () => {
    servirProductos();
    const creada = ordenProduccion({ codigo: 'LOTE-77' });
    let cuerpo: unknown = null;
    servidor.en('POST', '/mfg-orders', (p) => {
      cuerpo = p.cuerpo;
      return json(creada, 201);
    });
    servidor.en('GET', `/mfg-orders/${creada.id}`, () => json(detalleDe(creada)));
    const { usuario, router } = await abrir();
    await elegirProducto(usuario);
    await usuario.type(screen.getByRole('textbox', { name: /Código/ }), 'LOTE-77');
    await usuario.type(screen.getByRole('textbox', { name: /Cantidad/ }), '250');
    await usuario.type(screen.getByLabelText(/Fecha de entrega/), '2099-06-30');
    await usuario.click(screen.getByRole('button', { name: 'Crear orden' }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/coordinador/produccion/${creada.id}`),
    );
    expect(crearOrdenProduccionSchema.parse(cuerpo)).toMatchObject({
      codigo: 'LOTE-77',
      product_id: PRODUCTO.id,
      cantidad: 250,
      fecha_entrega: '2099-06-30',
      ruta: 'fundicion,mecanizado',
    });
  });

  it('valida en el cliente: faltantes, piezas enteras y código reservado -S1', async () => {
    servirProductos();
    const { usuario } = await abrir();
    await elegirProducto(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Crear orden' }));
    expect(await screen.findByText('El código de la orden es obligatorio.')).toBeInTheDocument();

    await usuario.type(screen.getByRole('textbox', { name: /Código/ }), 'LOTE-9-S1');
    await usuario.type(screen.getByRole('textbox', { name: /Cantidad/ }), '2,5');
    await usuario.type(screen.getByLabelText(/Fecha de entrega/), '2099-06-30');
    await usuario.click(screen.getByRole('button', { name: 'Crear orden' }));
    expect(await screen.findByText(/exclusivo de las subórdenes/)).toBeInTheDocument();
    expect(screen.getByText('Escriba un número entero de piezas.')).toBeInTheDocument();
    expect(servidor.peticionesA('POST', '/mfg-orders')).toHaveLength(0);
  });

  it('un código duplicado (409) se marca en el campo del código', async () => {
    servirProductos();
    servidor.en('POST', '/mfg-orders', () => errorApi('CODIGO_DUPLICADO'));
    const { usuario } = await abrir();
    await elegirProducto(usuario);
    await usuario.type(screen.getByRole('textbox', { name: /Código/ }), 'LOTE-001');
    await usuario.type(screen.getByRole('textbox', { name: /Cantidad/ }), '10');
    await usuario.type(screen.getByLabelText(/Fecha de entrega/), '2099-06-30');
    await usuario.click(screen.getByRole('button', { name: 'Crear orden' }));
    expect(await screen.findByText('Ya existe una orden con ese código.')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Código/ })).toHaveAccessibleDescription(
      'Ya existe una orden con ese código.',
    );
  });
});

describe('detalle de orden de producción', () => {
  it('muestra los datos, saldos, reportes, novedades, subórdenes y correcciones', async () => {
    const orden = ordenProduccion({ codigo: 'LOTE-001', cantidad: 100 });
    const hija = ordenProduccion({
      codigo: 'LOTE-001-S1',
      parent_id: orden.id,
      raiz_id: orden.id,
      cantidad: 3,
    });
    const detalle = detalleDe(orden, {
      saldos: saldosDe(orden.ruta, {
        fundicion: {
          entradas: 100,
          buenas: 60,
          detenidas: 3,
          en_proceso: 37,
          estado: 'en_proceso',
        },
      }),
      reportes: [reporte({ order_id: orden.id, etapa: 'fundicion', buenas: 60 })],
      novedades: [
        novedad({
          order_id: orden.id,
          descripcion: 'Poros en la pieza',
          cantidad: 3,
          falta_foto: true,
          fotos: [
            {
              id: 'f1',
              incident_id: 'n1',
              mime: 'image/jpeg',
              tamano_bytes: 10,
              sha256: 'a'.repeat(64),
              subido: true,
              subido_at: null,
              created_at: '',
              updated_at: '',
            },
          ],
        }),
      ],
      subordenes: [hija],
      correcciones: [
        {
          id: 'c1',
          entidad: 'production_orders',
          entidad_id: orden.id,
          campo: 'cantidad',
          valor_anterior: '90',
          valor_nuevo: '100',
          motivo: 'Error de digitación',
          corregido_por: 'u',
          order_id: orden.id,
          created_at: '2026-11-10T15:00:00.000Z',
          updated_at: '2026-11-10T15:00:00.000Z',
        },
      ],
    });
    servidor.en('GET', `/mfg-orders/${orden.id}`, () => json(detalle));
    await entrarEnLinea(servidor, 'coordinador_logistica');
    renderizarApp(`/coordinador/produccion/${orden.id}`);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Orden LOTE-001' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Acerías del Norte', { exact: false })).toBeInTheDocument();
    expect(screen.getByText(/ruta queda fija/i)).toBeInTheDocument();

    const saldos = screen.getByRole('table', { name: 'Saldos por etapa de la orden LOTE-001' });
    const fila = within(saldos).getByRole('row', { name: /Fundición/ });
    expect(fila).toHaveTextContent('100');
    expect(fila).toHaveTextContent('En proceso');

    const reportes = screen.getByRole('list', { name: 'Historial de reportes' });
    expect(within(reportes).getByRole('listitem')).toHaveTextContent('60 buenas');
    expect(within(reportes).getByRole('listitem')).toHaveTextContent('Fundición');

    const novedades = screen.getByRole('list', { name: 'Novedades de la orden' });
    const nov = within(novedades).getByRole('listitem');
    expect(nov).toHaveTextContent('Poros en la pieza');
    expect(nov).toHaveTextContent('Pendiente');
    expect(nov).toHaveTextContent('Falta foto');
    expect(within(nov).getByRole('button', { name: /Ver foto 1/ })).toBeInTheDocument();

    const sub = screen.getByRole('list', { name: 'Subórdenes' });
    expect(within(sub).getByRole('link', { name: /LOTE-001-S1/ })).toHaveAttribute(
      'href',
      `/coordinador/produccion/${hija.id}`,
    );
    const cor = screen.getByRole('list', { name: 'Correcciones' });
    expect(cor).toHaveTextContent('Error de digitación');
    expect(cor).toHaveTextContent('90');
  });

  it('una orden inexistente explica que no se encontró', async () => {
    const id = ordenProduccion().id;
    servidor.en('GET', `/mfg-orders/${id}`, () => errorApi('NO_ENCONTRADO'));
    await entrarEnLinea(servidor, 'coordinador_logistica');
    renderizarApp(`/coordinador/produccion/${id}`);
    expect(await screen.findByText('No se encontró el registro solicitado.')).toBeInTheDocument();
  });
});
