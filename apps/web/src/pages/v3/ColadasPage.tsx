import { diaBogota, formatearCantidad } from '@catmetal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  AreaTexto,
  Boton,
  CampoNumerico,
  Tarjeta,
  TextoCargando,
  useAvisos,
} from '../../components/ui';
import { useSesion } from '../../auth';
import { mensajeDeError } from '../../features/admin/errores';
import { numeroDeTexto } from '../../lib/numero';
import { apiV3, type PourDetalle } from '../../features/v3/api';
import { useEtiquetas } from '../../features/v3/useEtiquetas';

/**
 * Coladas cerradas (V4): el supervisor solicita la corrección de las del mes; el administrador puede
 * reabrir y corregir las de cualquier mes. Los cambios quedan pendientes hasta que el administrador
 * los aprueba. Las coladas con una corrección pendiente se marcan.
 */
export function ColadasPage({ conTitulo = true }: { conTitulo?: boolean } = {}) {
  const avisos = useAvisos();
  const cliente = useQueryClient();
  const esAdmin = useSesion((e) => e.permisos.includes('correcciones.registrar'));
  const q = useQuery({ queryKey: ['v3', 'coladas-cerradas'], queryFn: apiV3.poursCerradas });
  const et = useEtiquetas();
  const mes = diaBogota(new Date().toISOString()).slice(0, 7);
  const [elegida, setElegida] = useState<PourDetalle | null>(null);
  const [valores, setValores] = useState<Record<string, { buenas: string; malas: string }>>({});
  const [motivo, setMotivo] = useState('');

  const abrir = (p: PourDetalle) => {
    setElegida(p);
    setMotivo('');
    setValores(
      Object.fromEntries(
        p.renglones.map((r) => [r.id, { buenas: String(r.buenas), malas: String(r.malas) }]),
      ),
    );
  };
  const solicitar = useMutation({
    mutationFn: () =>
      apiV3.solicitarCorreccion(
        elegida?.id ?? '',
        motivo.trim(),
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
      avisos.mostrar({
        tono: 'exito',
        titulo: 'Corrección solicitada',
        mensaje: 'Queda pendiente hasta que el administrador la apruebe.',
      });
    },
    onError: (e) =>
      avisos.mostrar({ tono: 'error', titulo: 'No se solicitó', mensaje: mensajeDeError(e) }),
  });
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    solicitar.mutate();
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
                return (
                  <tr key={p.id}>
                    <td className="cifras">
                      {p.identificador ?? `${p.fecha} · C${String(p.numero)}`}
                    </td>
                    <td>{et(p.cuba)}</td>
                    <td>{et(p.clase)}</td>
                    <td>{et(p.aprobacion)}</td>
                    <td>
                      {p.correccion_pendiente === 1 ? (
                        <strong className="text-warning-700">Corrección pendiente</strong>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      {p.correccion_pendiente !== 1 && (delMes || esAdmin) && (
                        <Boton
                          variante="secundario"
                          onClick={() => {
                            abrir(p);
                          }}
                        >
                          {delMes ? 'Solicitar corrección' : 'Reabrir y corregir'}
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
        <form onSubmit={enviar}>
          <Tarjeta titulo={`Corrección de ${elegida.identificador ?? elegida.fecha}`}>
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
            <p className="mt-2 text-base text-ink-700">
              Antes:{' '}
              {elegida.renglones
                .map(
                  (r) =>
                    `${r.codigo ?? r.producto_codigo ?? ''} ${formatearCantidad(r.buenas)}/${formatearCantidad(r.malas)}`,
                )
                .join(' · ')}
            </p>
            <div className="mt-3">
              <AreaTexto
                etiqueta="Motivo de la corrección"
                value={motivo}
                onChange={(ev) => {
                  setMotivo(ev.target.value);
                }}
                requerido
              />
            </div>
            <div className="mt-4 flex gap-3">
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
          </Tarjeta>
        </form>
      )}
    </div>
  );
}
