// Outbox de las escrituras de planta (v2; ADR 0034 y 0038): `etapa.reportar`, `novedad_etapa.crear` y
// `novedad_etapa.corregir`. Siguen los patrones de `outbox.ts`:
// - Cada acción escribe la mutación, los bytes de sus fotos y el evento de trazabilidad en UNA
//   transacción `rw` de Dexie. Los bytes se leen antes de abrirla (esperar algo ajeno a Dexie dentro
//   la cerraría).
// - Los ids (reporte, novedad, fotos y `mutation_id`) son UUID v7 generados aquí: el reenvío tras un
//   corte es idempotente en el servidor.
// - Orden: `seq_local` define el envío. `consumo_id` (la clave de dependencias del lote) es la orden:
//   un avance nunca sale antes que el inicio de su orden, y si el inicio espera su backoff, también
//   esperan los reportes posteriores de esa orden. La corrección usa la novedad que corrige.
// - El servidor decide: no se validan saldos aquí. Una mutación rechazada queda en el outbox con su
//   motivo (visible en /sincronizacion) y sus fotos se descartan (AR-15, ver `outbox.ts`).
// - Las fotos del tipo `incidente` viven en la tabla `evidencias` (misma cola de subida, mismos
//   reintentos y topes) y suben por `PUT /incident-photos/:id`.

import {
  ahoraIso,
  uuidv7,
  type CorregirNovedadEtapaMutacion,
  type CrearNovedadEtapaMutacion,
  type EtapaProductiva,
  type MimeEvidencia,
  type Mutacion,
  type RegistrarColada,
  type RegistrarPour,
  type ReportarEtapaMutacion,
  type TipoReporteEtapa,
} from '@catmetal/shared';
import { claveEntidad, db, tablasDeDatos } from './db';
import { ErrorValidacionLocal, construirMutacion, encolar, prepararFotos } from './outbox';
import type { FotoPreparada } from './outbox';
import { mutacionesEnColaDeUsuario } from './derivar';
import { registrarEvento } from './trazabilidad';
import type { AccionTrazabilidad, TablaMutable } from './tipos';

type Opcionales<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;

/** Novedad que acompaña un avance (o una novedad suelta). Las fotos se pasan aparte. */
export interface EntradaNovedadPlanta {
  tipo_id: string;
  cantidad: number;
  descripcion: string;
  /** UUID v7; se genera si falta. */
  id?: string;
}

export interface EntradaReporteEtapaLocal {
  order_id: string;
  etapa: EtapaProductiva;
  tipo: TipoReporteEtapa;
  buenas?: number;
  fin?: boolean;
  novedad?: EntradaNovedadPlanta;
  id?: string;
  client_created_at?: string;
}

export type EntradaNovedadEtapaLocal = Opcionales<
  Omit<CrearNovedadEtapaMutacion, 'fotos'>,
  'id' | 'client_created_at'
>;

export type EntradaCorreccionNovedadLocal = Opcionales<
  Omit<CorregirNovedadEtapaMutacion, 'fotos'>,
  'id' | 'client_created_at'
>;

export interface ReporteEtapaRegistrado {
  /** Id del reporte. */
  id: string;
  mutation_id: string;
  /** Id de la novedad declarada junto al reporte, si la hubo. */
  novedad_id: string | null;
}

export interface NovedadEtapaRegistrada {
  id: string;
  mutation_id: string;
}

interface DatosEncolado {
  tabla: TablaMutable;
  entidad_id: string;
  /** Clave de dependencias del lote (ver el encabezado). */
  dependencia: string;
  /** Entidad local principal de la mutación y, si hay, la novedad con sus fotos. */
  claves: string[];
  /** Id de la novedad a la que se cuelgan las fotos. */
  novedad_id: string | null;
  order_id: string | null;
  accion: AccionTrazabilidad;
}

