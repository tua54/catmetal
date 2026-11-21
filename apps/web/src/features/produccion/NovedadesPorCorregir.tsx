import { formatearCantidad, type NovedadEtapa, type TipoNovedadEtapa } from '@catmetal/shared';
import { EnlaceBoton, Tarjeta } from '../../components/ui';
import { NOMBRE_ETAPA, type OrdenTablero } from './etiquetas';

export interface PropsNovedadesPorCorregir {
  novedades: readonly NovedadEtapa[];
  tipos: readonly TipoNovedadEtapa[];
  ordenes: readonly OrdenTablero[];
}

/** Novedades propias que el administrador rechazó: cada una con su motivo y el acceso a corregirla. */
export function NovedadesPorCorregir({ novedades, tipos, ordenes }: PropsNovedadesPorCorregir) {
  return (
    <Tarjeta titulo="Novedades rechazadas por corregir" acento resaltada>
      <ul className="flex flex-col divide-y divide-line-200">
        {novedades.map((novedad) => {
          const tipo = tipos.find((t) => t.id === novedad.tipo_id)?.nombre ?? 'Novedad';
          const orden = ordenes.find((o) => o.id === novedad.order_id)?.codigo ?? null;
          const donde = orden === null ? '' : ` en la orden ${orden}`;
          return (
            <li
              key={novedad.id}
              className="flex flex-col gap-3 py-3 lg:flex-row lg:items-center lg:justify-between"
            >
              <div className="min-w-0">
                <p className="text-base font-semibold text-ink-950">
                  {tipo}
                  <span className="font-normal text-ink-700">
                    {' '}
                    · {NOMBRE_ETAPA[novedad.etapa]}
                    {orden !== null && ` · Orden ${orden}`} · {formatearCantidad(novedad.cantidad)}{' '}
                    detenidas
                  </span>
                </p>
                <p className="text-[0.9375rem] text-ink-700">{novedad.descripcion}</p>
                <p className="mt-1 text-[0.9375rem] font-semibold text-danger-700">
                  Motivo del administrador: {novedad.motivo_decision ?? 'sin motivo registrado'}
                </p>
              </div>
              <EnlaceBoton
                to={`/supervisor/novedades/${novedad.id}/corregir`}
                variante="primario"
                aria-label={`Corregir novedad de ${tipo}${donde}`}
              >
                Corregir novedad
              </EnlaceBoton>
            </li>
          );
        })}
      </ul>
    </Tarjeta>
  );
}
