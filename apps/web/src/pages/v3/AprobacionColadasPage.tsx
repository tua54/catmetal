import { uuidv7 } from '@catmetal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Boton, Tarjeta, TextoCargando, useAvisos } from '../../components/ui';
import { mensajeDeError } from '../../features/admin/errores';
import {
  apiV3,
  type PourDetalle,
  type RenglonPour,
  type TipoDecision,
} from '../../features/v3/api';
import { useEtiquetas } from '../../features/v3/useEtiquetas';

const ETIQUETA: Record<TipoDecision, string> = {
  aprobar: 'Aprobar buenas',
  reproceso: 'A reproceso',
  rechazo: 'Rechazar',
};

/** Aprobación del inventario por el coordinador (V3b): por renglón, aprobar, reproceso o rechazo. */
export function AprobacionColadasPage() {
  const et = useEtiquetas();
  const avisos = useAvisos();
  const cliente = useQueryClient();
  const q = useQuery({
    queryKey: ['v3', 'pours', 'pendiente'],
    queryFn: () => apiV3.pours('pendiente'),
  });
  const decidir = useMutation({
    mutationFn: ({
      pour,
      renglon,
      tipo,
    }: {
      pour: PourDetalle;
      renglon: RenglonPour;
      tipo: TipoDecision;
    }) =>
      apiV3.decidir(pour.id, [
        { id: uuidv7(), item_id: renglon.id, tipo, piezas: renglon.pendientes ?? renglon.buenas },
      ]),
    onSuccess: () => {
      void cliente.invalidateQueries({ queryKey: ['v3'] });
      avisos.mostrar({ tono: 'exito', titulo: 'Decisión guardada' });
    },
    onError: (e) =>
      avisos.mostrar({ tono: 'error', titulo: 'No se guardó', mensaje: mensajeDeError(e) }),
  });
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">Coladas por aprobar</h1>
      {q.isPending ? (
        <TextoCargando texto="Cargando…" />
      ) : q.isError ? (
        <p className="text-base text-ink-700">No se pudo cargar. Se necesita conexión.</p>
      ) : q.data.length === 0 ? (
        <p className="text-base text-ink-700">No hay coladas pendientes de aprobación.</p>
      ) : (
        q.data.map((p) => (
          <Tarjeta
            key={p.id}
            titulo={`Colada ${p.fecha} · N.º ${String(p.numero)} · ${et(p.clase)}`}
          >
            <ul className="flex flex-col divide-y divide-line-200">
              {p.renglones.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span className="text-base">
                    <span className="cifras font-semibold">
                      {r.codigo ?? r.producto_codigo ?? r.product_id}
                    </span>{' '}
                    · {String(r.pendientes ?? r.buenas)} buenas por decidir
                  </span>
                  <span className="flex gap-2">
                    {(Object.keys(ETIQUETA) as TipoDecision[]).map((t) => (
                      <Boton
                        key={t}
                        variante={t === 'aprobar' ? 'primario' : 'secundario'}
                        onClick={() => decidir.mutate({ pour: p, renglon: r, tipo: t })}
                      >
                        {ETIQUETA[t]}
                      </Boton>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </Tarjeta>
        ))
      )}
    </div>
  );
}