async function guardarYEncolar(
  userId: string,
  mutacion: Mutacion,
  fotos: readonly FotoPreparada[],
  datos: DatosEncolado,
  ahora: string,
): Promise<void> {
  await db.transaction('rw', tablasDeDatos(), async () => {
    if (datos.novedad_id !== null) {
      await db.evidencias.bulkAdd(
        fotos.map((foto) => ({
          user_id: userId,
          id: foto.meta.id,
          incident_id: datos.novedad_id as string,
          mime: foto.meta.mime,
          tamano_bytes: foto.meta.tamano_bytes,
          sha256: foto.meta.sha256,
          datos: foto.datos,
          estado_subida: 'pendiente' as const,
          intentos_subida: 0,
          siguiente_intento_at: null,
          error_subida: null,
          subido_at: null,
          servidor: null,
          actualizado_at: ahora,
          tipo_foto: 'incidente' as const,
          mutation_id: mutacion.mutation_id,
        })),
      );
    }
    await encolar(
      userId,
      mutacion,
      {
        tabla: datos.tabla,
        entidad_id: datos.entidad_id,
        consumo_id: datos.dependencia,
        claves: [
          ...datos.claves,
          ...fotos.map((foto) => claveEntidad(userId, 'evidencias', foto.meta.id)),
        ],
      },
      ahora,
    );
    await registrarEvento(userId, datos.accion, datos.entidad_id, datos.order_id, ahora);
  });
}

/**
 * Registra el inicio o un avance de una etapa (con su novedad y fotos, si las hay) sin conexión.
 * Las fotos solo se aceptan junto con una novedad.
 */
export async function registrarEtapaLocal(
  userId: string,
  entrada: EntradaReporteEtapaLocal,
  fotos: readonly Blob[] = [],
): Promise<ReporteEtapaRegistrado> {
  if (fotos.length > 0 && entrada.novedad === undefined) {
    throw new ErrorValidacionLocal([
      { campo: 'fotos', mensaje: 'Las fotos se registran junto con una novedad.' },
    ]);
  }
  const ahora = ahoraIso();
  const preparadas = await prepararFotos(fotos);
  const { novedad, ...resto } = entrada;
  const novedadId = novedad === undefined ? null : (novedad.id ?? uuidv7());
  const mutacion = construirMutacion(
    'etapa.reportar',
    {
      ...resto,
      id: entrada.id ?? uuidv7(),
      client_created_at: entrada.client_created_at ?? ahora,
      ...(novedad === undefined
        ? {}
        : { novedad: { ...novedad, id: novedadId, fotos: preparadas.map((f) => f.meta) } }),
    },
    ahora,
  );
  const p: ReportarEtapaMutacion = mutacion.payload;
  await guardarYEncolar(
    userId,
    mutacion,
    preparadas,
    {
      tabla: 'reportes_etapa',
      entidad_id: p.id,
      dependencia: p.order_id,
      claves: [
        claveEntidad(userId, 'reportes_etapa', p.id),
        ...(novedadId === null ? [] : [claveEntidad(userId, 'novedades_etapa', novedadId)]),
      ],
      novedad_id: novedadId,
      order_id: p.order_id,
      accion: 'etapa.registrada',
    },
    ahora,
  );
  return { id: p.id, mutation_id: mutacion.mutation_id, novedad_id: novedadId };
}

/** Registra una novedad suelta de una etapa (puede ser informativa: cantidad 0) con sus fotos. */
export async function registrarNovedadEtapaLocal(
  userId: string,
  entrada: EntradaNovedadEtapaLocal,
  fotos: readonly Blob[] = [],
): Promise<NovedadEtapaRegistrada> {
  const ahora = ahoraIso();
  const preparadas = await prepararFotos(fotos);
  const mutacion = construirMutacion(
    'novedad_etapa.crear',
    {
      ...entrada,
      id: entrada.id ?? uuidv7(),
      client_created_at: entrada.client_created_at ?? ahora,
      fotos: preparadas.map((f) => f.meta),
    },
    ahora,
  );
  const p = mutacion.payload;
  await guardarYEncolar(
    userId,
    mutacion,
    preparadas,
    {
      tabla: 'novedades_etapa',
      entidad_id: p.id,
      dependencia: p.order_id,
      claves: [claveEntidad(userId, 'novedades_etapa', p.id)],
      novedad_id: p.id,
      order_id: p.order_id,
      accion: 'novedad_etapa.registrada',
    },
    ahora,
  );
  return { id: p.id, mutation_id: mutacion.mutation_id };
}

