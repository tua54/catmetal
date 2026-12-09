import {
  formatearCantidad,
  formatearFechaHora,
  type OrdenProduccion,
  type ReporteEtapa,
  type SaldoEtapaApi,
} from '@catmetal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { useSesion } from '../../../auth';
import { useSubtituloBarra } from '../../../app/encabezado';
import {
  Aviso,
  Boton,
  EstadoVacio,
  IconoAdvertencia,
  SelectCorto,
  Tarjeta,
  useAvisos,
} from '../../../components/ui';
import { etapasCompletasActivo } from '../../../lib/modulos';
import { mensajeDeError } from '../../../features/admin/errores';
import { Cargando, ErrorConsulta, SinConexionAdmin } from '../../../features/admin/EstadosConsulta';
import { useEnLinea } from '../../../features/admin/formularios';
import { apiLogistica, CLAVES_LOGISTICA } from '../../../features/logistica/api';
import { DialogoRecepcion } from '../../../features/logistica/DialogoRecepcion';
import { etiquetaRuta, usuarioCorto } from '../../../features/logistica/etiquetas';
import { Insignia } from '../../../features/logistica/Insignia';
import { ListaNovedades } from '../../../features/logistica/ListaNovedades';
import {
  diaBogota,
  esSuborden,
  estaVencida,
  formatearDia,
  NOMBRE_ESTADO_ETAPA,
  NOMBRE_ETAPA,
} from '../../../features/produccion/etiquetas';
import { apiTiposNovedad, CLAVES_TIPOS_NOVEDAD } from '../../../features/produccion/api';
import { reintentarConsulta } from '../../../features/validacion/mensajes';
import { tienePermisoCacheado } from '../../../rutas/acceso';

const CLASE_ENLACE =
  'inline-flex min-h-11 items-center text-base font-semibold text-brand-600 underline underline-offset-4';

function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-ink-500">{etiqueta}</dt>
      <dd className="cifras text-base font-medium text-ink-950">{children}</dd>
    </div>
  );
}

/** Subórdenes que nacen de novedades aprobadas de cada etapa (v2.1, A1). */
export type SubordenesPorEtapa = Readonly<
  Record<string, readonly { id: string; codigo: string }[]>
>;

