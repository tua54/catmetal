// F3.2 (ADR 0034 y 0038: AR-10, AR-11, AR-15): el motor envía las mutaciones de planta por el push
// existente, sube las fotos de las novedades aplicadas, descarta las de las rechazadas y mantiene la
// foto del tablero. Solo la red es simulada; IndexedDB es la real (fake-indexeddb).

import { uuidv7, type Perfil } from '@catmetal/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../datos/db';
import { mutacionesConProblema } from '../datos/consultas';
import { registrarConsumoLocal } from '../datos/outbox';
import { registrarEtapaLocal } from '../datos/outbox-planta';
import {
  fotoDe,
  guardarPerfil,
  limpiarDb,
  ordenTablero,
  tableroServidor,
} from '../datos/pruebas/fabricas';
import { leerTablero } from '../datos/tablero-planta';
import { crearStoreEstadoSync } from './estado';
import { MotorSync } from './motor';
import { crearServidorSync, type ServidorSync } from './pruebas/servidor-sync';
import { perfilFalso, sesionFalsa, type SesionFalsa } from './pruebas/sesion-falsa';

const ORDEN = uuidv7();
const TIPO = uuidv7();

function motorPara(
  servidor: ServidorSync,
  usuario: Perfil,
  ahora?: () => number,
): { motor: MotorSync; sesion: SesionFalsa } {
  const sesion = sesionFalsa(servidor, usuario);
  const motor = new MotorSync({
    sesion,
    estado: crearStoreEstadoSync(),
    locks: null,
    ...(ahora === undefined ? {} : { ahora }),
    aleatorio: () => 0,
    candado: { intervaloMs: 2 },
  });
  return { motor, sesion };
}

async function usuario(nombre: string): Promise<Perfil> {
  const perfil = perfilFalso(nombre);
  await guardarPerfil(perfil.id, nombre);
  return perfil;
}

async function registrarLote(userId: string): Promise<{ inicio: string; avance: string }> {
  const inicio = await registrarEtapaLocal(userId, {
    order_id: ORDEN,
    etapa: 'fundicion',
    tipo: 'inicio',
  });
  const avance = await registrarEtapaLocal(
    userId,
    {
      order_id: ORDEN,
      etapa: 'fundicion',
      tipo: 'avance',
      buenas: 40,
      novedad: { tipo_id: TIPO, cantidad: 3, descripcion: 'Poros' },
    },
    [fotoDe('foto-uno'), fotoDe('foto-dos', 'image/png')],
  );
  return { inicio: inicio.mutation_id, avance: avance.mutation_id };
}

function peticionesDeTablero(servidor: ServidorSync): number {
  return servidor.peticiones.filter((p) => p.ruta === '/api/v1/plant/board').length;
}

beforeEach(async () => {
  await limpiarDb();
});

