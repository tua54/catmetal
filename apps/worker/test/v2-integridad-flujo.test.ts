// F1.2 (ADR 0030 a 0038): invariantes de flujo de la producción por etapas en la D1 local real:
// reportes de etapa, conservación, novedades y sus transiciones, subórdenes, cierre, asignaciones
// y correcciones. Las carreras se prueban a nivel SQL de forma determinista: dos batches preparados
// sobre el MISMO estado se ejecutan uno tras otro (D1 serializa los batches).
import { uuidv7 } from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { traducirErrorD1 } from '../src/dominio/errores-d1';
import {
  completarRuta,
  corregir,
  crearCompra,
  crearEscena,
  crearNovedad,
  crearTipo,
  ejecutar,
  fila,
  producir,
  reportar,
  saldo,
  sentenciaAsignacion,
  sentenciaCerrar,
  sentenciaCorreccion,
  sentenciaDecidirNovedad,
  sentenciaNovedad,
  sentenciaReporte,
  sentenciaSuborden,
  TIPO_SISTEMA,
  valoresNovedad,
  valoresReporte,
} from './v2-fixtures';

async function errorDe(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn();
  } catch (e) {
    return e;
  }
  throw new Error('se esperaba un error');
}

describe('reportes de etapa (ADR 0032; AR-03, AR-10)', () => {
  it('un inicio exige entradas (R5) y un avance exige el inicio de su etapa', async () => {
    const e = await crearEscena({ cantidad: 100 });
    await expect(reportar(e.orden, 'mecanizado', 'inicio', 0, e.a.supervisor)).rejects.toThrow(
      /ETAPA_SIN_ENTRADAS/,
    );
    await expect(reportar(e.orden, 'fundicion', 'avance', 10, e.a.supervisor)).rejects.toThrow(
      /ETAPA_NO_INICIADA/,
    );
    await reportar(e.orden, 'fundicion', 'inicio', 0, e.a.supervisor);
    await reportar(e.orden, 'fundicion', 'avance', 40, e.a.supervisor);
    // Entregas parciales (supuesto 4): mecanizado inicia con lo ya entregado.
    await reportar(e.orden, 'mecanizado', 'inicio', 0, e.a.supervisor2);
    expect(await saldo(e.orden, 'mecanizado')).toEqual({
      entradas: 40,
      buenas: 0,
      detenidas: 0,
      en_proceso: 40,
    });
  });

  it('un solo inicio por orden y etapa (el dominio lo hace idempotente, AR-10)', async () => {
    const e = await crearEscena();
    await reportar(e.orden, 'fundicion', 'inicio', 0, e.a.supervisor);
    await expect(reportar(e.orden, 'fundicion', 'inicio', 0, e.a.supervisor2)).rejects.toThrow(
      /UNIQUE constraint failed: stage_reports\.order_id, stage_reports\.etapa/,
    );
  });

  it('etapa fuera de la ruta, inicio con cantidades y recepción con inicio se rechazan', async () => {
    const e = await crearEscena({ ruta: 'fundicion' });
    await expect(reportar(e.orden, 'mecanizado', 'inicio', 0, e.a.supervisor)).rejects.toThrow(
      /ETAPA_FUERA_DE_RUTA/,
    );
    await expect(reportar(e.orden, 'fundicion', 'inicio', 5, e.a.supervisor)).rejects.toThrow(
      /stage_reports_inicio_sin_cantidades/,
    );
    // La recepción no tiene inicio: la frena el trigger (sin entradas) o el CHECK.
    await expect(reportar(e.orden, 'recepcion', 'inicio', 0, e.a.coordinador)).rejects.toThrow(
      /ETAPA_SIN_ENTRADAS|stage_reports_inicio_sin_cantidades/,
    );
    await expect(
      reportar(e.orden, 'fundicion', 'avance', 0, e.a.supervisor, { buenas: 2.5 }),
    ).rejects.toThrow(/ETAPA_NO_INICIADA|stage_reports_buenas_validas/);
  });

  it('fin es declarativo: se guarda aunque queden piezas en proceso (AR-03)', async () => {
    const e = await crearEscena({ cantidad: 100 });
    await reportar(e.orden, 'fundicion', 'inicio', 0, e.a.supervisor);
    await reportar(e.orden, 'fundicion', 'avance', 30, e.a.supervisor, { fin: 1 });
    expect((await saldo(e.orden, 'fundicion'))?.en_proceso).toBe(70);
    // Y la etapa admite más avances después de un fin.
    await reportar(e.orden, 'fundicion', 'avance', 70, e.a.supervisor, { fin: 1 });
    expect((await saldo(e.orden, 'fundicion'))?.en_proceso).toBe(0);
  });

  it('un reporte es inmutable', async () => {
    const e = await crearEscena();
    const id = await producir(e.orden, 'fundicion', 10, e.a.supervisor);
    await expect(ejecutar('UPDATE stage_reports SET fin = 1 WHERE id = ?', id)).rejects.toThrow(
      /un reporte de etapa es inmutable/,
    );
    await expect(ejecutar('UPDATE stage_reports SET buenas = 9 WHERE id = ?', id)).rejects.toThrow(
      /solo cambian por corrección/,
    );
  });
});

