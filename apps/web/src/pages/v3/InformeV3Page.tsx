import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Boton, Campo, Tarjeta, TextoCargando } from '../../components/ui';
import { apiV3 } from '../../features/v3/api';

const hoy = () => new Date().toISOString().slice(0, 10);

/** Informes de la colada y interruptores de etapa: solo administrador (V5, ADR 0053). */
export function InformeV3Page() {
  const cliente = useQueryClient();
  const [desde, setDesde] = useState(() => `${hoy().slice(0, 8)}01`);
  const [hasta, setHasta] = useState(hoy);
  const informe = useQuery({
    queryKey: ['v3', 'informe', desde, hasta],
    queryFn: () => apiV3.informe(desde, hasta),
  });
  const sw = useQuery({ queryKey: ['v3', 'switches'], queryFn: apiV3.interruptores });
  const fijar = useMutation({
    mutationFn: (v: { etapa: string; activa: boolean }) =>
      apiV3.fijarInterruptor(v.etapa, v.activa),
    onSuccess: () => void cliente.invalidateQueries({ queryKey: ['v3'] }),
  });
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">Informes de coladas</h1>
      <Tarjeta titulo="Etapas posteriores a la fundición">
        <ul className="flex flex-col gap-2">
          {(sw.data ?? []).map((s) => (
            <li key={s.etapa} className="flex items-center justify-between gap-3 text-base">
              <span>
                {s.etapa} · {s.activa === 1 ? 'encendida' : 'apagada'}
              </span>
              {s.etapa !== 'fundicion' && (
                <Boton
                  variante="secundario"
                  onClick={() => fijar.mutate({ etapa: s.etapa, activa: s.activa !== 1 })}
                >
                  {s.activa === 1 ? 'Apagar' : 'Encender'}
                </Boton>
              )}
            </li>
          ))}
        </ul>
      </Tarjeta>
      <Tarjeta titulo="Período">
        <div className="grid gap-3 md:grid-cols-2">
          <Campo
            etiqueta="Desde"
            type="date"
            value={desde}
            onChange={(e) => setDesde(e.target.value)}
          />
          <Campo
            etiqueta="Hasta"
            type="date"
            value={hasta}
            onChange={(e) => setHasta(e.target.value)}
          />
        </div>
      </Tarjeta>
      <Tarjeta titulo="Resultado">
        {informe.isPending ? (
          <TextoCargando texto="Cargando…" />
        ) : informe.isError ? (
          <p className="text-base text-ink-700">No se pudo cargar. Se necesita conexión.</p>
        ) : (
          <pre className="cifras overflow-x-auto text-sm">
            {JSON.stringify(informe.data, null, 2)}
          </pre>
        )}
      </Tarjeta>
    </div>
  );
}
