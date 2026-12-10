import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Boton, Tarjeta } from '../../components/ui';
import { apiV3 } from './api';
import { useEtiquetas } from './useEtiquetas';

/** Interruptores de las etapas posteriores a la fundición (v3; en Configuración desde la v3.4, H6). */
export function SeccionEtapas() {
  const cliente = useQueryClient();
  const et = useEtiquetas();
  const sw = useQuery({ queryKey: ['v3', 'switches'], queryFn: apiV3.interruptores });
  const fijar = useMutation({
    mutationFn: (v: { etapa: string; activa: boolean }) =>
      apiV3.fijarInterruptor(v.etapa, v.activa),
    onSuccess: () => void cliente.invalidateQueries({ queryKey: ['v3'] }),
  });
  return (
    <Tarjeta titulo="Etapas posteriores a la fundición">
      <ul className="flex flex-col gap-2">
        {(sw.data ?? []).map((s) => (
          <li key={s.etapa} className="flex items-center justify-between gap-3 text-base">
            <span>
              {et(s.etapa)} · {s.activa === 1 ? 'encendida' : 'apagada'}
            </span>
            {s.etapa !== 'fundicion' && (
              <Boton
                variante="secundario"
                onClick={() => {
                  fijar.mutate({ etapa: s.etapa, activa: s.activa !== 1 });
                }}
              >
                {s.activa === 1 ? 'Apagar' : 'Encender'}
              </Boton>
            )}
          </li>
        ))}
      </ul>
    </Tarjeta>
  );
}
