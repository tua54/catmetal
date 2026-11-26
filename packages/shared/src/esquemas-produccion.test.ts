import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  ESTADOS_ORDEN_COMPRA,
  ID_TIPO_NOVEDAD_DIFERENCIA_RECEPCION,
  MAX_FILAS_IMPORTACION,
} from './dominio';
import {
  corregirNovedadEtapaMutacionSchema,
  crearNovedadEtapaSchema,
  mutacionSchema,
  reportarEtapaSchema,
  resultadoMutacionSchema,
  syncPullResponseSchema,
  syncPullResponseToleranteSchema,
  syncPushResponseSchema,
  syncPushResponseToleranteSchema,
} from './esquemas';
import {
  adjuntarPdfOrdenCompraSchema,
  aprobarNovedadEtapaSchema,
  asignarResponsableSchema,
  crearAsignacionSchema,
  crearCorreccionSchema,
  crearImportacionSchema,
  crearOrdenCompraSchema,
  crearOrdenProduccionSchema,
  crearProductoSchema,
  crearTipoNovedadSchema,
  detalleImportacionSchema,
  detalleOrdenCompraSchema,
  detalleOrdenProduccionSchema,
  editarProductoSchema,
  editarTipoNovedadSchema,
  indicadoresQuerySchema,
  listarNovedadesEtapaQuerySchema,
  listarOrdenesCompraQuerySchema,
  listarOrdenesProduccionQuerySchema,
  listarProductosQuerySchema,
  rechazarNovedadEtapaSchema,
  registrarRecepcionSchema,
  tableroPlantaSchema,
} from './esquemas-produccion';
import { uuidv7 } from './uuid';

function valido(schema: z.ZodType, valor: unknown): unknown {
  const r = schema.safeParse(valor);
  expect(r.success, JSON.stringify(r.error?.issues)).toBe(true);
  return r.data;
}

function invalido(schema: z.ZodType, valor: unknown): string[] {
  const r = schema.safeParse(valor);
  expect(r.success).toBe(false);
  return (r.error?.issues ?? []).map((i) => i.path.join('.'));
}

const ahora = '2026-11-19T10:00:00.000Z';
const foto = () => ({
  id: uuidv7(),
  mime: 'image/jpeg',
  tamano_bytes: 1000,
  sha256: 'a'.repeat(64),
});
const novedad = (cantidad = 3) => ({
  id: uuidv7(),
  tipo_id: uuidv7(),
  cantidad,
  descripcion: 'Poros en la superficie',
  fotos: [foto()],
});

