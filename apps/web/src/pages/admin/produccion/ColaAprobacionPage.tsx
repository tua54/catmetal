import { formatearFechaHora, type EstadoNovedadEtapa } from '@catmetal/shared';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  Aviso,
  Boton,
  EstadoVacio,
  SelectCorto,
  Tarjeta,
  VisorImagen,
} from '../../../components/ui';
import { Cargando, ErrorConsulta, SinConexionAdmin } from '../../../features/admin/EstadosConsulta';
import { useEnLinea } from '../../../features/admin/formularios';
import type { ResultadoDecision } from '../../../features/aprobacion/api';
import {
  DialogoAprobar,
  DialogoRechazar,
  type NovedadADecidir,
} from '../../../features/aprobacion/DialogosDecision';
import {
  apiLogistica,
  CLAVES_LOGISTICA,
  type FiltrosNovedades,
} from '../../../features/logistica/api';
import {
  NOMBRE_ESTADO_NOVEDAD,
  textoPiezasDetenidas,
  usuarioCorto,
} from '../../../features/logistica/etiquetas';
import { Insignia, type TonoInsignia } from '../../../features/logistica/Insignia';
import { useVisorFotoNovedad } from '../../../features/logistica/useVisorFotoNovedad';
import { NOMBRE_ETAPA } from '../../../features/produccion/etiquetas';
import { reintentarConsulta } from '../../../features/validacion/mensajes';

const TONO_ESTADO: Record<EstadoNovedadEtapa, TonoInsignia> = {
  pendiente: 'advertencia',
  aprobada: 'exito',
  rechazada: 'peligro',
  corregida: 'neutro',
};

const OPCIONES_ESTADO: readonly { valor: EstadoNovedadEtapa | 'todas'; etiqueta: string }[] = [
  { valor: 'pendiente', etiqueta: 'Pendientes' },
  { valor: 'aprobada', etiqueta: 'Aprobadas' },
  { valor: 'rechazada', etiqueta: 'Rechazadas' },
  { valor: 'corregida', etiqueta: 'Corregidas' },
  { valor: 'todas', etiqueta: 'Todas' },
];

type Decision = { tipo: 'aprobar' | 'rechazar'; novedad: NovedadADecidir };

/**
 * `/admin/novedades`: cola de aprobación de las novedades de producción (R7, R8). Muestra la
 * cantidad, el tipo, las fotos (descarga autenticada), la marca «falta foto» y quién reportó
 * (solo se conoce su id). Aprobar con piezas crea una suborden ligada; rechazar exige motivo y la
 * novedad vuelve a su autor. Solo en línea.
 */