/**
 * El autor corrige una novedad suya rechazada (ADR 0033): crea la novedad nueva que reemplaza a
 * `corrige_a`. El servidor valida que siga `rechazada` y que sea del autor.
 */
export async function corregirNovedadEtapaLocal(
  userId: string,
  entrada: EntradaCorreccionNovedadLocal,
  fotos: readonly Blob[] = [],
): Promise<NovedadEtapaRegistrada> {
  const ahora = ahoraIso();
  const preparadas = await prepararFotos(fotos);
  const mutacion = construirMutacion(
    'novedad_etapa.corregir',
    {
      ...entrada,
      id: entrada.id ?? uuidv7(),
      client_created_at: entrada.client_created_at ?? ahora,
      fotos: preparadas.map((f) => f.meta),
    },
    ahora,
  );
  const p = mutacion.payload;
  // La orden de la original, para la trazabilidad, sale de la última foto del tablero.
  const tablero = (await db.tablero_planta.get(userId))?.tablero;
  const orderId =
    tablero?.novedades_por_corregir.find((n) => n.id === p.corrige_a)?.order_id ?? null;
  await guardarYEncolar(
    userId,
    mutacion,
    preparadas,
    {
      tabla: 'novedades_etapa',
      entidad_id: p.id,
      dependencia: p.corrige_a,
      claves: [
        claveEntidad(userId, 'novedades_etapa', p.id),
        claveEntidad(userId, 'novedades_etapa', p.corrige_a),
      ],
      novedad_id: p.id,
      order_id: orderId,
      accion: 'novedad_etapa.corregida',
    },
    ahora,
  );
  return { id: p.id, mutation_id: mutacion.mutation_id };
}

/** Entrada de una colada: los ids y la hora se generan aquí si faltan. */
export type EntradaColadaLocal = Omit<RegistrarColada, 'id' | 'client_created_at' | 'ordenes'> & {
  id?: string;
  client_created_at?: string;
  ordenes: { order_id: string; piezas: number; id?: string }[];
};

export interface ColadaRegistrada {
  id: string;
  mutation_id: string;
}

/**
 * Registra una colada sin conexión (ADR 0045): la carga al horno y las órdenes que se vaciaron en ella.
 * Se guarda en el outbox como `colada.registrar`; el servidor valida la familia, el peso del producto
 * y que el neto no supere el bruto. Es independiente de las demás mutaciones (su propia clave de
 * dependencias), así que una colada rechazada nunca bloquea un reporte de etapa.
 */
export async function registrarColadaLocal(
  userId: string,
  entrada: EntradaColadaLocal,
): Promise<ColadaRegistrada> {
  const ahora = ahoraIso();
  const id = entrada.id ?? uuidv7();
  const mutacion = construirMutacion(
    'colada.registrar',
    {
      ...entrada,
      id,
      client_created_at: entrada.client_created_at ?? ahora,
      ordenes: entrada.ordenes.map((o) => ({ ...o, id: o.id ?? uuidv7() })),
    },
    ahora,
  );
  await guardarYEncolar(
    userId,
    mutacion,
    [],
    {
      tabla: 'coladas',
      entidad_id: id,
      dependencia: id,
      claves: [claveEntidad(userId, 'coladas', id)],
      novedad_id: null,
      order_id: null,
      accion: 'colada.registrada',
    },
    ahora,
  );
  return { id, mutation_id: mutacion.mutation_id };
}

/** Entrada de una colada v3 (ADR 0051): ids y hora se generan aquí si faltan. */
export type EntradaColada3Local = Omit<RegistrarPour, 'id' | 'client_created_at' | 'renglones'> & {
  id?: string;
  client_created_at?: string;
  renglones: { product_id: string; buenas: number; malas: number; id?: string }[];
};

/** Registra una colada v3 sin conexión (`colada3.registrar`); el servidor valida catálogos y clase. */
export async function registrarColada3Local(
  userId: string,
  entrada: EntradaColada3Local,
): Promise<ColadaRegistrada> {
  const ahora = ahoraIso();
  const id = entrada.id ?? uuidv7();
  const mutacion = construirMutacion(
    'colada3.registrar',
    {
      ...entrada,
      id,
      client_created_at: entrada.client_created_at ?? ahora,
      renglones: entrada.renglones.map((r) => ({ ...r, id: r.id ?? uuidv7() })),
    },
    ahora,
  );
  await guardarYEncolar(
    userId,
    mutacion,
    [],
    {
      tabla: 'coladas',
      entidad_id: id,
      dependencia: id,
      claves: [claveEntidad(userId, 'coladas', id)],
      novedad_id: null,
      order_id: null,
      accion: 'colada.registrada',
    },
    ahora,
  );
  return { id, mutation_id: mutacion.mutation_id };
}