describe('mutaciones de planta v2 (ADR 0034, enmendado por 0038)', () => {
  const orden = uuidv7();

  it('etapa.reportar: inicio sin cantidades y avance con buenas, fin y novedad', () => {
    const inicio = {
      mutation_id: uuidv7(),
      client_created_at: ahora,
      tipo: 'etapa.reportar',
      payload: {
        id: uuidv7(),
        order_id: orden,
        etapa: 'fundicion',
        tipo: 'inicio',
        client_created_at: ahora,
      },
    };
    expect(valido(mutacionSchema, inicio)).toMatchObject({ payload: { buenas: 0, fin: false } });
    const avance = {
      ...inicio,
      payload: {
        ...inicio.payload,
        id: uuidv7(),
        tipo: 'avance',
        buenas: 90,
        fin: true,
        novedad: novedad(10),
      },
    };
    valido(mutacionSchema, avance);
    // Un avance con 0 buenas y solo rechazadas también es válido (todo salió malo).
    valido(mutacionSchema, { ...avance, payload: { ...avance.payload, buenas: 0 } });
  });

  it('etapa.reportar rechaza inicio con piezas, recepción, piezas no enteras e ids repetidos', () => {
    const base = {
      id: uuidv7(),
      order_id: orden,
      etapa: 'mecanizado',
      tipo: 'inicio',
      client_created_at: ahora,
    };
    const mut = (payload: object) => ({
      mutation_id: uuidv7(),
      client_created_at: ahora,
      tipo: 'etapa.reportar',
      payload,
    });
    expect(invalido(mutacionSchema, mut({ ...base, buenas: 5 }))).toContain('payload.tipo');
    expect(invalido(mutacionSchema, mut({ ...base, fin: true }))).toContain('payload.tipo');
    invalido(mutacionSchema, mut({ ...base, novedad: novedad() }));
    // La recepción no se reporta con produccion.reportar (AR-12): tiene su propio endpoint.
    expect(invalido(mutacionSchema, mut({ ...base, etapa: 'recepcion' }))).toContain(
      'payload.etapa',
    );
    const avance = { ...base, tipo: 'avance' };
    invalido(mutacionSchema, mut({ ...avance, buenas: 1.5 }));
    invalido(mutacionSchema, mut({ ...avance, buenas: -1 }));
    invalido(mutacionSchema, mut({ ...avance, order_id: undefined }));
    expect(
      invalido(mutacionSchema, mut({ ...avance, novedad: { ...novedad(), id: base.id } })),
    ).toContain('payload.novedad.id');
    const f = foto();
    invalido(mutacionSchema, mut({ ...avance, novedad: { ...novedad(), fotos: [f, f] } }));
    invalido(
      mutacionSchema,
      mut({ ...avance, novedad: { ...novedad(), fotos: Array.from({ length: 6 }, foto) } }),
    );
  });

  it('novedad_etapa.crear acepta cualquier etapa (el permiso lo decide el servidor) y cantidad 0', () => {
    const payload = {
      ...novedad(0),
      order_id: orden,
      etapa: 'recepcion',
      client_created_at: ahora,
    };
    valido(mutacionSchema, {
      mutation_id: uuidv7(),
      client_created_at: ahora,
      tipo: 'novedad_etapa.crear',
      payload,
    });
    // Sin foto también es válida (AR-10: FOTO_OBLIGATORIA es solo de la interfaz).
    valido(crearNovedadEtapaSchema, { ...payload, fotos: [] });
    invalido(crearNovedadEtapaSchema, { ...payload, descripcion: '   ' });
    invalido(crearNovedadEtapaSchema, { ...payload, descripcion: 'x'.repeat(501) });
    invalido(crearNovedadEtapaSchema, { ...payload, tipo_id: 'tipo' });
  });

  it('el id fijo del tipo de sistema es un UUID v7 válido para tipo_id', () => {
    valido(crearNovedadEtapaSchema, {
      ...novedad(2),
      tipo_id: ID_TIPO_NOVEDAD_DIFERENCIA_RECEPCION,
      etapa: 'recepcion',
      client_created_at: ahora,
    });
  });

  it('novedad_etapa.corregir exige corrige_a distinto del id nuevo', () => {
    const payload = { ...novedad(2), corrige_a: uuidv7(), client_created_at: ahora };
    valido(mutacionSchema, {
      mutation_id: uuidv7(),
      client_created_at: ahora,
      tipo: 'novedad_etapa.corregir',
      payload,
    });
    expect(
      invalido(corregirNovedadEtapaMutacionSchema, { ...payload, corrige_a: payload.id }),
    ).toContain('corrige_a');
  });

  it('las variantes REST no llevan la orden (va en la ruta)', () => {
    const r = valido(reportarEtapaSchema, {
      id: uuidv7(),
      etapa: 'alistamiento',
      tipo: 'avance',
      buenas: 4,
      order_id: orden,
      client_created_at: '2026-11-19T10:00:00Z',
    }) as Record<string, unknown>;
    expect(r).not.toHaveProperty('order_id');
    expect(r.client_created_at).toBe('2026-11-19T10:00:00.000Z');
  });
});

