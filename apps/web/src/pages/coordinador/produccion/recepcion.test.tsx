// F4.2a: recepción desde el detalle de una orden. Entregas parciales, última entrega, diferencia
// declarada como novedad con foto, errores del servidor y reintento idempotente (el `id` de la
// recepción se genera una vez por formulario). Solo en línea; la red se simula con el contrato.

import {
  registrarRecepcionSchema,
  type ListaTiposNovedad,
  type OrdenProduccion,
  type RegistrarRecepcion,
  type SaldoEtapaApi,
  type TipoNovedadEtapa,
} from '@catmetal/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jpegConExif } from '../../../features/consumos/pruebas/jpeg';
import {
  detalleDe,
  ordenProduccion,
  saldosDe,
  tipoNovedad,
} from '../../../features/logistica/pruebas/fabricas';
import {
  crearServidorPanel,
  entrarEnLinea,
  errorApi,
  json,
  type ServidorPanel,
} from '../../../features/validacion/pruebas/servidor-panel';
import { reiniciarApp, renderizarApp } from '../../../test/app';

vi.mock('browser-image-compression', () => ({
  default: vi.fn(() =>
    Promise.resolve(new Blob([jpegConExif() as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })),
  ),
}));

let servidor: ServidorPanel;
let orden: OrdenProduccion;
const DIFERENCIA: TipoNovedadEtapa = tipoNovedad('Diferencia en recepción', {
  sistema: true,
  exige_foto: true,
});

beforeEach(async () => {
  await reiniciarApp();
  // jsdom no implementa las URL de objetos: las miniaturas de las fotos usan un valor fijo.
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => 'blob:x'),
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  servidor = crearServidorPanel();
  orden = ordenProduccion({ codigo: 'LOTE-001', cantidad: 100 });
  servidor.en('GET', '/incident-types', () =>
    json({ tipos: [tipoNovedad('Poro'), DIFERENCIA] } satisfies ListaTiposNovedad),
  );
});
afterEach(reiniciarApp);

function servirDetalle(recepcion: Partial<SaldoEtapaApi>, base = orden) {
  const detalle = detalleDe(base, {
    saldos: saldosDe(base.ruta, {
      alistamiento: {
        entradas: 50,
        buenas: 40,
        detenidas: 0,
        en_proceso: 10,
        estado: 'en_proceso',
      },
      recepcion,
    }),
  });
  servidor.en('GET', `/mfg-orders/${base.id}`, () => json(detalle));
}

async function abrirRecepcion() {
  await entrarEnLinea(servidor, 'coordinador_logistica');
  const usuario = userEvent.setup();
  renderizarApp(`/coordinador/produccion/${orden.id}`);
  await usuario.click(await screen.findByRole('button', { name: 'Registrar recepción' }));
  const dialogo = await screen.findByRole('dialog', { name: 'Registrar recepción' });
  return { usuario, dialogo };
}

const ENTREGADAS = {
  entradas: 40,
  buenas: 10,
  detenidas: 0,
  en_proceso: 30,
  estado: 'en_proceso',
} as const;

