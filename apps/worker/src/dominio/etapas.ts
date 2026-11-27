// Reportes de etapa y novedades de etapa (v2; ADR 0030, 0032, 0033, 0038; reglas R3, R4, R5).
//
// - Reporte (`inicio` o `avance`, con `fin` declarativo y una novedad opcional): lo registra quien
//   tiene `produccion.reportar` (el supervisor) y solo sobre etapas productivas (AR-12). La
//   conservación por etapa, la etapa en la ruta, `ETAPA_SIN_ENTRADAS`, `ETAPA_NO_INICIADA` y
//   `ORDEN_CERRADA` las garantizan los triggers de la 0012; el dominio las anticipa donde es barato
//   para dar errores claros y no escribe nada si ya las ve violadas (E-03, E-04).
// - Idempotencia (ADR 0034, AR-10): el mismo `id` con los mismos datos responde sin escribir; un
//   `inicio` repetido de la misma etapa también (la primera hora es la que vale).
// - Todo lo que sigue a la primera inserción del batch se condiciona a su marca de escritura (ADR
//   0028). La novedad nace `pendiente`; sus fotos se declaran y los bytes se suben después.

import {
  type CorregirNovedadEtapa,
  type CrearNovedadEtapa,
  type Etapa,
  etapaEnRuta,
  type NovedadEtapa,
  type RegistrarRecepcion,
  type ReportarEtapa,
  type ReporteEtapa,
  tienePermiso,
} from '@catmetal/shared';
import {
  MARCADOR_CONDICION,
  nuevaMarca,
  porMarca,
  sentenciaAuditoriaCondicional,
  sentenciaDependiente,
} from '../auditoria/auditar';
import { ErrorApi } from '../errores';
import type { Contexto } from './contexto';
import { sentenciasDeCierre } from './cierre';
import { buscarOrdenProduccion } from './ordenes-produccion';
import type { PlanDeEscritura } from './plan';
import { ejecutarPlan, planSinCambios } from './plan';

type NovedadDeEntrada = NonNullable<ReportarEtapa['novedad']>;

export interface ResultadoReporte {
  reporte: ReporteEtapa;
  novedad: NovedadEtapa | null;
  /** `true` si el reporte ya estaba registrado (reintento idempotente). */
  ya_registrado: boolean;
}

/** Clave del objeto en R2 de una foto de novedad de etapa. Nunca se expone por la API. */
export function claveFotoNovedadEtapa(orderId: string, fotoId: string): string {
  return `novedades-etapa/${orderId}/${fotoId}`;
}

interface FilaReporte extends Omit<ReporteEtapa, 'fin' | 'plano' | 'modelo' | 'molde'> {
  fin: number;
  plano: number | null;
  modelo: number | null;
  molde: number | null;
}

const COLUMNAS_REPORTE =
  'id, order_id, etapa, tipo, buenas, fin, plano, modelo, molde, reportado_por, client_created_at, server_received_at, created_at, updated_at';

const aBooleano = (valor: number | null): boolean | null => (valor === null ? null : valor === 1);

function reporteDe(fila: FilaReporte): ReporteEtapa {
  return {
    ...fila,
    fin: fila.fin === 1,
    plano: aBooleano(fila.plano),
    modelo: aBooleano(fila.modelo),
    molde: aBooleano(fila.molde),
  };
}

const aEntero = (valor: boolean | null): number | null => (valor === null ? null : valor ? 1 : 0);

/**
 * Elemento de Ingeniería (ADR 0048) de un reporte: `null` fuera de Ingeniería y en el `inicio`; en un
 * avance de Ingeniería, lo marcado (por omisión, sin marcar).
 */
function elementoDe(
  entrada: Pick<DatosReporte, 'etapa' | 'tipo' | 'plano' | 'modelo' | 'molde'>,
  elemento: 'plano' | 'modelo' | 'molde',
): boolean | null {
  if (entrada.etapa !== 'ingenieria' || entrada.tipo !== 'avance') {
    return null;
  }
  return entrada[elemento] ?? false;
}