/**
 * Cierra una colada v3 (`colada3.cerrar`), también sin conexión. v3.4 (H9): una colada sin piezas
 * se cierra solo como «Colada sin piezas buenas», con observación.
 */
export async function cerrarColada3Local(
  userId: string,
  id: string,
  cierre?: { sin_piezas: true; observacion: string },
): Promise<ColadaRegistrada> {
  const ahora = ahoraIso();
  const mutacion = construirMutacion('colada3.cerrar', { id, ...cierre }, ahora);
  await guardarYEncolar(
    userId,
    mutacion,
    [],
    {
      tabla: 'coladas',
      entidad_id: id,
      dependencia: id,
      claves: [claveEntidad(userId, 'coladas', id)],
      novedad_id: null,
      order_id: null,
      accion: 'colada.registrada',
    },
    ahora,
  );
  return { id, mutation_id: mutacion.mutation_id };
}

/**
 * v3.4 (H9): «Continuar» una colada abierta, también sin conexión (`colada3.piezas`). Los renglones
 * nuevos llevan un id generado aquí; los existentes conservan el suyo.
 */
export async function registrarPiezasColada3Local(
  userId: string,
  id: string,
  renglones: { id?: string; product_id: string; buenas: number; malas: number }[],
): Promise<ColadaRegistrada> {
  const ahora = ahoraIso();
  const mutacion = construirMutacion(
    'colada3.piezas',
    { id, renglones: renglones.map((r) => ({ ...r, id: r.id ?? uuidv7() })) },
    ahora,
  );
  await guardarYEncolar(
    userId,
    mutacion,
    [],
    {
      tabla: 'coladas',
      entidad_id: id,
      dependencia: id,
      claves: [claveEntidad(userId, 'coladas', id)],
      novedad_id: null,
      order_id: null,
      accion: 'colada.registrada',
    },
    ahora,
  );
  return { id, mutation_id: mutacion.mutation_id };
}

/** v3.4 (H9): coladas con piezas aún en la cola local (para no pedir «sin piezas» al cerrar). */
export async function coladasConPiezasEnCola(userId: string): Promise<Set<string>> {
  const enCola = await mutacionesEnColaDeUsuario(userId);
  return new Set(
    enCola.flatMap((m) =>
      m.tipo === 'colada3.piezas' ||
      (m.tipo === 'colada3.registrar' && m.payload.renglones.length > 0)
        ? [m.payload.id]
        : [],
    ),
  );
}

/**
 * Fotos de novedades de etapa listas para `PUT /incident-photos/:id`: con bytes locales, subida
 * `pendiente`, backoff cumplido y cuya mutación ya quedó `aplicada` en el servidor (el servidor solo
 * conoce la foto cuando la mutación se aplicó).
 */
export async function fotosIncidenteListasParaSubir(
  userId: string,
  ahora: Date = new Date(),
): Promise<{ id: string; mime: MimeEvidencia; sha256: string; datos: ArrayBuffer }[]> {
  return db.transaction('r', [db.evidencias, db.outbox], async () => {
    const pendientes = await db.evidencias
      .where('[user_id+estado_subida]')
      .equals([userId, 'pendiente'])
      .toArray();
    const listas = [];
    for (const e of pendientes) {
      if (
        e.tipo_foto !== 'incidente' ||
        e.mutation_id === undefined ||
        e.datos === null ||
        (e.siguiente_intento_at !== null && Date.parse(e.siguiente_intento_at) > ahora.getTime())
      ) {
        continue;
      }
      const mutacion = await db.outbox.get(e.mutation_id);
      if (mutacion?.user_id === userId && mutacion.estado === 'aplicada') {
        listas.push({ id: e.id, mime: e.mime, sha256: e.sha256, datos: e.datos });
      }
    }
    return listas;
  });
}
