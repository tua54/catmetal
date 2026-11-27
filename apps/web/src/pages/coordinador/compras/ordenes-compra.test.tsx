// F5.2 / F5.2b (cliente): órdenes de compra y asignaciones del coordinador. Lista con búsqueda,
// creación con PDF opcional (sha256, reintento, 409 = ya subido), detalle con avance por línea y
// descarga autenticada, y asignación de piezas recibidas. El admin solo lee (ADR 0037, AR-12).

import {
  crearAsignacionSchema,
  crearOrdenCompraSchema,
  type ListaOrdenesCompra,
  type ListaOrdenesProduccion,
  type ListaProductos,
  type OrdenProduccion,
  type Producto,
} from '@catmetal/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  archivoPdf,
  asignacion,
  detalleCompra,
  lineaCompra,
  ordenCompra,
} from '../../../features/compras/pruebas/fabricas';
import {
  detalleDe,
  ordenProduccion,
  producto,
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

/** Espera una alerta con ese texto (hay además un anunciador global vacío con role=alert). */
async function esperarAlerta(texto: RegExp) {
  await waitFor(() =>
    expect(
      screen
        .getAllByRole('alert')
        .map((e) => e.textContent)
        .join(' '),
    ).toMatch(texto),
  );
}

beforeEach(async () => {
  await reiniciarApp();
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => 'blob:x'),
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  servidor = crearServidorPanel();
});
afterEach(reiniciarApp);

async function sha256De(archivo: File): Promise<string> {
  const huella = await crypto.subtle.digest('SHA-256', await archivo.arrayBuffer());
  return Array.from(new Uint8Array(huella), (b) => b.toString(16).padStart(2, '0')).join('');
}

describe('lista', () => {
  const A = ordenCompra({ numero: 'OC-1001', cliente: 'Acerías del Norte', pdf_subido: true });
  // Orden anterior a la v2.1 (A6): sin PDF declarado.
  const B = ordenCompra({
    numero: 'OC-2002',
    cliente: 'Metales del Sur',
    pdf_tamano_bytes: null,
    pdf_sha256: null,
    pdf_subido: false,
    pdf_subido_at: null,
    falta_pdf: true,
  });

  function servirLista() {
    servidor.en('GET', '/purchase-orders', ({ query }) => {
      const q = query.get('q')?.toLowerCase();
      const ordenes = [A, B].filter(
        (o) =>
          q === undefined ||
          o.numero.toLowerCase().includes(q) ||
          o.cliente.toLowerCase().includes(q),
      );
      return json({ ordenes_compra: ordenes, siguiente_cursor: null } satisfies ListaOrdenesCompra);
    });
  }

  it('el coordinador ve las órdenes, busca por número o cliente y puede crear', async () => {
    servirLista();
    await entrarEnLinea(servidor, 'coordinador_logistica');
    const usuario = userEvent.setup();
    renderizarApp('/coordinador/ordenes-compra');
    await screen.findByRole('heading', { level: 1, name: 'Órdenes de compra' });
    const lista = await screen.findByRole('list', { name: 'Órdenes de compra' });
    const uno = within(lista).getByRole('listitem', { name: /OC-1001/ });
    expect(uno).toHaveTextContent('Acerías del Norte');
    expect(uno).toHaveTextContent('PDF adjunto');
    expect(within(lista).getByRole('listitem', { name: /OC-2002/ })).toHaveTextContent('Falta PDF');
    expect(uno).toHaveTextContent('Abierta');
    expect(screen.getByRole('link', { name: 'Nueva orden de compra' })).toBeVisible();

    await usuario.type(screen.getByRole('searchbox', { name: 'Buscar' }), 'sur');
    await waitFor(() =>
      expect(screen.queryByRole('listitem', { name: /OC-1001/ })).not.toBeInTheDocument(),
    );
    expect(
      servidor.peticionesA('GET', '/purchase-orders').some((p) => p.query.get('q') === 'sur'),
    ).toBe(true);
  });

  it('filtra por estado (A5) y lo manda al servidor', async () => {
    servirLista();
    await entrarEnLinea(servidor, 'coordinador_logistica');
    const usuario = userEvent.setup();
    renderizarApp('/coordinador/ordenes-compra');
    await screen.findByRole('list', { name: 'Órdenes de compra' });
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Estado' }), 'cerrada');
    await waitFor(() =>
      expect(
        servidor
          .peticionesA('GET', '/purchase-orders')
          .some((p) => p.query.get('estado') === 'cerrada'),
      ).toBe(true),
    );
  });

  it('el admin la ve en solo lectura: sin botón de crear', async () => {
    servirLista();
    await entrarEnLinea(servidor, 'admin');
    renderizarApp('/coordinador/ordenes-compra');
    await screen.findByRole('list', { name: 'Órdenes de compra' });
    expect(screen.queryByRole('link', { name: 'Nueva orden de compra' })).not.toBeInTheDocument();
    // v2.2 (B4): los indicadores ya no están en la navegación del coordinador.
    expect(screen.queryByRole('link', { name: 'Indicadores' })).not.toBeInTheDocument();
  });

  it('el admin no entra a crear una orden de compra', async () => {
    await entrarEnLinea(servidor, 'admin');
    renderizarApp('/coordinador/ordenes-compra/nueva');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'No tiene acceso a esta pantalla' }),
    ).toBeVisible();
  });

  it('sin conexión explica que necesita conexión', async () => {
    servirLista();
    await entrarEnLinea(servidor, 'coordinador_logistica');
    servidor.caido = true;
    renderizarApp('/coordinador/ordenes-compra');
    expect(
      await screen.findByRole('heading', { name: 'Esta pantalla necesita conexión' }),
    ).toBeVisible();
  });
});

