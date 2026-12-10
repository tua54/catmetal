import { diaBogota } from '@catmetal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSincronizacion } from '../../app/contexto-sincronizacion';
import { useSesion } from '../../auth';
import { AreaTexto, Aviso, Boton, Tarjeta, TextoCargando, useAvisos } from '../../components/ui';
import {
  cerrarColada3Local,
  coladasConPiezasEnCola,
  registrarPiezasColada3Local,
} from '../../datos/outbox-planta';
import type { PiezasPorProducto } from '../../features/coladas/produccion';
import { TablaProduccion } from '../../features/coladas/TablaProduccion';
import { apiV3, type FilaConsolidado, type PourDetalle } from '../../features/v3/api';
import { useEtiquetas } from '../../features/v3/useEtiquetas';
import { numeroDeTexto } from '../../lib/numero';
import { ColadasPage } from './ColadasPage';

/** Filas para «Continuar»: lo pendiente de la familia más los productos que ya tiene la colada. */
function filasDeLaColada(
  p: PourDetalle,
  pendientes: readonly FilaConsolidado[],
): FilaConsolidado[] {
  const yaEstan = new Set(pendientes.map((x) => x.product_id));
  const propias = p.renglones
    .filter((r) => !yaEstan.has(r.product_id))
    .map((r): FilaConsolidado => ({
      product_id: r.product_id,
      codigo: r.codigo ?? r.producto_codigo ?? '',
      descripcion: r.descripcion ?? '',
      familia: p.familia,
      clase: p.clase,
      peso_kg: r.peso_kg ?? null,
      pendientes: 0,
      pendientes_devolucion: 0,
      kg_pendientes: 0,
      por_aprobar: 0,
      fecha_mas_cercana: '',
      semaforo: 'verde',
    }));
  return [...propias, ...pendientes];
}

/**
 * Mis coladas (v3.3, H4; v3.4, H9). Arriba, las abiertas: «Continuar» registra las piezas al
 * desmoldar y «Cerrar colada» la cierra (ambas también sin conexión, por la cola local). Una colada
 * sin piezas dice «Falta registrar piezas» (en rojo si es de un día anterior: el cierre automático
 * no la cierra) y solo se cierra como «Colada sin piezas buenas», con observación. Abajo, las
 * cerradas, con «Solicitar corrección».
 */