describe('conservación (ADR 0030, invariantes 1 y 2)', () => {
  it('ninguna etapa entrega más de lo que recibió', async () => {
    const e = await crearEscena({ cantidad: 100 });
    await producir(e.orden, 'fundicion', 100, e.a.supervisor);
    await expect(producir(e.orden, 'fundicion', 1, e.a.supervisor)).rejects.toThrow(
      /CONSERVACION_ETAPA/,
    );
    await producir(e.orden, 'mecanizado', 60, e.a.supervisor);
    await expect(producir(e.orden, 'mecanizado', 41, e.a.supervisor)).rejects.toThrow(
      /CONSERVACION_ETAPA/,
    );
    // La recepción no recibe más de lo entregado por la última etapa.
    await producir(e.orden, 'alistamiento', 50, e.a.supervisor);
    await expect(reportar(e.orden, 'recepcion', 'avance', 51, e.a.coordinador)).rejects.toThrow(
      /CONSERVACION_ETAPA/,
    );
    await reportar(e.orden, 'recepcion', 'avance', 50, e.a.coordinador);
  });

  it('las novedades detienen piezas: buenas + detenidas ≤ entradas', async () => {
    const e = await crearEscena({ cantidad: 100 });
    const tipo = await crearTipo(e.a.supervisor);
    await producir(e.orden, 'fundicion', 90, e.a.supervisor);
    await crearNovedad(e.orden, 'fundicion', tipo, 10, e.a.supervisor);
    await expect(crearNovedad(e.orden, 'fundicion', tipo, 1, e.a.supervisor)).rejects.toThrow(
      /CONSERVACION_ETAPA/,
    );
    // Una novedad informativa (0 piezas) siempre cabe.
    await crearNovedad(e.orden, 'fundicion', tipo, 0, e.a.supervisor);
    expect(await saldo(e.orden, 'fundicion')).toEqual({
      entradas: 100,
      buenas: 90,
      detenidas: 10,
      en_proceso: 0,
    });
  });

  it('carrera: dos reportes sobre el mismo estado; el segundo no cabe y su batch no deja nada', async () => {
    const e = await crearEscena({ cantidad: 100 });
    await reportar(e.orden, 'fundicion', 'inicio', 0, e.a.supervisor);
    // Ambos planes se arman leyendo en_proceso = 100.
    const a = valoresReporte(e.orden, 'fundicion', 'avance', 60, e.a.supervisor);
    const b = valoresReporte(e.orden, 'fundicion', 'avance', 60, e.a.supervisor2);
    await env.DB.batch([sentenciaReporte(a)]);
    const error = await errorDe(() => env.DB.batch([sentenciaReporte(b)]));
    expect(String(error)).toMatch(/CONSERVACION_ETAPA/);
    expect(await fila('SELECT 1 AS x FROM stage_reports WHERE id = ?', b.id)).toBeNull();
    expect((await saldo(e.orden, 'fundicion'))?.buenas).toBe(60);
  });
});

