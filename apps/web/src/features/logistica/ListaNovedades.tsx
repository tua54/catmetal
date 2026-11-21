import { formatearFechaHora, type EstadoNovedadEtapa, type NovedadEtapa } from '@catmetal/shared';
import { Boton, VisorImagen } from '../../components/ui';
import { NOMBRE_ETAPA } from '../produccion/etiquetas';
import { NOMBRE_ESTADO_NOVEDAD, textoPiezasDetenidas, usuarioCorto } from './etiquetas';
import { Insignia, type TonoInsignia } from './Insignia';
import { useVisorFotoNovedad } from './useVisorFotoNovedad';

export type NovedadParaLista = NovedadEtapa & {
  orden_codigo?: string;
  tipo_nombre?: string;
};

const TONO_ESTADO: Record<EstadoNovedadEtapa, TonoInsignia> = {
  pendiente: 'advertencia',
  aprobada: 'exito',
  rechazada: 'peligro',
  corregida: 'neutro',
};

export interface PropsListaNovedades {
  /** Nombre accesible de la lista. */
  etiqueta: string;
  novedades: readonly NovedadParaLista[];
  /** Nombre de cada tipo por id, si la pantalla lo conoce (el detalle de la orden solo trae el id). */
  nombresTipo?: ReadonlyMap<string, string>;
}

/**
 * Novedades de producción en solo lectura: tipo, etapa, piezas detenidas, estado (con el motivo de
 * la decisión), «falta foto» y las fotos, que se abren con descarga autenticada.
 */
export function ListaNovedades({ etiqueta, novedades, nombresTipo }: PropsListaNovedades) {
  const visor = useVisorFotoNovedad();
  return (
    <>
      <ul aria-label={etiqueta} className="flex flex-col divide-y divide-line-200">
        {novedades.map((n) => {
          const tipo = n.tipo_nombre ?? nombresTipo?.get(n.tipo_id) ?? 'Novedad';
          const titulo = n.orden_codigo === undefined ? tipo : `${n.orden_codigo} · ${tipo}`;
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
                {NOMBRE_ETAPA[n.etapa]} · {textoPiezasDetenidas(n.cantidad)} ·{' '}
                {formatearFechaHora(n.client_created_at)} · {usuarioCorto(n.reportado_por)}
              </p>
              <p className="text-base text-ink-700">{n.descripcion}</p>
              {n.motivo_decision !== null && (
                <p className="text-[0.9375rem] text-ink-700">
                  <span className="font-semibold">Motivo de la decisión: </span>
                  {n.motivo_decision}
                </p>
              )}
              {n.fotos.length > 0 && (
                <p className="flex flex-wrap gap-2">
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
              )}
            </li>
          );
        })}
      </ul>
      <VisorImagen
        abierto={visor.abierta !== null}
        src={visor.abierta?.url ?? ''}
        alt={visor.abierta?.alt ?? ''}
        titulo={visor.abierta?.titulo ?? ''}
        alCerrar={visor.cerrar}
      />
    </>
  );
}