describe('lectura tolerante de push y pull (ADR 0038, AR-11)', () => {
  it('push: resultado desconocido → rechazada; code desconocido → se descarta', () => {
    const respuesta = {
      resultados: [
        { indice: 0, mutation_id: uuidv7(), resultado: 'aplicada' },
        { indice: 1, resultado: 'diferida', code: 'CODIGO_FUTURO', message: 'Nuevo' },
        { indice: 2, resultado: 'rechazada', code: 'CONSERVACION_ETAPA', message: 'm' },
        { indice: 3, mutation_id: 'x', resultado: 'conflicto', servidor: 'raro' },
      ],
    };
    // El esquema estricto falla con el lote entero…
    expect(syncPushResponseSchema.safeParse(respuesta).success).toBe(false);
    // …el tolerante lo lee.
    const r = syncPushResponseToleranteSchema.parse(respuesta);
    expect(r.resultados[1]).toEqual({
      indice: 1,
      resultado: 'rechazada',
      code: undefined,
      message: 'Nuevo',
    });
    expect(r.resultados[2]?.code).toBe('CONSERVACION_ETAPA');
    expect(r.resultados[3]).toMatchObject({ mutation_id: undefined, servidor: undefined });
    // Lo que lee el tolerante cumple el esquema estricto de salida.
    for (const resultado of r.resultados) {
      expect(resultadoMutacionSchema.safeParse(resultado).success).toBe(true);
    }
    // Sin índice no hay a qué mutación aplicarlo: sigue fallando.
    expect(
      syncPushResponseToleranteSchema.safeParse({ resultados: [{ resultado: 'aplicada' }] })
        .success,
    ).toBe(false);
  });

  it('pull: los cambios de tipo desconocido se ignoran; los defectos de forma fallan', () => {
    const cambio = { seq: 5, tipo: 'upsert', entidad: 'materials', id: uuidv7(), datos: {} };
    const respuesta = {
      epoca: 'e1',
      cursor: 9,
      hay_mas: false,
      cambios: [cambio, { seq: 6, tipo: 'fusionar', entidad: 'x', id: 'y', datos: null }],
    };
    expect(syncPullResponseSchema.safeParse(respuesta).success).toBe(false);
    const r = syncPullResponseToleranteSchema.parse(respuesta);
    expect(r.cambios).toEqual([cambio]);
    expect(syncPullResponseSchema.safeParse(r).success).toBe(true);
    expect(
      syncPullResponseToleranteSchema.safeParse({ ...respuesta, cambios: [{ ...cambio, seq: 0 }] })
        .success,
    ).toBe(false);
    expect(
      syncPullResponseToleranteSchema.safeParse({ ...respuesta, cambios: [null] }).success,
    ).toBe(false);
  });
});

