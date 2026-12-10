import { describe, expect, it } from 'vitest';
import {
  ACCESS_TOKEN_TTL_S,
  ALERTA_RELOJ_MS,
  BLOQUEO_MINUTOS,
  DECISIONES,
  ENTIDADES_SYNC,
  ESTADOS_CONSUMO,
  ESTADOS_ORDEN,
  ESTADOS_OUTBOX,
  MAX_CAMBIOS_PULL,
  MAX_EVIDENCIA_BYTES,
  MAX_EVIDENCIAS_POR_NOVEDAD,
  MAX_FILAS_REVISADAS_PULL,
  MAX_INTENTOS_LOGIN,
  MAX_INTENTOS_LOGIN_GLOBAL,
  MAX_MUTACIONES_POR_LOTE,
  MAX_PAYLOAD_MUTACION_BYTES,
  MIMES_EVIDENCIA,
  PBKDF2_ITERACIONES_SERVIDOR,
  REFRESH_TOKEN_TTL_S,
  RESULTADOS_MUTACION,
  RETENCION_MUTACIONES_APLICADAS_DIAS,
  ROLES,
  TIPOS_MUTACION,
  TIPOS_NOVEDAD,
  TOLERANCIA_PCT_DEFECTO,
  UNIDADES,
  VENTANA_GRACIA_REFRESH_MS,
  VENTANA_INTENTOS_LOGIN_MINUTOS,
  ZONA_HORARIA,
} from './dominio';

describe('dominio', () => {
  it('define los valores de los CHECK de D1 tal como en la spec', () => {
    expect(ROLES).toEqual(['supervisor', 'coordinador_logistica', 'admin']);
    expect(ESTADOS_ORDEN).toEqual(['planeada', 'en_proceso', 'finalizada', 'cancelada']);
    expect(ESTADOS_CONSUMO).toEqual(['pendiente', 'aprobado', 'rechazado']);
    expect(UNIDADES).toEqual(['kg', 'g', 'l', 'ml', 'und', 'm']);
    expect(TIPOS_NOVEDAD).toEqual(['reproceso', 'merma', 'dano', 'error_registro', 'otro']);
    expect(DECISIONES).toEqual(['aprobado', 'rechazado']);
    expect(RESULTADOS_MUTACION).toEqual(['aplicada', 'rechazada', 'conflicto']);
    expect(ESTADOS_OUTBOX).toEqual(['pendiente', 'enviando', 'aplicada', 'rechazada', 'conflicto']);
    expect(TIPOS_MUTACION).toEqual([
      'consumo.crear',
      'consumo.editar',
      'novedad.crear',
      'consumo.aprobar',
      'consumo.rechazar',
      'etapa.reportar',
      'novedad_etapa.crear',
      'novedad_etapa.corregir',
      'colada.registrar',
      'colada3.registrar',
      'colada3.cerrar',
      'colada3.piezas',
    ]);
    expect(MIMES_EVIDENCIA).toEqual(['image/jpeg', 'image/png', 'image/webp']);
  });

  it('define los límites del sistema', () => {
    expect(TOLERANCIA_PCT_DEFECTO).toBe(5);
    expect(MAX_MUTACIONES_POR_LOTE).toBe(25);
    expect(MAX_CAMBIOS_PULL).toBe(200);
    expect(MAX_FILAS_REVISADAS_PULL).toBe(1000);
    expect(MAX_EVIDENCIA_BYTES).toBe(5_242_880);
    expect(MAX_EVIDENCIAS_POR_NOVEDAD).toBe(5);
    expect(ACCESS_TOKEN_TTL_S).toBe(15 * 60);
    expect(REFRESH_TOKEN_TTL_S).toBe(30 * 24 * 60 * 60);
    expect(MAX_INTENTOS_LOGIN).toBe(5);
    expect(BLOQUEO_MINUTOS).toBe(15);
    expect(MAX_INTENTOS_LOGIN_GLOBAL).toBe(20);
    expect(VENTANA_INTENTOS_LOGIN_MINUTOS).toBe(15);
    expect(ALERTA_RELOJ_MS).toBe(10 * 60 * 1000);
    expect(ZONA_HORARIA).toBe('America/Bogota');
    expect(VENTANA_GRACIA_REFRESH_MS).toBe(30_000);
    expect(RETENCION_MUTACIONES_APLICADAS_DIAS).toBe(30);
    expect(MAX_PAYLOAD_MUTACION_BYTES).toBe(64 * 1024);
  });

  it('lista las entidades sincronizables con su nombre de tabla', () => {
    expect(ENTIDADES_SYNC).toEqual([
      'users',
      'materials',
      'production_orders',
      'order_supervisors',
      'order_planned_materials',
      'consumptions',
      'incidents',
      'evidences',
      'validations',
      'settings',
    ]);
    for (const interna of ['audit_log', 'sync_mutations', 'devices', 'refresh_tokens']) {
      expect(ENTIDADES_SYNC).not.toContain(interna);
    }
  });

  it('nunca configura más de 100.000 iteraciones de PBKDF2 (tope del runtime de Workers)', () => {
    expect(PBKDF2_ITERACIONES_SERVIDOR).toBeLessThanOrEqual(100_000);
    expect(PBKDF2_ITERACIONES_SERVIDOR).toBe(100_000);
  });
});

