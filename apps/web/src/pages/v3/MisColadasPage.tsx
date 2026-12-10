import { diaBogota, formatearCantidad } from '@catmetal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSincronizacion } from '../../app/contexto-sincronizacion';
import { useSesion } from '../../auth';
import { Boton, CampoNumerico, Tarjeta, TextoCargando, useAvisos } from '../../components/ui';
import { cerrarColada3Local } from '../../datos/outbox-planta';
import { mensajeDeError } from '../../features/admin/errores';
import { apiV3, type PourDetalle } from '../../features/v3/api';
import { useEtiquetas } from '../../features/v3/useEtiquetas';
import { numeroDeTexto } from '../../lib/numero';
import { ColadasPage } from './ColadasPage';

/**
 * Mis coladas (v3.3, H4). Arriba, las coladas abiertas del día: el supervisor puede seguir llenando las piezas
 * (requiere conexión) o cerrarlas (también sin conexión). Abajo, las cerradas, con «Solicitar corrección».
 */
export function MisColadasPage() {
  const et = useEtiquetas();
  const avisos = useAvisos();
  const cliente = useQueryClient();
  const { cambioLocal } = useSincronizacion();
  const userId = useSesion((e) => e.usuario?.id ?? null);
  const hoy = diaBogota(new Date().toISOString());
  const abiertas = useQuery({
    queryKey: ['v3', 'coladas-abiertas', hoy],
    queryFn: () => apiV3.poursAbiertas(hoy),
  });
  const [elegida, setElegida] = useState<PourDetalle | null>(null);
  const [valores, setValores] = useState<Record<string, { buenas: string; malas: string }>>({});

  const continuar = (p: PourDetalle) => {
    setElegida(p);
    setValores(
      Object.fromEntries(
        p.renglones.map((r) => [r.id, { buenas: String(r.buenas), malas: String(r.malas) }]),
      ),
    );
  };
  const guardar = useMutation({
    mutationFn: () =>
      apiV3.editarRenglones(
        elegida?.id ?? '',
        (elegida?.renglones ?? []).map((r) => ({
          id: r.id,
          product_id: r.product_id,
          buenas: numeroDeTexto(valores[r.id]?.buenas ?? String(r.buenas), 'entero'),
          malas: numeroDeTexto(valores[r.id]?.malas ?? String(r.malas), 'entero'),
        })),
      ),
    onSuccess: () => {
      void cliente.invalidateQueries({ queryKey: ['v3'] });
      setElegida(null);
      avisos.mostrar({ tono: 'exito', titulo: 'Colada actualizada' });
    },
    onError: (e) =>
      avisos.mostrar({ tono: 'error', titulo: 'No se guardó', mensaje: mensajeDeError(e) }),
  });
  const cerrar = useMutation({
    mutationFn: async (id: string) => {
      if (userId !== null) await cerrarColada3Local(userId, id);
    },
    onSuccess: () => {
      cambioLocal();
      void cliente.invalidateQueries({ queryKey: ['v3'] });
      avisos.mostrar({
        tono: 'exito',
        titulo: 'Colada cerrada',
        mensaje: 'Se enviará cuando haya conexión.',
      });
    },
  });

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">Mis coladas</h1>
      <Tarjeta titulo="Abiertas de hoy">
        {abiertas.isPending ? (
          <TextoCargando texto="Cargando…" />
        ) : abiertas.isError ? (
          <p className="text-base text-ink-700">No se pudo cargar. Se necesita conexión.</p>
        ) : abiertas.data.length === 0 ? (
          <p className="text-base text-ink-700">No hay coladas abiertas hoy.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line-200">
            {abiertas.data.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="text-base">
                  <span className="cifras font-semibold">
                    {p.identificador ?? `${p.fecha} · C${String(p.numero)}`}
                  </span>{' '}
                  · {et(p.cuba)} · {et(p.clase)}
                </span>
                <span className="flex gap-3">
                  <Boton
                    variante="secundario"
                    onClick={() => {
                      continuar(p);
                    }}
                  >
                    Continuar
                  </Boton>
                  <Boton
                    onClick={() => {
                      cerrar.mutate(p.id);
                    }}
                    cargando={cerrar.isPending && cerrar.variables === p.id}
                    textoCargando="Cerrando…"
                  >
                    Cerrar colada
                  </Boton>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Tarjeta>
      {elegida !== null && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            guardar.mutate();
          }}
        >
          <Tarjeta titulo={`Piezas de ${elegida.identificador ?? `C${String(elegida.numero)}`}`}>
            <ul className="flex flex-col gap-3">
              {elegida.renglones.map((r) => (
                <li key={r.id} className="grid items-end gap-3 md:grid-cols-[2fr_1fr_1fr]">
                  <span className="cifras text-base font-semibold">
                    {r.codigo ?? r.producto_codigo ?? ''}
                  </span>
                  <CampoNumerico
                    etiqueta={`Buenas · ${r.codigo ?? r.producto_codigo ?? ''}`}
                    tipo="entero"
                    value={valores[r.id]?.buenas ?? String(r.buenas)}
                    onValor={(t) => {
                      setValores((x) => ({
                        ...x,
                        [r.id]: { buenas: t, malas: x[r.id]?.malas ?? String(r.malas) },
                      }));
                    }}
                  />
                  <CampoNumerico
                    etiqueta={`Malas · ${r.codigo ?? r.producto_codigo ?? ''}`}
                    tipo="entero"
                    value={valores[r.id]?.malas ?? String(r.malas)}
                    onValor={(t) => {
                      setValores((x) => ({
                        ...x,
                        [r.id]: { malas: t, buenas: x[r.id]?.buenas ?? String(r.buenas) },
                      }));
                    }}
                  />
                </li>
              ))}
            </ul>
            <p className="mt-2 text-sm text-ink-700">
              Producidas hasta ahora:{' '}
              {formatearCantidad(elegida.renglones.reduce((a, r) => a + r.buenas, 0))}
            </p>
            <div className="mt-4 flex gap-3">
              <Boton type="submit" cargando={guardar.isPending} textoCargando="Guardando…">
                Guardar piezas
              </Boton>
              <Boton
                variante="secundario"
                onClick={() => {
                  setElegida(null);
                }}
              >
                Cancelar
              </Boton>
            </div>
          </Tarjeta>
        </form>
      )}
      <ColadasPage conTitulo={false} />
    </div>
  );
}
