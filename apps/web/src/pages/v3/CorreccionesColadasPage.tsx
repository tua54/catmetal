import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Boton, Tarjeta, TextoCargando, useAvisos } from '../../components/ui';
import { mensajeDeError } from '../../features/admin/errores';
import {
  apiV3,
  type CargaCorreccion,
  type CorreccionPour,
  type RenglonCorreccion,
} from '../../features/v3/api';
import { useEtiquetas } from '../../features/v3/useEtiquetas';

function Celda({ antes, despues }: { antes: number; despues: number }) {
  return antes === despues ? (
    <td className="cifras">{antes}</td>
  ) : (
    <td className="cifras bg-warning-100 font-bold" data-cambio="si">
      <span className="line-through">{antes}</span> → {despues}
    </td>
  );
}

/** v3.4 (H7): antes y después de la carga y los consumibles (una fila por material). */
function CargasAntesDespues({ c }: { c: CorreccionPour }) {
  const et = useEtiquetas();
  if (c.despues_cargas === null || c.despues_cargas === undefined) return null;
  const k = (x: CargaCorreccion) => `${x.tipo}|${x.clave}`;
  const antes = new Map((c.antes_cargas ?? []).map((x) => [k(x), x] as const));
  const despues = new Map(c.despues_cargas.map((x) => [k(x), x] as const));
  const claves = [...new Set([...antes.keys(), ...despues.keys()])];
  return (
    <table className="mt-4 w-full text-left text-base">
      <caption className="sr-only">Cambios de la carga</caption>
      <thead>
        <tr>
          <th scope="col">Carga y consumibles</th>
          <th scope="col">Cantidad (antes → después)</th>
        </tr>
      </thead>
      <tbody>
        {claves.map((clave) => {
          const a = antes.get(clave);
          const d = despues.get(clave);
          const x = d ?? a;
          return (
            <tr key={clave}>
              <td>
                {x?.tipo === 'adicional' ? (x.nombre ?? 'Adicional') : et(x?.clave)} ({x?.unidad})
                {a === undefined ? ' (nuevo)' : d === undefined ? ' (se quita)' : ''}
              </td>
              <Celda antes={a?.cantidad ?? 0} despues={d?.cantidad ?? 0} />
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Antes y después de una corrección, con los cambios resaltados (también con texto, no solo color). */
export function AntesDespues({ c }: { c: CorreccionPour }) {
  const ids = [...new Set([...c.antes.map((r) => r.id), ...c.despues.map((r) => r.id)])];
  const de = (lista: RenglonCorreccion[], id: string) => lista.find((r) => r.id === id);
  return (
    <table className="w-full text-left text-base">
      <caption className="sr-only">Cambios de la corrección</caption>
      <thead>
        <tr>
          <th scope="col">Renglón</th>
          <th scope="col">Buenas (antes → después)</th>
          <th scope="col">Malas (antes → después)</th>
        </tr>
      </thead>
      <tbody>
        {ids.map((id) => {
          const a = de(c.antes, id);
          const d = de(c.despues, id);
          return (
            <tr key={id}>
              <td className="cifras">
                {(d ?? a)?.product_id.slice(-8)}
                {a === undefined ? ' (nuevo)' : ''}
              </td>
              <Celda antes={a?.buenas ?? 0} despues={d?.buenas ?? 0} />
              <Celda antes={a?.malas ?? 0} despues={d?.malas ?? 0} />
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Bandeja del administrador: correcciones de coladas pendientes, para aprobar o rechazar con motivo. */
export function CorreccionesColadasPage() {
  const avisos = useAvisos();
  const cliente = useQueryClient();
  const q = useQuery({ queryKey: ['v3', 'correcciones'], queryFn: apiV3.correccionesPendientes });
  const [rechazando, setRechazando] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');
  const decidir = useMutation({
    mutationFn: (x: { pourId: string; aprobar: boolean; motivo?: string }) =>
      apiV3.decidirCorreccion(x.pourId, x.aprobar, x.motivo),
    onSuccess: (_r, x) => {
      void cliente.invalidateQueries({ queryKey: ['v3'] });
      setRechazando(null);
      setMotivo('');
      avisos.mostrar({
        tono: 'exito',
        titulo: x.aprobar ? 'Corrección aprobada' : 'Corrección rechazada',
      });
    },
    onError: (e) =>
      avisos.mostrar({ tono: 'error', titulo: 'No se decidió', mensaje: mensajeDeError(e) }),
  });
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">Correcciones de coladas</h1>
      {q.isPending ? (
        <TextoCargando texto="Cargando…" />
      ) : q.isError ? (
        <p className="text-base text-ink-700">No se pudo cargar. Se necesita conexión.</p>
      ) : q.data.length === 0 ? (
        <p className="text-base text-ink-700">No hay correcciones pendientes.</p>
      ) : (
        q.data.map((c) => (
          <Tarjeta key={c.id} titulo={`Colada ${c.pour_id.slice(-8)} · ${c.motivo}`}>
            <AntesDespues c={c} />
            <CargasAntesDespues c={c} />
            {c.despues_observacion !== undefined && c.despues_observacion !== null && (
              <p className="mt-4 text-base" data-cambio="si">
                <strong>Observación:</strong>{' '}
                <span className="line-through">{c.antes_observacion ?? '(sin observación)'}</span> →{' '}
                {c.despues_observacion}
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-end gap-3">
              <Boton
                onClick={() => {
                  decidir.mutate({ pourId: c.pour_id, aprobar: true });
                }}
                cargando={decidir.isPending}
              >
                Aprobar
              </Boton>
              {rechazando === c.id ? (
                <>
                  <label className="text-base font-medium text-ink-950">
                    Motivo del rechazo
                    <input
                      className="ml-2 rounded border border-ink-300 p-2"
                      value={motivo}
                      onChange={(e) => {
                        setMotivo(e.target.value);
                      }}
                    />
                  </label>
                  <Boton
                    variante="secundario"
                    disabled={motivo.trim() === ''}
                    onClick={() => {
                      decidir.mutate({ pourId: c.pour_id, aprobar: false, motivo: motivo.trim() });
                    }}
                  >
                    Confirmar rechazo
                  </Boton>
                </>
              ) : (
                <Boton
                  variante="secundario"
                  onClick={() => {
                    setRechazando(c.id);
                  }}
                >
                  Rechazar
                </Boton>
              )}
            </div>
          </Tarjeta>
        ))
      )}
    </div>
  );
}
