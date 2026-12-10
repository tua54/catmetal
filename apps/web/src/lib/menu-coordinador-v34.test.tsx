// v3.4 · G7: menú del coordinador. Tablero (inicio: consolidado + indicador del día) · Órdenes de compra
// · Requerimiento · Aprobar coladas · Devoluciones · Productos. Las pantallas de la v2 (Órdenes de
// producción, Tablero de etapas y rechazos, Pendientes) quedan detrás de `VITE_ETAPAS_COMPLETAS` y sus
// direcciones llevan al Tablero; con el interruptor encendido el menú anterior sigue completo.
import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { crearRutas } from '../rutas/rutas';
import { entrarSinConexion, reiniciarApp, renderizarApp } from '../test/app';

beforeEach(reiniciarApp);
afterEach(async () => {
  vi.unstubAllEnvs();
  await reiniciarApp();
});

async function abrir(ruta: string, etapas = false) {
  vi.stubEnv('VITE_ETAPAS_COMPLETAS', etapas ? 'true' : 'false');
  vi.stubEnv('VITE_MODULO_CONSUMO', 'false');
  await entrarSinConexion('coordinador_logistica', 'Persona de prueba');
  renderizarApp(ruta, { rutas: crearRutas({ diseno: null }) });
}

describe('menú del coordinador (G7)', () => {
  it('tiene seis secciones, en orden, y el inicio es el Tablero', async () => {
    await abrir('/coordinador');
    const nav = await screen.findByRole('navigation', { name: 'Secciones del coordinador' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual([
      'Tablero',
      'Órdenes de compra',
      'Requerimiento',
      'Aprobar coladas',
      'Devoluciones',
      'Productos',
    ]);
    expect(await screen.findByRole('heading', { level: 1, name: 'Tablero' })).toBeVisible();
    expect(within(nav).getByRole('link', { name: 'Tablero' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it.each([
    '/coordinador/produccion/nueva',
    '/coordinador/produccion/01a2039d-ed5c-7405-96eb-60143bd8439f',
    '/coordinador/tablero',
    '/coordinador/pendientes',
  ])('la dirección vieja %s lleva al Tablero', async (ruta) => {
    await abrir(ruta);
    expect(await screen.findByRole('heading', { level: 1, name: 'Tablero' })).toBeVisible();
  });

  it('«Productos sin clase» se abre desde Productos y marca Productos', async () => {
    await abrir('/coordinador/productos/clases');
    const nav = await screen.findByRole('navigation', { name: 'Secciones del coordinador' });
    expect(within(nav).getByRole('link', { name: 'Productos' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('con el interruptor encendido el menú anterior sigue completo', async () => {
    await abrir('/coordinador', true);
    const nav = await screen.findByRole('navigation', { name: 'Secciones del coordinador' });
    for (const t of ['Órdenes de producción', 'Tablero de etapas y rechazos', 'Pendientes'])
      expect(within(nav).getByRole('link', { name: t })).toBeVisible();
  });
});
