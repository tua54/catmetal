// v3.4 · H6: menú del administrador. Informes (inicio) · Correcciones de coladas · Coladas · Devoluciones
// · Órdenes de compra · Historial · Usuarios · Configuración. Las pantallas de la v2 (Tablero general,
// Aprobaciones, Correcciones de órdenes, informes de la v2.2) quedan detrás de `VITE_ETAPAS_COMPLETAS`
// y sus direcciones llevan a Informes; con el interruptor encendido el menú anterior sigue completo.
import { screen, within } from '@testing-library/react';
import type { RouteObject } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { crearRutas } from '../rutas/rutas';
import { entrarSinConexion, reiniciarApp, renderizarApp } from '../test/app';

beforeEach(reiniciarApp);

afterEach(async () => {
  vi.unstubAllEnvs();
  await reiniciarApp();
});

const MENU = [
  'Informes',
  'Correcciones de coladas',
  'Coladas',
  'Devoluciones',
  'Órdenes de compra',
  'Historial',
  'Usuarios',
  'Configuración',
];

/** Rutas bajo /admin que cargan una pantalla (los redirects no cuentan). */
const rutasAdmin = (activo: boolean): string[] => {
  vi.stubEnv('VITE_ETAPAS_COMPLETAS', activo ? 'true' : 'false');
  const buscar = (rutas: RouteObject[]): RouteObject | undefined => {
    for (const r of rutas) {
      if (r.path === 'admin') return r;
      const x = buscar(r.children ?? []);
      if (x !== undefined) return x;
    }
    return undefined;
  };
  const recoger = (rutas: RouteObject[]): string[] =>
    rutas.flatMap((r) => [
      ...(r.lazy === undefined ? [] : [r.path ?? (r.index === true ? '(inicio)' : '')]),
      ...recoger(r.children ?? []),
    ]);
  return recoger(buscar(crearRutas({ diseno: null }))?.children ?? []);
};

async function abrir(ruta: string) {
  vi.stubEnv('VITE_ETAPAS_COMPLETAS', 'false');
  vi.stubEnv('VITE_MODULO_CONSUMO', 'false');
  await entrarSinConexion('admin', 'Persona de prueba');
  renderizarApp(ruta, { rutas: crearRutas({ diseno: null }) });
}

describe('menú del administrador (H6)', () => {
  it('tiene ocho secciones, en orden, con un solo «Informes» y sin pantallas de la v2', async () => {
    await abrir('/admin');
    const nav = await screen.findByRole('navigation', { name: 'Secciones de administración' });
    const textos = within(nav)
      .getAllByRole('link')
      .map((a) => a.textContent);
    expect(textos).toEqual(MENU);
    for (const viejo of ['Tablero general', 'Aprobaciones', 'Correcciones', 'Informes de coladas'])
      expect(within(nav).queryByRole('link', { name: viejo })).toBeNull();
    // El inicio es Informes.
    expect(await screen.findByRole('heading', { level: 2, name: 'Informes' })).toBeVisible();
    expect(within(nav).getByRole('link', { name: 'Informes' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it.each([
    '/admin/informes',
    '/admin/novedades',
    '/admin/correcciones',
    '/admin/informes/rechazos',
    '/admin/informes/coladas',
  ])('la dirección vieja %s lleva a Informes', async (ruta) => {
    await abrir(ruta);
    expect(await screen.findByRole('heading', { level: 2, name: 'Informes' })).toBeVisible();
  });

  it.each([
    ['/admin/coladas', 'Coladas'],
    ['/admin/configuracion', 'Configuración'],
    ['/admin/correcciones-coladas', 'Correcciones de coladas'],
    ['/admin/devoluciones', 'Devoluciones'],
    ['/admin/ordenes-compra', 'Órdenes de compra'],
  ])('%s abre dentro de la Administración', async (ruta, nombre) => {
    await abrir(ruta);
    expect(await screen.findByRole('heading', { level: 2, name: nombre })).toBeVisible();
    const nav = screen.getByRole('navigation', { name: 'Secciones de administración' });
    expect(within(nav).getByRole('link', { name: nombre })).toHaveAttribute('aria-current', 'page');
  });

  it('el árbol solo registra las pantallas de la v2 con el interruptor encendido (nada se borró)', () => {
    const apagado = rutasAdmin(false);
    for (const r of ['informes', 'novedades', 'correcciones', 'rechazos'])
      expect(apagado).not.toContain(r);
    for (const r of ['(inicio)', 'coladas', 'configuracion', 'correcciones-coladas'])
      expect(apagado).toContain(r);
    const encendido = rutasAdmin(true);
    for (const r of ['(inicio)', 'novedades', 'correcciones', 'rechazos', 'informes'])
      expect(encendido).toContain(r);
  });

  it('con el interruptor encendido el menú anterior sigue completo', async () => {
    vi.stubEnv('VITE_ETAPAS_COMPLETAS', 'true');
    await entrarSinConexion('admin', 'Persona de prueba');
    renderizarApp('/admin', { rutas: crearRutas({ diseno: null }) });
    const nav = await screen.findByRole('navigation', { name: 'Secciones de administración' });
    for (const t of ['Tablero general', 'Aprobaciones', 'Correcciones', 'Informes de coladas'])
      expect(within(nav).getByRole('link', { name: t })).toBeVisible();
  });
});
