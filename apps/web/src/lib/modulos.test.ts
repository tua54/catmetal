// v2.1 · A4: el módulo de consumo de materia prima de la v1 está oculto por defecto en todos los roles.
import { screen } from '@testing-library/react';
import type { RouteObject } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { crearRutas } from '../rutas/rutas';
import { entrarSinConexion, reiniciarApp, renderizarApp } from '../test/app';
import { moduloConsumoActivo } from './modulos';

afterEach(async () => {
  vi.unstubAllEnvs();
  await reiniciarApp();
});

describe('interruptor del módulo de consumo (A4)', () => {
  it('está apagado si la variable no vale "true"', () => {
    vi.stubEnv('VITE_MODULO_CONSUMO', '');
    expect(moduloConsumoActivo()).toBe(false);
    vi.stubEnv('VITE_MODULO_CONSUMO', 'false');
    expect(moduloConsumoActivo()).toBe(false);
    vi.stubEnv('VITE_MODULO_CONSUMO', 'true');
    expect(moduloConsumoActivo()).toBe(true);
  });

  it.each([
    ['supervisor', '/supervisor', /Consumo de materia prima/],
    ['coordinador_logistica', '/coordinador', /Consumo de materia prima/],
    ['admin', '/admin', /Validación de consumos|Materiales|Tolerancia|Asignaciones/],
  ] as const)('el menú de %s no ofrece el módulo cuando está apagado', async (rol, ruta, texto) => {
    vi.stubEnv('VITE_MODULO_CONSUMO', 'false');
    await entrarSinConexion(rol, 'Persona de prueba');
    renderizarApp(ruta);
    await screen.findAllByRole('navigation');
    expect(screen.queryByRole('link', { name: texto })).not.toBeInTheDocument();
  });

  it('el árbol de rutas no registra ninguna ruta del módulo cuando está apagado, y sí al reactivarlo', () => {
    const rutasDe = (activo: boolean): string[] => {
      vi.stubEnv('VITE_MODULO_CONSUMO', activo ? 'true' : 'false');
      const recoger = (rutas: RouteObject[]): string[] =>
        rutas.flatMap((r) => [
          ...(r.path === undefined ? [] : [r.path]),
          ...recoger(r.children ?? []),
        ]);
      return recoger(crearRutas({ diseno: null }));
    };
    const MODULO = ['consumo', 'materiales', 'asignaciones', 'tolerancia', 'validacion'];
    const apagado = rutasDe(false);
    for (const ruta of MODULO) {
      expect(apagado).not.toContain(ruta);
    }
    expect(apagado).toContain('tipos-novedad'); // lo demás sigue ahí
    const encendido = rutasDe(true);
    for (const ruta of MODULO) {
      expect(encendido).toContain(ruta);
    }
  });
});