describe('novedades: inserción y transiciones (ADR 0033; AR-02, AR-09, AR-10)', () => {
  it('nace pendiente; el tipo de sistema solo en la recepción', async () => {
    const e = await crearEscena({ cantidad: 100 });
    const tipo = await crearTipo(e.a.supervisor);
    await producir(e.orden, 'fundicion', 50, e.a.supervisor);
    await expect(
      crearNovedad(e.orden, 'fundicion', tipo, 1, e.a.supervisor, { estado: 'aprobada' }),
    ).rejects.toThrow(/nace pendiente/);
    await expect(
      crearNovedad(e.orden, 'fundicion', TIPO_SISTEMA, 1, e.a.supervisor),
    ).rejects.toThrow(/el tipo de novedad del sistema solo se usa en la recepción/);
    // Recepción (AR-01): la diferencia la declara el coordinador con el tipo de sistema.
    await producir(e.orden, 'mecanizado', 50, e.a.supervisor);
    await producir(e.orden, 'alistamiento', 50, e.a.supervisor);
    await reportar(e.orden, 'recepcion', 'avance', 45, e.a.coordinador);
    await crearNovedad(e.orden, 'recepcion', TIPO_SISTEMA, 5, e.a.coordinador);
    expect((await saldo(e.orden, 'recepcion'))?.en_proceso).toBe(0);
  });

  it('un tipo desactivado se acepta (AR-10)', async () => {
    const e = await crearEscena();
    const tipo = await crearTipo(e.a.supervisor);
    await ejecutar(
      'UPDATE incident_types SET activo = 0, version = version + 1 WHERE id = ?',
      tipo,
    );
    await producir(e.orden, 'fundicion', 10, e.a.supervisor);
    await crearNovedad(e.orden, 'fundicion', tipo, 1, e.a.supervisor);
  });

  it('decide un admin activo que no la reportó; solo desde pendiente', async () => {
    const e = await crearEscena();
    const tipo = await crearTipo(e.a.supervisor);
    await producir(e.orden, 'fundicion', 10, e.a.supervisor);
    const n = await crearNovedad(e.orden, 'fundicion', tipo, 2, e.a.supervisor);
    await expect(sentenciaDecidirNovedad(n, 'aprobada', e.a.coordinador).run()).rejects.toThrow(
      /PERMISO_DENEGADO/,
    );
    await ejecutar('UPDATE users SET activo = 0 WHERE id = ?', e.a.admin2);
    await expect(sentenciaDecidirNovedad(n, 'aprobada', e.a.admin2).run()).rejects.toThrow(
      /PERMISO_DENEGADO/,
    );
    // Nadie decide lo que reportó (aunque sea admin).
    const propia = await crearNovedad(e.orden, 'fundicion', tipo, 0, e.a.admin);
    const auto = await errorDe(() => sentenciaDecidirNovedad(propia, 'aprobada', e.a.admin).run());
    expect(String(auto)).toMatch(/AUTOAPROBACION/);
    expect(traducirErrorD1(auto)?.code).toBe('AUTOAPROBACION');
    await sentenciaDecidirNovedad(n, 'aprobada', e.a.admin).run();
    // Ya decidida: el UPDATE condicionado no aplica y un UPDATE directo se rechaza.
    expect((await sentenciaDecidirNovedad(n, 'rechazada', e.a.admin).run()).meta.changes).toBe(0);
    await expect(
      ejecutar(
        "UPDATE stage_incidents SET estado = 'rechazada', motivo_decision = 'Cambio de opinión', version = version + 1 WHERE id = ?",
        n,
      ),
    ).rejects.toThrow(/NOVEDAD_NO_PENDIENTE|la decisión de una novedad no cambia/);
  });

  it('el rechazo exige motivo y deja las piezas detenidas', async () => {
    const e = await crearEscena({ cantidad: 100 });
    const tipo = await crearTipo(e.a.supervisor);
    await producir(e.orden, 'fundicion', 90, e.a.supervisor);
    const n = await crearNovedad(e.orden, 'fundicion', tipo, 10, e.a.supervisor);
    await expect(
      sentenciaDecidirNovedad(n, 'rechazada', e.a.admin, { motivo: 'no' }).run(),
    ).rejects.toThrow(/stage_incidents_motivo_valido/);
    await sentenciaDecidirNovedad(n, 'rechazada', e.a.admin).run();
    expect((await saldo(e.orden, 'fundicion'))?.detenidas).toBe(10);
  });

  it('AR-02: corregir una rechazada inserta la nueva y después pasa la vieja a corregida, hasta el límite exacto', async () => {
    const e = await crearEscena({ cantidad: 100 });
    const tipo = await crearTipo(e.a.supervisor);
    await producir(e.orden, 'fundicion', 90, e.a.supervisor);
    const vieja = await crearNovedad(e.orden, 'fundicion', tipo, 4, e.a.supervisor);
    await sentenciaDecidirNovedad(vieja, 'rechazada', e.a.admin).run();
    const corregirA = (cantidad: number, autor = e.a.supervisor) => {
      const nueva = valoresNovedad(e.orden, 'fundicion', tipo, cantidad, autor, {
        corrige_a: vieja,
      });
      return env.DB.batch([
        sentenciaNovedad(nueva),
        env.DB.prepare(
          "UPDATE stage_incidents SET estado = 'corregida', version = version + 1 WHERE id = ? AND estado = 'rechazada'",
        ).bind(vieja),
      ]);
    };
    // Solo el autor corrige; la corrección no puede pasar del límite (10 = 4 de la vieja + 6 libres).
    await expect(corregirA(5, e.a.supervisor2)).rejects.toThrow(/NOVEDAD_NO_RECHAZADA/);
    await expect(corregirA(11)).rejects.toThrow(/CONSERVACION_ETAPA/);
    await corregirA(10);
    expect(await saldo(e.orden, 'fundicion')).toEqual({
      entradas: 100,
      buenas: 90,
      detenidas: 10,
      en_proceso: 0,
    });
    expect(await fila('SELECT estado FROM stage_incidents WHERE id = ?', vieja)).toEqual({
      estado: 'corregida',
    });
    // Una sola corrección por novedad.
    await expect(
      sentenciaNovedad(
        valoresNovedad(e.orden, 'fundicion', tipo, 0, e.a.supervisor, { corrige_a: vieja }),
      ).run(),
    ).rejects.toThrow(/NOVEDAD_NO_RECHAZADA|UNIQUE constraint failed/);
  });

  it('rechazada → corregida sin la novedad que la corrige ni corrección del admin se rechaza', async () => {
    const e = await crearEscena();
    const tipo = await crearTipo(e.a.supervisor);
    await producir(e.orden, 'fundicion', 10, e.a.supervisor);
    const n = await crearNovedad(e.orden, 'fundicion', tipo, 2, e.a.supervisor);
    await expect(
      ejecutar(
        "UPDATE stage_incidents SET estado = 'corregida', version = version + 1 WHERE id = ?",
        n,
      ),
    ).rejects.toThrow(/NOVEDAD_NO_RECHAZADA/);
    await sentenciaDecidirNovedad(n, 'rechazada', e.a.admin).run();
    await expect(
      ejecutar(
        "UPDATE stage_incidents SET estado = 'corregida', version = version + 1 WHERE id = ?",
        n,
      ),
    ).rejects.toThrow(/se corrige con una nueva novedad o por corrección/);
  });
});