function TablaSaldos({
  codigo,
  saldos,
  subordenes = {},
  base = '',
}: {
  codigo: string;
  saldos: readonly SaldoEtapaApi[];
  subordenes?: SubordenesPorEtapa;
  base?: string;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[34rem] border-collapse text-left text-[0.9375rem]">
        <caption className="sr-only">Saldos por etapa de la orden {codigo}</caption>
        <thead>
          <tr className="bg-navy-800 text-white">
            <th scope="col" className="px-3 py-2 font-semibold">
              Etapa
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              Entradas
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              Buenas
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              Detenidas
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              En proceso
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              Estado
            </th>
          </tr>
        </thead>
        <tbody>
          {saldos.map((s) => (
            <tr key={s.etapa} className="border-b border-line-200">
              <th scope="row" className="px-3 py-2 font-semibold text-ink-950">
                {NOMBRE_ETAPA[s.etapa]}
              </th>
              <td className="cifras px-3 py-2 text-right">{s.entradas}</td>
              <td className="cifras px-3 py-2 text-right">{s.buenas}</td>
              <td className="cifras px-3 py-2 text-right">
                {s.detenidas - s.en_suborden}
                {s.en_suborden > 0 && (
                  <span className="block text-xs font-semibold text-ink-500">
                    {'+ '}
                    {s.en_suborden} en suborden
                    {(subordenes[s.etapa] ?? []).map((sub) => (
                      <span key={sub.id}>
                        {' '}
                        <Link className="text-brand-600 underline" to={`${base}/${sub.id}`}>
                          {sub.codigo}
                        </Link>
                      </span>
                    ))}
                  </span>
                )}
              </td>
              <td className="cifras px-3 py-2 text-right">{s.en_proceso}</td>
              <td className="px-3 py-2">
                <Insignia
                  tono={
                    s.estado === 'terminada'
                      ? 'exito'
                      : s.estado === 'en_proceso'
                        ? 'marca'
                        : 'neutro'
                  }
                >
                  {NOMBRE_ESTADO_ETAPA[s.estado]}
                </Insignia>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Supervisor responsable de la orden (v2.1, A3): solo informativo. Quien tiene el permiso
 * (coordinador y administrador) lo cambia o lo quita mientras la orden esté abierta.
 */
function ResponsableOrden({
  orden,
  responsable,
  puedeCambiar,
  enLinea,
}: {
  orden: OrdenProduccion;
  responsable: { id: string; nombre: string } | null;
  puedeCambiar: boolean;
  enLinea: boolean;
}) {
  const queryClient = useQueryClient();
  const avisos = useAvisos();
  const [editando, setEditando] = useState(false);
  const [elegido, setElegido] = useState(orden.responsable_id ?? '');
  const [error, setError] = useState<string | null>(null);
  const supervisores = useQuery({
    retry: false,
    queryKey: CLAVES_LOGISTICA.supervisores,
    queryFn: () => apiLogistica.supervisores(),
    enabled: enLinea && puedeCambiar && editando,
  });
  const guardar = useMutation({
    mutationFn: () =>
      apiLogistica.asignarResponsable(orden.id, {
        responsable_id: elegido === '' ? null : elegido,
        version: orden.version,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CLAVES_LOGISTICA.orden(orden.id) });
      void queryClient.invalidateQueries({ queryKey: CLAVES_LOGISTICA.ordenes });
      setEditando(false);
      setError(null);
      avisos.mostrar({ tono: 'exito', titulo: 'Responsable actualizado', mensaje: orden.codigo });
    },
    onError: (e) => setError(mensajeDeError(e, true)),
  });
  return (
    <div>
      <dt className="text-sm text-ink-500">Supervisor responsable</dt>
      <dd className="text-base font-medium text-ink-950">
        {responsable?.nombre ?? 'Sin responsable'}
        <span className="block text-sm font-normal text-ink-500">
          Solo informativo: cualquier supervisor puede reportar cualquier etapa.
        </span>
        {puedeCambiar && orden.estado === 'abierta' && !editando && (
          <Boton variante="secundario" disabled={!enLinea} onClick={() => setEditando(true)}>
            Cambiar responsable
          </Boton>
        )}
        {editando && (
          <span className="mt-2 flex max-w-sm flex-col gap-3">
            <SelectCorto
              etiqueta="Nuevo responsable"
              opciones={(supervisores.data ?? []).map((s) => ({ valor: s.id, etiqueta: s.nombre }))}
              textoVacio="Sin responsable"
              value={elegido}
              onChange={(evento) => setElegido(evento.target.value)}
            />
            {error !== null && (
              <Aviso tono="error" anunciar titulo="No se pudo guardar">
                {error}
              </Aviso>
            )}
            <span className="flex gap-3">
              <Boton variante="secundario" onClick={() => setEditando(false)}>
                Cancelar
              </Boton>
              <Boton
                cargando={guardar.isPending}
                textoCargando="Guardando…"
                onClick={() => guardar.mutate()}
              >
                Guardar responsable
              </Boton>
            </span>
          </span>
        )}
      </dd>
    </div>
  );
}

function subordenesPorEtapa(detalle: {
  novedades: readonly { id: string; etapa: string }[];
  subordenes: readonly OrdenProduccion[];
}): SubordenesPorEtapa {
  const resultado: Record<string, { id: string; codigo: string }[]> = {};
  for (const sub of detalle.subordenes) {
    const etapa = detalle.novedades.find((n) => n.id === sub.origen_novedad_id)?.etapa;
    if (etapa !== undefined) {
      (resultado[etapa] ??= []).push({ id: sub.id, codigo: sub.codigo });
    }
  }
  return resultado;
}

function descripcionReporte(r: ReporteEtapa): string {
  if (r.tipo === 'inicio') {
    return 'Inicio de la etapa';
  }
  const partes = [`${formatearCantidad(r.buenas)} ${r.buenas === 1 ? 'buena' : 'buenas'}`];
  if (r.fin) {
    partes.push('última entrega');
  }
  return partes.join(' · ');
}

function Subordenes({
  padre,
  todas,
  nivel,
  base,
}: {
  padre: string;
  todas: readonly OrdenProduccion[];
  nivel: number;
  base: string;
}) {
  const hijas = todas.filter((o) => o.parent_id === padre);
  if (hijas.length === 0) {
    return null;
  }
  return (
    <ul
      aria-label={nivel === 0 ? 'Subórdenes' : 'Subórdenes anidadas'}
      className={
        nivel === 0
          ? 'flex flex-col gap-3'
          : 'mt-2 ml-5 flex flex-col gap-2 border-l-2 border-line-200 pl-4'
      }
    >
      {hijas.map((h) => (
        <li key={h.id}>
          <Link to={`${base}/${h.id}`} className={CLASE_ENLACE}>
            {h.codigo}
          </Link>{' '}
          <span className="cifras text-[0.9375rem] text-ink-700">
            · {formatearCantidad(h.cantidad)} {h.cantidad === 1 ? 'pieza' : 'piezas'} ·{' '}
            {h.estado === 'abierta' ? 'Abierta' : 'Cerrada'} · Ruta {etiquetaRuta(h.ruta)}
          </span>
          <Subordenes padre={h.id} todas={todas} nivel={nivel + 1} base={base} />
        </li>
      ))}
    </ul>
  );
}

/**
 * `/coordinador/produccion/:id`: datos de la orden (con la copia del producto), saldos por etapa,
 * historial de reportes, novedades con fotos, subórdenes anidadas y correcciones. Desde aquí el
 * coordinador registra la recepción. Solo lectura salvo la recepción; solo en línea.
 */
export function DetalleOrdenProduccionPage() {
  const { id = '' } = useParams();
  // El admin abre la misma pantalla en solo lectura desde /admin/ordenes/:id (sin permiso de
  // gestión: no ve la recepción), con los enlaces dentro de su propia área.
  const esAdmin = useLocation().pathname.startsWith('/admin');
  const base = esAdmin ? '/admin/ordenes' : '/coordinador/produccion';
  const enLinea = useEnLinea();
  const queryClient = useQueryClient();
  const avisos = useAvisos();
  const puedeRecibir = useSesion((s) => tienePermisoCacheado(s, 'recepcion.registrar'));
  const puedeAsignarResponsable = useSesion((s) =>
    tienePermisoCacheado(s, 'ordenes_produccion.asignar_responsable'),
  );
  const [recibiendo, setRecibiendo] = useState(false);

  const consulta = useQuery({
    retry: reintentarConsulta,
    queryKey: CLAVES_LOGISTICA.orden(id),
    queryFn: () => apiLogistica.detalleOrden(id),
    enabled: enLinea && id !== '',
  });
  // Nombres de los tipos y tipo de sistema de la recepción; si falla, la pantalla sigue sin ellos.
  const tipos = useQuery({
    retry: false,
    queryKey: CLAVES_TIPOS_NOVEDAD.todos,
    queryFn: () => apiTiposNovedad.listar(),
    enabled: enLinea,
  });
  const detalle = consulta.data;
  useSubtituloBarra(
    detalle ? `Orden ${detalle.orden.codigo} · ${detalle.orden.producto_codigo}` : null,
  );

  const volver = (
    <Link to={esAdmin ? '/admin' : '/coordinador'} className={CLASE_ENLACE}>
      {esAdmin ? '← Tablero general' : '← Órdenes de producción'}
    </Link>
  );

  if (detalle === undefined) {
    return (
      <div className="flex flex-col gap-6">
        <div>
          {volver}
          <h1 className="mt-2 text-2xl font-bold text-ink-950">Detalle de orden</h1>
        </div>
        {!enLinea ? (
          <SinConexionAdmin />
        ) : consulta.isError ? (
          <ErrorConsulta
            error={consulta.error}
            titulo="No se pudo cargar la orden"
            alReintentar={() => void consulta.refetch()}
          />
        ) : (
          <Cargando texto="Cargando orden…" />
        )}
      </div>
    );
  }

  const { orden, saldos, reportes, novedades, subordenes, correcciones } = detalle;
  const abierta = orden.estado === 'abierta';
  const recepcion = saldos.find((s) => s.etapa === 'recepcion');
  const hayEntregadas = (recepcion?.entradas ?? 0) > 0;
  const nombresTipo = new Map((tipos.data ?? []).map((t) => [t.id, t.nombre]));
  const tipoDiferencia = tipos.data?.find((t) => t.sistema && t.activo) ?? null;
  const vencida = estaVencida(orden, diaBogota());

  function alRegistrada(resultado: { yaRegistrado: boolean; fotosPendientes: number }) {
    void queryClient.invalidateQueries({ queryKey: CLAVES_LOGISTICA.orden(id) });
    void queryClient.invalidateQueries({ queryKey: CLAVES_LOGISTICA.ordenes });
    void queryClient.invalidateQueries({ queryKey: CLAVES_LOGISTICA.ordenesAbiertas });
    void queryClient.invalidateQueries({ queryKey: CLAVES_LOGISTICA.novedades });
    if (resultado.fotosPendientes > 0) {
      avisos.mostrar({
        tono: 'advertencia',
        titulo: 'Recepción registrada, faltan fotos',
        mensaje: 'Suba las fotos pendientes desde el formulario.',
      });
      return;
    }
    setRecibiendo(false);
    avisos.mostrar({
      tono: 'exito',
      titulo: 'Recepción registrada',
      mensaje: resultado.yaRegistrado
        ? 'Esta recepción ya estaba registrada: se muestra el saldo vigente.'
        : `Orden ${orden.codigo}.`,
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {volver}
          <h1 className="mt-2 text-2xl font-bold text-ink-950">Orden {orden.codigo}</h1>
        </div>
        <p className="flex flex-wrap items-center gap-2">
          <Insignia tono={abierta ? 'marca' : 'neutro'}>{abierta ? 'Abierta' : 'Cerrada'}</Insignia>
          {esSuborden(orden) && <Insignia tono="marca">Suborden</Insignia>}
          {vencida && (
            <Insignia tono="peligro">
              <IconoAdvertencia className="size-4" />
              Vencida
            </Insignia>
          )}
        </p>
      </div>

      <Tarjeta titulo="Datos de la orden" acento>
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Dato etiqueta="Producto">
            {orden.producto_codigo} · {orden.producto_descripcion}
          </Dato>
          <Dato etiqueta="Cliente">{orden.producto_cliente}</Dato>
          <Dato etiqueta="Material">{orden.producto_material}</Dato>
          <Dato etiqueta="Peso por pieza">
            {orden.producto_peso_kg === null
              ? 'Sin peso'
              : `${formatearCantidad(orden.producto_peso_kg)} kg`}
          </Dato>
          <Dato etiqueta="Cantidad">
            {formatearCantidad(orden.cantidad)} {orden.cantidad === 1 ? 'pieza' : 'piezas'}
          </Dato>
          <Dato etiqueta="Fecha de entrega">{formatearDia(orden.fecha_entrega)}</Dato>
          <Dato etiqueta="Ruta">{etiquetaRuta(orden.ruta)}</Dato>
          {etapasCompletasActivo() && (
            <ResponsableOrden
              orden={orden}
              responsable={detalle.responsable ?? null}
              puedeCambiar={puedeAsignarResponsable}
              enLinea={enLinea}
            />
          )}
          <Dato etiqueta="Creada">{formatearFechaHora(orden.created_at)}</Dato>
          {orden.cerrada_at !== null && (
            <Dato etiqueta="Cerrada">{formatearFechaHora(orden.cerrada_at)}</Dato>
          )}
          {orden.parent_id !== null && (
            <Dato etiqueta="Origen">
              <Link to={`${base}/${orden.parent_id}`} className={CLASE_ENLACE}>
                Orden de la que nace
              </Link>
            </Dato>
          )}
        </dl>
        <p className="mt-4 text-[0.9375rem] text-ink-500">
          La ruta queda fija y auditada. Los datos del producto son la copia que guardó la orden al
          crearse: no cambian si el producto se edita después.
        </p>
      </Tarjeta>

      <Tarjeta titulo="Saldos por etapa" acento>
        <TablaSaldos
          codigo={orden.codigo}
          saldos={saldos}
          base={base}
          subordenes={subordenesPorEtapa(detalle)}
        />
      </Tarjeta>

      {puedeRecibir && (
        <Tarjeta titulo="Recepción" acento>
          {!abierta ? (
            <p className="text-base text-ink-700">
              La orden está cerrada: ya no admite recepciones.
            </p>
          ) : !hayEntregadas ? (
            <p className="text-base text-ink-700">
              Todavía no hay piezas entregadas a recepción. Cuando la última etapa entregue piezas,
              podrá registrarlas aquí.
            </p>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="cifras text-base text-ink-700">
                Entregadas: {formatearCantidad(recepcion?.entradas ?? 0)} · Recibidas:{' '}
                {formatearCantidad(recepcion?.buenas ?? 0)} · Por recibir:{' '}
                {formatearCantidad(recepcion?.en_proceso ?? 0)}
              </p>
              <Boton onClick={() => setRecibiendo(true)} disabled={!enLinea}>
                Registrar recepción
              </Boton>
            </div>
          )}
        </Tarjeta>
      )}

      <Tarjeta titulo="Historial de reportes">
        {reportes.length === 0 ? (
          <EstadoVacio
            titulo="Todavía no hay reportes"
            texto="Los supervisores aún no reportan esta orden."
          />
        ) : (
          <ul aria-label="Historial de reportes" className="flex flex-col divide-y divide-line-200">
            {[...reportes]
              .sort((a, b) => b.server_received_at.localeCompare(a.server_received_at))
              .map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <p className="text-base text-ink-950">
                    <span className="font-semibold">{NOMBRE_ETAPA[r.etapa]}</span>
                    <span className="cifras"> · {descripcionReporte(r)}</span>
                  </p>
                  <p className="cifras text-[0.9375rem] text-ink-500">
                    {formatearFechaHora(r.client_created_at)} · {usuarioCorto(r.reportado_por)}
                  </p>
                </li>
              ))}
          </ul>
        )}
      </Tarjeta>

      <Tarjeta titulo="Novedades">
        {novedades.length === 0 ? (
          <EstadoVacio titulo="Sin novedades" texto="Esta orden no tiene novedades." />
        ) : (
          <ListaNovedades
            etiqueta="Novedades de la orden"
            novedades={novedades}
            nombresTipo={nombresTipo}
          />
        )}
      </Tarjeta>

      <Tarjeta titulo="Subórdenes">
        {subordenes.length === 0 ? (
          <p className="text-base text-ink-700">
            Esta orden no tiene subórdenes. Nacen solas cuando el administrador aprueba un rechazo.
          </p>
        ) : (
          <Subordenes padre={orden.id} todas={subordenes} nivel={0} base={base} />
        )}
      </Tarjeta>

      <Tarjeta titulo="Correcciones">
        {correcciones.length === 0 ? (
          <p className="text-base text-ink-700">Esta orden no tiene correcciones.</p>
        ) : (
          <ul aria-label="Correcciones" className="flex flex-col divide-y divide-line-200">
            {correcciones.map((c) => (
              <li key={c.id} className="flex flex-col gap-1 py-3">
                <p className="cifras text-base text-ink-950">
                  <span className="font-semibold">{c.campo}</span>: {c.valor_anterior} →{' '}
                  {c.valor_nuevo}
                </p>
                <p className="text-base text-ink-700">{c.motivo}</p>
                <p className="cifras text-[0.9375rem] text-ink-500">
                  {formatearFechaHora(c.created_at)} · {usuarioCorto(c.corregido_por)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Tarjeta>

      {recibiendo && recepcion !== undefined && (
        <DialogoRecepcion
          ordenId={orden.id}
          codigoOrden={orden.codigo}
          saldo={recepcion}
          tipoDiferencia={tipoDiferencia}
          alRegistrada={alRegistrada}
          alCancelar={() => setRecibiendo(false)}
        />
      )}
    </div>
  );
}
