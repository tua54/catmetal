import { diaBogota, formatearCantidad } from '@catmetal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Boton, Campo, SelectCorto, Tarjeta, TextoCargando, useAvisos } from '../../components/ui';
import { mensajeDeError } from '../../features/admin/errores';
import { apiV3, type PourDetalle } from '../../features/v3/api';
import { useEtiquetas } from '../../features/v3/useEtiquetas';

const FAMILIAS = ['nodular', 'gris', 'aceros'] as const;

/**
 * v3.4 (H6, H7): «Coladas» del administrador. Consulta de SOLO LECTURA de todas las coladas
 * (abiertas, cerradas y aprobadas) con filtros por fecha, familia, clase y cuba, y el detalle
 * completo: carga, consumibles, piezas, aprobación y observación. No solicita correcciones (eso es
 * del supervisor); fuera del mes puede «Reabrir» una colada cerrada.
 */
export function ConsultaColadasPage() {
  const avisos = useAvisos();
  const cliente = useQueryClient();
  const et = useEtiquetas();
  const [fecha, setFecha] = useState('');
  const [familia, setFamilia] = useState('');
  const [clase, setClase] = useState('');
  const [cuba, setCuba] = useState('');
  const q = useQuery({
    queryKey: ['v3', 'coladas-consulta', fecha],
    queryFn: () => apiV3.poursTodas(fecha),
  });
  const cat = useQuery({
    queryKey: ['v3', 'catalogos'],
    queryFn: apiV3.catalogos,
    staleTime: 3_600_000,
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
  const mes = diaBogota(new Date().toISOString()).slice(0, 7);
  const items = cat.data ?? [];
  const opciones = (tipo: string, fam = '') =>
    items
      .filter((i) => i.tipo === tipo && i.activo === 1 && (fam === '' || i.familia === fam))
      .map((i) => ({ valor: i.clave, etiqueta: i.nombre }));
  const coladas = (q.data ?? []).filter(
    (p) =>
      (familia === '' || p.familia === familia) &&
      (clase === '' || p.clase === clase) &&
      (cuba === '' || p.cuba === cuba),
  );
  const estadoDe = (p: PourDetalle) =>
    p.estado === 'abierta'
      ? p.renglones.length === 0
        ? 'Abierta · falta registrar piezas'
        : 'Abierta'
      : `Cerrada · ${et(p.aprobacion)}`;

  return (
    <div className="flex flex-col gap-6">
      <h2 className="text-2xl font-bold text-ink-950">Coladas</h2>
      <Tarjeta titulo="Filtros">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <Campo
            etiqueta="Fecha"
            type="date"
            value={fecha}
            onChange={(e) => {
              setFecha(e.target.value);
            }}
          />
          <SelectCorto
            etiqueta="Familia"
            textoVacio="Todas"
            opciones={FAMILIAS.map((f) => ({ valor: f, etiqueta: et(f) }))}
            value={familia}
            onChange={(e) => {
              setFamilia(e.target.value);
              setClase('');
            }}
          />
          <SelectCorto
            etiqueta="Clase"
            textoVacio="Todas"
            opciones={opciones('clase', familia)}
            value={clase}
            onChange={(e) => {
              setClase(e.target.value);
            }}
          />
          <SelectCorto
            etiqueta="Cuba"
            textoVacio="Todas"
            opciones={opciones('cuba')}
            value={cuba}
            onChange={(e) => {
              setCuba(e.target.value);
            }}
          />
        </div>
      </Tarjeta>
      <Tarjeta titulo="Resultado">
        {q.isPending ? (
          <TextoCargando texto="Cargando…" />
        ) : q.isError ? (
          <p className="text-base text-ink-700">No se pudo cargar. Se necesita conexión.</p>
        ) : coladas.length === 0 ? (
          <p className="text-base text-ink-700">No hay coladas con esos filtros.</p>
        ) : (
          <ul className="flex flex-col gap-3" aria-label="Coladas">
            {coladas.map((p) => {
              const nombre = p.identificador ?? `${p.fecha} · C${String(p.numero)}`;
              const reabrible =
                p.estado === 'cerrada' &&
                p.correccion_pendiente !== 1 &&
                (p.reabierta_at ?? null) === null &&
                p.fecha.slice(0, 7) !== mes;
              return (
                <li key={p.id} className="rounded-md border border-line-200 p-3">
                  <details>
                    <summary className="flex min-h-12 cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 text-base">
                      <strong className="cifras">{nombre}</strong>
                      <span>{et(p.cuba)}</span>
                      <span>
                        {et(p.familia)} · {et(p.clase)}
                      </span>
                      <span>{estadoDe(p)}</span>
                      {p.correccion_pendiente === 1 && (
                        <strong className="text-warning-700">Corrección pendiente</strong>
                      )}
                      {(p.reabierta_at ?? null) !== null && <span>Reabierta</span>}
                    </summary>
                    <div className="mt-3 grid gap-4 sm:grid-cols-2">
                      <div>
                        <h3 className="font-semibold text-ink-950">Carga y consumibles</h3>
                        <ul className="text-base">
                          {(p.cargas ?? []).map((c) => (
                            <li key={`${c.tipo}|${c.clave}`} className="cifras">
                              {c.tipo === 'adicional' ? (c.nombre ?? 'Adicional') : et(c.clave)}:{' '}
                              {formatearCantidad(c.cantidad)} {c.unidad}
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <h3 className="font-semibold text-ink-950">Piezas (buenas / malas)</h3>
                        {p.renglones.length === 0 ? (
                          <p className="text-base text-ink-700">Sin piezas registradas.</p>
                        ) : (
                          <ul className="text-base">
                            {p.renglones.map((r) => (
                              <li key={r.id} className="cifras">
                                {r.codigo ?? r.producto_codigo ?? r.product_id}:{' '}
                                {formatearCantidad(r.buenas)} / {formatearCantidad(r.malas)}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      {(p.observacion ?? '') !== '' && (
                        <p className="text-base sm:col-span-2">
                          <strong>Observación:</strong> {p.observacion}
                        </p>
                      )}
                    </div>
                  </details>
                  {reabrible && (
                    <div className="mt-2">
                      <Boton
                        variante="secundario"
                        aria-label={`Reabrir ${nombre}`}
                        cargando={reabrir.isPending && reabrir.variables === p.id}
                        onClick={() => {
                          reabrir.mutate(p.id);
                        }}
                      >
                        Reabrir
                      </Boton>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Tarjeta>
    </div>
  );
}
