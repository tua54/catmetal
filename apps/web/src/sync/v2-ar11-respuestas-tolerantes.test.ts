// AR-11 (ADR 0038): el cliente v3 lee las respuestas de push y pull con tolerancia. Un servidor
// más nuevo puede responder un `resultado`, un `code` o un tipo de cambio que este cliente no
// conoce; antes, `parse` estricto fallaba con el lote entero y la sync quedaba en error para
// siempre. Ahora: `resultado` desconocido → `rechazada` (la mutación queda guardada y visible),
// `code` desconocido → se descarta (se muestra el mensaje del servidor) y un cambio de tipo
// desconocido del pull se ignora.

import { permisosDeRol, uuidv7, type Perfil } from '@catmetal/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../datos/db';
import { registrarConsumoLocal } from '../datos/outbox';
import { guardarPerfil, limpiarDb } from '../datos/pruebas/fabricas';
import { crearStoreEstadoSync } from './estado';
import { MotorSync } from './motor';
import { crearServidorSync, type ServidorSync } from './pruebas/servidor-sync';
import { sesionFalsa } from './pruebas/sesion-falsa';

function supervisor(): Perfil {
  const id = uuidv7();
  return {
    id,
    nombre: 'Ana',
    email: `${id}@catmetal.co`,
    rol: 'supervisor',
    permisos: permisosDeRol('supervisor'),
  };
}

type Transformar = (ruta: string, cuerpo: Record<string, unknown>) => Record<string, unknown>;

/** Reescribe el JSON de las respuestas del servidor falso (simula un servidor más nuevo). */
function alterarRespuestas(servidor: ServidorSync, transformar: Transformar): void {
  const original = servidor.fetch;
  servidor.fetch = async (entrada, init) => {
    const respuesta = await original(entrada, init);
    const url =
      typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
    if (!respuesta.ok || !respuesta.headers.get('Content-Type')?.includes('application/json')) {
      return respuesta;
    }
    const cuerpo = (await respuesta.json()) as Record<string, unknown>;
    return new Response(JSON.stringify(transformar(new URL(url, 'http://x').pathname, cuerpo)), {
      status: respuesta.status,
      headers: { 'Content-Type': 'application/json' },
    });
  };
}

function motorPara(servidor: ServidorSync, usuario: Perfil): MotorSync {
  return new MotorSync({
    sesion: sesionFalsa(servidor, usuario),
    estado: crearStoreEstadoSync(),
    locks: null,
    aleatorio: () => 0,
    candado: { intervaloMs: 2 },
  });
}

const entrada = {
  order_id: uuidv7(),
  material_id: uuidv7(),
  cantidad: 4,
  unidad: 'kg' as const,
  lote: 'L-1',
};

beforeEach(async () => {
  await limpiarDb();
});

describe('AR-11: respuestas de un servidor más nuevo', () => {
  it('push con resultado y code desconocidos: la mutación queda rechazada, sin error de sync', async () => {
    const servidor = crearServidorSync();
    const ana = supervisor();
    await guardarPerfil(ana.id, ana.nombre);
    const { mutation_id } = await registrarConsumoLocal(ana.id, entrada);
    alterarRespuestas(servidor, (ruta, cuerpo) => {
      if (!ruta.endsWith('/sync/push')) {
        return cuerpo;
      }
      const resultados = cuerpo.resultados as Record<string, unknown>[];
      return {
        resultados: resultados.map((r) => ({
          ...r,
          resultado: 'diferida',
          code: 'CODIGO_FUTURO',
          message: 'Mensaje del servidor nuevo',
        })),
      };
    });

    const resumen = await motorPara(servidor, ana).sincronizar('manual');
    expect(resumen.error).toBeNull();
    expect(resumen).toMatchObject({ rechazadas: 1 });
    const mutacion = await db.outbox.get(mutation_id);
    expect(mutacion?.estado).toBe('rechazada');
    expect(mutacion?.error).toMatchObject({ message: 'Mensaje del servidor nuevo' });
  });

  it('pull con un tipo de cambio desconocido: se ignora y la sync termina sin error', async () => {
    const servidor = crearServidorSync();
    const ana = supervisor();
    await guardarPerfil(ana.id, ana.nombre);
    alterarRespuestas(servidor, (ruta, cuerpo) => {
      if (!ruta.endsWith('/sync/pull')) {
        return cuerpo;
      }
      const cambios = cuerpo.cambios as unknown[];
      return {
        ...cuerpo,
        cambios: [
          ...cambios,
          { seq: 1, tipo: 'fusionar', entidad: 'mfg_orders', id: uuidv7(), datos: null },
        ],
      };
    });

    const resumen = await motorPara(servidor, ana).sincronizar('manual');
    expect(resumen.error).toBeNull();
  });
});