export function MisColadasPage() {
  const et = useEtiquetas();
  const avisos = useAvisos();
  const cliente = useQueryClient();
  const { cambioLocal } = useSincronizacion();
  const userId = useSesion((e) => e.usuario?.id ?? null);
  const hoy = diaBogota(new Date().toISOString());
  const abiertas = useQuery({
    queryKey: ['v3', 'coladas-abiertas'],
    queryFn: () => apiV3.poursAbiertas(),
  });
  const pendientes = useQuery({
    queryKey: ['v3', 'consolidado'],
    queryFn: apiV3.consolidado,
    staleTime: 600_000,
  });
  const enCola = useQuery({
    queryKey: ['v3', 'coladas-con-piezas-en-cola', userId],
    queryFn: () => (userId === null ? new Set<string>() : coladasConPiezasEnCola(userId)),
  });
  const [elegida, setElegida] = useState<PourDetalle | null>(null);
  const [valores, setValores] = useState<PiezasPorProducto>({});
  const [sinPiezas, setSinPiezas] = useState<PourDetalle | null>(null);
  const [observacion, setObservacion] = useState('');
  const [errorObs, setErrorObs] = useState<string | undefined>(undefined);

  const tienePiezas = (p: PourDetalle) =>
    p.renglones.length > 0 || (enCola.data?.has(p.id) ?? false);

  const continuar = (p: PourDetalle) => {
    setSinPiezas(null);
    setElegida(p);
    setValores(
      Object.fromEntries(
        p.renglones.map((r) => [
          r.product_id,
          { buenas: String(r.buenas), malas: String(r.malas) },
        ]),
      ),
    );
  };
  const avisarEnCola = (titulo: string, mensaje = 'Se enviará cuando haya conexión.') => {
    cambioLocal();
    void cliente.invalidateQueries({ queryKey: ['v3'] });
    avisos.mostrar({ tono: 'exito', titulo, mensaje });
  };
  const guardar = useMutation({
    mutationFn: async () => {
      if (elegida === null || userId === null) return false;
      const porProducto = new Map(elegida.renglones.map((r) => [r.product_id, r] as const));
      const renglones = Object.entries(valores)
        .map(([productId, v]) => ({
          id: porProducto.get(productId)?.id,
          product_id: productId,
          buenas: numeroDeTexto(v.buenas, 'entero'),
          malas: numeroDeTexto(v.malas, 'entero'),
        }))
        // Los renglones que ya existen se conservan (aunque queden en 0); los nuevos, solo con piezas.
        .filter((r) => r.id !== undefined || r.buenas + r.malas > 0);
      if (renglones.length === 0) return false;
      await registrarPiezasColada3Local(userId, elegida.id, renglones);
      return true;
    },
    onSuccess: (guardado) => {
      if (!guardado) {
        avisos.mostrar({ tono: 'error', titulo: 'Escriba las piezas de al menos un producto' });
        return;
      }
      setElegida(null);
      avisarEnCola('Piezas guardadas');
    },
    onError: () => avisos.mostrar({ tono: 'error', titulo: 'No se guardó' }),
  });
  const cerrar = useMutation({
    mutationFn: async (v: { id: string; observacion?: string }) => {
      if (userId === null) return;
      await cerrarColada3Local(
        userId,
        v.id,
        v.observacion === undefined ? undefined : { sin_piezas: true, observacion: v.observacion },
      );
    },
    onSuccess: () => {
      setSinPiezas(null);
      setObservacion('');
      avisarEnCola('Colada cerrada');
    },
  });
  const pedirCierre = (p: PourDetalle) => {
    if (tienePiezas(p)) {
      cerrar.mutate({ id: p.id });
      return;
    }
    setElegida(null);
    setErrorObs(undefined);
    setSinPiezas(p);
  };

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">Mis coladas</h1>
      <Tarjeta titulo="Abiertas">
        {abiertas.isPending ? (
          <TextoCargando texto="Cargando…" />
        ) : abiertas.isError ? (
          <p className="text-base text-ink-700">No se pudo cargar. Se necesita conexión.</p>
        ) : abiertas.data.length === 0 ? (
          <p className="text-base text-ink-700">No hay coladas abiertas.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line-200">
            {abiertas.data.map((p) => {
              const falta = !tienePiezas(p);
              const atrasada = falta && p.fecha < hoy;
              return (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span className="text-base">
                    <span className="cifras font-semibold">
                      {p.identificador ?? `${p.fecha} · C${String(p.numero)}`}
                    </span>{' '}
                    · {et(p.cuba)} · {et(p.clase)}
                    {falta && (
                      <strong
                        className={`block text-sm ${atrasada ? 'text-danger-700' : 'text-warning-700'}`}
                      >
                        {atrasada
                          ? 'Falta registrar piezas · colada sin piezas de un día anterior'
                          : 'Falta registrar piezas'}
                      </strong>
                    )}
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
                        pedirCierre(p);
                      }}
                      cargando={cerrar.isPending && cerrar.variables.id === p.id}
                      textoCargando="Cerrando…"
                    >
                      Cerrar colada
                    </Boton>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Tarjeta>
      {sinPiezas !== null && (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (observacion.trim() === '') {
              setErrorObs('Escriba por qué la colada no tiene piezas buenas.');
              return;
            }
            cerrar.mutate({ id: sinPiezas.id, observacion: observacion.trim() });
          }}
        >
          <Tarjeta titulo="Colada sin piezas buenas">
            <Aviso tono="advertencia" titulo="Esta colada no tiene piezas registradas">
              Para cerrarla registre las piezas con «Continuar» o ciérrela como «Colada sin piezas
              buenas»: toda la carga queda como pérdida.
            </Aviso>
            <div className="mt-3">
              <AreaTexto
                etiqueta="Observación (obligatoria)"
                requerido
                maxLength={1000}
                value={observacion}
                error={errorObs}
                onChange={(e) => {
                  setObservacion(e.target.value);
                }}
              />
            </div>
            <div className="mt-4 flex gap-3">
              <Boton type="submit" variante="peligroRelleno" cargando={cerrar.isPending}>
                Cerrar como colada sin piezas buenas
              </Boton>
              <Boton
                variante="secundario"
                onClick={() => {
                  setSinPiezas(null);
                }}
              >
                Cancelar
              </Boton>
            </div>
          </Tarjeta>
        </form>
      )}
      {elegida !== null && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            guardar.mutate();
          }}
          className="flex flex-col gap-4"
        >
          <h2 className="text-xl font-bold text-ink-950">
            Piezas de {elegida.identificador ?? `C${String(elegida.numero)}`}
          </h2>
          <TablaProduccion
            pendientes={filasDeLaColada(
              elegida,
              (pendientes.data ?? []).filter((x) => x.familia === elegida.familia),
            )}
            familia={elegida.familia}
            clase={elegida.clase}
            valores={valores}
            onCambio={setValores}
            nombreClase={et}
          />
          <div className="flex gap-3">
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
        </form>
      )}
      <ColadasPage conTitulo={false} />
    </div>
  );
}
