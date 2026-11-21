import { formatearFechaHora } from '@catmetal/shared';
import { Link } from 'react-router';
import { Chip, Tarjeta, type EstadoChip } from '../../components/ui';
import type { RegistroPlanta } from './registros';

const CHIP_POR_ESTADO: Record<RegistroPlanta['estado'], EstadoChip> = {
  pendiente: 'pendiente_sync',
  enviando: 'pendiente_sync',
  aplicada: 'sincronizado',
  rechazada: 'rechazado',
  conflicto: 'conflicto',
};

/**
 * Estado de cada registro de planta de esta tablet: pendiente de enviar, enviado o rechazado por el
 * servidor (con su motivo). El detalle y las acciones están en `/sincronizacion`.
 */
export function RegistrosPlanta({ registros }: { registros: readonly RegistroPlanta[] }) {
  return (
    <Tarjeta
      titulo="Registros de planta en esta tablet"
      acento
      acciones={
        <Link
          to="/sincronizacion"
          className="inline-flex min-h-11 items-center px-2 font-semibold text-brand-600 underline"
        >
          Ver sincronización
        </Link>
      }
    >
      {registros.length === 0 ? (
        <p className="text-base text-ink-700">
          Todavía no ha registrado nada desde esta tablet. Lo que registre aparecerá aquí con su
          estado.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-line-200">
          {registros.map((registro) => (
            <li
              key={registro.mutation_id}
              className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-base font-semibold text-ink-950">
                  {registro.descripcion}
                  {registro.orden_codigo !== null && (
                    <span className="font-normal text-ink-700">
                      {' '}
                      · Orden {registro.orden_codigo}
                    </span>
                  )}
                </p>
                <p className="cifras text-sm text-ink-500">
                  {formatearFechaHora(registro.client_created_at)}
                </p>
                {registro.error !== null && (
                  <p className="mt-1 text-[0.9375rem] font-medium text-danger-700">
                    {registro.error.message}
                  </p>
                )}
              </div>
              <Chip estado={CHIP_POR_ESTADO[registro.estado]} />
            </li>
          ))}
        </ul>
      )}
    </Tarjeta>
  );
}