describe('recepción', () => {
  it('solo se ofrece cuando hay piezas entregadas a recepción', async () => {
    servirDetalle({ entradas: 0, buenas: 0, detenidas: 0, en_proceso: 0, estado: 'pendiente' });
    await entrarEnLinea(servidor, 'coordinador_logistica');
    renderizarApp(`/coordinador/produccion/${orden.id}`);
    await screen.findByRole('heading', { level: 1, name: 'Orden LOTE-001' });
    expect(screen.queryByRole('button', { name: 'Registrar recepción' })).not.toBeInTheDocument();
    expect(screen.getByText(/todavía no hay piezas entregadas a recepción/i)).toBeInTheDocument();
  });

  it('una orden cerrada no permite recibir', async () => {
    const cerrada = { ...orden, estado: 'cerrada' as const };
    servirDetalle(ENTREGADAS, cerrada);
    await entrarEnLinea(servidor, 'coordinador_logistica');
    renderizarApp(`/coordinador/produccion/${orden.id}`);
    await screen.findByRole('heading', { level: 1, name: 'Orden LOTE-001' });
    expect(screen.queryByRole('button', { name: 'Registrar recepción' })).not.toBeInTheDocument();
  });

  it('registra una entrega parcial y muestra el saldo vigente', async () => {
    servirDetalle(ENTREGADAS);
    let cuerpo: unknown = null;
    servidor.en('POST', `/mfg-orders/${orden.id}/receptions`, (p) => {
      cuerpo = p.cuerpo;
      return json({ reporte: {}, novedad: null, ya_registrado: false }, 201);
    });
    const { usuario, dialogo } = await abrirRecepcion();
    expect(dialogo).toHaveTextContent('Entregadas a recepción');
    expect(dialogo).toHaveTextContent('Por recibir');
    expect(within(dialogo).getByTestId('saldo-por-recibir')).toHaveTextContent('30');

    await usuario.type(within(dialogo).getByRole('textbox', { name: /Piezas recibidas/ }), '10');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar recepción' }));

    expect(await screen.findByText('Recepción registrada')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const datos: RegistrarRecepcion = registrarRecepcionSchema.parse(cuerpo);
    expect(datos).toMatchObject({ recibidas: 10, fin: false });
    expect(datos.novedad).toBeUndefined();
    // Se recarga el detalle para mostrar el saldo nuevo.
    await waitFor(() =>
      expect(servidor.peticionesA('GET', `/mfg-orders/${orden.id}`).length).toBeGreaterThan(1),
    );
  });

  it('declara la diferencia como novedad de sistema con foto y marca la última entrega', async () => {
    servirDetalle(ENTREGADAS);
    let cuerpo: unknown = null;
    servidor.en('POST', `/mfg-orders/${orden.id}/receptions`, (p) => {
      cuerpo = p.cuerpo;
      return json({ reporte: {}, novedad: null, ya_registrado: false }, 201);
    });
    const { usuario, dialogo } = await abrirRecepcion();
    // La subida de la foto: PUT binario a /incident-photos/:id (el id lo genera la pantalla).
    const subidas: { ruta: string; tipo: string | null }[] = [];
    const base = servidor.fetch;
    vi.stubGlobal('fetch', (entrada: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(
        typeof entrada === 'string' ? entrada : ((entrada as URL).href ?? (entrada as Request).url),
        'http://localhost',
      );
      if (init?.method === 'PUT' && url.pathname.startsWith('/api/v1/incident-photos/')) {
        subidas.push({
          ruta: url.pathname.replace('/api/v1', ''),
          tipo: new Headers(init.headers).get('Content-Type'),
        });
        return Promise.resolve(json({ ok: true }));
      }
      return base(entrada, init);
    });

    await usuario.type(within(dialogo).getByRole('textbox', { name: /Piezas recibidas/ }), '25');
    await usuario.click(within(dialogo).getByRole('switch', { name: 'Última entrega' }));
    await usuario.click(
      within(dialogo).getByRole('switch', { name: 'Declarar una diferencia como novedad' }),
    );
    expect(
      within(dialogo).getByText('Diferencia en recepción', { selector: 'strong' }),
    ).toBeVisible();
    await usuario.type(within(dialogo).getByRole('textbox', { name: /Piezas faltantes/ }), '5');
    await usuario.type(
      within(dialogo).getByRole('textbox', { name: /Descripción/ }),
      'Llegaron 5 piezas menos',
    );
    await usuario.upload(
      within(dialogo).getByLabelText(/Adjuntar evidencia/),
      new File([new Uint8Array([1, 2, 3])], 'foto.jpg', { type: 'image/jpeg' }),
    );
    expect(await within(dialogo).findByText('1 foto adjunta')).toBeInTheDocument();
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar recepción' }));

    expect(await screen.findByText('Recepción registrada')).toBeInTheDocument();
    const datos = registrarRecepcionSchema.parse(cuerpo);
    expect(datos).toMatchObject({ recibidas: 25, fin: true });
    expect(datos.novedad).toMatchObject({
      tipo_id: DIFERENCIA.id,
      cantidad: 5,
      descripcion: 'Llegaron 5 piezas menos',
    });
    expect(datos.novedad?.fotos).toHaveLength(1);
    const fotoId = datos.novedad?.fotos[0]?.id;
    expect(subidas).toEqual([{ ruta: `/incident-photos/${fotoId ?? ''}`, tipo: 'image/jpeg' }]);
  });

  it('un error de conservación se explica con el mensaje del contrato y no cierra el formulario', async () => {
    servirDetalle(ENTREGADAS);
    servidor.en('POST', `/mfg-orders/${orden.id}/receptions`, () => errorApi('CONSERVACION_ETAPA'));
    const { usuario, dialogo } = await abrirRecepcion();
    await usuario.type(within(dialogo).getByRole('textbox', { name: /Piezas recibidas/ }), '99');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar recepción' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(/no cuadran con el saldo/i);
    expect(screen.getByRole('dialog', { name: 'Registrar recepción' })).toBeInTheDocument();
  });

  it('una orden cerrada en el servidor (ORDEN_CERRADA) se explica', async () => {
    servirDetalle(ENTREGADAS);
    servidor.en('POST', `/mfg-orders/${orden.id}/receptions`, () => errorApi('ORDEN_CERRADA'));
    const { usuario, dialogo } = await abrirRecepcion();
    await usuario.type(within(dialogo).getByRole('textbox', { name: /Piezas recibidas/ }), '5');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar recepción' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(/está cerrada/i);
  });

  it('valida piezas enteras y exige piezas o novedad sin llamar al servidor', async () => {
    servirDetalle(ENTREGADAS);
    const { usuario, dialogo } = await abrirRecepcion();
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar recepción' }));
    expect(
      await within(dialogo).findByText('Registre piezas recibidas o una novedad.'),
    ).toBeVisible();
    await usuario.type(within(dialogo).getByRole('textbox', { name: /Piezas recibidas/ }), '2.5');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar recepción' }));
    expect(await within(dialogo).findByText('Escriba un número entero de piezas.')).toBeVisible();
    expect(servidor.peticionesA('POST', `/mfg-orders/${orden.id}/receptions`)).toHaveLength(0);
  });

  it('el reintento tras un corte de red reutiliza el mismo id de recepción (idempotente)', async () => {
    servirDetalle(ENTREGADAS);
    const ids: string[] = [];
    let intento = 0;
    servidor.en('POST', `/mfg-orders/${orden.id}/receptions`, (p) => {
      ids.push((p.cuerpo as { id: string }).id);
      intento += 1;
      if (intento === 1) {
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      return json({ reporte: {}, novedad: null, ya_registrado: true }, 200);
    });
    const { usuario, dialogo } = await abrirRecepcion();
    await usuario.type(within(dialogo).getByRole('textbox', { name: /Piezas recibidas/ }), '10');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar recepción' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(/no se pudo confirmar/i);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar recepción' }));
    expect(await screen.findByText('Recepción registrada')).toBeInTheDocument();
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  });
});
