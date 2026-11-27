// Matriz ruta × rol de TODA la API de producción por etapas (v2). La tabla literal enumera cada
// ruta con el estado esperado de cada actor y una prueba la compara con `app.routes`: si aparece
// una ruta v2 sin fila, falla. Cada fila se llama con el Worker real y sesiones reales.
//
// Sondeo: el permiso se evalúa ANTES de validar el cuerpo (o, en las rutas con permiso por etapa o
// por autoría, al ejecutar el comando). Para quien SÍ tiene el permiso se envía un cuerpo vacío o
// un recurso inexistente, y la respuesta esperada es el error de validación (400) o "no existe"
// (404), nunca 401 ni 403. Las reglas finas por etapa y por autoría están en las pruebas
// `v2-api-*`. Además, toda ruta que cambia estado exige un `Origin` propio (CSRF).
import { uuidv7 } from '@catmetal/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { peticion } from './auth-helpers';
import { api, esperarError, sesion, type SesionDeRol } from './fase2-helpers';
import { rutasRegistradasV2 } from './fase2-transversal-helpers';

type Actor = 'anonimo' | 'supervisor' | 'coordinador' | 'admin';

interface Fila {
  ruta: string;
  /** Estado esperado por actor: [anónimo, supervisor, coordinador, administrador]. */
  esperado: readonly [number, number, number, number];
  /** Cuerpo para el sondeo (por defecto, ninguno). */
  cuerpo?: Record<string, unknown>;
}

const ID = uuidv7();
const ahora = () => new Date().toISOString();

/** Novedad válida de forma, para las rutas cuyo permiso depende de la etapa. */
const novedad = () => ({
  id: uuidv7(),
  tipo_id: uuidv7(),
  cantidad: 1,
  descripcion: 'x',
  fotos: [],
  client_created_at: ahora(),
});

const FILAS: readonly Fila[] = [
  { ruta: 'GET /products', esperado: [401, 200, 200, 200] },
  { ruta: 'POST /products', esperado: [401, 403, 400, 403] },
  { ruta: 'PATCH /products/:id', esperado: [401, 403, 400, 403] },
  { ruta: 'GET /incident-types', esperado: [401, 200, 200, 200] },
  { ruta: 'POST /incident-types', esperado: [401, 400, 403, 403] },
  { ruta: 'PATCH /incident-types/:id', esperado: [401, 400, 403, 403] },
  { ruta: 'GET /mfg-orders', esperado: [401, 200, 200, 200] },
  { ruta: 'GET /mfg-orders/:id', esperado: [401, 404, 404, 404] },
  { ruta: 'POST /mfg-orders', esperado: [401, 403, 400, 403] },
  // v2.1 (A3): responsable informativo; lo asignan el coordinador y el administrador.
  { ruta: 'GET /mfg-orders/supervisors', esperado: [401, 403, 200, 200] },
  { ruta: 'POST /mfg-orders/:id/responsible', esperado: [401, 403, 400, 400] },
  { ruta: 'POST /mfg-orders/:id/reports', esperado: [401, 400, 403, 403] },
  { ruta: 'POST /mfg-orders/:id/receptions', esperado: [401, 403, 400, 403] },
  // Permiso por etapa (AR-12): con la etapa de fundición, solo el supervisor pasa (y no encuentra
  // la orden); coordinador y admin no tienen `novedades.registrar`.
  {
    ruta: 'POST /mfg-orders/:id/incidents',
    esperado: [401, 404, 403, 403],
    cuerpo: { ...novedad(), etapa: 'fundicion' },
  },
  { ruta: 'GET /stage-incidents', esperado: [401, 200, 200, 200] },
  { ruta: 'POST /stage-incidents/:id/approve', esperado: [401, 403, 403, 400] },
  { ruta: 'POST /stage-incidents/:id/reject', esperado: [401, 403, 403, 400] },
  // El permiso depende de la etapa y de la autoría de la novedad: con una inexistente, 404 a todos.
  { ruta: 'POST /stage-incidents/:id/correct', esperado: [401, 404, 404, 404], cuerpo: novedad() },
  { ruta: 'PUT /incident-photos/:id', esperado: [401, 404, 404, 404] },
  { ruta: 'GET /incident-photos/:id', esperado: [401, 404, 404, 404] },
  { ruta: 'GET /purchase-orders', esperado: [401, 403, 200, 200] },
  { ruta: 'POST /purchase-orders', esperado: [401, 403, 400, 403] },
  { ruta: 'GET /purchase-orders/:id', esperado: [401, 403, 404, 404] },
  { ruta: 'PUT /purchase-orders/:id/pdf', esperado: [401, 403, 404, 403] },
  // v2.1 (A6): adjuntar el PDF a una orden de compra que no lo tiene.
  { ruta: 'POST /purchase-orders/:id/pdf', esperado: [401, 403, 400, 403] },
  { ruta: 'GET /purchase-orders/:id/pdf', esperado: [401, 403, 404, 404] },
  { ruta: 'POST /allocations', esperado: [401, 403, 400, 403] },
  { ruta: 'GET /corrections', esperado: [401, 403, 200, 200] },
  { ruta: 'POST /corrections', esperado: [401, 403, 403, 400] },
  { ruta: 'GET /plant/board', esperado: [401, 200, 200, 200] },
  { ruta: 'POST /product-imports', esperado: [401, 403, 400, 403] },
  { ruta: 'GET /product-imports/:id', esperado: [401, 403, 404, 403] },
  { ruta: 'POST /product-imports/:id/aplicar', esperado: [401, 403, 404, 403] },
  // v2.2 (ADR 0045): la colada la registra el supervisor; verla es un informe del administrador.
  { ruta: 'POST /heats', esperado: [401, 400, 403, 403] },
  { ruta: 'GET /heats', esperado: [401, 403, 403, 200] },
  { ruta: 'GET /heats/:id', esperado: [401, 403, 403, 404] },
  // v2.2 (ADR 0046): clasificar la familia de los productos es del coordinador.
  { ruta: 'POST /products/classify-families', esperado: [401, 403, 200, 403] },
  // v2.2 (ADR 0049): informes y exportaciones, solo el administrador.
  { ruta: 'GET /analytics/efficiency', esperado: [401, 403, 403, 200] },
  { ruta: 'GET /analytics/rejections', esperado: [401, 403, 403, 200] },
  { ruta: 'GET /analytics/export.csv', esperado: [401, 403, 403, 400] },
  { ruta: 'GET /indicators', esperado: [401, 403, 403, 200] },
  { ruta: 'GET /indicators/export.csv', esperado: [401, 403, 403, 400] },
];