describe('dominio de la producción por etapas (v2)', () => {
  it('define las etapas, las 14 rutas y los estados tal como los CHECK de las migraciones 0011, 0012 y 0015', async () => {
    const d = await import('./dominio');
    // v2.2 (ADR 0048): Ingeniería es la primera etapa y es opcional.
    expect(d.ETAPAS).toEqual([
      'ingenieria',
      'fundicion',
      'mecanizado',
      'alistamiento',
      'recepcion',
    ]);
    expect(d.ETAPAS_PRODUCTIVAS).toEqual(['ingenieria', 'fundicion', 'mecanizado', 'alistamiento']);
    expect(d.ETAPAS_DE_PIEZAS).toEqual(['fundicion', 'mecanizado', 'alistamiento']);
    expect(d.RUTAS_BASE).toHaveLength(7);
    expect(d.RUTAS).toHaveLength(14);
    expect(d.RUTAS.slice(0, 7)).toEqual(d.RUTAS_BASE);
    // Las 7 últimas son las mismas rutas precedidas de Ingeniería; no hay una ruta solo de Ingeniería.
    expect(d.RUTAS.slice(7)).toEqual(d.RUTAS_BASE.map((r) => `ingenieria,${r}`));
    // Cada ruta es un subconjunto ordenado, no vacío y sin repetir de las etapas productivas.
    for (const ruta of d.RUTAS) {
      const pasos = ruta.split(',');
      const posiciones = pasos.map((p) => (d.ETAPAS_PRODUCTIVAS as readonly string[]).indexOf(p));
      expect(posiciones.every((p) => p >= 0)).toBe(true);
      expect([...posiciones].sort((a, b) => a - b)).toEqual(posiciones);
      expect(new Set(pasos).size).toBe(pasos.length);
    }
    expect(new Set(d.RUTAS).size).toBe(14);
    expect(d.FAMILIAS_MATERIAL).toEqual([
      'acero',
      'hierro_gris',
      'nodular',
      'inoxidable',
      'acero_manganeso',
      'alto_cromo',
    ]);
    expect(d.ESTADOS_ORDEN_PRODUCCION).toEqual(['abierta', 'cerrada']);
    expect(d.ESTADOS_NOVEDAD_ETAPA).toEqual(['pendiente', 'aprobada', 'rechazada', 'corregida']);
    expect(d.TIPOS_REPORTE_ETAPA).toEqual(['inicio', 'avance']);
    expect(d.ESTADOS_IMPORTACION).toEqual(['validado', 'aplicado']);
    expect(d.CLASES_FILA_IMPORTACION).toEqual([
      'nueva',
      'cambia',
      'sin_cambios',
      'error',
      'conflicto',
    ]);
    expect(d.CAMPOS_CORREGIBLES).toHaveLength(12);
    expect(d.CAMPOS_CORREGIBLES).toEqual(
      expect.arrayContaining([
        'mfg_orders.purchase_order_id',
        'heats.chatarra_kg',
        'heats.retorno_kg',
        'heats.aleaciones_kg',
        'heat_orders.piezas',
      ]),
    );
    expect(d.TIPO_NOVEDAD_DIFERENCIA_RECEPCION).toBe('Diferencia en recepción');
    expect(d.ID_TIPO_NOVEDAD_DIFERENCIA_RECEPCION).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(d.MAX_PDF_ORDEN_COMPRA_BYTES).toBe(10 * 1024 * 1024);
    // F1.3: límites de AR-16, del tablero y de la importación (ADR 0035, AR-13).
    expect(d.MAX_PROFUNDIDAD_SUBORDENES).toBe(10);
    expect(d.MAX_FOTOS_POR_NOVEDAD_ETAPA).toBe(5);
    expect(d.MAX_ORDENES_TABLERO).toBe(500);
    expect(d.MAX_ARCHIVO_IMPORTACION_BYTES).toBe(5 * 1024 * 1024);
    expect(d.MAX_ENTRADAS_ZIP_IMPORTACION).toBe(64);
    expect(d.MAX_ENTRADA_ZIP_DESCOMPRIMIDA_BYTES).toBe(20 * 1024 * 1024);
    expect(d.MAX_RAZON_COMPRESION_ZIP).toBe(100);
    expect(d.MAX_TOTAL_ZIP_DESCOMPRIMIDO_BYTES).toBe(40 * 1024 * 1024);
    expect(d.MAX_FILAS_IMPORTACION).toBe(5000);
    expect(d.MAX_CUERPO_IMPORTACION_BYTES).toBe(2 * 1024 * 1024);
    expect(d.FILAS_BUSQUEDA_ENCABEZADO_IMPORTACION).toBe(10);
    expect(d.ENCABEZADOS_IMPORTACION).toEqual([
      'CODIGO',
      'CLIENTE',
      'DESCRIPCION',
      'MATERIAL',
      'PESO',
    ]);
  });
});