describe('subórdenes (ADR 0033; AR-08)', () => {
  it('aprobar con suborden en el mismo batch; una sola suborden por novedad', async () => {
    const e = await crearEscena({ cantidad: 1000 });
    const tipo = await crearTipo(e.a.supervisor);
    await producir(e.orden, 'fundicion', 1000, e.a.supervisor);
    await producir(e.orden, 'mecanizado', 900, e.a.supervisor);
    const n = await crearNovedad(e.orden, 'mecanizado', tipo, 100, e.a.supervisor);
    const sub = uuidv7();
    await env.DB.batch([
      sentenciaDecidirNovedad(n, 'aprobada', e.a.admin),
      sentenciaSuborden(n, 'mecanizado,alistamiento', e.a.admin, sub),
    ]);
    const suborden = await fila<Record<string, unknown>>(
      'SELECT * FROM mfg_orders WHERE id = ?',
      sub,
    );
    const padre = await fila<{ codigo: string }>(
      'SELECT codigo FROM mfg_orders WHERE id = ?',
      e.orden,
    );
    expect(suborden).toMatchObject({
      codigo: `${padre?.codigo ?? ''}-S1`,
      cantidad: 100,
      parent_id: e.orden,
      raiz_id: e.orden,
      origen_novedad_id: n,
      estado: 'abierta',
      ruta: 'mecanizado,alistamiento',
    });
    // Una segunda suborden de la misma novedad choca con el UNIQUE.
    await expect(sentenciaSuborden(n, 'mecanizado,alistamiento', e.a.admin).run()).rejects.toThrow(
      /UNIQUE constraint failed: mfg_orders\.origen_novedad_id/,
    );
  });

  it('carrera: dos aprobaciones del mismo rechazo sobre el mismo estado crean UNA suborden', async () => {
    const e = await crearEscena({ cantidad: 100 });
    const tipo = await crearTipo(e.a.supervisor);
    await producir(e.orden, 'fundicion', 90, e.a.supervisor);
    const n = await crearNovedad(e.orden, 'fundicion', tipo, 10, e.a.supervisor);
    const plan1 = [
      sentenciaDecidirNovedad(n, 'aprobada', e.a.admin),
      sentenciaSuborden(n, 'fundicion', e.a.admin),
    ];
    const plan2 = [
      sentenciaDecidirNovedad(n, 'aprobada', e.a.admin2),
      sentenciaSuborden(n, 'fundicion', e.a.admin2),
    ];
    await env.DB.batch(plan1);
    // El segundo: su UPDATE no aplica (ya no está pendiente) y su suborden choca con el UNIQUE.
    await expect(env.DB.batch(plan2)).rejects.toThrow(
      /UNIQUE constraint failed: mfg_orders\.origen_novedad_id/,
    );
    expect(await fila('SELECT count(*) AS n FROM mfg_orders WHERE parent_id = ?', e.orden)).toEqual(
      { n: 1 },
    );
    expect(await fila('SELECT decidida_por FROM stage_incidents WHERE id = ?', n)).toEqual({
      decidida_por: e.a.admin,
    });
  });

  it('una suborden sin novedad aprobada o con otra cantidad es inválida', async () => {
    const e = await crearEscena({ cantidad: 100 });
    const tipo = await crearTipo(e.a.supervisor);
    await producir(e.orden, 'fundicion', 90, e.a.supervisor);
    const n = await crearNovedad(e.orden, 'fundicion', tipo, 10, e.a.supervisor);
    // Pendiente: el INSERT … SELECT no encuentra la novedad aprobada (no inserta nada).
    expect((await sentenciaSuborden(n, 'fundicion', e.a.admin).run()).meta.changes).toBe(0);
    await sentenciaDecidirNovedad(n, 'aprobada', e.a.admin).run();
    const t = new Date().toISOString();
    await expect(
      ejecutar(
        `INSERT INTO mfg_orders (id, codigo, product_id, producto_codigo, producto_cliente, producto_descripcion,
           producto_material, producto_peso_kg, cantidad, fecha_entrega, ruta, parent_id, raiz_id,
           origen_novedad_id, creada_por, created_at, updated_at)
         SELECT ?, codigo || '-S9', product_id, producto_codigo, producto_cliente, producto_descripcion,
           producto_material, producto_peso_kg, 11, fecha_entrega, 'fundicion', id, raiz_id, ?, ?, ?, ?
         FROM mfg_orders WHERE id = ?`,
        uuidv7(),
        n,
        e.a.admin,
        t,
        t,
        e.orden,
      ),
    ).rejects.toThrow(/SUBORDEN_INVALIDA/);
  });
});