/**
 * Ingeniería no cuenta piezas y no se termina sin plano, modelo y molde (ADR 0048). Los esquemas del
 * contrato ya lo exigen; aquí se repite para los llamadores que no pasan por ellos y, por trigger, en
 * la base.
 */
function exigirReglasDeIngenieria(entrada: DatosReporte): void {
  if (entrada.etapa !== 'ingenieria') {
    return;
  }
  if (entrada.buenas !== 0 || (entrada.novedad !== undefined && entrada.novedad.cantidad !== 0)) {
    throw new ErrorApi('INGENIERIA_SIN_PIEZAS');
  }
  if (
    entrada.tipo === 'avance' &&
    entrada.fin &&
    !(elementoDe(entrada, 'plano') && elementoDe(entrada, 'modelo') && elementoDe(entrada, 'molde'))
  ) {
    throw new ErrorApi('INGENIERIA_INCOMPLETA');
  }
}

/** Permiso para registrar una novedad suelta según la etapa (AR-12). */
function exigirPermisoNovedad(ctx: Contexto, etapa: Etapa): void {
  const permiso = etapa === 'recepcion' ? 'recepcion.registrar' : 'novedades.registrar';
  if (!tienePermiso(ctx.actor.rol, permiso)) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
}

async function exigirOrdenAbierta(ctx: Contexto, orderId: string) {
  const orden = await buscarOrdenProduccion(ctx.db, orderId);
  if (orden === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  if (orden.estado !== 'abierta') {
    throw new ErrorApi('ORDEN_CERRADA');
  }
  return orden;
}

async function tipoDeNovedad(
  db: D1Database,
  tipoId: string,
): Promise<{ id: string; exige_foto: number }> {
  const tipo = await db
    .prepare('SELECT id, exige_foto FROM incident_types WHERE id = ?')
    .bind(tipoId)
    .first<{ id: string; exige_foto: number }>();
  if (tipo === null) {
    throw new ErrorApi('NO_ENCONTRADO', { campo: 'tipo_id' });
  }
  return tipo;
}

/** El id de la novedad o de alguna foto ya existe → `ID_DUPLICADO` (la clave de R2 sale del id). */
async function exigirIdsLibres(db: D1Database, novedad: NovedadDeEntrada): Promise<void> {
  const existente = await db
    .prepare('SELECT 1 AS x FROM stage_incidents WHERE id = ?')
    .bind(novedad.id)
    .first();
  if (existente !== null) {
    throw new ErrorApi('ID_DUPLICADO', { entidad: 'stage_incidents', campos: ['id'] });
  }
  const foto = await db
    .prepare(
      'SELECT 1 AS x FROM incident_photos WHERE id IN (SELECT value FROM json_each(?)) LIMIT 1',
    )
    .bind(JSON.stringify(novedad.fotos.map((f) => f.id)))
    .first();
  if (foto !== null) {
    throw new ErrorApi('ID_DUPLICADO', { entidad: 'incident_photos', campos: ['id'] });
  }
}

interface DatosNovedad {
  entrada: NovedadDeEntrada;
  orderId: string;
  etapa: Etapa;
  corrigeA: string | null;
  clientCreatedAt: string;
  exigeFoto: boolean;
}

/**
 * Sentencias de una novedad (la fila, sus fotos y la auditoría de cada una), todas dependientes de
 * la marca de escritura del plan. La novedad es la primera de `sentencias`.
 */
function sentenciasNovedad(
  ctx: Contexto,
  datos: DatosNovedad,
  aplicada: ReturnType<typeof porMarca>,
  marcaPrincipal: string | null = null,
): { sentencias: D1PreparedStatement[]; novedad: NovedadEtapa } {
  const { entrada } = datos;
  const novedad: NovedadEtapa = {
    id: entrada.id,
    order_id: datos.orderId,
    etapa: datos.etapa,
    tipo_id: entrada.tipo_id,
    cantidad: entrada.cantidad,
    descripcion: entrada.descripcion,
    estado: 'pendiente',
    corrige_a: datos.corrigeA,
    reponer_desde_inicio: false,
    decidida_por: null,
    decidida_at: null,
    motivo_decision: null,
    reportado_por: ctx.actor.id,
    client_created_at: datos.clientCreatedAt,
    server_received_at: ctx.ahora,
    version: 1,
    created_at: ctx.ahora,
    updated_at: ctx.ahora,
    fotos: entrada.fotos.map((f) => ({
      id: f.id,
      incident_id: entrada.id,
      mime: f.mime,
      tamano_bytes: f.tamano_bytes,
      sha256: f.sha256,
      subido: false,
      subido_at: null,
      created_at: ctx.ahora,
      updated_at: ctx.ahora,
    })),
    falta_foto: datos.exigeFoto && entrada.fotos.length === 0,
  };
  const { fotos, falta_foto: _derivado, ...fila } = novedad;
  void _derivado;
  const auditar = (
    entidad: 'stage_incidents' | 'incident_photos',
    entidadId: string,
    accion: string,
    despues: Record<string, unknown>,
  ) =>
    sentenciaAuditoriaCondicional(
      ctx.db,
      {
        entidad,
        entidad_id: entidadId,
        accion,
        order_id: datos.orderId,
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        despues,
        client_at: datos.clientCreatedAt,
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      },
      aplicada,
    );
  const valores = [
    fila.id,
    fila.order_id,
    fila.etapa,
    fila.tipo_id,
    fila.cantidad,
    fila.descripcion,
    fila.corrige_a,
    fila.reportado_por,
    fila.client_created_at,
    ctx.ahora,
    ctx.ahora,
    ctx.ahora,
  ];
  const columnas = `id, order_id, etapa, tipo_id, cantidad, descripcion, estado, corrige_a,
    reponer_desde_inicio, reportado_por, client_created_at, server_received_at, version, created_at,
    updated_at`;
  const sentencias: D1PreparedStatement[] = [
    marcaPrincipal === null
      ? sentenciaDependiente(
          ctx.db,
          `INSERT INTO stage_incidents (${columnas})
           SELECT ?, ?, ?, ?, ?, ?, 'pendiente', ?, 0, ?, ?, ?, 1, ?, ? WHERE ${MARCADOR_CONDICION}`,
          valores,
          aplicada,
        )
      : ctx.db
          .prepare(
            `INSERT INTO stage_incidents (${columnas}, escritura_id)
             VALUES (?,?,?,?,?,?,'pendiente',?,0,?,?,?,1,?,?,?)`,
          )
          .bind(...valores, marcaPrincipal),
    auditar('stage_incidents', fila.id, 'novedad_etapa.crear', { ...fila }),
  ];
  for (const foto of fotos) {
    sentencias.push(
      sentenciaDependiente(
        ctx.db,
        `INSERT INTO incident_photos (id, incident_id, storage_key, mime, tamano_bytes, sha256,
           subido, subido_at, created_at, updated_at)
         SELECT ?, ?, ?, ?, ?, ?, 0, NULL, ?, ? WHERE ${MARCADOR_CONDICION}`,
        [
          foto.id,
          foto.incident_id,
          claveFotoNovedadEtapa(datos.orderId, foto.id),
          foto.mime,
          foto.tamano_bytes,
          foto.sha256,
          ctx.ahora,
          ctx.ahora,
        ],
        aplicada,
      ),
      auditar('incident_photos', foto.id, 'foto_novedad_etapa.crear', { ...foto }),
    );
  }
  return { sentencias, novedad };
}

/** Reporte de cualquier paso de la ruta; la recepción tiene la forma de un `avance` (AR-01). */
interface DatosReporte {
  id: string;
  etapa: Etapa;
  tipo: ReportarEtapa['tipo'];
  buenas: number;
  fin: boolean;
  /** Solo Ingeniería (ADR 0048): elementos listos en este avance. */
  plano?: boolean | undefined;
  modelo?: boolean | undefined;
  molde?: boolean | undefined;
  novedad?: NovedadDeEntrada | undefined;
  client_created_at: string;
}

/** `POST /mfg-orders/:id/reports`: solo etapas productivas (AR-12). */
export async function registrarReporteEtapa(
  ctx: Contexto,
  orderId: string,
  entrada: ReportarEtapa,
): Promise<PlanDeEscritura<ResultadoReporte>> {
  if (!tienePermiso(ctx.actor.rol, 'produccion.reportar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  return planReporte(ctx, orderId, entrada, false);
}

/**
 * `POST /mfg-orders/:id/receptions`: las piezas recibidas son un `avance` de `recepcion`. La
 * diferencia u otra novedad se DECLARA (`novedad`); nada se calcula a escondidas (AR-01). Después se
 * intenta el cierre automático de la orden y de sus ancestros.
 */
export async function registrarRecepcion(
  ctx: Contexto,
  orderId: string,
  entrada: RegistrarRecepcion,
): Promise<PlanDeEscritura<ResultadoReporte>> {
  if (!tienePermiso(ctx.actor.rol, 'recepcion.registrar')) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  return planReporte(
    ctx,
    orderId,
    {
      id: entrada.id,
      etapa: 'recepcion',
      tipo: 'avance',
      buenas: entrada.recibidas,
      fin: entrada.fin,
      novedad: entrada.novedad,
      client_created_at: entrada.client_created_at,
    },
    true,
  );
}

async function planReporte(
  ctx: Contexto,
  orderId: string,
  entrada: DatosReporte,
  esRecepcion: boolean,
): Promise<PlanDeEscritura<ResultadoReporte>> {
  const orden = await buscarOrdenProduccion(ctx.db, orderId);
  if (orden === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }

  // Idempotencia por `id` y, en el `inicio`, por (orden, etapa). Se resuelve antes de mirar el
  // estado de la orden: un reintento de lo ya escrito no debe fallar porque la orden se cerró.
  const previo = await ctx.db
    .prepare(`SELECT ${COLUMNAS_REPORTE} FROM stage_reports WHERE id = ?`)
    .bind(entrada.id)
    .first<FilaReporte>();
  if (previo !== null) {
    const igual =
      previo.order_id === orderId &&
      previo.etapa === entrada.etapa &&
      previo.tipo === entrada.tipo &&
      previo.buenas === entrada.buenas &&
      (previo.fin === 1) === entrada.fin &&
      aBooleano(previo.plano) === elementoDe(entrada, 'plano') &&
      aBooleano(previo.modelo) === elementoDe(entrada, 'modelo') &&
      aBooleano(previo.molde) === elementoDe(entrada, 'molde') &&
      previo.reportado_por === ctx.actor.id;
    if (!igual) {
      throw new ErrorApi('ID_DUPLICADO', { entidad: 'stage_reports', campos: ['id'] });
    }
    return planSinCambios({ reporte: reporteDe(previo), novedad: null, ya_registrado: true });
  }
  if (entrada.tipo === 'inicio') {
    const inicio = await ctx.db
      .prepare(
        `SELECT ${COLUMNAS_REPORTE} FROM stage_reports
         WHERE order_id = ? AND etapa = ? AND tipo = 'inicio'`,
      )
      .bind(orderId, entrada.etapa)
      .first<FilaReporte>();
    if (inicio !== null) {
      return planSinCambios({ reporte: reporteDe(inicio), novedad: null, ya_registrado: true });
    }
  }

  if (orden.estado !== 'abierta') {
    throw new ErrorApi('ORDEN_CERRADA');
  }
  if (!etapaEnRuta(orden.ruta, entrada.etapa)) {
    throw new ErrorApi('ETAPA_FUERA_DE_RUTA', { etapa: entrada.etapa, ruta: orden.ruta });
  }
  exigirReglasDeIngenieria(entrada);
  const tipo =
    entrada.novedad === undefined ? null : await tipoDeNovedad(ctx.db, entrada.novedad.tipo_id);
  if (entrada.novedad !== undefined) {
    await exigirIdsLibres(ctx.db, entrada.novedad);
  }

  const marca = nuevaMarca();
  const aplicada = porMarca('stage_reports', { id: entrada.id }, marca);
  const reporte: ReporteEtapa = {
    id: entrada.id,
    order_id: orderId,
    etapa: entrada.etapa,
    tipo: entrada.tipo,
    buenas: entrada.buenas,
    fin: entrada.fin,
    plano: elementoDe(entrada, 'plano'),
    modelo: elementoDe(entrada, 'modelo'),
    molde: elementoDe(entrada, 'molde'),
    reportado_por: ctx.actor.id,
    client_created_at: entrada.client_created_at,
    server_received_at: ctx.ahora,
    created_at: ctx.ahora,
    updated_at: ctx.ahora,
  };
  const sentencias: D1PreparedStatement[] = [
    ctx.db
      .prepare(
        `INSERT INTO stage_reports (${COLUMNAS_REPORTE}, escritura_id)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .bind(
        reporte.id,
        reporte.order_id,
        reporte.etapa,
        reporte.tipo,
        reporte.buenas,
        reporte.fin ? 1 : 0,
        aEntero(reporte.plano),
        aEntero(reporte.modelo),
        aEntero(reporte.molde),
        reporte.reportado_por,
        reporte.client_created_at,
        reporte.server_received_at,
        ctx.ahora,
        ctx.ahora,
        marca,
      ),
    sentenciaAuditoriaCondicional(
      ctx.db,
      {
        entidad: 'stage_reports',
        entidad_id: reporte.id,
        accion: esRecepcion
          ? 'recepcion.registrar'
          : reporte.tipo === 'inicio'
            ? 'etapa.iniciar'
            : 'etapa.reportar',
        order_id: orderId,
        actor_id: ctx.actor.id,
        device_id: ctx.deviceId,
        despues: { ...reporte },
        client_at: entrada.client_created_at,
        server_at: ctx.ahora,
        alerta_reloj: ctx.alertaReloj,
      },
      aplicada,
    ),
  ];
  let novedad: NovedadEtapa | null = null;
  if (entrada.novedad !== undefined && tipo !== null) {
    const hecha = sentenciasNovedad(
      ctx,
      {
        entrada: entrada.novedad,
        orderId,
        etapa: entrada.etapa,
        corrigeA: null,
        clientCreatedAt: entrada.client_created_at,
        exigeFoto: tipo.exige_foto === 1,
      },
      aplicada,
    );
    sentencias.push(...hecha.sentencias);
    novedad = hecha.novedad;
  }
  if (esRecepcion) {
    sentencias.push(...(await sentenciasDeCierre(ctx, orderId)));
  }
  return {
    sentencias,
    principal: { indice: 0, cambiosEsperados: 1 },
    aplicada,
    respuesta: { reporte, novedad, ya_registrado: false },
  };
}

/** `POST /mfg-orders/:id/incidents`: novedad suelta de una etapa (productiva o recepción). */
export async function crearNovedadEtapa(
  ctx: Contexto,
  orderId: string,
  entrada: CrearNovedadEtapa,
): Promise<PlanDeEscritura<NovedadEtapa>> {
  exigirPermisoNovedad(ctx, entrada.etapa);
  if (entrada.etapa === 'ingenieria' && entrada.cantidad !== 0) {
    throw new ErrorApi('INGENIERIA_SIN_PIEZAS');
  }
  const orden = await exigirOrdenAbierta(ctx, orderId);
  if (!etapaEnRuta(orden.ruta, entrada.etapa)) {
    throw new ErrorApi('ETAPA_FUERA_DE_RUTA', { etapa: entrada.etapa, ruta: orden.ruta });
  }
  const tipo = await tipoDeNovedad(ctx.db, entrada.tipo_id);
  await exigirIdsLibres(ctx.db, entrada);
  return planNovedad(ctx, orderId, entrada.etapa, null, entrada, entrada.client_created_at, tipo);
}

/** `POST /stage-incidents/:id/correct`: el autor corrige su novedad rechazada con una nueva. */
export async function corregirNovedadEtapa(
  ctx: Contexto,
  rechazadaId: string,
  entrada: CorregirNovedadEtapa,
): Promise<PlanDeEscritura<NovedadEtapa>> {
  const original = await ctx.db
    .prepare('SELECT id, order_id, etapa, estado, reportado_por FROM stage_incidents WHERE id = ?')
    .bind(rechazadaId)
    .first<{ id: string; order_id: string; etapa: Etapa; estado: string; reportado_por: string }>();
  if (original === null) {
    throw new ErrorApi('NO_ENCONTRADO');
  }
  exigirPermisoNovedad(ctx, original.etapa);
  if (original.reportado_por !== ctx.actor.id) {
    throw new ErrorApi('PERMISO_DENEGADO');
  }
  await exigirOrdenAbierta(ctx, original.order_id);
  if (original.estado !== 'rechazada') {
    throw new ErrorApi('NOVEDAD_NO_RECHAZADA');
  }
  const tipo = await tipoDeNovedad(ctx.db, entrada.tipo_id);
  await exigirIdsLibres(ctx.db, entrada);
  return planNovedad(
    ctx,
    original.order_id,
    original.etapa,
    original.id,
    entrada,
    entrada.client_created_at,
    tipo,
  );
}

function planNovedad(
  ctx: Contexto,
  orderId: string,
  etapa: Etapa,
  corrigeA: string | null,
  entrada: NovedadDeEntrada,
  clientCreatedAt: string,
  tipo: { exige_foto: number },
): PlanDeEscritura<NovedadEtapa> {
  // La novedad es la sentencia principal: lleva la marca (su INSERT no es dependiente).
  const marca = nuevaMarca();
  const aplicada = porMarca('stage_incidents', { id: entrada.id }, marca);
  const hecha = sentenciasNovedad(
    ctx,
    { entrada, orderId, etapa, corrigeA, clientCreatedAt, exigeFoto: tipo.exige_foto === 1 },
    aplicada,
    marca,
  );
  const fila = hecha.novedad;
  if (corrigeA !== null) {
    // La rechazada pasa a `corregida` en el mismo batch (su reemplazo toma las piezas, AR-02); si
    // quedara `rechazada` seguiría bloqueando el cierre de la orden.
    hecha.sentencias.push(
      sentenciaDependiente(
        ctx.db,
        `UPDATE stage_incidents SET estado = 'corregida', version = version + 1, updated_at = ?
         WHERE id = ? AND estado = 'rechazada' AND ${MARCADOR_CONDICION}`,
        [ctx.ahora, corrigeA],
        aplicada,
      ),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'stage_incidents',
          entidad_id: corrigeA,
          accion: 'novedad_etapa.corregida',
          order_id: orderId,
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          antes: { estado: 'rechazada' },
          despues: { estado: 'corregida' },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        aplicada,
      ),
    );
  }
  return {
    sentencias: hecha.sentencias,
    principal: { indice: 0, cambiosEsperados: 1 },
    aplicada,
    respuesta: fila,
  };
}

/**
 * Ejecuta un reporte o una recepción de forma idempotente también ante una carrera: si otra
 * petición con el mismo `id` (o el mismo `inicio`) escribió entre la lectura y el batch, el
 * `UNIQUE` hace fallar éste con `CONFLICTO` o `ID_DUPLICADO`; se vuelve a planear UNA vez y, si ya
 * está registrado, se responde como un reintento (ADR 0034, AR-10a). Cualquier otro caso conserva
 * el error original.
 */
export async function ejecutarReporteIdempotente<R>(
  ctx: Contexto,
  planear: () => Promise<PlanDeEscritura<R>>,
): Promise<R> {
  try {
    return await ejecutarPlan(ctx.db, await planear());
  } catch (error) {
    if (
      error instanceof ErrorApi &&
      (error.code === 'CONFLICTO' || error.code === 'ID_DUPLICADO')
    ) {
      const replan = await planear().catch(() => null);
      if (replan !== null && replan.sentencias.length === 0) {
        return replan.respuesta;
      }
    }
    throw error;
  }
}
