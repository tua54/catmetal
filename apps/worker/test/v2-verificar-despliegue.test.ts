// F8: `scripts/verificar-despliegue.mjs` (verificación posdespliegue) contra el Worker real y D1
// local: todas las comprobaciones sin credenciales pasan, y fallan cuando algo no está.
import { VERSION_CLIENTE } from '@catmetal/shared';
import { exports } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import {
  RUTAS_V2_PROTEGIDAS,
  VERSION_CLIENTE_VERIFICACION,
  verificar,
} from '../../../scripts/verificar-despliegue.mjs';

const BASE = 'https://catmetal.test';

/** `fetch` que atiende las peticiones con el Worker real. */
const delWorker = (url: string, init?: RequestInit) =>
  exports.default.fetch(new Request(url, init));

describe('verificar-despliegue', () => {
  it('la versión de cliente del script es la del contrato compartido', () => {
    expect(VERSION_CLIENTE_VERIFICACION).toBe(String(VERSION_CLIENTE));
  });

  it('contra el Worker real, todas las comprobaciones de la API pasan', async () => {
    const resultados = await verificar(BASE, delWorker, { estaticos: false });
    expect(resultados.filter((r) => !r.ok)).toEqual([]);
    expect(resultados.map((r) => r.nombre)).toEqual([
      'salud: /api/v1/health responde ok',
      'cabeceras de seguridad',
      'sin versión de cliente → 426',
      'rutas v2 existen y piden sesión (401, nunca 404)',
      'CSRF: un POST con Origin ajeno → 403',
      'el JSON de un error trae code y message',
    ]);
  });

  it('detecta una ruta v2 ausente (404) y una salud caída', async () => {
    const sinRutaV2 = (url: string, init?: RequestInit) =>
      url.endsWith('/api/v1/plant/board')
        ? Promise.resolve(new Response('{}', { status: 404 }))
        : delWorker(url, init);
    const r1 = await verificar(BASE, sinRutaV2, { estaticos: false });
    expect(r1.filter((r) => !r.ok).map((r) => r.nombre)).toEqual([
      'rutas v2 existen y piden sesión (401, nunca 404)',
    ]);
    expect(r1.find((r) => !r.ok)?.detalle).toContain('/api/v1/plant/board → 404');

    const caida = () => Promise.resolve(new Response('mal', { status: 500 }));
    const r2 = await verificar(BASE, caida, { estaticos: false });
    expect(r2.find((r) => r.nombre.startsWith('salud'))?.ok).toBe(false);
    expect(r2.every((r) => !r.ok)).toBe(true);
  });

  it('cubre las rutas v2 del despliegue', () => {
    expect(RUTAS_V2_PROTEGIDAS).toContain('/api/v1/indicators');
    expect(new Set(RUTAS_V2_PROTEGIDAS).size).toBe(RUTAS_V2_PROTEGIDAS.length);
  });
});