describe('cierre (ADR 0036; AR-16)', () => {
  it('solo cierra una orden completa y sin novedades abiertas; cerrada es terminal', async () => {
    const e = await crearEscena({ cantidad: 20, ruta: 'fundicion' });
    await producir(e.orden, 'fundicion', 20, e.a.supervisor);
    await reportar(e.orden, 'recepcion', 'avance', 15, e.a.coordinador);
    await expect(sentenciaCerrar(e.orden).run()).rejects.toThrow(/ORDEN_INCOMPLETA/);
    await reportar(e.orden, 'recepcion', 'avance', 5, e.a.coordinador);
    // Una novedad informativa pendiente también impide cerrar.
    const tipo = await crearTipo(e.a.supervisor);
    const info = await crearNovedad(e.orden, 'fundicion', tipo, 0, e.a.supervisor);
    await expect(sentenciaCerrar(e.orden).run()).rejects.toThrow(/ORDEN_INCOMPLETA/);
    await sentenciaDecidirNovedad(info, 'aprobada', e.a.admin).run();
    await sentenciaCerrar(e.orden).run();
    // Terminal: ni reportes, ni novedades, ni cambios.
    await expect(reportar(e.orden, 'recepcion', 'avance', 0, e.a.coordinador)).rejects.toThrow(
      /ORDEN_CERRADA/,
    );
    await expect(crearNovedad(e.orden, 'fundicion', tipo, 0, e.a.supervisor)).rejects.toThrow(
      /ORDEN_CERRADA/,
    );
    await expect(
      ejecutar(
        "UPDATE mfg_orders SET estado = 'abierta', cerrada_at = NULL, version = version + 1 WHERE id = ?",
        e.orden,
      ),
    ).rejects.toThrow(/ORDEN_CERRADA|transición de estado de orden de producción no permitida/);
  });

  it('cascada de 3 niveles en un solo batch: hoja → padre → raíz', async () => {
    const e = await crearEscena({ cantidad: 10, ruta: 'fundicion' });
    const tipo = await crearTipo(e.a.supervisor);
    // Raíz: 8 buenas recibidas + 2 rechazadas aprobadas → suborden de 2.
    await producir(e.orden, 'fundicion', 8, e.a.supervisor);
    const n1 = await crearNovedad(e.orden, 'fundicion', tipo, 2, e.a.supervisor);
    const s1 = uuidv7();
    await env.DB.batch([
      sentenciaDecidirNovedad(n1, 'aprobada', e.a.admin),
      sentenciaSuborden(n1, 'fundicion', e.a.admin, s1),
    ]);
    await reportar(e.orden, 'recepcion', 'avance', 8, e.a.coordinador);
    // Suborden 1: 1 buena + 1 aprobada → suborden 2 de 1 pieza.
    await producir(s1, 'fundicion', 1, e.a.supervisor);
    const n2 = await crearNovedad(s1, 'fundicion', tipo, 1, e.a.supervisor);
    const s2 = uuidv7();
    await env.DB.batch([
      sentenciaDecidirNovedad(n2, 'aprobada', e.a.admin),
      sentenciaSuborden(n2, 'fundicion', e.a.admin, s2),
    ]);
    await reportar(s1, 'recepcion', 'avance', 1, e.a.coordinador);
    await producir(s2, 'fundicion', 1, e.a.supervisor);
    // El padre no cierra con una suborden abierta.
    await expect(sentenciaCerrar(e.orden).run()).rejects.toThrow(/ORDEN_INCOMPLETA/);
    // La recepción de la hoja y los tres cierres, en orden, en un batch.
    await env.DB.batch([
      sentenciaReporte(valoresReporte(s2, 'recepcion', 'avance', 1, e.a.coordinador)),
      sentenciaCerrar(s2),
      sentenciaCerrar(s1),
      sentenciaCerrar(e.orden),
    ]);
    const estados = await env.DB.prepare(
      'SELECT id, estado FROM mfg_orders WHERE raiz_id = ? ORDER BY id',
    )
      .bind(e.orden)
      .all<{ estado: string }>();
    expect(estados.results.map((r) => r.estado)).toEqual(['cerrada', 'cerrada', 'cerrada']);
  });
});

