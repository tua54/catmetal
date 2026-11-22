import { formatearFechaHora } from '@catmetal/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Boton, EstadoVacio, Tarjeta } from '../../../components/ui';
import { Cargando, ErrorConsulta, SinConexionAdmin } from '../../../features/admin/EstadosConsulta';
import { useEnLinea } from '../../../features/admin/formularios';
import { apiAprobacion, CLAVES_APROBACION } from '../../../features/aprobacion/api';
import { etiquetaAccion } from '../../../features/aprobacion/mensajes';
import { NOMBRE_ROL } from '../../../rutas/acceso';
import { reintentarConsulta } from '../../../features/validacion/mensajes';

/**
 * `/admin/historial`: auditoría de todo el sistema (`GET /audit`, más recientes primero), con las
 * acciones de la v2 traducidas a texto legible. Solo lectura y solo en línea.
 */
export function HistorialPage() {
  const enLinea = useEnLinea();
  const consulta = useInfiniteQuery({
    retry: reintentarConsulta,
    queryKey: CLAVES_APROBACION.historial,
    queryFn: ({ pageParam }) => apiAprobacion.listarAuditoria(pageParam),
    initialPageParam: null as number | null,
    getNextPageParam: (ultima) => ultima.siguiente_cursor,
    enabled: enLinea,
  });
  const entradas = consulta.data?.pages.flatMap((p) => p.entradas);

  let contenido;
  if (entradas === undefined) {
    contenido = !enLinea ? (
      <SinConexionAdmin />
    ) : consulta.isError ? (
      <ErrorConsulta
        error={consulta.error}
        titulo="No se pudo cargar el historial"
        alReintentar={() => void consulta.refetch()}
      />
    ) : (
      <Cargando texto="Cargando el historial…" />
    );
  } else if (entradas.length === 0) {
    contenido = (
      <EstadoVacio titulo="Sin movimientos" texto="Todavía no hay acciones registradas." />
    );
  } else {
    contenido = (
      <>
        <ul aria-label="Historial de acciones" className="flex flex-col divide-y divide-line-200">
          {entradas.map((e) => (
            <li key={e.seq} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div>
                <p className="text-base font-semibold text-ink-950">{etiquetaAccion(e.accion)}</p>
                <p className="text-[0.9375rem] text-ink-700">
                  {e.actor === null ? 'Sistema' : `${e.actor.nombre} · ${NOMBRE_ROL[e.actor.rol]}`}
                </p>
              </div>
              <p className="cifras text-[0.9375rem] text-ink-500">
                {formatearFechaHora(e.server_at)}
              </p>
            </li>
          ))}
        </ul>
        {consulta.hasNextPage && (
          <div className="mt-4 flex justify-center">
            <Boton
              variante="secundario"
              cargando={consulta.isFetchingNextPage}
              textoCargando="Cargando…"
              onClick={() => void consulta.fetchNextPage()}
            >
              Cargar más movimientos
            </Boton>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <h2 className="text-xl font-bold text-ink-950">Historial</h2>
      <Tarjeta titulo="Acciones recientes" acento>
        {contenido}
      </Tarjeta>
    </div>
  );
}