describe('contratos REST de la v2 (docs/plan-v2.md)', () => {
  it('productos: código normalizado, peso > 0 o null, ruta habitual opcional', () => {
    expect(
      valido(crearProductoSchema, {
        codigo: ' aaa-xxx-0001 ',
        cliente: 'CLI1',
        descripcion: 'Buje',
        material: 'NA',
      }),
    ).toEqual({
      codigo: 'AAA-XXX-0001',
      cliente: 'CLI1',
      descripcion: 'Buje',
      material: 'NA',
      peso_kg: null,
      ruta_habitual: null,
    });
    invalido(crearProductoSchema, {
      codigo: 'A',
      cliente: 'C',
      descripcion: 'D',
      material: 'M',
      peso_kg: 0,
    });
    invalido(crearProductoSchema, {
      codigo: 'A',
      cliente: 'C',
      descripcion: 'D',
      material: 'M',
      ruta_habitual: 'recepcion',
    });
    valido(editarProductoSchema, { version: 1, activo: false });
    valido(editarProductoSchema, { version: 2, peso_kg: null });
    invalido(editarProductoSchema, { version: 1 });
    invalido(editarProductoSchema, { activo: false });
    expect(valido(listarProductosQuerySchema, { q: 'buje', activo: 'true', limite: '20' })).toEqual(
      {
        q: 'buje',
        activo: true,
        limite: 20,
      },
    );
  });

  it('tipos de novedad', () => {
    expect(valido(crearTipoNovedadSchema, { nombre: 'Poros' })).toEqual({
      nombre: 'Poros',
      exige_foto: false,
    });
    valido(editarTipoNovedadSchema, { version: 1, exige_foto: true });
    invalido(editarTipoNovedadSchema, { version: 1 });
    invalido(crearTipoNovedadSchema, { nombre: 'x'.repeat(81) });
  });

  it('órdenes de producción: código no reservado, piezas enteras > 0, fecha y ruta válidas', () => {
    const orden = {
      codigo: 'OP-2026-001',
      product_id: uuidv7(),
      cantidad: 1000,
      fecha_entrega: '2026-12-15',
      ruta: 'fundicion,mecanizado,alistamiento',
    };
    valido(crearOrdenProduccionSchema, orden);
    invalido(crearOrdenProduccionSchema, { ...orden, codigo: 'OP-2026-001-S1' });
    invalido(crearOrdenProduccionSchema, { ...orden, cantidad: 0 });
    invalido(crearOrdenProduccionSchema, { ...orden, cantidad: 2.5 });
    invalido(crearOrdenProduccionSchema, { ...orden, fecha_entrega: '2026-02-30' });
    invalido(crearOrdenProduccionSchema, { ...orden, fecha_entrega: '15/12/2026' });
    invalido(crearOrdenProduccionSchema, { ...orden, ruta: 'alistamiento,fundicion' });
    expect(
      valido(listarOrdenesProduccionQuerySchema, { estado: 'abierta', raiz: 'false' }),
    ).toEqual({
      estado: 'abierta',
      raiz: false,
    });
    invalido(listarOrdenesProduccionQuerySchema, { estado: 'planeada' });
  });

  it('recepción con la forma de un avance y novedad declarada (AR-01)', () => {
    const base = { id: uuidv7(), recibidas: 95, client_created_at: ahora };
    expect(valido(registrarRecepcionSchema, base)).toMatchObject({ fin: false });
    valido(registrarRecepcionSchema, {
      ...base,
      fin: true,
      novedad: { ...novedad(5), tipo_id: ID_TIPO_NOVEDAD_DIFERENCIA_RECEPCION, fotos: [] },
    });
    valido(registrarRecepcionSchema, { ...base, recibidas: 0, novedad: novedad(5) });
    expect(invalido(registrarRecepcionSchema, { ...base, recibidas: 0 })).toContain('recibidas');
    invalido(registrarRecepcionSchema, { ...base, novedad: { ...novedad(), id: base.id } });
  });

  it('supervisor responsable de la orden (v2.1, A3)', () => {
    const id = uuidv7();
    expect(valido(asignarResponsableSchema, { responsable_id: id, version: 2 })).toEqual({
      responsable_id: id,
      version: 2,
    });
    valido(asignarResponsableSchema, { responsable_id: null, version: 1 });
    invalido(asignarResponsableSchema, { responsable_id: 'no-es-uuid', version: 1 });
    invalido(asignarResponsableSchema, { responsable_id: id });
    const orden = {
      codigo: 'OP-1',
      product_id: uuidv7(),
      cantidad: 5,
      fecha_entrega: '2027-01-01',
      ruta: 'fundicion',
    };
    expect(valido(crearOrdenProduccionSchema, orden)).toMatchObject({ responsable_id: null });
    expect(valido(crearOrdenProduccionSchema, { ...orden, responsable_id: id })).toMatchObject({
      responsable_id: id,
    });
    valido(indicadoresQuerySchema, { responsable: id });
    invalido(indicadoresQuerySchema, { responsable: 'x' });
  });

  it('decisiones del administrador sobre novedades', () => {
    expect(valido(aprobarNovedadEtapaSchema, { version: 1 })).toEqual({
      version: 1,
      reponer_desde_inicio: false,
    });
    valido(aprobarNovedadEtapaSchema, {
      version: 1,
      reponer_desde_inicio: true,
      motivo: 'Lote malo',
    });
    valido(rechazarNovedadEtapaSchema, { version: 3, motivo: 'Faltan datos' });
    invalido(rechazarNovedadEtapaSchema, { version: 3, motivo: 'no' });
    invalido(rechazarNovedadEtapaSchema, { version: 3 });
    expect(valido(listarNovedadesEtapaQuerySchema, { estado: 'pendiente' })).toEqual({
      estado: 'pendiente',
    });
    invalido(listarNovedadesEtapaQuerySchema, { estado: 'abierta' });
  });

  it('órdenes de compra con líneas y PDF declarado; asignaciones', () => {
    const oc = {
      numero: '4500012345',
      cliente: 'CLI1',
      fecha: '2026-11-10',
      lineas: [{ product_id: uuidv7(), descripcion: 'Buje', cantidad: 500 }],
      pdf: { tamano_bytes: 2048, sha256: 'b'.repeat(64) },
    };
    expect(valido(crearOrdenCompraSchema, oc)).toMatchObject({
      fecha_envio: null,
      observaciones: null,
      lineas: [{ unidad: 'und', precio_unitario: null }],
    });
    invalido(crearOrdenCompraSchema, { ...oc, lineas: [] });
    // v2.1 (A6): el PDF es obligatorio, con mensaje claro; se mantienen tipo y tamaño.
    const { pdf: _pdf, ...sinPdf } = oc;
    void _pdf;
    expect(invalido(crearOrdenCompraSchema, sinPdf)).toEqual(['pdf']);
    expect(crearOrdenCompraSchema.safeParse(sinPdf).error?.issues[0]?.message).toBe(
      'Adjunte el PDF de la orden de compra.',
    );
    invalido(crearOrdenCompraSchema, { ...oc, pdf: null });
    invalido(crearOrdenCompraSchema, { ...oc, pdf: { tamano_bytes: 0, sha256: 'b'.repeat(64) } });
    invalido(crearOrdenCompraSchema, { ...oc, pdf: { tamano_bytes: 10, sha256: 'xyz' } });
    valido(adjuntarPdfOrdenCompraSchema, oc.pdf);
    invalido(adjuntarPdfOrdenCompraSchema, {});
    // v2.1 (A5): estados visibles de la orden de compra y filtros de la lista.
    expect(ESTADOS_ORDEN_COMPRA).toEqual(['abierta', 'parcial', 'cerrada']);
    valido(listarOrdenesCompraQuerySchema, { estado: 'parcial', falta_pdf: 'true' });
    invalido(listarOrdenesCompraQuerySchema, { estado: 'cancelada' });
    invalido(crearOrdenCompraSchema, { ...oc, fecha_envio: '2026-11-01' });
    invalido(crearOrdenCompraSchema, {
      ...oc,
      pdf: { tamano_bytes: 11 * 1024 * 1024, sha256: 'b'.repeat(64) },
    });
    valido(crearAsignacionSchema, { line_id: uuidv7(), order_id: uuidv7(), cantidad: 10 });
    invalido(crearAsignacionSchema, { line_id: uuidv7(), order_id: uuidv7(), cantidad: 0 });
  });

  it('correcciones: solo los campos corregibles y valores coherentes con el campo', () => {
    const base = {
      entidad: 'stage_reports',
      entidad_id: uuidv7(),
      campo: 'buenas',
      valor_anterior: '100',
      valor_nuevo: '90',
      motivo: 'Error de digitación',
    };
    valido(crearCorreccionSchema, base);
    expect(invalido(crearCorreccionSchema, { ...base, campo: 'etapa' })).toEqual(['campo']);
    expect(invalido(crearCorreccionSchema, { ...base, valor_nuevo: '-1' })).toEqual([
      'valor_nuevo',
    ]);
    expect(invalido(crearCorreccionSchema, { ...base, valor_anterior: '1.5' })).toEqual([
      'valor_anterior',
    ]);
    expect(invalido(crearCorreccionSchema, { ...base, valor_nuevo: '100' })).toEqual([
      'valor_nuevo',
    ]);
    invalido(crearCorreccionSchema, { ...base, motivo: 'mal' });
    // La cantidad de una orden no baja a 0; una asignación sí (0 la anula).
    invalido(crearCorreccionSchema, {
      ...base,
      entidad: 'mfg_orders',
      campo: 'cantidad',
      valor_nuevo: '0',
    });
    valido(crearCorreccionSchema, {
      ...base,
      entidad: 'po_allocations',
      campo: 'cantidad',
      valor_nuevo: '0',
    });
    valido(crearCorreccionSchema, {
      ...base,
      entidad: 'mfg_orders',
      campo: 'fecha_entrega',
      valor_anterior: '2026-12-01',
      valor_nuevo: '2026-12-15',
    });
    invalido(crearCorreccionSchema, {
      ...base,
      entidad: 'mfg_orders',
      campo: 'fecha_entrega',
      valor_anterior: '2026-12-01',
      valor_nuevo: 'mañana',
    });
    // AR-09: la única transición de estado corregible es rechazada → corregida.
    valido(crearCorreccionSchema, {
      ...base,
      entidad: 'stage_incidents',
      campo: 'estado',
      valor_anterior: 'rechazada',
      valor_nuevo: 'corregida',
    });
    invalido(crearCorreccionSchema, {
      ...base,
      entidad: 'stage_incidents',
      campo: 'estado',
      valor_anterior: 'pendiente',
      valor_nuevo: 'aprobada',
    });
  });

  it('importación: filas crudas (el servidor clasifica) y tope de filas', () => {
    const fila = {
      numero_fila: 2,
      codigo: 'aaa-1',
      cliente: 'CLI1',
      descripcion: 'Buje',
      material: 'NA',
      peso: '1,5',
    };
    valido(crearImportacionSchema, { nombre_archivo: 'productos.xlsx', filas: [fila] });
    valido(crearImportacionSchema, {
      nombre_archivo: 'p.csv',
      filas: [{ ...fila, peso: 2, codigo: null }],
    });
    invalido(crearImportacionSchema, { nombre_archivo: 'p.csv', filas: [] });
    invalido(crearImportacionSchema, { nombre_archivo: 'p.csv', filas: [fila, fila] });
    const muchas = Array.from({ length: MAX_FILAS_IMPORTACION + 1 }, (_, i) => ({
      ...fila,
      numero_fila: i + 2,
    }));
    invalido(crearImportacionSchema, { nombre_archivo: 'p.csv', filas: muchas });
  });

  it('indicadores: rango de días coherente', () => {
    valido(indicadoresQuerySchema, { desde: '2026-11-01', hasta: '2026-11-30' });
    valido(indicadoresQuerySchema, {});
    expect(invalido(indicadoresQuerySchema, { desde: '2026-12-01', hasta: '2026-11-30' })).toEqual([
      'desde',
    ]);
  });
});

