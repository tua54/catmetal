// v3.3 · H4: menú simple del supervisor (Qué producir, Nueva colada, Mis coladas). Lo demás queda detrás del
// interruptor `VITE_ETAPAS_COMPLETAS` (apagado por defecto); con él encendido todo sigue funcionando.
import { screen, within } from '@testing-library/react';
import type { RouteObject } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { crearRutas } from '../rutas/rutas';
import { entrarSinConexion, reiniciarApp, renderizarApp } from '../test/app';
import { etapasCompletasActivo } from './modulos';

afterEach(async () => {
  vi.unstubAllEnvs();
  await reiniciarApp();
});

const rutasDe = (activo: boolean): string[] => {
  vi.stubEnv('VITE_ETAPAS_COMPLETAS', activo ? 'true' : 'false');
  const recoger = (rutas: RouteObject[]): string[] =>
    rutas.flatMap((r) => [
      // Solo cuentan las rutas que cargan una pantalla (los redirects no).
      ...(r.path === undefined || r.lazy === undefined ? [] : [r.path]),
      ...recoger(r.children ?? []),
    ]);
  return recoger(crearRutas({ diseno: null }));
};

describe('interruptor de etapas completas (H4)', () => {
  it('está apagado salvo que valga "true"', () => {
    vi.stubEnv('VITE_ETAPAS_COMPLETAS', '');
    expect(etapasCompletasActivo()).toBe(false);
    vi.stubEnv('VITE_ETAPAS_COMPLETAS', 'true');
    expect(etapasCompletasActivo()).toBe(true);
  });

  it('el menú del supervisor tiene solo tres enlaces, en orden', async () => {
    vi.stubEnv('VITE_ETAPAS_COMPLETAS', 'false');
    await entrarSinConexion('supervisor', 'Persona de prueba');
    renderizarApp('/supervisor', { rutas: crearRutas({ diseno: null }) });
    const nav = await screen.findByRole('navigation', { name: 'Secciones del supervisor' });
    const textos = within(nav)
      .getAllByRole('link')
      .map((a) => a.textContent);
    expect(textos).toEqual(['Qué producir', 'Nueva colada', 'Mis coladas']);
    expect(await screen.findByRole('heading', { level: 1, name: 'Qué producir' })).toBeVisible();
  });

  it.each([
    '/supervisor/coladas/nueva',
    '/supervisor/tipos-novedad',
    '/supervisor/pendientes',
    '/supervisor/coladas/cerradas',
    '/supervisor/consumo',
  ])('la dirección vieja %s lleva a Qué producir o a Mis coladas', async (ruta) => {
    vi.stubEnv('VITE_ETAPAS_COMPLETAS', 'false');
    vi.stubEnv('VITE_MODULO_CONSUMO', 'false');
    await entrarSinConexion('supervisor', 'Persona de prueba');
    renderizarApp(ruta, { rutas: crearRutas({ diseno: null }) });
    const esperado = ruta.endsWith('cerradas') ? 'Mis coladas' : 'Qué producir';
    expect(await screen.findByRole('heading', { level: 1, name: esperado })).toBeVisible();
  });

  it('con el interruptor encendido el menú anterior sigue completo', async () => {
    vi.stubEnv('VITE_ETAPAS_COMPLETAS', 'true');
    await entrarSinConexion('supervisor', 'Persona de prueba');
    renderizarApp('/supervisor', { rutas: crearRutas({ diseno: null }) });
    const nav = await screen.findByRole('navigation', { name: 'Secciones del supervisor' });
    for (const t of ['Tablero de planta', 'Registrar colada', 'Tipos de novedad', 'Mis coladas']) {
      expect(within(nav).getByRole('link', { name: t })).toBeVisible();
    }
  });

  it('el árbol de rutas solo registra las pantallas ocultas con el interruptor encendido', () => {
    const OCULTAS = ['planta/:ordenId/:etapa', 'coladas/nueva', 'tipos-novedad'];
    const apagado = rutasDe(false);
    for (const r of OCULTAS) expect(apagado).not.toContain(r);
    expect(apagado).toContain('coladas/v3');
    const encendido = rutasDe(true);
    for (const r of OCULTAS) expect(encendido).toContain(r);
  });
});