describe('asignaciones a órdenes de compra (ADR 0037; AR-07)', () => {
  async function recibida(cantidad: number) {
    const e = await crearEscena({ cantidad, ruta: 'fundicion' });
    await completarRuta(e.orden, 'fundicion', cantidad, e.a.supervisor, e.a.coordinador);
    return e;
  }

  it('asignado ≤ recibido de la orden y ≤ cantidad de la línea', async () => {
    const e = await recibida(100);
    const { linea } = await crearCompra(e.producto.id, e.a.coordinador, 80);
    const otra = await crearCompra(e.producto.id, e.a.coordinador, 500);
    await expect(sentenciaAsignacion(linea, e.orden, 81, e.a.coordinador).run()).rejects.toThrow(
      /ASIGNACION_EXCEDE_LINEA/,
    );
    await sentenciaAsignacion(linea, e.orden, 80, e.a.coordinador).run();
    await expect(
      sentenciaAsignacion(otra.linea, e.orden, 21, e.a.coordinador).run(),
    ).rejects.toThrow(/ASIGNACION_EXCEDE_RECIBIDO/);
    await sentenciaAsignacion(otra.linea, e.orden, 20, e.a.coordinador).run();
  });

  it('carrera: dos asignaciones del mismo lote sobre el mismo estado; la segunda no cabe', async () => {
    const e = await recibida(50);
    const a = await crearCompra(e.producto.id, e.a.coordinador, 100);
    const b = await crearCompra(e.producto.id, e.a.coordinador, 100);
    const plan1 = [sentenciaAsignacion(a.linea, e.orden, 30, e.a.coordinador)];
    const plan2 = [sentenciaAsignacion(b.linea, e.orden, 30, e.a.coordinador)];
    await env.DB.batch(plan1);
    await expect(env.DB.batch(plan2)).rejects.toThrow(/ASIGNACION_EXCEDE_RECIBIDO/);
    // Dos en el mismo batch también se suman.
    await expect(
      env.DB.batch([
        sentenciaAsignacion(b.linea, e.orden, 10, e.a.coordinador),
        sentenciaAsignacion(b.linea, e.orden, 11, e.a.coordinador),
      ]),
    ).rejects.toThrow(/ASIGNACION_EXCEDE_RECIBIDO/);
    expect(
      await fila('SELECT sum(cantidad) AS s FROM po_allocations WHERE order_id = ?', e.orden),
    ).toEqual({ s: 30 });
  });

  it('AR-07: corregir a la baja lo recibido por debajo de lo asignado se rechaza', async () => {
    const e = await recibida(40);
    const { linea } = await crearCompra(e.producto.id, e.a.coordinador, 100);
    await sentenciaAsignacion(linea, e.orden, 35, e.a.coordinador).run();
    const recepcion = await fila<{ id: string }>(
      "SELECT id FROM stage_reports WHERE order_id = ? AND etapa = 'recepcion'",
      e.orden,
    );
    await expect(
      corregir({
        entidad: 'stage_reports',
        entidad_id: recepcion?.id ?? '',
        campo: 'buenas',
        valor_anterior: '40',
        valor_nuevo: '30',
        corregido_por: e.a.admin,
        order_id: e.orden,
      }),
    ).rejects.toThrow(/ASIGNACION_EXCEDE_RECIBIDO/);
    await corregir({
      entidad: 'stage_reports',
      entidad_id: recepcion?.id ?? '',
      campo: 'buenas',
      valor_anterior: '40',
      valor_nuevo: '36',
      corregido_por: e.a.admin,
      order_id: e.orden,
    });
  });

  it('corregir una línea por debajo de lo asignado se rechaza; una asignación se anula a 0', async () => {
    const e = await recibida(40);
    const { linea } = await crearCompra(e.producto.id, e.a.coordinador, 100);
    const asignacion = uuidv7();
    await sentenciaAsignacion(linea, e.orden, 30, e.a.coordinador, asignacion).run();
    await expect(
      corregir({
        entidad: 'purchase_order_lines',
        entidad_id: linea,
        campo: 'cantidad',
        valor_anterior: '100',
        valor_nuevo: '29',
        corregido_por: e.a.admin,
        order_id: null,
      }),
    ).rejects.toThrow(/ASIGNACION_EXCEDE_LINEA/);
    await corregir({
      entidad: 'po_allocations',
      entidad_id: asignacion,
      campo: 'cantidad',
      valor_anterior: '30',
      valor_nuevo: '0',
      corregido_por: e.a.admin,
      order_id: e.orden,
    });
    expect(await fila('SELECT cantidad FROM po_allocations WHERE id = ?', asignacion)).toEqual({
      cantidad: 0,
    });
    await expect(
      ejecutar('UPDATE po_allocations SET cantidad = 5 WHERE id = ?', asignacion),
    ).rejects.toThrow(/solo cambia por corrección/);
  });
});

