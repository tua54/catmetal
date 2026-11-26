import { esEtapaProductiva, formatearCantidad } from '@catmetal/shared';
import type { ReactNode } from 'react';
import { EnlaceBoton, IconoAdvertencia, Tarjeta } from '../../components/ui';
import { cx } from '../../components/ui/clases';
import {
  esSuborden,
  estaVencida,
  formatearDia,
  NOMBRE_ESTADO_ETAPA,
  NOMBRE_ETAPA,
  type OrdenTablero,
} from './etiquetas';

const TONO_ESTADO = {
  pendiente: 'border-ink-400 bg-surface-200 text-ink-700',
  en_proceso: 'border-brand-600 bg-white text-brand-600',
  terminada: 'border-success-700/40 bg-success-100 text-success-700',
} as const;

/** Etiqueta corta con texto (el significado nunca depende solo del color). */
function Etiqueta({
  tono,
  children,
}: {
  tono: 'peligro' | 'neutro' | 'marca';
  children: ReactNode;
}) {
  return (
    <span
      className={cx(
        'inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold',
        tono === 'peligro' && 'border-danger-700 bg-danger-100 text-danger-700',
        tono === 'neutro' && 'border-ink-400 bg-surface-200 text-ink-700',
        tono === 'marca' && 'border-brand-600 bg-white text-brand-600',
      )}
    >
      {children}
    </span>
  );
}

export interface PropsTarjetaOrdenPlanta {
  orden: OrdenTablero;
  /** Código de la orden de la que nace, si es una suborden y el tablero la conoce. */
  codigoPadre: string | null;
  /** Subórdenes de esta orden que el tablero conoce (v2.1, A1): se enlazan en la tarjeta. */
  subordenes?: readonly { id: string; codigo: string }[];
  /** Nombre del supervisor responsable (A3, solo informativo), si la orden tiene uno. */
  responsable?: string | null;
  /** Día de hoy en Bogotá (para marcar vencidas). */
  hoy: string;
  /** Registros de esta orden que la vista ya suma y el servidor aún no confirmó. */
  pendientes: number;
}

/** Una orden abierta con su ruta, el saldo de cada etapa y los accesos para reportar. */
export function TarjetaOrdenPlanta({
  orden,
  codigoPadre,
  subordenes = [],
  responsable = null,
  hoy,
  pendientes,
}: PropsTarjetaOrdenPlanta) {
  const enSuborden = orden.saldos.reduce((suma, s) => suma + s.en_suborden, 0);
  const vencida = estaVencida(orden, hoy);
  const etiquetas = (
    <>
      {esSuborden(orden) && (
        <Etiqueta tono="marca">{codigoPadre ? `Suborden de ${codigoPadre}` : 'Suborden'}</Etiqueta>
      )}
      {vencida && (
        <Etiqueta tono="peligro">
          <IconoAdvertencia className="size-4" />
          Vencida
        </Etiqueta>
      )}
    </>
  );
  return (
    <Tarjeta titulo={`Orden ${orden.codigo}`} acento acciones={etiquetas}>
      <p className="text-base text-ink-700">
        <span className="cifras font-semibold">{orden.producto_codigo}</span> ·{' '}
        {orden.producto_descripcion}
      </p>
      <p className="cifras text-[0.9375rem] text-ink-500">
        {orden.producto_cliente} · {orden.producto_material}
      </p>
      <p className="cifras mt-1 text-[0.9375rem] text-ink-700">
        {formatearCantidad(orden.cantidad)} {orden.cantidad === 1 ? 'pieza' : 'piezas'} · Entrega{' '}
        {formatearDia(orden.fecha_entrega)}
      </p>
      {responsable !== null && (
        <p className="mt-1 text-[0.9375rem] text-ink-700">
          Responsable: <span className="font-semibold">{responsable}</span>
        </p>
      )}
      {enSuborden > 0 && (
        <p className="mt-1 text-[0.9375rem] font-semibold text-ink-700">
          Espera a su suborden:{' '}
          {subordenes.length === 0
            ? `${enSuborden} ${enSuborden === 1 ? 'pieza' : 'piezas'} en suborden`
            : subordenes.map((sub, i) => (
                <span key={sub.id}>
                  {i > 0 && ', '}
                  <a className="text-brand-600 underline" href={`#orden-${sub.id}`}>
                    {sub.codigo}
                  </a>
                </span>
              ))}
        </p>
      )}
      {pendientes > 0 && (
        <p className="mt-1 text-[0.9375rem] font-semibold text-warning-800">
          Incluye {pendientes === 1 ? '1 registro' : `${pendientes} registros`} sin enviar
        </p>
      )}
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[34rem] border-collapse text-left text-[0.9375rem]">
          <caption className="sr-only">Etapas de la orden {orden.codigo}</caption>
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
              <th scope="col" className="px-3 py-2 font-semibold">
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {orden.saldos.map((saldo) => {
              const productiva = esEtapaProductiva(saldo.etapa);
              const nombre = NOMBRE_ETAPA[saldo.etapa];
              return (
                <tr key={saldo.etapa} className="border-b border-line-200">
                  <th scope="row" className="px-3 py-2 font-semibold text-ink-950">
                    {nombre}
                  </th>
                  <td className="cifras px-3 py-2 text-right">{saldo.entradas}</td>
                  <td className="cifras px-3 py-2 text-right">{saldo.buenas}</td>
                  <td className="cifras px-3 py-2 text-right">
                    {saldo.detenidas - saldo.en_suborden}
                    {saldo.en_suborden > 0 && (
                      <span className="block text-xs font-semibold text-ink-500">
                        + {saldo.en_suborden} en suborden
                      </span>
                    )}
                  </td>
                  <td className="cifras px-3 py-2 text-right">{saldo.en_proceso}</td>
                  <td className="px-3 py-2">
                    <span
                      className={cx(
                        'inline-flex min-h-8 items-center rounded-full border px-3 text-sm font-semibold',
                        TONO_ESTADO[saldo.estado],
                      )}
                    >
                      {NOMBRE_ESTADO_ETAPA[saldo.estado]}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    {productiva ? (
                      saldo.estado === 'terminada' ? null : (
                        <div className="flex flex-wrap justify-end gap-2">
                          <EnlaceBoton
                            to={`/supervisor/planta/${orden.id}/${saldo.etapa}`}
                            variante="primario"
                            aria-label={`Registrar etapa ${nombre} de la orden ${orden.codigo}`}
                          >
                            {saldo.estado === 'en_proceso' && saldo.en_proceso === 0
                              ? 'Terminar etapa'
                              : 'Registrar'}
                          </EnlaceBoton>
                          <EnlaceBoton
                            to={`/supervisor/planta/${orden.id}/${saldo.etapa}/novedad`}
                            variante="secundario"
                            aria-label={`Registrar novedad en ${nombre} de la orden ${orden.codigo}`}
                          >
                            Novedad
                          </EnlaceBoton>
                        </div>
                      )
                    ) : (
                      <span className="text-sm text-ink-500">La registra el coordinador</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Tarjeta>
  );
}

export { Etiqueta };
