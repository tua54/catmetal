// Verificación posdespliegue (F8): comprobaciones SIN credenciales contra un host ya desplegado
// (staging o producción). Solo hace peticiones HTTP al host que se le pasa; no usa la API de
// Cloudflare ni escribe nada. Uso:
//
//   node scripts/verificar-despliegue.mjs https://<host> [--sin-estaticos]
//
// Sale con código 1 si alguna comprobación falla. Las pruebas del Worker usan `verificar()` con el
// `fetch` del propio Worker (apps/worker/test/v2-verificar-despliegue.test.ts).

import { pathToFileURL } from 'node:url';

/** Debe coincidir con `VERSION_CLIENTE` de packages/shared (la prueba lo comprueba). */
export const VERSION_CLIENTE_VERIFICACION = '4';

/**
 * Rutas v2 que deben existir y pedir sesión (401 sin token, nunca 404): si alguna responde 404, el
 * despliegue no incluye la v2 completa.
 */
export const RUTAS_V2_PROTEGIDAS = [
  '/api/v1/products',
  '/api/v1/incident-types',
  '/api/v1/mfg-orders',
  '/api/v1/stage-incidents',
  '/api/v1/purchase-orders',
  '/api/v1/corrections',
  '/api/v1/plant/board',
  '/api/v1/indicators',
];

/**
 * @param {string} base URL del host, sin barra final (por ejemplo `https://catmetal.example`).
 * @param {(url: string, init?: RequestInit) => Promise<Response>} [peticion] `fetch` a usar.
 * @param {{ estaticos?: boolean }} [opciones]
 * @returns {Promise<{ nombre: string; ok: boolean; detalle: string }[]>}
 */
export async function verificar(base, peticion = fetch, opciones = {}) {
  const estaticos = opciones.estaticos !== false;
  const origen = new URL(base).origin;
  const resultados = [];
  const comprobar = async (nombre, fn) => {
    try {
      const detalle = await fn();
      resultados.push({ nombre, ok: true, detalle: detalle ?? '' });
    } catch (error) {
      resultados.push({
        nombre,
        ok: false,
        detalle: error instanceof Error ? error.message : String(error),
      });
    }
  };
  const exigir = (condicion, mensaje) => {
    if (!condicion) {
      throw new Error(mensaje);
    }
  };
  const cliente = { 'X-Version-Cliente': VERSION_CLIENTE_VERIFICACION, Origin: origen };

  await comprobar('salud: /api/v1/health responde ok', async () => {
    const r = await peticion(`${origen}/api/v1/health`, { headers: cliente });
    exigir(r.status === 200, `estado ${String(r.status)}`);
    const cuerpo = await r.json();
    exigir(cuerpo.ok === true, 'ok no es true');
    return `entorno ${String(cuerpo.entorno)}`;
  });

  await comprobar('cabeceras de seguridad', async () => {
    const r = await peticion(`${origen}/api/v1/health`, { headers: cliente });
    exigir(
      (r.headers.get('Content-Security-Policy') ?? '') !== '',
      'falta Content-Security-Policy',
    );
    exigir(r.headers.get('X-Content-Type-Options') === 'nosniff', 'falta nosniff');
    if (origen.startsWith('https://')) {
      exigir(
        (r.headers.get('Strict-Transport-Security') ?? '') !== '',
        'falta Strict-Transport-Security',
      );
    }
  });

  await comprobar('sin versión de cliente → 426', async () => {
    const r = await peticion(`${origen}/api/v1/products`, { headers: { Origin: origen } });
    exigir(r.status === 426, `estado ${String(r.status)}`);
  });

  await comprobar('rutas v2 existen y piden sesión (401, nunca 404)', async () => {
    const mal = [];
    for (const ruta of RUTAS_V2_PROTEGIDAS) {
      const r = await peticion(`${origen}${ruta}`, { headers: cliente });
      if (r.status !== 401) {
        mal.push(`${ruta} → ${String(r.status)}`);
      }
    }
    exigir(mal.length === 0, mal.join('; '));
    return `${String(RUTAS_V2_PROTEGIDAS.length)} rutas`;
  });

  await comprobar('CSRF: un POST con Origin ajeno → 403', async () => {
    const r = await peticion(`${origen}/api/v1/auth/login`, {
      method: 'POST',
      headers: { ...cliente, Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      body: '{}',
    });
    exigir(r.status === 403, `estado ${String(r.status)}`);
  });

  await comprobar('el JSON de un error trae code y message', async () => {
    const r = await peticion(`${origen}/api/v1/products`, { headers: cliente });
    const cuerpo = await r.json();
    exigir(typeof cuerpo.code === 'string' && typeof cuerpo.message === 'string', 'formato');
  });

  if (estaticos) {
    await comprobar('la PWA se sirve: página, manifiesto y service worker', async () => {
      for (const ruta of ['/', '/manifest.webmanifest', '/sw.js']) {
        const r = await peticion(`${origen}${ruta}`);
        exigir(r.status === 200, `${ruta} → ${String(r.status)}`);
      }
    });
  }
  return resultados;
}

/* c8 ignore start: entrada de línea de comandos */
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const base = process.argv[2];
  if (base === undefined || !/^https?:\/\//.test(base)) {
    console.error('Uso: node scripts/verificar-despliegue.mjs https://<host> [--sin-estaticos]');
    process.exit(2);
  }
  const resultados = await verificar(base, fetch, {
    estaticos: !process.argv.includes('--sin-estaticos'),
  });
  for (const r of resultados) {
    console.log(
      `${r.ok ? 'OK   ' : 'FALLA'} ${r.nombre}${r.detalle === '' ? '' : ` — ${r.detalle}`}`,
    );
  }
  const fallas = resultados.filter((r) => !r.ok).length;
  console.log(
    fallas === 0 ? '\nTodo en orden.' : `\n${String(fallas)} comprobación(es) fallida(s).`,
  );
  process.exit(fallas === 0 ? 0 : 1);
}
/* c8 ignore stop */
