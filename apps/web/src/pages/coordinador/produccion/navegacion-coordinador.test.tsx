// F4.2a: navegación y permisos del coordinador. Inicio en las órdenes de producción, módulo de
// consumo de materia prima como acceso secundario, y las pantallas nuevas cerradas al supervisor y
// al admin (que no tienen `ordenes_produccion.gestionar` ni `productos.gestionar`).

import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  crearServidorPanel,
  entrarEnLinea,
  json,
  type ServidorPanel,
} from '../../../features/validacion/pruebas/servidor-panel';
import { entrarSinConexion, reiniciarApp, renderizarApp } from '../../../test/app';

let servidor: ServidorPanel;

beforeEach(async () => {
  await reiniciarApp();
  servidor = crearServidorPanel();
  servidor.en('GET', '/mfg-orders', () => json({ ordenes: [], siguiente_cursor: null }));
  servidor.en('GET', '/orders', () => json({ ordenes: [], siguiente_cursor: null }));
});
afterEach(reiniciarApp);

const PANTALLAS_NUEVAS = [
  '/coordinador',
  '/coordinador/produccion/nueva',
  '/coordinador/tablero',
  '/coordinador/productos',
  '/coordinador/productos/importar',
  '/coordinador/ordenes-compra/nueva',
];

// Solo lectura para el admin (ordenes_compra.ver); el supervisor no las ve. Los indicadores son solo
// del admin (B4, ADR 0049): el coordinador tampoco entra.
const PANTALLAS_DE_LECTURA = [
  '/coordinador/ordenes-compra',
  '/coordinador/ordenes-compra/019a0000-0000-7000-8000-000000000001',
  '/coordinador/indicadores',
];

describe('navegación del coordinador', () => {
  it('el inicio son las órdenes de producción y la navegación lleva a cada sección', async () => {
    await entrarEnLinea(servidor, 'coordinador_logistica');
    const usuario = userEvent.setup();
    const { router } = renderizarApp('/');
    await screen.findByRole('heading', { level: 1, name: 'Órdenes de producción' });
    expect(router.state.location.pathname).toBe('/coordinador');

    const nav = screen.getByRole('navigation', { name: 'Secciones del coordinador' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((e) => e.textContent),
    ).toEqual([
      'Órdenes de producción',
      'Requerimiento',
      'Coladas por aprobar',
      'Pendientes',
      'Tablero de etapas y rechazos',
      'Productos',
      'Productos sin clase',
      'Órdenes de compra',
      'Devoluciones',
      'Consumo de materia prima',
    ]);
    expect(within(nav).getByRole('link', { name: 'Órdenes de producción' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await usuario.click(within(nav).getByRole('link', { name: 'Productos' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Productos' })).toBeInTheDocument();
    await usuario.click(within(nav).getByRole('link', { name: 'Tablero de etapas y rechazos' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Tablero de etapas y rechazos' }),
    ).toBeInTheDocument();
  });

  it('el módulo de consumo de materia prima sigue funcionando como acceso secundario', async () => {
    await entrarEnLinea(servidor, 'coordinador_logistica');
    const usuario = userEvent.setup();
    const { router } = renderizarApp('/coordinador');
    await screen.findByRole('heading', { level: 1, name: 'Órdenes de producción' });
    await usuario.click(
      within(screen.getByRole('navigation', { name: 'Secciones del coordinador' })).getByRole(
        'link',
        { name: 'Consumo de materia prima' },
      ),
    );
    expect(router.state.location.pathname).toBe('/coordinador/ordenes');
    await screen.findByText('No hay órdenes');
    expect(servidor.peticionesA('GET', '/orders').length).toBeGreaterThan(0);
  });
});

describe('permisos de las pantallas nuevas', () => {
  it.each(PANTALLAS_NUEVAS)('el supervisor no entra a %s', async (ruta) => {
    await entrarSinConexion('supervisor');
    renderizarApp(ruta);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'No tiene acceso a esta pantalla' }),
    ).toBeInTheDocument();
  });

  it.each(PANTALLAS_DE_LECTURA)('el supervisor no entra a %s (lectura)', async (ruta) => {
    await entrarSinConexion('supervisor');
    renderizarApp(ruta);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'No tiene acceso a esta pantalla' }),
    ).toBeInTheDocument();
  });

  it.each(PANTALLAS_NUEVAS)('el admin no entra a %s', async (ruta) => {
    await entrarEnLinea(servidor, 'admin');
    renderizarApp(ruta);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'No tiene acceso a esta pantalla' }),
    ).toBeInTheDocument();
    // Ni siquiera pide datos de producción.
    expect(servidor.peticionesA('GET', '/mfg-orders')).toHaveLength(0);
    expect(servidor.peticionesA('GET', '/products')).toHaveLength(0);
  });

  it('el admin conserva el acceso al módulo de consumo, sin la navegación de producción', async () => {
    await entrarEnLinea(servidor, 'admin');
    renderizarApp('/coordinador/ordenes');
    await screen.findByText('No hay órdenes');
    expect(
      screen.queryByRole('link', { name: 'Tablero de etapas y rechazos' }),
    ).not.toBeInTheDocument();
  });
});