describe('correcciones del administrador (ADR 0037; AR-06, AR-09)', () => {
  it('solo un admin activo; el valor anterior debe ser el actual (CORRECCION_DESACTUALIZADA)', async () => {
    const e = await crearEscena({ cantidad: 100 });
    const base = {
      entidad: 'mfg_orders',
      entidad_id: e.orden,
      campo: 'cantidad',
      valor_anterior: '100',
      valor_nuevo: '120',
      order_id: e.orden,
    };
    await expect(corregir({ ...base, corregido_por: e.a.coordinador })).rejects.toThrow(
      /PERMISO_DENEGADO/,
    );
    await expect(
      corregir({ ...base, valor_anterior: '99', corregido_por: e.a.admin }),
    ).rejects.toThrow(/CORRECCION_DESACTUALIZADA/);
    // Carrera: dos correcciones sobre el mismo valor anterior; la segunda queda desactualizada.
    const c1 = sentenciaCorreccion({ ...base, corregido_por: e.a.admin });
    const c2 = sentenciaCorreccion({ ...base, valor_nuevo: '130', corregido_por: e.a.admin2 });
    await env.DB.batch([c1]);
    await expect(env.DB.batch([c2])).rejects.toThrow(/CORRECCION_DESACTUALIZADA/);
    expect(await fila('SELECT cantidad, version FROM mfg_orders WHERE id = ?', e.orden)).toEqual({
      cantidad: 120,
      version: 2,
    });
  });

  it('valores nuevos inválidos y orden incoherente se rechazan', async () => {
    const e = await crearEscena({ cantidad: 100 });
    const base = {
      entidad: 'mfg_orders',
      entidad_id: e.orden,
      campo: 'cantidad',
      valor_anterior: '100',
      corregido_por: e.a.admin,
      order_id: e.orden,
    };
    for (const valor_nuevo of ['9.5', 'diez', '0', '-3', '010', '']) {
      await expect(corregir({ ...base, valor_nuevo }), valor_nuevo).rejects.toThrow(
        /CORRECCION_INVALIDA|corrections_valores_distintos/,
      );
    }
    await expect(
      corregir({
        ...base,
        campo: 'fecha_entrega',
        valor_anterior: '2026-12-15',
        valor_nuevo: '2026-02-30',
      }),
    ).rejects.toThrow(/CORRECCION_INVALIDA/);
    await expect(corregir({ ...base, valor_nuevo: '50', order_id: null })).rejects.toThrow(
      /CORRECCION_INVALIDA/,
    );
    await expect(corregir({ ...base, campo: 'ruta', valor_nuevo: 'fundicion' })).rejects.toThrow(
      /CORRECCION_INVALIDA|corrections_campo_valido/,
    );
  });

  it('bajar la cantidad por debajo de lo ya producido viola la conservación', async () => {
    const e = await crearEscena({ cantidad: 100 });
    await producir(e.orden, 'fundicion', 80, e.a.supervisor);
    await expect(
      corregir({
        entidad: 'mfg_orders',
        entidad_id: e.orden,
        campo: 'cantidad',
        valor_anterior: '100',
        valor_nuevo: '79',
        corregido_por: e.a.admin,
        order_id: e.orden,
      }),
    ).rejects.toThrow(/CONSERVACION_ETAPA/);
    // Corregir las buenas de una etapa por debajo de lo que ya usó la siguiente, también.
    await producir(e.orden, 'mecanizado', 70, e.a.supervisor);
    const avance = await fila<{ id: string }>(
      "SELECT id FROM stage_reports WHERE order_id = ? AND etapa = 'fundicion' AND tipo = 'avance'",
      e.orden,
    );
    await expect(
      corregir({
        entidad: 'stage_reports',
        entidad_id: avance?.id ?? '',
        campo: 'buenas',
        valor_anterior: '80',
        valor_nuevo: '60',
        corregido_por: e.a.admin,
        order_id: e.orden,
      }),
    ).rejects.toThrow(/CONSERVACION_ETAPA/);
  });

  it('AR-06: un cambio directo o la reutilización de una corrección vieja se rechazan', async () => {
    const e = await crearEscena({ cantidad: 100 });
    await expect(
      ejecutar('UPDATE mfg_orders SET cantidad = 90, version = version + 1 WHERE id = ?', e.orden),
    ).rejects.toThrow(/solo cambian por corrección/);
    const c1 = await corregir({
      entidad: 'mfg_orders',
      entidad_id: e.orden,
      campo: 'cantidad',
      valor_anterior: '100',
      valor_nuevo: '90',
      corregido_por: e.a.admin,
      order_id: e.orden,
    });
    await corregir({
      entidad: 'mfg_orders',
      entidad_id: e.orden,
      campo: 'cantidad',
      valor_anterior: '90',
      valor_nuevo: '100',
      corregido_por: e.a.admin,
      order_id: e.orden,
    });
    // Volver a aplicar c1 (100 → 90) a mano: ya no es la última corrección de la orden.
    await expect(
      ejecutar(
        'UPDATE mfg_orders SET cantidad = 90, correccion_id = ?, version = version + 1 WHERE id = ?',
        c1,
        e.orden,
      ),
    ).rejects.toThrow(/solo cambian por corrección/);
    await expect(
      ejecutar("UPDATE corrections SET motivo = 'otro motivo' WHERE id = ?", c1),
    ).rejects.toThrow(/una corrección es inmutable/);
  });

  it('AR-09: el admin pasa una novedad rechazada a corregida con cantidad 0 y libera sus piezas', async () => {
    const e = await crearEscena({ cantidad: 100 });
    const tipo = await crearTipo(e.a.supervisor);
    await producir(e.orden, 'fundicion', 90, e.a.supervisor);
    const n = await crearNovedad(e.orden, 'fundicion', tipo, 10, e.a.supervisor);
    const base = {
      entidad: 'stage_incidents',
      entidad_id: n,
      campo: 'estado',
      valor_anterior: 'rechazada',
      valor_nuevo: 'corregida',
      corregido_por: e.a.admin,
      order_id: e.orden,
    };
    // Pendiente: el valor anterior no es el actual.
    await expect(corregir(base)).rejects.toThrow(/CORRECCION_DESACTUALIZADA/);
    await sentenciaDecidirNovedad(n, 'rechazada', e.a.admin).run();
    await corregir(base);
    expect(await fila('SELECT estado, cantidad FROM stage_incidents WHERE id = ?', n)).toEqual({
      estado: 'corregida',
      cantidad: 0,
    });
    expect((await saldo(e.orden, 'fundicion'))?.en_proceso).toBe(10);
    // La cantidad de una novedad aprobada ya no se corrige.
    const otra = await crearNovedad(e.orden, 'fundicion', tipo, 5, e.a.supervisor);
    await sentenciaDecidirNovedad(otra, 'aprobada', e.a.admin).run();
    await expect(
      corregir({
        ...base,
        entidad_id: otra,
        campo: 'cantidad',
        valor_anterior: '5',
        valor_nuevo: '3',
      }),
    ).rejects.toThrow(/CORRECCION_DESACTUALIZADA/);
  });

  it('con la orden cerrada no se corrige (ADR 0036)', async () => {
    const e = await crearEscena({ cantidad: 5, ruta: 'fundicion' });
    await completarRuta(e.orden, 'fundicion', 5, e.a.supervisor, e.a.coordinador);
    await sentenciaCerrar(e.orden).run();
    await expect(
      corregir({
        entidad: 'mfg_orders',
        entidad_id: e.orden,
        campo: 'fecha_entrega',
        valor_anterior: '2026-12-15',
        valor_nuevo: '2026-12-20',
        corregido_por: e.a.admin,
        order_id: e.orden,
      }),
    ).rejects.toThrow(/ORDEN_CERRADA/);
  });
});