const ACTORES: readonly Actor[] = ['anonimo', 'supervisor', 'coordinador', 'admin'];

let sesiones: Record<Exclude<Actor, 'anonimo'>, SesionDeRol>;

beforeAll(async () => {
  const [supervisor, coordinador, admin] = await Promise.all([
    sesion('supervisor'),
    sesion('coordinador_logistica'),
    sesion('admin'),
  ]);
  sesiones = { supervisor, coordinador, admin };
});

function sondear(fila: Fila, token: string | undefined, origen?: string | null) {
  const [metodo = 'GET', plantilla = ''] = fila.ruta.split(' ');
  const ruta = plantilla.replace(':id', ID);
  const sinCuerpo = metodo === 'GET';
  return peticion(`/api/v1${ruta}`, {
    method: metodo,
    token,
    ...(origen === undefined ? {} : { origen }),
    body: sinCuerpo ? undefined : (fila.cuerpo ?? {}),
  });
}

describe('cobertura', () => {
  it('la tabla incluye exactamente las rutas v2 registradas en app.routes', () => {
    const enTabla = FILAS.map((f) => f.ruta).sort();
    expect(enTabla).toEqual(rutasRegistradasV2());
    expect(new Set(enTabla).size).toBe(enTabla.length);
  });
});

describe('ruta × rol', () => {
  for (const fila of FILAS) {
    it(`${fila.ruta}: anónimo, supervisor, coordinador y administrador`, async () => {
      for (const [i, actor] of ACTORES.entries()) {
        const token = actor === 'anonimo' ? undefined : sesiones[actor].token;
        const respuesta = await sondear(fila, token);
        const cuerpo = await respuesta.clone().text();
        expect(respuesta.status, `${actor}: ${cuerpo.slice(0, 120)}`).toBe(fila.esperado[i]);
        if (respuesta.status >= 400) {
          const error = JSON.parse(cuerpo) as { code: string; message: string };
          expect(typeof error.code).toBe('string');
          expect(typeof error.message).toBe('string');
        }
        // Las respuestas llevan las cabeceras de seguridad y no se cachean.
        expect(respuesta.headers.get('X-Content-Type-Options')).toBe('nosniff');
      }
    });
  }
});

describe('CSRF', () => {
  const escrituras = FILAS.filter((f) => !f.ruta.startsWith('GET '));
  it.each(escrituras.map((f) => [f.ruta, f] as const))(
    '%s sin Origin o con uno ajeno → 403 ORIGEN_INVALIDO',
    async (_ruta, fila) => {
      for (const origen of [null, 'https://evil.example']) {
        const respuesta = await sondear(fila, sesiones.admin.token, origen);
        await esperarError(respuesta, 403, 'ORIGEN_INVALIDO');
      }
    },
  );
});

describe('la API v2 no se alcanza sin la versión mínima del cliente', () => {
  it('sin X-Version-Cliente → 426', async () => {
    const r = await api('/products', { token: sesiones.admin.token, version: null });
    expect(r.status).toBe(426);
  });
});
