// v2.2: contratos de Ingeniería (ADR 0048), coladas (ADR 0045), familias (ADR 0046), vínculo con la
// orden de compra (ADR 0047) y de los informes del administrador (ADR 0049).
import { describe, expect, it } from 'vitest';
import { MENSAJES_ERROR, ESTADO_HTTP_POR_CODIGO, esCodigoError } from './errores';
import {
  crearNovedadEtapaMutacionSchema,
  crearNovedadEtapaSchema,
  kgSchema,
  mutacionSchema,
  registrarColadaSchema,
  reportarEtapaMutacionSchema,
  reportarEtapaSchema,
} from './esquemas';
import {
  exportarInformeQuerySchema,
  informeEficienciaSchema,
  informeQuerySchema,
  informeRechazosSchema,
  listarColadasQuerySchema,
  resultadoColadaSchema,
  SECCIONES_CSV_INFORMES,
} from './esquemas-informes';
import {
  crearCorreccionSchema,
  crearOrdenProduccionSchema,
  crearProductoSchema,
  editarProductoSchema,
  listarProductosQuerySchema,
  ordenProduccionSchema,
  productoSchema,
  reporteEtapaSchema,
} from './esquemas-produccion';

const U = (n: number) => `019a0000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const AHORA = '2026-11-27T15:00:00.000Z';

const base = { id: U(1), client_created_at: AHORA };

describe('reporte de Ingeniería (ADR 0048)', () => {
  const ing = { ...base, etapa: 'ingenieria' as const };

  it('inicio y avances sin fin no exigen los tres elementos', () => {
    expect(reportarEtapaSchema.safeParse({ ...ing, tipo: 'inicio' }).success).toBe(true);
    expect(
      reportarEtapaSchema.safeParse({ ...ing, tipo: 'avance', plano: true, modelo: false }).success,
    ).toBe(true);
  });

  it('no se termina sin plano, modelo y molde', () => {
    const r = reportarEtapaSchema.safeParse({
      ...ing,
      tipo: 'avance',
      fin: true,
      plano: true,
      modelo: true,
    });
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).toContain('plano, el modelo y el molde');
    expect(
      reportarEtapaSchema.safeParse({
        ...ing,
        tipo: 'avance',
        fin: true,
        plano: true,
        modelo: true,
        molde: true,
      }).success,
    ).toBe(true);
  });

  it('no cuenta piezas: ni buenas ni una novedad con piezas', () => {
    expect(reportarEtapaSchema.safeParse({ ...ing, tipo: 'avance', buenas: 3 }).success).toBe(
      false,
    );
    const novedad = {
      id: U(2),
      tipo_id: U(3),
      cantidad: 2,
      descripcion: 'Molde dañado',
      fotos: [],
    };
    expect(reportarEtapaSchema.safeParse({ ...ing, tipo: 'avance', novedad }).success).toBe(false);
    expect(
      reportarEtapaSchema.safeParse({
        ...ing,
        tipo: 'avance',
        novedad: { ...novedad, cantidad: 0 },
      }).success,
    ).toBe(true);
  });

  it('el inicio no marca elementos y los elementos no existen fuera de Ingeniería', () => {
    expect(reportarEtapaSchema.safeParse({ ...ing, tipo: 'inicio', plano: true }).success).toBe(
      false,
    );
    expect(
      reportarEtapaSchema.safeParse({ ...base, etapa: 'fundicion', tipo: 'avance', plano: true })
        .success,
    ).toBe(false);
  });

  it('la mutación etapa.reportar admite Ingeniería y su variante REST es equivalente', () => {
    const payload = { ...ing, order_id: U(9), tipo: 'avance' as const, plano: true };
    expect(reportarEtapaMutacionSchema.safeParse(payload).success).toBe(true);
    expect(
      mutacionSchema.safeParse({
        mutation_id: U(10),
        client_created_at: AHORA,
        tipo: 'etapa.reportar',
        payload,
      }).success,
    ).toBe(true);
  });

  it('una novedad suelta de Ingeniería tiene 0 piezas', () => {
    const novedad = {
      id: U(4),
      tipo_id: U(5),
      etapa: 'ingenieria' as const,
      cantidad: 1,
      descripcion: 'Molde dañado',
      fotos: [],
      client_created_at: AHORA,
    };
    expect(crearNovedadEtapaSchema.safeParse(novedad).success).toBe(false);
    expect(crearNovedadEtapaSchema.safeParse({ ...novedad, cantidad: 0 }).success).toBe(true);
    expect(
      crearNovedadEtapaMutacionSchema.safeParse({ ...novedad, cantidad: 0, order_id: U(6) })
        .success,
    ).toBe(true);
    expect(crearNovedadEtapaMutacionSchema.safeParse({ ...novedad, order_id: U(6) }).success).toBe(
      false,
    );
  });

  it('el reporte guardado trae los tres elementos o null', () => {
    const fila = {
      id: U(1),
      order_id: U(2),
      etapa: 'fundicion',
      tipo: 'avance',
      buenas: 1,
      fin: false,
      reportado_por: U(3),
      client_created_at: AHORA,
      server_received_at: AHORA,
      created_at: AHORA,
      updated_at: AHORA,
    };
    // Tolerante: un servidor anterior no envía los elementos.
    expect(reporteEtapaSchema.parse(fila)).toMatchObject({
      plano: null,
      modelo: null,
      molde: null,
    });
  });
});

describe('colada (ADR 0045)', () => {
  const colada = {
    id: U(1),
    fecha_hora: AHORA,
    familia: 'acero' as const,
    chatarra_kg: 200,
    retorno_kg: 50,
    aleaciones_kg: 5,
    ordenes: [{ id: U(2), order_id: U(3), piezas: 40 }],
    client_created_at: AHORA,
  };

  it('acepta el ejemplo del cliente y viaja como mutación colada.registrar', () => {
    expect(registrarColadaSchema.safeParse(colada).success).toBe(true);
    expect(
      mutacionSchema.safeParse({
        mutation_id: U(9),
        client_created_at: AHORA,
        tipo: 'colada.registrar',
        payload: colada,
      }).success,
    ).toBe(true);
  });

  it('rechaza kg negativos, más de 3 decimales, bruto cero, familia inválida y topes', () => {
    expect(registrarColadaSchema.safeParse({ ...colada, chatarra_kg: -1 }).success).toBe(false);
    expect(registrarColadaSchema.safeParse({ ...colada, retorno_kg: 1.2345 }).success).toBe(false);
    expect(
      registrarColadaSchema.safeParse({
        ...colada,
        chatarra_kg: 0,
        retorno_kg: 0,
        aleaciones_kg: 0,
      }).success,
    ).toBe(false);
    expect(registrarColadaSchema.safeParse({ ...colada, familia: 'bronce' }).success).toBe(false);
    expect(registrarColadaSchema.safeParse({ ...colada, chatarra_kg: 2_000_000 }).success).toBe(
      false,
    );
    expect(registrarColadaSchema.safeParse({ ...colada, ordenes: [] }).success).toBe(false);
    expect(
      registrarColadaSchema.safeParse({
        ...colada,
        ordenes: Array.from({ length: 51 }, (_, i) => ({
          id: U(100 + i),
          order_id: U(200 + i),
          piezas: 1,
        })),
      }).success,
    ).toBe(false);
  });

  it('rechaza órdenes e identificadores repetidos', () => {
    expect(
      registrarColadaSchema.safeParse({
        ...colada,
        ordenes: [
          { id: U(2), order_id: U(3), piezas: 1 },
          { id: U(4), order_id: U(3), piezas: 1 },
        ],
      }).success,
    ).toBe(false);
    expect(
      registrarColadaSchema.safeParse({
        ...colada,
        ordenes: [{ id: U(1), order_id: U(3), piezas: 1 }],
      }).success,
    ).toBe(false);
  });

  it('kgSchema admite hasta 3 decimales', () => {
    expect(kgSchema('El peso').safeParse(12.345).success).toBe(true);
    expect(kgSchema('El peso').safeParse(0).success).toBe(true);
    expect(kgSchema('El peso').safeParse(0.0001).success).toBe(false);
    expect(kgSchema('El peso').safeParse('12').success).toBe(false);
  });

  it('la respuesta de una colada se puede validar', () => {
    const ok = {
      colada: {
        id: U(1),
        fecha_hora: AHORA,
        familia: 'acero',
        chatarra_kg: 200,
        retorno_kg: 50,
        aleaciones_kg: 5,
        bruto_kg: 255,
        neto_kg: 180,
        eficiencia_pct: 70.59,
        diferencia_kg: 75,
        fuera_de_rango: false,
        registrada_por: U(2),
        version: 1,
        created_at: AHORA,
        updated_at: AHORA,
        ordenes: [],
      },
      advertencias: [],
      ya_registrada: false,
    };
    expect(resultadoColadaSchema.safeParse(ok).success).toBe(true);
    expect(
      listarColadasQuerySchema.safeParse({ desde: '2026-11-01', familia: 'nodular' }).success,
    ).toBe(true);
    expect(listarColadasQuerySchema.safeParse({ familia: 'bronce' }).success).toBe(false);
  });
});

describe('informes del administrador (ADR 0049)', () => {
  it('el periodo admite extremos opcionales y no se invierte', () => {
    expect(informeQuerySchema.safeParse({}).success).toBe(true);
    expect(informeQuerySchema.safeParse({ desde: '2026-11-01', hasta: '2026-11-30' }).success).toBe(
      true,
    );
    expect(informeQuerySchema.safeParse({ desde: '2026-11-30', hasta: '2026-11-01' }).success).toBe(
      false,
    );
    expect(informeQuerySchema.safeParse({ desde: 'ayer' }).success).toBe(false);
  });

  it('la exportación exige una sección conocida', () => {
    for (const seccion of SECCIONES_CSV_INFORMES) {
      expect(exportarInformeQuerySchema.safeParse({ seccion }).success).toBe(true);
    }
    expect(exportarInformeQuerySchema.safeParse({ seccion: 'usuarios' }).success).toBe(false);
    expect(exportarInformeQuerySchema.safeParse({}).success).toBe(false);
    expect(
      exportarInformeQuerySchema.safeParse({
        seccion: 'coladas',
        desde: '2026-12-01',
        hasta: '2026-11-01',
      }).success,
    ).toBe(false);
  });

  it('los informes se pueden validar y los porcentajes pueden ser null (sin datos)', () => {
    const acum = {
      coladas: 0,
      piezas: 0,
      neto_kg: 0,
      bruto_kg: 0,
      eficiencia_pct: null,
      diferencia_kg: 0,
    };
    expect(
      informeEficienciaSchema.safeParse({
        periodo: { desde: '2026-11-01', hasta: '2026-11-27' },
        generado_at: AHORA,
        resumen: { ...acum, fuera_de_rango: 0 },
        por_familia: [{ ...acum, familia: null }],
        por_referencia: [],
        por_cliente: [{ ...acum, cliente: null }],
        por_orden: [],
        por_mes: [{ ...acum, mes: '2026-11' }],
      }).success,
    ).toBe(true);
    const rech = {
      fundido_kg: 0,
      rechazado_piezas: 0,
      rechazado_kg: 0,
      rechazado_pct: null,
      perdido_piezas: 0,
      perdido_kg: 0,
      perdido_pct: null,
    };
    expect(
      informeRechazosSchema.safeParse({
        periodo: { desde: '2026-11-01', hasta: '2026-11-27' },
        generado_at: AHORA,
        resumen: rech,
        por_cliente: [{ ...rech, cliente: 'ACME' }],
        por_producto: [],
        por_familia: [],
        ranking: [],
      }).success,
    ).toBe(true);
  });
});

describe('productos, órdenes y correcciones de la v2.2', () => {
  it('el producto admite una familia (o null) y la lista filtra los sin familia', () => {
    const producto = {
      codigo: 'b-1',
      cliente: 'ACME',
      descripcion: 'Buje',
      material: 'ACERO',
    };
    expect(crearProductoSchema.parse(producto).familia).toBeUndefined();
    expect(crearProductoSchema.parse({ ...producto, familia: 'acero' }).familia).toBe('acero');
    expect(crearProductoSchema.parse({ ...producto, familia: null }).familia).toBeNull();
    expect(crearProductoSchema.safeParse({ ...producto, familia: 'bronce' }).success).toBe(false);
    // La ruta habitual nunca lleva Ingeniería: se elige por orden.
    expect(
      crearProductoSchema.safeParse({ ...producto, ruta_habitual: 'ingenieria,fundicion' }).success,
    ).toBe(false);
    expect(editarProductoSchema.safeParse({ version: 1, familia: 'nodular' }).success).toBe(true);
    expect(editarProductoSchema.safeParse({ version: 1, familia: null }).success).toBe(true);
    expect(listarProductosQuerySchema.parse({ sin_familia: 'true' }).sin_familia).toBe(true);
    const salida = productoSchema.parse({
      id: U(1),
      codigo: 'B-1',
      cliente: 'ACME',
      descripcion: 'Buje',
      material: 'ACERO',
      peso_kg: 3,
      ruta_habitual: null,
      activo: true,
      version: 1,
      creado_por: U(2),
      created_at: AHORA,
      updated_at: AHORA,
    });
    expect(salida.familia).toBeNull();
  });

  it('la orden admite la ruta con Ingeniería y una orden de compra opcional', () => {
    const orden = {
      codigo: 'OP-1',
      product_id: U(1),
      cantidad: 10,
      fecha_entrega: '2026-12-31',
      ruta: 'ingenieria,fundicion',
    };
    expect(crearOrdenProduccionSchema.parse(orden).purchase_order_id).toBeNull();
    expect(
      crearOrdenProduccionSchema.parse({ ...orden, purchase_order_id: U(2) }).purchase_order_id,
    ).toBe(U(2));
    expect(crearOrdenProduccionSchema.safeParse({ ...orden, ruta: 'ingenieria' }).success).toBe(
      false,
    );
    const salida = ordenProduccionSchema.parse({
      id: U(1),
      codigo: 'OP-1',
      product_id: U(2),
      producto_codigo: 'B-1',
      producto_cliente: 'ACME',
      producto_descripcion: 'Buje',
      producto_material: 'ACERO',
      producto_peso_kg: 3,
      cantidad: 10,
      fecha_entrega: '2026-12-31',
      ruta: 'ingenieria,fundicion',
      parent_id: null,
      raiz_id: U(1),
      origen_novedad_id: null,
      estado: 'abierta',
      cerrada_at: null,
      creada_por: U(3),
      version: 1,
      created_at: AHORA,
      updated_at: AHORA,
    });
    expect(salida).toMatchObject({
      purchase_order_id: null,
      cliente: null,
      producto_familia: null,
    });
  });

  it('las correcciones nuevas validan sus valores', () => {
    const c = (campo: string, entidad: string, anterior: string, nuevo: string) =>
      crearCorreccionSchema.safeParse({
        entidad,
        entidad_id: U(1),
        campo,
        valor_anterior: anterior,
        valor_nuevo: nuevo,
        motivo: 'Error de pesaje',
      }).success;
    expect(c('chatarra_kg', 'heats', '200', '220.5')).toBe(true);
    expect(c('chatarra_kg', 'heats', '200', '-1')).toBe(false);
    expect(c('chatarra_kg', 'heats', '200', '1.2345')).toBe(false);
    expect(c('chatarra_kg', 'heats', '200', '2000000')).toBe(false);
    expect(c('piezas', 'heat_orders', '20', '30')).toBe(true);
    expect(c('piezas', 'heat_orders', '20', '0')).toBe(false);
    // Vínculo con la orden de compra: '' = sin cliente.
    expect(c('purchase_order_id', 'mfg_orders', '', U(5))).toBe(true);
    expect(c('purchase_order_id', 'mfg_orders', U(5), '')).toBe(true);
    expect(c('purchase_order_id', 'mfg_orders', U(5), 'abc')).toBe(false);
  });
});

describe('errores de la v2.2', () => {
  it('cada código nuevo tiene mensaje y estado 422', () => {
    for (const codigo of [
      'INGENIERIA_INCOMPLETA',
      'INGENIERIA_SIN_PIEZAS',
      'FAMILIA_NO_COINCIDE',
      'PESO_PRODUCTO_NO_DEFINIDO',
      'COLADA_ORDEN_SIN_FUNDICION',
      'NETO_EXCEDE_BRUTO',
    ] as const) {
      expect(esCodigoError(codigo)).toBe(true);
      expect(ESTADO_HTTP_POR_CODIGO[codigo]).toBe(422);
      expect(MENSAJES_ERROR[codigo].length).toBeGreaterThan(10);
    }
    // B5: el mensaje habla del PDF subido, no solo adjunto.
    expect(MENSAJES_ERROR.ORDEN_COMPRA_SIN_PDF).toContain('subido');
  });
});