describe('envío de las mutaciones de planta', () => {
  it('envía inicio y avance en orden, sube las 2 fotos y deja el tablero al día', async () => {
    const servidor = crearServidorSync();
    const ana = await usuario('Ana');
    const orden = ordenTablero({ id: ORDEN, codigo: 'OP-9' });
    servidor.tablero = tableroServidor({ ordenes: [orden] });
    const { inicio, avance } = await registrarLote(ana.id);
    const { motor } = motorPara(servidor, ana);

    const resumen = await motor.sincronizar('manual');

    expect(resumen.error).toBeNull();
    expect(resumen).toMatchObject({ aplicadas: 2, rechazadas: 0, fotos_subidas: 2 });
    expect(servidor.mutacionesPorPush()[0]).toEqual([inicio, avance]);
    expect(servidor.mutacionesPlanta().map((m) => m.mutation_id)).toEqual([inicio, avance]);
    expect(servidor.fotosIncidenteSubidas()).toHaveLength(2);
    expect((await db.outbox.get(avance))?.estado).toBe('aplicada');
    const fotos = await db.evidencias.toArray();
    expect(fotos.every((f) => f.estado_subida === 'subida')).toBe(true);
    expect((await leerTablero(ana.id))?.tablero.ordenes[0]?.codigo).toBe('OP-9');
    expect(resumen.tablero_actualizado).toBe(true);
  });

  it('el reenvío tras un fallo de red a mitad del lote es idempotente', async () => {
    const servidor = crearServidorSync();
    const ana = await usuario('Ana');
    servidor.tablero = tableroServidor();
    const { inicio, avance } = await registrarLote(ana.id);
    const { motor } = motorPara(servidor, ana);

    // El servidor aplica el lote pero la respuesta se pierde.
    servidor.perderRespuestaPush = 1;
    const primera = await motor.sincronizar('manual');
    expect(primera.error).not.toBeNull();
    expect((await db.outbox.get(inicio))?.estado).toBe('pendiente');
    expect(servidor.fotosIncidenteSubidas()).toEqual([]);

    // El backoff de la primera falla ya venció.
    await db.outbox.toCollection().modify({ siguiente_intento_at: null });
    const segunda = await motor.sincronizar('manual');
    expect(segunda.error).toBeNull();
    expect(segunda.aplicadas).toBe(2);
    // El servidor recibió los mismos mutation_id dos veces y aplicó cada uno una sola vez.
    const lotes = servidor.mutacionesPorPush();
    expect(lotes[0]).toEqual([inicio, avance]);
    expect(lotes[1]).toEqual([inicio, avance]);
    expect(servidor.mutacionesPlanta()).toHaveLength(2);
    expect(servidor.fotosIncidenteSubidas()).toHaveLength(2);
  });

  it('una mutación rechazada queda visible con su motivo y no sube sus fotos (AR-15)', async () => {
    const servidor = crearServidorSync();
    const ana = await usuario('Ana');
    servidor.tablero = tableroServidor();
    servidor.reglaRechazo = (m) =>
      m.tipo === 'etapa.reportar' && m.payload.tipo === 'avance' ? 'CONSERVACION_ETAPA' : null;
    const { inicio, avance } = await registrarLote(ana.id);
    const { motor } = motorPara(servidor, ana);

    const resumen = await motor.sincronizar('manual');

    expect(resumen).toMatchObject({ aplicadas: 1, rechazadas: 1, fotos_subidas: 0 });
    expect((await db.outbox.get(inicio))?.estado).toBe('aplicada');
    const rechazada = await db.outbox.get(avance);
    expect(rechazada?.estado).toBe('rechazada');
    expect(rechazada?.error?.code).toBe('CONSERVACION_ETAPA');
    expect((await mutacionesConProblema(ana.id)).map((m) => m.mutation_id)).toEqual([avance]);
    expect(servidor.fotosIncidenteSubidas()).toEqual([]);
    expect(servidor.peticiones.some((p) => p.ruta.includes('incident-photos'))).toBe(false);
    // Ninguna foto queda por subir y los descartes quedan registrados (el snapshot inicial de la
    // misma sync puede limpiar las filas ya sin bytes).
    expect(await db.evidencias.where('estado_subida').equals('pendiente').count()).toBe(0);
    const descartes = await db.trazabilidad.filter((e) => e.accion === 'foto.descartada').count();
    expect(descartes).toBe(2);
    // El tablero se refresca también tras un rechazo.
    expect(peticionesDeTablero(servidor)).toBe(1);
  });

  it('una foto que falla por red sube tras la reconexión y no se pierde', async () => {
    const servidor = crearServidorSync();
    const ana = await usuario('Ana');
    servidor.tablero = tableroServidor();
    await registrarLote(ana.id);
    let reloj = Date.now();
    const { motor } = motorPara(servidor, ana, () => reloj);

    let sinRed = true;
    servidor.alRecibir = (p) => {
      if (sinRed && p.ruta.includes('incident-photos')) {
        throw new TypeError('Failed to fetch');
      }
    };
    const primera = await motor.sincronizar('manual');
    expect(primera.aplicadas).toBe(2);
    expect(primera.fotos_con_error).toBeGreaterThan(0);
    expect((await db.evidencias.toArray()).every((f) => f.estado_subida === 'pendiente')).toBe(
      true,
    );

    sinRed = false;
    // Pasa el backoff de la foto.
    reloj += 10 * 60_000;
    const segunda = await motor.sincronizar('online');
    expect(segunda.fotos_subidas).toBe(2);
    expect(servidor.fotosIncidenteSubidas()).toHaveLength(2);
  });

  it('una foto que el servidor no acepta (415) se bloquea y conserva sus bytes', async () => {
    const servidor = crearServidorSync();
    const ana = await usuario('Ana');
    servidor.tablero = tableroServidor();
    await registrarLote(ana.id);
    servidor.errorFotoIncidente = 'EVIDENCIA_TIPO_INVALIDO';
    const { motor } = motorPara(servidor, ana);
    const resumen = await motor.sincronizar('manual');
    expect(resumen.fotos_con_error).toBe(2);
    const fotos = await db.evidencias.toArray();
    expect(fotos.every((f) => f.estado_subida === 'bloqueada' && f.datos !== null)).toBe(true);
  });

  it('el módulo de consumo sigue su camino: un consumo y un reporte salen en el mismo push', async () => {
    const servidor = crearServidorSync();
    const ana = await usuario('Ana');
    servidor.tablero = tableroServidor();
    await registrarConsumoLocal(ana.id, {
      order_id: uuidv7(),
      material_id: uuidv7(),
      cantidad: 2,
      unidad: 'kg',
      lote: 'L-1',
    });
    await registrarEtapaLocal(ana.id, { order_id: ORDEN, etapa: 'fundicion', tipo: 'inicio' });
    const { motor } = motorPara(servidor, ana);
    const resumen = await motor.sincronizar('manual');
    expect(resumen).toMatchObject({ aplicadas: 2 });
  });
});

