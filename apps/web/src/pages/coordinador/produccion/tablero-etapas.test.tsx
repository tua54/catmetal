// F4.2a: tablero de etapas y análisis de rechazos del coordinador (solo lectura). Piezas en proceso
// y detenidas por etapa, y listado de novedades con filtros por estado y por orden, tipo, piezas,
// estado y foto. Solo en línea.

import {
  uuidv7,
  type ListaNovedadesEtapa,
  type ListaOrdenesProduccion,
  type NovedadEtapa,
} from '@catmetal/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { novedad, ordenProduccion, saldosDe } from '../../../features/logistica/pruebas/fabricas';
import {
  crearServidorPanel,
  entrarEnLinea,
  json,
  type ServidorPanel,
} from '../../../features/validacion/pruebas/servidor-panel';
import { reiniciarApp, renderizarApp } from '../../../test/app';

let servidor: ServidorPanel;
const crearUrl = vi.fn(() => 'blob:foto');
const liberarUrl = vi.fn();

beforeEach(async () => {
  await reiniciarApp();
  servidor = crearServidorPanel();
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: crearUrl });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: liberarUrl });
});
afterEach(reiniciarApp);

const ORDEN_1 = ordenProduccion({ codigo: 'LOTE-001' });
const ORDEN_2 = ordenProduccion({ codigo: 'LOTE-002', ruta: 'mecanizado,alistamiento' });

function servirTablero(
  novedades: (NovedadEtapa & { orden_codigo: string; tipo_nombre: string })[],
) {
  servidor.en('GET', '/mfg-orders', () =>
    json({
      ordenes: [
        {
          ...ORDEN_1,
          saldos: saldosDe(ORDEN_1.ruta, {
            fundicion: {
              entradas: 100,
              buenas: 60,
              detenidas: 10,
              en_proceso: 30,
              estado: 'en_proceso',
            },
            mecanizado: {
              entradas: 60,
              buenas: 0,
              detenidas: 0,
              en_proceso: 60,
              estado: 'en_proceso',
            },
          }),
        },
        {
          ...ORDEN_2,
          saldos: saldosDe(ORDEN_2.ruta, {
            mecanizado: {
              entradas: 50,
              buenas: 20,
              detenidas: 5,
              en_proceso: 25,
              estado: 'en_proceso',
            },
          }),
        },
      ],
      siguiente_cursor: null,
    } satisfies ListaOrdenesProduccion),
  );
  servidor.en('GET', '/stage-incidents', ({ query }) => {
    const estado = query.get('estado');
    const orden = query.get('orden');
    const lista = novedades.filter(
      (n) => (estado === null || n.estado === estado) && (orden === null || n.order_id === orden),
    );
    return json({ novedades: lista, siguiente_cursor: null } satisfies ListaNovedadesEtapa);
  });
}

function nov(extra: Partial<NovedadEtapa>, orden_codigo: string, tipo_nombre: string) {
  return { ...novedad(extra), orden_codigo, tipo_nombre };
}

describe('tablero de etapas', () => {
  it('suma las piezas en proceso y detenidas por etapa de todas las órdenes abiertas', async () => {
    servirTablero([]);
    await entrarEnLinea(servidor, 'coordinador_logistica');
    renderizarApp('/coordinador/tablero');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Tablero de etapas y rechazos' }),
    ).toBeInTheDocument();
    const tabla = await screen.findByRole('table', { name: 'Piezas por etapa' });
    const fila = (etapa: string) => within(tabla).getByRole('row', { name: new RegExp(etapa) });
    // Órdenes con la etapa pendiente o en proceso, piezas en proceso y detenidas.
    expect(
      within(fila('Fundición'))
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['1', '30', '10']);
    expect(
      within(fila('Mecanizado'))
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['2', '85', '5']);
    expect(servidor.peticionesA('GET', '/mfg-orders')[0]?.query.get('estado')).toBe('abierta');
  });

  it('lista las novedades con tipo, piezas, estado y falta de foto, y las filtra', async () => {
    servirTablero([
      nov(
        { order_id: ORDEN_1.id, cantidad: 4, estado: 'pendiente', falta_foto: true },
        'LOTE-001',
        'Poro',
      ),
      nov(
        { order_id: ORDEN_2.id, cantidad: 0, estado: 'aprobada', descripcion: 'Rebaba menor' },
        'LOTE-002',
        'Rebaba',
      ),
    ]);
    await entrarEnLinea(servidor, 'coordinador_logistica');
    const usuario = userEvent.setup();
    renderizarApp('/coordinador/tablero');
    const lista = await screen.findByRole('list', { name: 'Novedades' });
    const una = within(lista).getByRole('listitem', { name: /LOTE-001/ });
    expect(una).toHaveTextContent('Poro');
    expect(una).toHaveTextContent('4 piezas detenidas');
    expect(una).toHaveTextContent('Pendiente');
    expect(una).toHaveTextContent('Falta foto');
    expect(within(lista).getByRole('listitem', { name: /LOTE-002/ })).toHaveTextContent(
      'Informativa',
    );

    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Estado de la novedad' }), [
      'Aprobadas',
    ]);
    await waitFor(() =>
      expect(screen.queryByRole('listitem', { name: /LOTE-001/ })).not.toBeInTheDocument(),
    );
    expect(
      servidor
        .peticionesA('GET', '/stage-incidents')
        .some((p) => p.query.get('estado') === 'aprobada'),
    ).toBe(true);

    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Estado de la novedad' }), [
      'Todas',
    ]);
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Orden' }), ['LOTE-001']);
    await waitFor(() =>
      expect(
        servidor
          .peticionesA('GET', '/stage-incidents')
          .some((p) => p.query.get('orden') === ORDEN_1.id),
      ).toBe(true),
    );
  });

  it('abre la foto de una novedad con descarga autenticada', async () => {
    const fotoId = uuidv7();
    servirTablero([
      nov(
        {
          order_id: ORDEN_1.id,
          fotos: [
            {
              id: fotoId,
              incident_id: 'n',
              mime: 'image/jpeg',
              tamano_bytes: 3,
              sha256: 'a'.repeat(64),
              subido: true,
              subido_at: null,
              created_at: '',
              updated_at: '',
            },
          ],
        },
        'LOTE-001',
        'Poro',
      ),
    ]);
    let autorizacion: string | null = null;
    servidor.en('GET', `/incident-photos/${fotoId}`, (p) => {
      autorizacion = p.autorizacion;
      return new Response(new Blob([new Uint8Array([1, 2, 3])]), {
        headers: { 'Content-Type': 'image/jpeg' },
      });
    });
    await entrarEnLinea(servidor, 'coordinador_logistica');
    const usuario = userEvent.setup();
    renderizarApp('/coordinador/tablero');
    await usuario.click(await screen.findByRole('button', { name: /Ver foto 1 de la novedad/ }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Foto 1 de la novedad/ })).toHaveAttribute(
      'src',
      'blob:foto',
    );
    expect(autorizacion).toMatch(/^Bearer /);
  });

  it('sin novedades muestra el estado vacío', async () => {
    servirTablero([]);
    await entrarEnLinea(servidor, 'coordinador_logistica');
    renderizarApp('/coordinador/tablero');
    expect(await screen.findByText('No hay novedades con estos filtros')).toBeInTheDocument();
  });
});
