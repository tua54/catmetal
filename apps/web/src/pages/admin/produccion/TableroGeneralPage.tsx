import { ETAPAS, formatearCantidad } from '@catmetal/shared';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { EstadoVacio, IconoAdvertencia, Tarjeta } from '../../../components/ui';
import { Cargando, ErrorConsulta, SinConexionAdmin } from '../../../features/admin/EstadosConsulta';
import { useEnLinea } from '../../../features/admin/formularios';
import { apiLogistica, CLAVES_LOGISTICA } from '../../../features/logistica/api';
import { etiquetaRuta } from '../../../features/logistica/etiquetas';
import { Insignia } from '../../../features/logistica/Insignia';
import {
  diaBogota,
  esSuborden,
  estaVencida,
  formatearDia,
  NOMBRE_ETAPA,
} from '../../../features/produccion/etiquetas';
import { reintentarConsulta } from '../../../features/validacion/mensajes';

const CLASE_ENLACE =
  'inline-flex min-h-11 items-center text-base font-semibold text-brand-600 underline underline-offset-4';

function Cifra({ etiqueta, valor, alerta }: { etiqueta: string; valor: string; alerta?: boolean }) {
  return (
    <li
      aria-label={etiqueta}
      className={`rounded-lg border px-4 py-3 ${alerta ? 'border-warning-500 bg-warning-100/40' : 'border-line-200 bg-surface-50'}`}
    >
      <p className={`text-sm ${alerta ? 'text-ink-700' : 'text-ink-500'}`}>{etiqueta}</p>
      <p className="cifras text-2xl font-bold text-ink-950">{valor}</p>
    </li>
  );
}

/**
 * `/admin` (inicio del administrador): resumen de toda la producción, en solo lectura y solo en
 * línea. Órdenes abiertas por etapa, vencidas, subórdenes y el contador de novedades por aprobar
 * (con enlace a la cola). El detalle de cada orden se abre en `/admin/ordenes/:id`.
 */
export function TableroGeneralPage() {
  const enLinea = useEnLinea();
  const ordenes = useQuery({
    retry: reintentarConsulta,
    queryKey: CLAVES_LOGISTICA.ordenesAbiertas,
    queryFn: () => apiLogistica.ordenesAbiertas(),
    enabled: enLinea,
  });
  const pendientes = useQuery({
    retry: reintentarConsulta,
    // Cuelga de `novedades` (se invalida con la cola) pero no comparte forma con la lista paginada.
    queryKey: [...CLAVES_LOGISTICA.novedades, 'resumen-pendientes'],
    queryFn: () => apiLogistica.listarNovedades({ estado: 'pendiente', orden: '' }),
    enabled: enLinea,
  });

  if (ordenes.data === undefined) {
    return (
      <div className="flex flex-col gap-6">
        <h2 className="text-xl font-bold text-ink-950">Tablero general</h2>
        {!enLinea ? (
          <SinConexionAdmin />
        ) : ordenes.isError ? (
          <ErrorConsulta
            error={ordenes.error}
            titulo="No se pudo cargar el tablero"
            alReintentar={() => void ordenes.refetch()}
          />
        ) : (
          <Cargando texto="Cargando el tablero…" />
        )}
      </div>
    );
  }

  const abiertas = ordenes.data;
  const hoy = diaBogota();
  const vencidas = abiertas.filter((o) => estaVencida(o, hoy)).length;
  const subordenes = abiertas.filter((o) => esSuborden(o)).length;
  const porAprobar = pendientes.data?.novedades.length;
  const hayMas = pendientes.data?.siguiente_cursor != null;
  const filas = ETAPAS.map((etapa) => {
    const saldos = abiertas.flatMap((o) => o.saldos.filter((s) => s.etapa === etapa));
    return {
      etapa,
      ordenes: saldos.filter((s) => s.estado === 'en_proceso').length,
      enProceso: saldos.reduce((suma, s) => suma + s.en_proceso, 0),
      detenidas: saldos.reduce((suma, s) => suma + s.detenidas - s.en_suborden, 0),
    };
  });

  return (
    <div className="flex flex-col gap-6">
      <h2 className="text-xl font-bold text-ink-950">Tablero general</h2>

      <ul aria-label="Resumen de producción" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Cifra etiqueta="Órdenes abiertas" valor={formatearCantidad(abiertas.length)} />
        <Cifra etiqueta="Vencidas" valor={formatearCantidad(vencidas)} alerta={vencidas > 0} />
        <Cifra etiqueta="Subórdenes abiertas" valor={formatearCantidad(subordenes)} />
        <Cifra
          etiqueta="Novedades por aprobar"
          valor={
            porAprobar === undefined
              ? '…'
              : `${formatearCantidad(porAprobar)}${hayMas ? ' o más' : ''}`
          }
          alerta={(porAprobar ?? 0) > 0}
        />
      </ul>
      <p>
        <Link to="/admin/novedades" className={CLASE_ENLACE}>
          Revisar novedades por aprobar →
        </Link>
      </p>

      <Tarjeta titulo="Piezas por etapa" acento>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[28rem] border-collapse text-left text-[0.9375rem]">
            <caption className="sr-only">Piezas por etapa</caption>
            <thead>
              <tr className="bg-navy-800 text-white">
                <th scope="col" className="px-3 py-2 font-semibold">
                  Etapa
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Órdenes en la etapa
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Piezas en proceso
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Piezas detenidas
                </th>
              </tr>
            </thead>
            <tbody>
              {filas.map((fila) => (
                <tr key={fila.etapa} className="border-b border-line-200">
                  <th scope="row" className="px-3 py-2 font-semibold text-ink-950">
                    {NOMBRE_ETAPA[fila.etapa]}
                  </th>
                  <td className="cifras px-3 py-2 text-right">{fila.ordenes}</td>
                  <td className="cifras px-3 py-2 text-right">{fila.enProceso}</td>
                  <td className="cifras px-3 py-2 text-right">{fila.detenidas}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[0.9375rem] text-ink-500">
          Las piezas detenidas son las que no pasan a la etapa siguiente hasta que se decide su
          novedad.
        </p>
      </Tarjeta>

      <Tarjeta titulo="Órdenes abiertas">
        {abiertas.length === 0 ? (
          <EstadoVacio titulo="No hay órdenes abiertas" texto="Todas las órdenes están cerradas." />
        ) : (
          <ul
            aria-label="Órdenes abiertas en planta"
            className="flex flex-col divide-y divide-line-200"
          >
            {abiertas.map((orden) => (
              <li key={orden.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <Link to={`/admin/ordenes/${orden.id}`} className={CLASE_ENLACE}>
                    {orden.codigo}
                  </Link>
                  <p className="cifras text-[0.9375rem] text-ink-700">
                    {orden.producto_codigo} · {formatearCantidad(orden.cantidad)} piezas · Ruta{' '}
                    {etiquetaRuta(orden.ruta)} · Entrega {formatearDia(orden.fecha_entrega)}
                  </p>
                </div>
                <p className="flex flex-wrap gap-2">
                  {esSuborden(orden) && <Insignia tono="marca">Suborden</Insignia>}
                  {estaVencida(orden, hoy) && (
                    <Insignia tono="peligro">
                      <IconoAdvertencia className="size-4" />
                      Vencida
                    </Insignia>
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Tarjeta>
    </div>
  );
}