describe('tolerancia a respuestas desconocidas (AR-11)', () => {
  it('un resultado y un código nuevos para una mutación de planta la dejan rechazada, sin atascar', async () => {
    const servidor = crearServidorSync();
    const ana = await usuario('Ana');
    servidor.tablero = tableroServidor();
    const { avance } = await registrarLote(ana.id);
    const original = servidor.fetch;
    servidor.fetch = async (entrada, init) => {
      const respuesta = await original(entrada, init);
      const ruta = new URL(
        typeof entrada === 'string' ? entrada : (entrada as Request).url,
        'http://x',
      );
      if (!ruta.pathname.endsWith('/sync/push')) {
        return respuesta;
      }
      const cuerpo = (await respuesta.json()) as { resultados: Record<string, unknown>[] };
      return new Response(
        JSON.stringify({
          resultados: cuerpo.resultados.map((r) =>
            r.mutation_id === avance
              ? { ...r, resultado: 'pospuesta', code: 'CODIGO_DEL_FUTURO', message: 'Nuevo' }
              : r,
          ),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };
    const { motor } = motorPara(servidor, ana);
    const resumen = await motor.sincronizar('manual');
    expect(resumen.error).toBeNull();
    expect(resumen).toMatchObject({ aplicadas: 1, rechazadas: 1 });
    expect((await db.outbox.get(avance))?.estado).toBe('rechazada');
    expect((await db.outbox.get(avance))?.error?.message).toBe('Nuevo');
    expect(await db.evidencias.where('estado_subida').equals('pendiente').count()).toBe(0);
    expect(await db.trazabilidad.filter((e) => e.accion === 'foto.descartada').count()).toBe(2);
  });

  it('un tablero con una forma nueva no se guarda ni rompe la sync: queda la foto anterior', async () => {
    const servidor = crearServidorSync();
    const ana = await usuario('Ana');
    servidor.tablero = tableroServidor({ ordenes: [ordenTablero({ codigo: 'VIEJA' })] });
    const { motor } = motorPara(servidor, ana);
    await motor.sincronizar('manual');
    expect((await leerTablero(ana.id))?.tablero.ordenes[0]?.codigo).toBe('VIEJA');

    servidor.tablero = { ...tableroServidor(), ordenes: 'otra-forma' } as never;
    const resumen = await motor.sincronizar('manual');
    expect(resumen.error).toBeNull();
    expect(resumen.tablero_actualizado).toBe(false);
    expect(resumen.tablero_error).not.toBeNull();
    expect((await leerTablero(ana.id))?.tablero.ordenes[0]?.codigo).toBe('VIEJA');
  });

  it('un 404 o 403 del tablero no marca error de sincronización', async () => {
    const servidor = crearServidorSync();
    const ana = await usuario('Ana');
    servidor.tablero = null;
    const { motor } = motorPara(servidor, ana);
    const resumen = await motor.sincronizar('manual');
    expect(resumen.error).toBeNull();
    expect(resumen.tablero_actualizado).toBe(false);
  });
});

describe('refresco del tablero', () => {
  it('reemplaza la foto completa en cada descarga', async () => {
    const servidor = crearServidorSync();
    const ana = await usuario('Ana');
    servidor.tablero = tableroServidor({
      ordenes: [ordenTablero({ codigo: 'A' }), ordenTablero({ codigo: 'B' })],
      truncado: true,
    });
    const { motor } = motorPara(servidor, ana);
    await motor.sincronizar('manual');
    expect((await leerTablero(ana.id))?.tablero.ordenes).toHaveLength(2);
    servidor.tablero = tableroServidor({ ordenes: [ordenTablero({ codigo: 'C' })] });
    await motor.sincronizar('manual');
    const fila = await leerTablero(ana.id);
    expect(fila?.tablero.ordenes.map((o) => o.codigo)).toEqual(['C']);
    expect(fila?.tablero.truncado).toBe(false);
  });

  it('se refresca al volver la conexión, tras un push con resultados y al pedirlo; no en un cambio local sin resultados', async () => {
    const servidor = crearServidorSync();
    const ana = await usuario('Ana');
    servidor.tablero = tableroServidor();
    const { motor, sesion } = motorPara(servidor, ana);

    await motor.sincronizar('apertura');
    expect(peticionesDeTablero(servidor)).toBe(1);

    // Cambio local sin nada que enviar: no pide el tablero otra vez.
    await motor.sincronizar('local');
    expect(peticionesDeTablero(servidor)).toBe(1);

    // Un push con resultados sí.
    await registrarEtapaLocal(ana.id, { order_id: ORDEN, etapa: 'fundicion', tipo: 'inicio' });
    await motor.sincronizar('local');
    expect(peticionesDeTablero(servidor)).toBe(2);

    // Al volver la conexión.
    await motor.sincronizar('online');
    expect(peticionesDeTablero(servidor)).toBe(3);

    // Al entrar a la pantalla.
    const entrada = await motor.refrescarTablero();
    expect(entrada).toMatchObject({ actualizado: true, error: null });
    expect(peticionesDeTablero(servidor)).toBe(4);

    // Sin conexión: no intenta nada.
    sesion.modo = 'offline';
    const sinRed = await motor.refrescarTablero();
    expect(sinRed).toMatchObject({ actualizado: false, omitida: 'offline' });
    expect(peticionesDeTablero(servidor)).toBe(4);
  });

  it('con 426 se detiene como el resto del motor y conserva la foto anterior', async () => {
    const servidor = crearServidorSync();
    const ana = await usuario('Ana');
    servidor.tablero = tableroServidor({ ordenes: [ordenTablero({ codigo: 'ANTES' })] });
    const { motor } = motorPara(servidor, ana);
    await motor.sincronizar('manual');
    servidor.versionMinima = 99;
    const entrada = await motor.refrescarTablero();
    expect(entrada.actualizado).toBe(false);
    expect(entrada.error?.code).toBe('CLIENTE_DESACTUALIZADO');
    expect((await leerTablero(ana.id))?.tablero.ordenes[0]?.codigo).toBe('ANTES');
  });

  it('un usuario sin permiso de producción no pide el tablero', async () => {
    const servidor = crearServidorSync();
    const ana = await usuario('Ana');
    servidor.tablero = tableroServidor();
    const { motor } = motorPara(servidor, { ...ana, permisos: [] });
    await motor.sincronizar('manual');
    expect(peticionesDeTablero(servidor)).toBe(0);
  });

  it('el cambio de usuario en la tablet no filtra el tablero de uno al otro', async () => {
    const servidor = crearServidorSync();
    const ana = await usuario('Ana');
    const beto = await usuario('Beto');
    servidor.tablero = tableroServidor({ ordenes: [ordenTablero({ codigo: 'DE-ANA' })] });
    await motorPara(servidor, ana).motor.sincronizar('manual');

    servidor.tablero = tableroServidor({ ordenes: [ordenTablero({ codigo: 'DE-BETO' })] });
    await motorPara(servidor, beto).motor.sincronizar('manual');

    expect((await leerTablero(ana.id))?.tablero.ordenes[0]?.codigo).toBe('DE-ANA');
    expect((await leerTablero(beto.id))?.tablero.ordenes[0]?.codigo).toBe('DE-BETO');
  });
});
