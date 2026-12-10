import { diaBogota, formatearCantidad } from '@catmetal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  AreaTexto,
  Aviso,
  Boton,
  CampoNumerico,
  Tarjeta,
  TextoCargando,
  useAvisos,
} from '../../components/ui';
import { useSesion } from '../../auth';
import { mensajeDeError } from '../../features/admin/errores';
import {
  CARGA_VACIA,
  cargasDeValores,
  erroresDeCarga,
  mismaCarga,
  valoresDeCargas,
  type ValoresCarga,
} from '../../features/coladas/carga';
import { SeccionCarga } from '../../features/coladas/SeccionCarga';
import { numeroDeTexto } from '../../lib/numero';
import { apiV3, type PourDetalle } from '../../features/v3/api';
import { useEtiquetas } from '../../features/v3/useEtiquetas';

/**
 * Coladas cerradas (V4; v3.4, H7). El SUPERVISOR solicita la corrección de toda la colada (piezas,
 * carga, consumibles y observación) dentro del mes, o fuera del mes si el administrador la reabrió.
 * El ADMINISTRADOR no solicita: fuera del mes puede «Reabrir» y luego aprueba o rechaza en su
 * bandeja. Las coladas con una corrección pendiente se marcan.
 */
export function ColadasPage({ conTitulo = true }: { conTitulo?: boolean } = {}) {
  const avisos = useAvisos();
  const cliente = useQueryClient();
  const esSupervisor = useSesion((e) => e.permisos.includes('produccion.reportar'));
  const esAdmin = useSesion((e) => e.permisos.includes('correcciones.registrar'));
  const q = useQuery({ queryKey: ['v3', 'coladas-cerradas'], queryFn: apiV3.poursCerradas });
  const cat = useQuery({
    queryKey: ['v3', 'catalogos'],
    queryFn: apiV3.catalogos,
    staleTime: 3_600_000,
    enabled: esSupervisor,
  });
  const et = useEtiquetas();
  const mes = diaBogota(new Date().toISOString()).slice(0, 7);
  const [elegida, setElegida] = useState<PourDetalle | null>(null);
  const [valores, setValores] = useState<Record<string, { buenas: string; malas: string }>>({});
  const [carga, setCarga] = useState<ValoresCarga>(CARGA_VACIA);
  const [observacion, setObservacion] = useState('');
  const [motivo, setMotivo] = useState('');
  const [errores, setErrores] = useState<string[]>([]);
  const items = cat.data?.filter((i) => i.activo === 1) ?? [];

  const abrir = (p: PourDetalle) => {
    setElegida(p);
    setMotivo('');
    setErrores([]);
    setObservacion(p.observacion ?? '');
    setCarga(valoresDeCargas(p.cargas ?? []));
    setValores(
      Object.fromEntries(
        p.renglones.map((r) => [r.id, { buenas: String(r.buenas), malas: String(r.malas) }]),
      ),
    );
  };
  const solicitar = useMutation({
    mutationFn: (p: PourDetalle) => {
      const cargas = cargasDeValores(carga, items, p.familia);
      const cambioCarga = !mismaCarga(cargas, p.cargas ?? []);
      const obs = observacion.trim();
      const cambioObs = obs !== (p.observacion ?? '');
      return apiV3.solicitarCorreccion(
        p.id,
        motivo.trim(),
        p.renglones.map((r) => ({
          id: r.id,
          product_id: r.product_id,
          buenas: numeroDeTexto(valores[r.id]?.buenas ?? String(r.buenas), 'entero'),
          malas: numeroDeTexto(valores[r.id]?.malas ?? String(r.malas), 'entero'),
        })),
        { ...(cambioCarga ? { cargas } : {}), ...(cambioObs ? { observacion: obs } : {}) },
      );
    },
    onSuccess: () => {
      void cliente.invalidateQueries({ queryKey: ['v3'] });
      setElegida(null);
      avisos.mostrar({
        tono: 'exito',
        titulo: 'Corrección solicitada',
        mensaje: 'Queda pendiente hasta que el administrador la apruebe.',
      });
    },
    onError: (e) =>
      avisos.mostrar({ tono: 'error', titulo: 'No se solicitó', mensaje: mensajeDeError(e) }),
  });
  const reabrir = useMutation({
    mutationFn: (id: string) => apiV3.reabrir(id),
    onSuccess: () => {
      void cliente.invalidateQueries({ queryKey: ['v3'] });
      avisos.mostrar({
        tono: 'exito',
        titulo: 'Colada reabierta',
        mensaje: 'El supervisor ya puede solicitar la corrección.',
      });
    },
    onError: (e) =>
      avisos.mostrar({ tono: 'error', titulo: 'No se reabrió', mensaje: mensajeDeError(e) }),
  });
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (elegida === null) return;
    const faltas = [...erroresDeCarga(carga)];
    if (!cargasDeValores(carga, items, elegida.familia).some((c) => c.tipo === 'material'))
      faltas.push('Indique los kilogramos de al menos un material.');
    setErrores(faltas);
    if (faltas.length === 0) solicitar.mutate(elegida);
  };

  return (
    <div className="flex flex-col gap-6">
      {conTitulo && <h1 className="text-2xl font-bold text-ink-950">Coladas cerradas</h1>}
      <Tarjeta titulo="Coladas cerradas">
        {q.isPending ? (
          <TextoCargando texto="Cargando…" />
        ) : q.isError ? (
          <p className="text-base text-ink-700">No se pudo cargar. Se necesita conexión.</p>
        ) : q.data.length === 0 ? (
          <p className="text-base text-ink-700">Todavía no hay coladas cerradas.</p>
        ) : (
          <table className="w-full text-left text-base">
            <caption className="sr-only">Coladas cerradas</caption>
            <thead>
              <tr>
                <th scope="col">Colada</th>
                <th scope="col">Cuba</th>
                <th scope="col">Clase</th>
                <th scope="col">Aprobación</th>
                <th scope="col">Corrección</th>
                <th scope="col">Acción</th>
              </tr>
            </thead>
            <tbody>
              {q.data.map((p) => {
                const delMes = p.fecha.slice(0, 7) === mes;
                const reabierta = (p.reabierta_at ?? null) !== null;
                const pendiente = p.correccion_pendiente === 1;
                return (
                  <tr key={p.id}>
                    <td className="cifras">
                      {p.identificador ?? `${p.fecha} · C${String(p.numero)}`}
                    </td>
                    <td>{et(p.cuba)}</td>
                    <td>{et(p.clase)}</td>
                    <td>{et(p.aprobacion)}</td>
                    <td>
                      {pendiente ? (
                        <strong className="text-warning-700">Corrección pendiente</strong>
                      ) : reabierta ? (
                        'Reabierta'
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      {esSupervisor && !pendiente && (delMes || reabierta) && (
                        <Boton
                          variante="secundario"
                          onClick={() => {
                            abrir(p);
                          }}
                        >
                          Solicitar corrección
                        </Boton>
                      )}
                      {esAdmin && !esSupervisor && !pendiente && !delMes && !reabierta && (
                        <Boton
                          variante="secundario"
                          cargando={reabrir.isPending && reabrir.variables === p.id}
                          onClick={() => {
                            reabrir.mutate(p.id);
                          }}
                        >
                          Reabrir
                        </Boton>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Tarjeta>
      {elegida !== null && (
        <form onSubmit={enviar} className="flex flex-col gap-6">
          <h2 className="text-xl font-bold text-ink-950">
            Corrección de {elegida.identificador ?? elegida.fecha}
          </h2>
          <SeccionCarga
            catalogo={items}
            familia={elegida.familia}
            valores={carga}
            onCambio={setCarga}
          />
          <Tarjeta titulo="Piezas">
            <table className="w-full text-left text-base">
              <caption className="sr-only">Renglones de la colada</caption>
              <thead>
                <tr>
                  <th scope="col">Producto</th>
                  <th scope="col">Piezas buenas</th>
                  <th scope="col">Piezas malas</th>
                </tr>
              </thead>
              <tbody>
                {elegida.renglones.map((r) => (
                  <tr key={r.id}>
                    <td className="cifras">{r.codigo ?? r.producto_codigo ?? r.product_id}</td>
                    <td>
                      <CampoNumerico
                        etiqueta={`Buenas de ${r.codigo ?? r.producto_codigo ?? r.product_id}`}
                        etiquetaOculta
                        tipo="entero"
                        value={valores[r.id]?.buenas ?? ''}
                        onValor={(t) => {
                          setValores((v) => ({
                            ...v,
                            [r.id]: { buenas: t, malas: v[r.id]?.malas ?? '0' },
                          }));
                        }}
                      />
                    </td>
                    <td>
                      <CampoNumerico
                        etiqueta={`Malas de ${r.codigo ?? r.producto_codigo ?? r.product_id}`}
                        etiquetaOculta
                        tipo="entero"
                        value={valores[r.id]?.malas ?? ''}
                        onValor={(t) => {
                          setValores((v) => ({
                            ...v,
                            [r.id]: { buenas: v[r.id]?.buenas ?? '0', malas: t },
                          }));
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {elegida.renglones.length > 0 && (
              <p className="mt-2 text-base text-ink-700">
                Antes:{' '}
                {elegida.renglones
                  .map(
                    (r) =>
                      `${r.codigo ?? r.producto_codigo ?? ''} ${formatearCantidad(r.buenas)}/${formatearCantidad(r.malas)}`,
                  )
                  .join(' · ')}
              </p>
            )}
          </Tarjeta>
          <Tarjeta titulo="Observación y motivo">
            <div className="flex flex-col gap-3">
              <AreaTexto
                etiqueta="Observación de la colada"
                maxLength={1000}
                value={observacion}
                onChange={(ev) => {
                  setObservacion(ev.target.value);
                }}
              />
              <AreaTexto
                etiqueta="Motivo de la corrección"
                value={motivo}
                onChange={(ev) => {
                  setMotivo(ev.target.value);
                }}
                requerido
              />
            </div>
          </Tarjeta>
          {errores.length > 0 && (
            <Aviso tono="error" anunciar titulo="Revise la corrección">
              <ul className="list-disc pl-5">
                {errores.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </Aviso>
          )}
          <div className="flex gap-3">
            <Boton
              type="submit"
              disabled={motivo.trim() === ''}
              cargando={solicitar.isPending}
              textoCargando="Enviando…"
            >
              Enviar corrección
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
    </div>
  );
}