describe('crear', () => {
  const PRODUCTO: Producto = producto({ codigo: 'PR-100', descripcion: 'Brida' });
  const NUEVA = ordenCompra({ numero: 'OC-77', pdf_subido: false });

  function servirProductos() {
    servidor.en('GET', '/products', () =>
      json({ productos: [PRODUCTO], siguiente_cursor: null } satisfies ListaProductos),
    );
  }

  async function llenar(usuario: ReturnType<typeof userEvent.setup>) {
    await screen.findByRole('form', { name: 'Datos de la orden de compra' });
    await usuario.type(screen.getByLabelText(/^Número/), 'OC-77');
    await usuario.type(screen.getByLabelText(/^Cliente/), 'Acerías del Norte');
    await usuario.type(screen.getByLabelText(/^Fecha de la orden/), '2026-11-10');
    const combo = await screen.findByRole('combobox', { name: /Producto/ });
    await usuario.click(combo);
    await usuario.click(await screen.findByRole('option', { name: /PR-100/ }));
    await usuario.type(screen.getByLabelText(/^Cantidad/), '40');
    await usuario.type(screen.getByLabelText(/^Precio unitario/), '12500');
  }

  async function abrir() {
    servirProductos();
    await entrarEnLinea(servidor, 'coordinador_logistica');
    const usuario = userEvent.setup();
    renderizarApp('/coordinador/ordenes-compra/nueva');
    await screen.findByRole('heading', { level: 1, name: 'Nueva orden de compra' });
    return usuario;
  }

  it('valida los campos obligatorios sin llamar al servidor', async () => {
    const usuario = await abrir();
    await screen.findByRole('form', { name: 'Datos de la orden de compra' });
    await usuario.click(screen.getByRole('button', { name: 'Crear orden de compra' }));
    expect(await screen.findAllByText(/obligatori/i)).not.toHaveLength(0);
    expect(servidor.peticionesA('POST', '/purchase-orders')).toHaveLength(0);
  });

  it('crea la orden con sus líneas, declara el PDF con su sha256 y lo sube', async () => {
    const pdf = archivoPdf();
    servidor.en('POST', '/purchase-orders', ({ cuerpo }) => {
      const datos = crearOrdenCompraSchema.parse(cuerpo);
      expect(datos.lineas).toMatchObject([
        { product_id: PRODUCTO.id, cantidad: 40, unidad: 'und', precio_unitario: 12500 },
      ]);
      return json({ orden_compra: NUEVA }, 201);
    });
    servidor.en('PUT', `/purchase-orders/${NUEVA.id}/pdf`, () =>
      json({ ...NUEVA, pdf_subido: true }),
    );
    servidor.en('GET', `/purchase-orders/${NUEVA.id}`, () =>
      json(detalleCompra(NUEVA, [lineaCompra({ cantidad: 40 })])),
    );
    const usuario = await abrir();
    await llenar(usuario);
    await usuario.upload(screen.getByLabelText(/PDF de la orden/), pdf);
    await usuario.click(screen.getByRole('button', { name: 'Crear orden de compra' }));

    await screen.findByRole('heading', { level: 1, name: /Orden de compra OC-77/ });
    const enviada = servidor.peticionesA('POST', '/purchase-orders')[0]?.cuerpo as {
      pdf: { tamano_bytes: number; sha256: string };
    };
    expect(enviada.pdf).toEqual({ tamano_bytes: pdf.size, sha256: await sha256De(pdf) });
    expect(servidor.peticionesA('PUT', `/purchase-orders/${NUEVA.id}/pdf`)).toHaveLength(1);
  });

  it('el PDF es obligatorio (A6): sin archivo muestra el mensaje y no llama al servidor', async () => {
    servidor.en('POST', '/purchase-orders', () => json({ orden_compra: NUEVA }, 201));
    const usuario = await abrir();
    await llenar(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Crear orden de compra' }));
    expect(await screen.findByText('Adjunte el PDF de la orden de compra.')).toBeVisible();
    expect(screen.getByLabelText(/PDF de la orden de compra \(obligatorio\)/)).toBeInTheDocument();
    expect(servidor.peticionesA('POST', '/purchase-orders')).toHaveLength(0);
  });

  it('rechaza un archivo que no es PDF y uno demasiado grande', async () => {
    const usuario = await abrir();
    await screen.findByRole('form', { name: 'Datos de la orden de compra' });
    const entrada = screen.getByLabelText(/PDF de la orden/);
    const sinFiltro = userEvent.setup({ applyAccept: false });
    await sinFiltro.upload(
      entrada,
      new File(['no es un pdf'], 'falso.pdf', { type: 'application/pdf' }),
    );
    expect(await screen.findByText(/no parece un PDF/i)).toBeVisible();
    await sinFiltro.upload(
      entrada,
      new File(['%PDF-' + 'x'.repeat(10 * 1024 * 1024)], 'grande.pdf', { type: 'application/pdf' }),
    );
    expect(await screen.findByText(/máximo es 10 MB/i)).toBeVisible();
    void usuario;
  });

  it('si la subida del PDF falla ofrece reintentar y entonces continúa', async () => {
    let intentos = 0;
    servidor.en('POST', '/purchase-orders', () => json({ orden_compra: NUEVA }, 201));
    servidor.en('PUT', `/purchase-orders/${NUEVA.id}/pdf`, () => {
      intentos += 1;
      return intentos === 1 ? errorApi('ERROR_INTERNO') : json({ ...NUEVA, pdf_subido: true });
    });
    servidor.en('GET', `/purchase-orders/${NUEVA.id}`, () =>
      json(detalleCompra(NUEVA, [lineaCompra()])),
    );
    const usuario = await abrir();
    await llenar(usuario);
    await usuario.upload(screen.getByLabelText(/PDF de la orden/), archivoPdf());
    await usuario.click(screen.getByRole('button', { name: 'Crear orden de compra' }));
    await esperarAlerta(/PDF/);
    await usuario.click(screen.getByRole('button', { name: 'Reintentar subida del PDF' }));
    await screen.findByRole('heading', { level: 1, name: /Orden de compra OC-77/ });
    // La orden se creó una sola vez.
    expect(servidor.peticionesA('POST', '/purchase-orders')).toHaveLength(1);
    expect(intentos).toBe(2);
  });

  it('409 EVIDENCIA_YA_SUBIDA cuenta como PDF ya subido', async () => {
    servidor.en('POST', '/purchase-orders', () => json({ orden_compra: NUEVA }, 201));
    servidor.en('PUT', `/purchase-orders/${NUEVA.id}/pdf`, () => errorApi('EVIDENCIA_YA_SUBIDA'));
    servidor.en('GET', `/purchase-orders/${NUEVA.id}`, () =>
      json(detalleCompra({ ...NUEVA, pdf_subido: true }, [lineaCompra()])),
    );
    const usuario = await abrir();
    await llenar(usuario);
    await usuario.upload(screen.getByLabelText(/PDF de la orden/), archivoPdf());
    await usuario.click(screen.getByRole('button', { name: 'Crear orden de compra' }));
    await screen.findByRole('heading', { level: 1, name: /Orden de compra OC-77/ });
  });

  it('muestra el error del servidor (orden duplicada)', async () => {
    servidor.en('POST', '/purchase-orders', () => errorApi('CODIGO_DUPLICADO'));
    const usuario = await abrir();
    await llenar(usuario);
    // v2.1 (A6): el PDF es obligatorio, así que la petición solo sale con el archivo.
    await usuario.upload(screen.getByLabelText(/PDF de la orden/), archivoPdf());
    await usuario.click(screen.getByRole('button', { name: 'Crear orden de compra' }));
    expect(await screen.findByText(/Ya existe una orden de compra con ese número/)).toBeVisible();
  });
});

describe('detalle', () => {
  const PRODUCTO_ID = '019a0000-0000-7000-8000-000000000001';
  const LINEA = lineaCompra({
    descripcion: 'Brida 4"',
    product_id: PRODUCTO_ID,
    cantidad: 100,
    asignado: 40,
  });
  const OC = ordenCompra({
    numero: 'OC-1001',
    pdf_subido: true,
    pdf_tamano_bytes: 100,
    pdf_sha256: 'a'.repeat(64),
  });

  function servirDetalle(
    oc = OC,
    lineas = [LINEA],
    asignaciones = [asignacion({ line_id: LINEA.id })],
  ) {
    servidor.en('GET', `/purchase-orders/${oc.id}`, () =>
      json(detalleCompra(oc, lineas, asignaciones)),
    );
  }

  it('muestra el avance por línea (asignado ÷ pedido) y descarga el PDF con autenticación', async () => {
    servirDetalle();
    servidor.en(
      'GET',
      `/purchase-orders/${OC.id}/pdf`,
      () =>
        new Response('%PDF-1.4', {
          headers: {
            'Content-Type': 'application/pdf',
            'Content-Disposition': 'attachment; filename="orden-de-compra.pdf"',
          },
        }),
    );
    await entrarEnLinea(servidor, 'coordinador_logistica');
    const usuario = userEvent.setup();
    renderizarApp(`/coordinador/ordenes-compra/${OC.id}`);
    await screen.findByRole('heading', { level: 1, name: /Orden de compra OC-1001/ });
    const lineas = await screen.findByRole('list', { name: 'Líneas de la orden de compra' });
    const linea = within(lineas).getByRole('listitem', { name: /Brida/ });
    expect(linea).toHaveTextContent('40 de 100');
    expect(within(linea).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    await usuario.click(screen.getByRole('button', { name: 'Descargar PDF' }));
    await waitFor(() =>
      expect(servidor.peticionesA('GET', `/purchase-orders/${OC.id}/pdf`)).toHaveLength(1),
    );
    expect(servidor.peticionesA('GET', `/purchase-orders/${OC.id}/pdf`)[0]?.autorizacion).toMatch(
      /^Bearer /,
    );
  });

  it('el admin ve el detalle y descarga, pero sin asignar ni subir PDF', async () => {
    servirDetalle({ ...OC, pdf_subido: false }, [LINEA], []);
    await entrarEnLinea(servidor, 'admin');
    renderizarApp(`/coordinador/ordenes-compra/${OC.id}`);
    await screen.findByRole('heading', { level: 1, name: /Orden de compra OC-1001/ });
    await screen.findByRole('list', { name: 'Líneas de la orden de compra' });
    expect(screen.queryByRole('button', { name: /Asignar piezas/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Subir el PDF/)).not.toBeInTheDocument();
  });

  it('una orden cerrada (A5) lo explica y no deja asignar más', async () => {
    const cerrada = ordenCompra({
      ...OC,
      estado: 'cerrada',
      cerrada_at: '2026-11-10T15:00:00.000Z',
    });
    servirDetalle(cerrada, [{ ...LINEA, asignado: 100 }], []);
    await entrarEnLinea(servidor, 'coordinador_logistica');
    renderizarApp(`/coordinador/ordenes-compra/${cerrada.id}`);
    await screen.findByRole('heading', { level: 1, name: /Orden de compra OC-1001/ });
    expect(await screen.findByText('Orden de compra cerrada')).toBeVisible();
    expect(screen.getAllByText('Cerrada').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /Asignar piezas/ })).toBeDisabled();
  });

  it('una orden sin PDF (A6) se marca "Falta PDF", no deja asignar y el coordinador lo adjunta', async () => {
    const pdf = archivoPdf();
    const sinPdf = ordenCompra({
      ...OC,
      pdf_tamano_bytes: null,
      pdf_sha256: null,
      pdf_subido: false,
      pdf_subido_at: null,
      falta_pdf: true,
    });
    servirDetalle(sinPdf, [{ ...LINEA, asignado: 0 }], []);
    servidor.en('POST', `/purchase-orders/${sinPdf.id}/pdf`, () =>
      json({ ...sinPdf, falta_pdf: false, pdf_tamano_bytes: pdf.size }, 201),
    );
    servidor.en('PUT', `/purchase-orders/${sinPdf.id}/pdf`, () =>
      json({ ...sinPdf, pdf_subido: true }),
    );
    await entrarEnLinea(servidor, 'coordinador_logistica');
    const usuario = userEvent.setup();
    renderizarApp(`/coordinador/ordenes-compra/${sinPdf.id}`);
    await screen.findByRole('heading', { level: 1, name: /Orden de compra OC-1001/ });
    expect(await screen.findByText('Falta el PDF de esta orden de compra')).toBeVisible();
    expect(screen.getByRole('button', { name: /Asignar piezas/ })).toBeDisabled();
    await usuario.upload(await screen.findByLabelText('Adjuntar PDF'), pdf);
    await waitFor(() =>
      expect(servidor.peticionesA('POST', `/purchase-orders/${sinPdf.id}/pdf`)).toHaveLength(1),
    );
    expect(servidor.peticionesA('POST', `/purchase-orders/${sinPdf.id}/pdf`)[0]?.cuerpo).toEqual({
      tamano_bytes: pdf.size,
      sha256: await sha256De(pdf),
    });
    await waitFor(() =>
      expect(servidor.peticionesA('PUT', `/purchase-orders/${sinPdf.id}/pdf`)).toHaveLength(1),
    );
  });

  it('el administrador ve "Falta PDF" pero no puede adjuntarlo', async () => {
    const sinPdf = ordenCompra({
      ...OC,
      pdf_tamano_bytes: null,
      pdf_sha256: null,
      pdf_subido: false,
      pdf_subido_at: null,
      falta_pdf: true,
    });
    servirDetalle(sinPdf, [LINEA], []);
    await entrarEnLinea(servidor, 'admin');
    renderizarApp(`/coordinador/ordenes-compra/${sinPdf.id}`);
    await screen.findByRole('heading', { level: 1, name: /Orden de compra OC-1001/ });
    expect(await screen.findByText('Falta el PDF de esta orden de compra')).toBeVisible();
    expect(screen.queryByLabelText('Adjuntar PDF')).not.toBeInTheDocument();
  });

  it('el coordinador sube el PDF pendiente de una orden ya creada', async () => {
    const pdf = archivoPdf();
    const pendiente = ordenCompra({
      ...OC,
      pdf_subido: false,
      pdf_tamano_bytes: pdf.size,
      pdf_sha256: await sha256De(pdf),
    });
    servirDetalle(pendiente, [LINEA], []);
    servidor.en('PUT', `/purchase-orders/${pendiente.id}/pdf`, () =>
      json({ ...pendiente, pdf_subido: true }),
    );
    await entrarEnLinea(servidor, 'coordinador_logistica');
    const usuario = userEvent.setup();
    renderizarApp(`/coordinador/ordenes-compra/${pendiente.id}`);
    await screen.findByRole('heading', { level: 1, name: /Orden de compra OC-1001/ });
    await usuario.upload(await screen.findByLabelText(/Subir el PDF/), pdf);
    await waitFor(() =>
      expect(servidor.peticionesA('PUT', `/purchase-orders/${pendiente.id}/pdf`)).toHaveLength(1),
    );
  });

  describe('asignación', () => {
    const MISMA: OrdenProduccion = ordenProduccion({
      id: '019a0000-0000-7000-8000-0000000000a1',
      codigo: 'LOTE-A',
      product_id: PRODUCTO_ID,
      ruta: 'fundicion',
    });
    const OTRA: OrdenProduccion = ordenProduccion({
      id: '019a0000-0000-7000-8000-0000000000a2',
      codigo: 'LOTE-B',
      product_id: '019a0000-0000-7000-8000-000000000002',
    });

    function servirOrdenes(recibidas = 60) {
      servidor.en('GET', '/mfg-orders', () =>
        json({
          ordenes: [MISMA, OTRA].map((o) => ({ ...o, saldos: saldosDe(o.ruta) })),
          siguiente_cursor: null,
        } satisfies ListaOrdenesProduccion),
      );
      servidor.en('GET', `/mfg-orders/${MISMA.id}`, () =>
        json(
          detalleDe(MISMA, {
            saldos: saldosDe(MISMA.ruta, { recepcion: { entradas: recibidas, buenas: recibidas } }),
          }),
        ),
      );
    }

    async function abrirDialogo() {
      servirDetalle(
        OC,
        [LINEA],
        [asignacion({ line_id: LINEA.id, order_id: MISMA.id, cantidad: 40 })],
      );
      servirOrdenes();
      await entrarEnLinea(servidor, 'coordinador_logistica');
      const usuario = userEvent.setup();
      renderizarApp(`/coordinador/ordenes-compra/${OC.id}`);
      await usuario.click(await screen.findByRole('button', { name: /Asignar piezas.*Brida/ }));
      return usuario;
    }

    it('lista solo órdenes del mismo producto y muestra lo recibido y lo asignado', async () => {
      const usuario = await abrirDialogo();
      const dialogo = await screen.findByRole('dialog', { name: /Asignar piezas/ });
      const combo = await within(dialogo).findByRole('combobox', { name: /Orden de producción/ });
      expect(within(combo).getByRole('option', { name: /LOTE-A/ })).toBeInTheDocument();
      expect(within(combo).queryByRole('option', { name: /LOTE-B/ })).not.toBeInTheDocument();
      await usuario.selectOptions(combo, ['LOTE-A']);
      expect(await within(dialogo).findByText(/Recibidas:/)).toHaveTextContent('60');
      expect(within(dialogo).getByText(/Ya asignadas en esta orden de compra:/)).toHaveTextContent(
        '40',
      );
      expect(within(dialogo).getByText(/Pendientes de la línea:/)).toHaveTextContent('60');
    });

    it('asigna con el contrato y recarga el detalle', async () => {
      servidor.en('POST', '/allocations', ({ cuerpo }) => {
        const datos = crearAsignacionSchema.parse(cuerpo);
        expect(datos).toMatchObject({ line_id: LINEA.id, order_id: MISMA.id, cantidad: 15 });
        return json(asignacion({ line_id: LINEA.id, order_id: MISMA.id, cantidad: 15 }), 201);
      });
      const usuario = await abrirDialogo();
      const dialogo = await screen.findByRole('dialog', { name: /Asignar piezas/ });
      await usuario.selectOptions(
        await within(dialogo).findByRole('combobox', { name: /Orden de producción/ }),
        ['LOTE-A'],
      );
      await usuario.type(within(dialogo).getByLabelText(/^Cantidad/), '15');
      await usuario.click(within(dialogo).getByRole('button', { name: 'Asignar' }));
      await waitFor(() => expect(servidor.peticionesA('POST', '/allocations')).toHaveLength(1));
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: /Asignar piezas/ })).not.toBeInTheDocument(),
      );
      // El detalle se recargó.
      expect(
        servidor.peticionesA('GET', `/purchase-orders/${OC.id}`).length,
      ).toBeGreaterThanOrEqual(2);
    });

    it.each([
      ['ASIGNACION_EXCEDE_RECIBIDO', /más piezas de las recibidas/],
      ['ASIGNACION_EXCEDE_LINEA', /más piezas de las pedidas/],
      ['PRODUCTO_NO_COINCIDE', /producto/i],
    ] as const)('muestra el error %s del servidor', async (codigo, texto) => {
      servidor.en('POST', '/allocations', () => errorApi(codigo));
      const usuario = await abrirDialogo();
      const dialogo = await screen.findByRole('dialog', { name: /Asignar piezas/ });
      await usuario.selectOptions(
        await within(dialogo).findByRole('combobox', { name: /Orden de producción/ }),
        ['LOTE-A'],
      );
      await usuario.type(within(dialogo).getByLabelText(/^Cantidad/), '5');
      await usuario.click(within(dialogo).getByRole('button', { name: 'Asignar' }));
      expect(await within(dialogo).findByRole('alert')).toHaveTextContent(texto);
    });

    it('valida que la cantidad sea un entero positivo', async () => {
      const usuario = await abrirDialogo();
      const dialogo = await screen.findByRole('dialog', { name: /Asignar piezas/ });
      await usuario.selectOptions(
        await within(dialogo).findByRole('combobox', { name: /Orden de producción/ }),
        ['LOTE-A'],
      );
      await usuario.type(within(dialogo).getByLabelText(/^Cantidad/), '2,5');
      await usuario.click(within(dialogo).getByRole('button', { name: 'Asignar' }));
      expect(await within(dialogo).findByText(/número entero de piezas/)).toBeVisible();
      expect(servidor.peticionesA('POST', '/allocations')).toHaveLength(0);
    });
  });
});