describe('salidas de la API v2', () => {
  const ts = { created_at: ahora, updated_at: ahora };
  const orden = {
    id: uuidv7(),
    codigo: 'OP-1',
    product_id: uuidv7(),
    producto_codigo: 'AAA-1',
    producto_cliente: 'CLI1',
    producto_descripcion: 'Buje',
    producto_material: 'NA',
    producto_peso_kg: null,
    cantidad: 1000,
    fecha_entrega: '2026-12-15',
    ruta: 'fundicion,mecanizado,alistamiento',
    parent_id: null,
    raiz_id: 'r',
    origen_novedad_id: null,
    estado: 'abierta',
    cerrada_at: null,
    creada_por: uuidv7(),
    version: 1,
    ...ts,
  };
  const saldo = {
    etapa: 'fundicion',
    posicion: 1,
    entradas: 1000,
    buenas: 0,
    detenidas: 0,
    en_proceso: 1000,
    estado: 'pendiente',
  };
  const novedadSalida = {
    id: 'n',
    order_id: orden.id,
    etapa: 'mecanizado',
    tipo_id: 't',
    cantidad: 100,
    descripcion: 'Rechazo',
    estado: 'pendiente',
    corrige_a: null,
    reponer_desde_inicio: false,
    decidida_por: null,
    decidida_at: null,
    motivo_decision: null,
    reportado_por: 'u',
    client_created_at: ahora,
    server_received_at: ahora,
    version: 1,
    ...ts,
    fotos: [
      {
        id: 'f',
        incident_id: 'n',
        mime: 'image/png',
        tamano_bytes: 10,
        sha256: 'c'.repeat(64),
        subido: false,
        subido_at: null,
        ...ts,
      },
    ],
    falta_foto: false,
  };

  it('detalle de orden y tablero de planta', () => {
    valido(detalleOrdenProduccionSchema, {
      orden,
      saldos: [saldo],
      reportes: [
        {
          id: 'r',
          order_id: orden.id,
          etapa: 'fundicion',
          tipo: 'inicio',
          buenas: 0,
          fin: false,
          reportado_por: 'u',
          client_created_at: ahora,
          server_received_at: ahora,
          ...ts,
        },
      ],
      novedades: [novedadSalida],
      subordenes: [],
      correcciones: [],
    });
    valido(tableroPlantaSchema, {
      generado_at: ahora,
      truncado: false,
      ordenes: [{ ...orden, saldos: [saldo] }],
      tipos_novedad: [
        {
          id: ID_TIPO_NOVEDAD_DIFERENCIA_RECEPCION,
          nombre: 'Diferencia en recepción',
          exige_foto: false,
          activo: true,
          sistema: true,
          version: 1,
          creado_por: null,
          ...ts,
        },
      ],
      novedades_por_corregir: [],
    });
    invalido(tableroPlantaSchema, {
      generado_at: ahora,
      truncado: false,
      ordenes: [{ ...orden, saldos: [{ ...saldo, estado: 'x' }] }],
      tipos_novedad: [],
      novedades_por_corregir: [],
    });
  });

  it('detalle de orden de compra e importación', () => {
    valido(detalleOrdenCompraSchema, {
      orden_compra: {
        id: 'oc',
        numero: '1',
        cliente: 'CLI1',
        fecha: '2026-11-10',
        fecha_envio: null,
        observaciones: null,
        creada_por: 'u',
        pdf_tamano_bytes: null,
        pdf_sha256: null,
        pdf_subido: false,
        pdf_subido_at: null,
        estado: 'abierta',
        cerrada_at: null,
        falta_pdf: true,
        ...ts,
      },
      lineas: [
        {
          id: 'l',
          purchase_order_id: 'oc',
          product_id: 'p',
          descripcion: 'Buje',
          cantidad: 10,
          unidad: 'und',
          precio_unitario: null,
          asignado: 4,
          ...ts,
        },
      ],
      asignaciones: [
        { id: 'a', line_id: 'l', order_id: 'o', cantidad: 4, asignada_por: 'u', ...ts },
      ],
    });
    valido(detalleImportacionSchema, {
      lote: {
        id: 'b',
        nombre_archivo: 'p.xlsx',
        huella: 'd'.repeat(64),
        estado: 'validado',
        total_filas: 1,
        nuevas: 0,
        cambian: 1,
        sin_cambios: 0,
        errores: 0,
        creado_por: 'u',
        aplicado_por: null,
        aplicado_at: null,
        ...ts,
      },
      filas: [
        {
          id: 'f',
          batch_id: 'b',
          numero_fila: 2,
          codigo: 'AAA-1',
          cliente: 'CLI1',
          descripcion: 'Buje',
          material: 'NA',
          peso_kg: 1.5,
          clase: 'cambia',
          product_id: 'p',
          version_vista: 3,
          errores: null,
          cambios: { peso_kg: { antes: 1.2, despues: 1.5 } },
        },
      ],
    });
  });
});
