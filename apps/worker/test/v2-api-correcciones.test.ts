// F2.6: correcciones auditadas del administrador (R11).
import { type DetalleOrdenCompra, uuidv7 } from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { api, auditoriaDesde, esperarError, json, ultimoSeq } from './fase2-helpers';
import {
  type Actores,
  asignar,
  crearActores,
  detalle,
  nuevaLinea,
  nuevaOrden,
  nuevoProducto,
  producir,
  recibir,
  reportar,
} from './v2-helpers';

let a: Actores;

beforeAll(async () => {
  a = await crearActores();
});

function corregir(
  entidad: string,
  entidadId: string,
  campo: string,
  anterior: string,
  nuevo: string,
  token = a.admin.token,
) {
  return api('/corrections', {
    token,
    body: {
      entidad,
      entidad_id: entidadId,
      campo,
      valor_anterior: anterior,
      valor_nuevo: nuevo,
      motivo: 'Error de digitación confirmado en planta',
    },
  });
}

async function filasCorrecciones(entidadId: string): Promise<number> {
  const f = await env.DB.prepare('SELECT count(*) AS n FROM corrections WHERE entidad_id = ?')
    .bind(entidadId)
    .first<{ n: number }>();
  return f?.n ?? 0;
}

describe('corregir', () => {
  it('la cantidad de una orden: aplica, audita (corrección y dato) y queda listada', async () => {
    const o = await nuevaOrden(a, 100);
    const seq = await ultimoSeq();
    const r = await corregir('mfg_orders', o.id, 'cantidad', '100', '80');
    expect(r.status).toBe(201);
    expect(await r.json()).toMatchObject({
      corregido_por: a.admin.usuario.id,
      valor_anterior: '100',
      valor_nuevo: '80',
      order_id: o.id,
    });
    const d = await detalle(a, o.id);
    expect(d.orden).toMatchObject({ cantidad: 80, version: 2 });
    expect(d.correcciones).toHaveLength(1);
    expect(d.saldos[0]).toMatchObject({ entradas: 80 });
    const filas = await auditoriaDesde(seq);
    expect(filas.map((f) => [f.entidad, f.accion, f.order_id])).toEqual([
      ['corrections', 'correccion.crear', o.id],
      ['mfg_orders', 'correccion.aplicada', o.id],
    ]);
    expect(json(filas[1]!.datos_antes)).toEqual({ cantidad: 100 });
    expect(json(filas[1]!.datos_despues)).toEqual({ cantidad: 80 });
    const lista = await (
      await api(`/corrections?orden=${o.id}`, { token: a.coordinador.token })
    ).json<{ correcciones: unknown[] }>();
    expect(lista.correcciones).toHaveLength(1);
  });

  it('la fecha de entrega se corrige; una fecha imposible → 400', async () => {
    const o = await nuevaOrden(a, 10);
    expect(
      (await corregir('mfg_orders', o.id, 'fecha_entrega', '2027-07-31', '2027-08-15')).status,
    ).toBe(201);
    expect((await detalle(a, o.id)).orden.fecha_entrega).toBe('2027-08-15');
    const mala = await corregir('mfg_orders', o.id, 'fecha_entrega', '2027-08-15', '2027-02-30');
    expect(mala.status).toBe(400);
  });

  it('no se corrige por debajo de lo que la conservación permite y no queda nada escrito', async () => {
    const o = await nuevaOrden(a, 100);
    await producir(a, o.id, 'fundicion', 100);
    const seq = await ultimoSeq();
    await esperarError(
      await corregir('mfg_orders', o.id, 'cantidad', '100', '90'),
      409,
      'CONSERVACION_ETAPA',
    );
    expect(await filasCorrecciones(o.id)).toBe(0);
    expect(await auditoriaDesde(seq)).toHaveLength(0);
    expect((await detalle(a, o.id)).orden.cantidad).toBe(100);
  });

  it('valor anterior desactualizado → 409; dos correcciones con el mismo anterior: gana una', async () => {
    const o = await nuevaOrden(a, 100);
    await esperarError(
      await corregir('mfg_orders', o.id, 'cantidad', '99', '80'),
      409,
      'CORRECCION_DESACTUALIZADA',
    );
    const resultados = await Promise.all([
      corregir('mfg_orders', o.id, 'cantidad', '100', '70'),
      corregir('mfg_orders', o.id, 'cantidad', '100', '60'),
    ]);
    expect(resultados.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await filasCorrecciones(o.id)).toBe(1);
  });

  it('las buenas de un reporte: baja las piezas de la etapa; no puede dejar menos que lo asignado', async () => {
    const p = await nuevoProducto(a);
    const o = await nuevaOrden(a, 100, 'fundicion', p);
    const reporteId = await producir(a, o.id, 'fundicion', 100);
    expect((await corregir('stage_reports', reporteId, 'buenas', '100', '90')).status).toBe(201);
    expect((await detalle(a, o.id)).saldos[0]).toMatchObject({ buenas: 90, en_proceso: 10 });
    const recepcionId = await recibir(a, o.id, 80);
    const linea = await nuevaLinea(a, p, 100);
    expect((await asignar(a, linea, o.id, 70)).status).toBe(201);
    await esperarError(
      await corregir('stage_reports', recepcionId, 'buenas', '80', '60'),
      409,
      'ASIGNACION_EXCEDE_RECIBIDO',
    );
    expect((await corregir('stage_reports', recepcionId, 'buenas', '80', '75')).status).toBe(201);
  });

  it('la cantidad de una novedad pendiente; una ya aprobada no se corrige por aquí', async () => {
    const o = await nuevaOrden(a, 100);
    await reportar(a, o.id, { etapa: 'fundicion', tipo: 'inicio' });
    const inc = uuidv7();
    await reportar(a, o.id, {
      etapa: 'fundicion',
      tipo: 'avance',
      buenas: 80,
      novedad: { id: inc, tipo_id: a.tipo.id, cantidad: 20, descripcion: 'Rebaba', fotos: [] },
    });
    expect((await corregir('stage_incidents', inc, 'cantidad', '20', '15')).status).toBe(201);
    expect((await detalle(a, o.id)).saldos[0]).toMatchObject({ detenidas: 15 });
    const v = (await detalle(a, o.id)).novedades[0]!.version;
    await api(`/stage-incidents/${inc}/approve`, { token: a.admin.token, body: { version: v } });
    await esperarError(
      await corregir('stage_incidents', inc, 'cantidad', '15', '10'),
      409,
      'CORRECCION_DESACTUALIZADA',
    );
  });

  it('liberar una rechazada (AR-09) y corregir la cantidad de la orden cierra la orden sola', async () => {
    const o = await nuevaOrden(a, 10);
    await reportar(a, o.id, { etapa: 'fundicion', tipo: 'inicio' });
    const inc = uuidv7();
    await reportar(a, o.id, {
      etapa: 'fundicion',
      tipo: 'avance',
      buenas: 8,
      fin: true,
      novedad: { id: inc, tipo_id: a.tipo.id, cantidad: 2, descripcion: 'Se perdieron', fotos: [] },
    });
    const v = (await detalle(a, o.id)).novedades[0]!.version;
    await api(`/stage-incidents/${inc}/reject`, {
      token: a.admin.token,
      body: { version: v, motivo: 'No hay evidencia de la pérdida' },
    });
    await recibir(a, o.id, 8);
    expect(
      (await corregir('stage_incidents', inc, 'estado', 'rechazada', 'corregida')).status,
    ).toBe(201);
    let d = await detalle(a, o.id);
    expect(d.novedades[0]).toMatchObject({ estado: 'corregida', cantidad: 0 });
    // Aún faltan 2 piezas en la cuenta de la orden: el admin la ajusta y la orden cierra sola.
    expect(d.orden.estado).toBe('abierta');
    const seq = await ultimoSeq();
    expect((await corregir('mfg_orders', o.id, 'cantidad', '10', '8')).status).toBe(201);
    d = await detalle(a, o.id);
    expect(d.orden).toMatchObject({ cantidad: 8, estado: 'cerrada' });
    expect((await auditoriaDesde(seq)).map((f) => f.accion)).toEqual([
      'correccion.crear',
      'correccion.aplicada',
      'orden_produccion.cerrar',
    ]);
    // Cerrada: ya no se corrige.
    await esperarError(
      await corregir('mfg_orders', o.id, 'cantidad', '8', '7'),
      409,
      'ORDEN_CERRADA',
    );
  });

  it('líneas de compra y asignaciones: respetan lo asignado y lo recibido', async () => {
    const p = await nuevoProducto(a);
    const o = await nuevaOrden(a, 50, 'fundicion', p);
    await producir(a, o.id, 'fundicion', 50);
    await recibir(a, o.id, 50);
    const linea = await nuevaLinea(a, p, 60);
    const asignacion = await (await asignar(a, linea, o.id, 45)).json<{ id: string }>();
    await esperarError(
      await corregir('purchase_order_lines', linea, 'cantidad', '60', '40'),
      409,
      'ASIGNACION_EXCEDE_LINEA',
    );
    expect((await corregir('purchase_order_lines', linea, 'cantidad', '60', '45')).status).toBe(
      201,
    );
    expect((await corregir('po_allocations', asignacion.id, 'cantidad', '45', '30')).status).toBe(
      201,
    );
    const oc = await env.DB.prepare(
      'SELECT purchase_order_id AS id FROM purchase_order_lines WHERE id = ?',
    )
      .bind(linea)
      .first<{ id: string }>();
    const d = await (
      await api(`/purchase-orders/${oc!.id}`, { token: a.admin.token })
    ).json<DetalleOrdenCompra>();
    expect(d.lineas[0]).toMatchObject({ cantidad: 45, asignado: 30 });
  });
});

describe('permisos y validación', () => {
  it('solo el admin corrige; el supervisor no ve las correcciones', async () => {
    const o = await nuevaOrden(a, 10);
    for (const s of [a.supervisor, a.coordinador]) {
      await esperarError(
        await corregir('mfg_orders', o.id, 'cantidad', '10', '9', s.token),
        403,
        'PERMISO_DENEGADO',
      );
    }
    await esperarError(
      await api('/corrections', { token: a.supervisor.token }),
      403,
      'PERMISO_DENEGADO',
    );
    expect((await api('/corrections', { token: a.admin.token })).status).toBe(200);
  });

  it('datos no corregibles, valores iguales o entidad inexistente', async () => {
    const o = await nuevaOrden(a, 10);
    expect((await corregir('mfg_orders', o.id, 'codigo', 'a', 'b')).status).toBe(400);
    expect((await corregir('mfg_orders', o.id, 'cantidad', '10', '10')).status).toBe(400);
    expect((await corregir('products', o.id, 'cantidad', '1', '2')).status).toBe(400);
    await esperarError(
      await corregir('mfg_orders', uuidv7(), 'cantidad', '10', '9'),
      404,
      'NO_ENCONTRADO',
    );
  });
});