export function ColaAprobacionPage() {
  const enLinea = useEnLinea();
  const queryClient = useQueryClient();
  const visor = useVisorFotoNovedad();
  const [filtros, setFiltros] = useState<FiltrosNovedades>({ estado: 'pendiente', orden: '' });
  const [decision, setDecision] = useState<Decision | null>(null);
  const [creada, setCreada] = useState<{ subordenId: string; titulo: string } | null>(null);
  const [resuelta, setResuelta] = useState<string | null>(null);

  const consulta = useInfiniteQuery({
    retry: reintentarConsulta,
    queryKey: CLAVES_LOGISTICA.novedadesLista(filtros),
    queryFn: ({ pageParam }) => apiLogistica.listarNovedades(filtros, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (ultima) => ultima.siguiente_cursor,
    enabled: enLinea,
  });
  const lista = consulta.data?.pages.flatMap((pagina) => pagina.novedades);

  function recargar() {
    void queryClient.invalidateQueries({ queryKey: CLAVES_LOGISTICA.novedades });
    void queryClient.invalidateQueries({ queryKey: CLAVES_LOGISTICA.ordenesAbiertas });
    void queryClient.invalidateQueries({ queryKey: CLAVES_LOGISTICA.ordenes });
  }

  function alDecidida(resultado: ResultadoDecision, titulo: string) {
    setDecision(null);
    setCreada(
      resultado.suborden_id === null ? null : { subordenId: resultado.suborden_id, titulo },
    );
    setResuelta(
      resultado.estado === 'aprobada'
        ? `Novedad aprobada: ${titulo}.`
        : `Novedad rechazada: ${titulo}.`,
    );
    recargar();
  }

  let contenido;
  if (lista === undefined) {
    contenido = !enLinea ? (
      <SinConexionAdmin />
    ) : consulta.isError ? (
      <ErrorConsulta
        error={consulta.error}
        titulo="No se pudieron cargar las novedades"
        alReintentar={() => void consulta.refetch()}
      />
    ) : (
      <Cargando texto="Cargando novedades…" />
    );
  } else if (lista.length === 0) {
    contenido = (
      <EstadoVacio
        titulo={
          filtros.estado === 'pendiente'
            ? 'No hay novedades por aprobar'
            : 'No hay novedades con este estado'
        }
        texto="Cuando un supervisor reporte una novedad, aparecerá aquí."
      />
    );
  } else {
    contenido = (
      <>
        <ul aria-label="Novedades" className="flex flex-col divide-y divide-line-200">
          {lista.map((n) => {
            const titulo = `${n.orden_codigo} · ${n.tipo_nombre}`;
            const aDecidir: NovedadADecidir = {
              id: n.id,
              version: n.version,
              cantidad: n.cantidad,
              titulo,
            };
            return (
              <li key={n.id} aria-label={titulo} className="flex flex-col gap-2 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-base font-semibold text-ink-950">{titulo}</p>
                  <p className="flex flex-wrap items-center gap-2">
                    <Insignia tono={TONO_ESTADO[n.estado]}>
                      {NOMBRE_ESTADO_NOVEDAD[n.estado]}
                    </Insignia>
                    {n.falta_foto && <Insignia tono="advertencia">Falta foto</Insignia>}
                  </p>
                </div>
                <p className="cifras text-[0.9375rem] text-ink-700">
                  {NOMBRE_ETAPA[n.etapa]} · {textoPiezasDetenidas(n.cantidad)} · Reportó{' '}
                  {usuarioCorto(n.reportado_por)} · {formatearFechaHora(n.client_created_at)}
                </p>
                <p className="text-base text-ink-700">{n.descripcion}</p>
                {n.motivo_decision !== null && (
                  <p className="text-[0.9375rem] text-ink-700">
                    <span className="font-semibold">Motivo de la decisión: </span>
                    {n.motivo_decision}
                  </p>
                )}
                <p className="flex flex-wrap gap-2">
                  <Link
                    to={`/admin/ordenes/${n.order_id}`}
                    className="inline-flex min-h-11 items-center text-base font-semibold text-brand-600 underline underline-offset-4"
                  >
                    Ver la orden
                  </Link>
                  {n.fotos.map((foto, indice) => (
                    <Boton
                      key={foto.id}
                      variante="secundario"
                      aria-label={`Ver foto ${indice + 1} de la novedad`}
                      cargando={visor.cargandoId === foto.id}
                      textoCargando="Abriendo foto…"
                      onClick={() =>
                        void visor.abrir({
                          id: foto.id,
                          titulo: `Foto ${indice + 1} · ${titulo}`,
                          alt: `Foto ${indice + 1} de la novedad ${titulo}`,
                        })
                      }
                    >
                      {`Ver foto ${indice + 1}`}
                    </Boton>
                  ))}
                </p>
                {n.estado === 'pendiente' && (
                  <p className="flex flex-wrap gap-3">
                    <Boton onClick={() => setDecision({ tipo: 'aprobar', novedad: aDecidir })}>
                      Aprobar
                    </Boton>
                    <Boton
                      variante="secundario"
                      onClick={() => setDecision({ tipo: 'rechazar', novedad: aDecidir })}
                    >
                      Rechazar
                    </Boton>
                  </p>
                )}
              </li>
            );
          })}
        </ul>
        {consulta.hasNextPage && (
          <div className="mt-4 flex justify-center">
            <Boton
              variante="secundario"
              cargando={consulta.isFetchingNextPage}
              textoCargando="Cargando…"
              onClick={() => void consulta.fetchNextPage()}
            >
              Cargar más novedades
            </Boton>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <h2 className="text-xl font-bold text-ink-950">Novedades por aprobar</h2>
      <p className="text-base text-ink-700">
        Aprobar una novedad con piezas detenidas crea una suborden ligada a la orden. Rechazarla la
        devuelve a su autor y las piezas siguen detenidas. Nadie decide lo propio.
      </p>

      {resuelta !== null && (
        <Aviso
          tono="exito"
          anunciar
          titulo={resuelta}
          alCerrar={() => {
            setResuelta(null);
            setCreada(null);
          }}
        >
          {creada !== null && (
            <Link
              to={`/admin/ordenes/${creada.subordenId}`}
              className="font-semibold text-brand-600 underline underline-offset-4"
            >
              Ver la suborden creada
            </Link>
          )}
        </Aviso>
      )}

      <Tarjeta
        titulo="Cola"
        acento
        acciones={
          <SelectCorto
            etiqueta="Estado de la novedad"
            etiquetaOculta
            value={filtros.estado}
            opciones={OPCIONES_ESTADO}
            onChange={(e) =>
              setFiltros({ ...filtros, estado: e.target.value as FiltrosNovedades['estado'] })
            }
          />
        }
      >
        {contenido}
      </Tarjeta>

      <VisorImagen
        abierto={visor.abierta !== null}
        src={visor.abierta?.url ?? ''}
        alt={visor.abierta?.alt ?? ''}
        titulo={visor.abierta?.titulo ?? ''}
        alCerrar={visor.cerrar}
      />

      {decision?.tipo === 'aprobar' && (
        <DialogoAprobar
          novedad={decision.novedad}
          alDecidida={(r) => alDecidida(r, decision.novedad.titulo)}
          alDatoViejo={recargar}
          alCancelar={() => setDecision(null)}
        />
      )}
      {decision?.tipo === 'rechazar' && (
        <DialogoRechazar
          novedad={decision.novedad}
          alDecidida={(r) => alDecidida(r, decision.novedad.titulo)}
          alDatoViejo={recargar}
          alCancelar={() => setDecision(null)}
        />
      )}
    </div>
  );
}