describe('traducción de los RAISE de la v2 (errores-d1)', () => {
  it('un mensaje que es un código conocido se traduce a ese código; uno aún desconocido, a CONFLICTO', async () => {
    const e = await crearEscena({ cantidad: 10 });
    const permiso = await errorDe(() =>
      corregir({
        entidad: 'mfg_orders',
        entidad_id: e.orden,
        campo: 'cantidad',
        valor_anterior: '10',
        valor_nuevo: '12',
        corregido_por: e.a.supervisor,
        order_id: e.orden,
      }),
    );
    expect(traducirErrorD1(permiso)?.code).toBe('PERMISO_DENEGADO');
    const conservacion = await errorDe(() => producir(e.orden, 'fundicion', 11, e.a.supervisor));
    // F1.3 agregó CONSERVACION_ETAPA a los códigos de shared: ya no cae en CONFLICTO.
    expect(traducirErrorD1(conservacion)?.code).toBe('CONSERVACION_ETAPA');
  });
});

describe('cierre y novedades aprobadas sin suborden (revisión de esquema E-01)', () => {
  it('una novedad aprobada con piezas sin su suborden impide el cierre', async () => {
    const e = await crearEscena({ cantidad: 10, ruta: 'fundicion' });
    await producir(e.orden, 'fundicion', 9, e.a.supervisor);
    await reportar(e.orden, 'recepcion', 'avance', 9, e.a.coordinador);
    const tipo = await crearTipo(e.a.supervisor);
    const novedad = await crearNovedad(e.orden, 'fundicion', tipo, 1, e.a.supervisor);
    await sentenciaDecidirNovedad(novedad, 'aprobada', e.a.admin).run();
    // Cuentas completas (9 recibidas + 1 aprobada), pero nadie repone la pieza aprobada.
    await expect(sentenciaCerrar(e.orden).run()).rejects.toThrow(/ORDEN_INCOMPLETA/);
    // Con su suborden (y la suborden cerrada), el cierre del padre procede.
    const suborden = uuidv7();
    await env.DB.batch([sentenciaSuborden(novedad, 'fundicion', e.a.admin, suborden)]);
    await producir(suborden, 'fundicion', 1, e.a.supervisor);
    await env.DB.batch([
      sentenciaReporte(valoresReporte(suborden, 'recepcion', 'avance', 1, e.a.coordinador)),
      sentenciaCerrar(suborden),
      sentenciaCerrar(e.orden),
    ]);
    const padre = await fila<{ estado: string }>(
      'SELECT estado FROM mfg_orders WHERE id = ?',
      e.orden,
    );
    expect(padre!.estado).toBe('cerrada');
  });
});
