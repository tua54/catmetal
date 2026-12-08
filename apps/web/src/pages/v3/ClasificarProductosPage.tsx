import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Boton, SelectCorto, Tarjeta, TextoCargando, useAvisos } from '../../components/ui';
import { mensajeDeError } from '../../features/admin/errores';
import { apiV3 } from '../../features/v3/api';

/** Productos sin clase (datos de productos de la v3): el coordinador les asigna familia y clase. */
export function ClasificarProductosPage() {
  const avisos = useAvisos();
  const cliente = useQueryClient();
  const faltan = useQuery({ queryKey: ['v3', 'sin-clase'], queryFn: apiV3.productosSinClase });
  const cat = useQuery({ queryKey: ['v3', 'catalogos'], queryFn: apiV3.catalogos });
  const [eleccion, setEleccion] = useState<Record<string, { familia: string; clase: string }>>({});
  const guardar = useMutation({
    mutationFn: ({ id, familia, clase }: { id: string; familia: string; clase: string }) =>
      apiV3.clasificar(id, familia, clase),
    onSuccess: () => {
      void cliente.invalidateQueries({ queryKey: ['v3'] });
      avisos.mostrar({ tono: 'exito', titulo: 'Producto clasificado' });
    },
    onError: (e) =>
      avisos.mostrar({ tono: 'error', titulo: 'No se guardó', mensaje: mensajeDeError(e) }),
  });
  const items = (cat.data ?? []).filter((i) => i.activo === 1);
  const familias = items
    .filter((i) => i.tipo === 'familia')
    .map((i) => ({ valor: i.clave, etiqueta: i.nombre }));
  const clases = (f: string) =>
    items
      .filter((i) => i.tipo === 'clase' && i.familia === f)
      .map((i) => ({ valor: i.clave, etiqueta: i.nombre }));
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">Productos sin clase</h1>
      <Tarjeta titulo="Completar familia y clase">
        {faltan.isPending ? (
          <TextoCargando texto="Cargando…" />
        ) : faltan.isError ? (
          <p className="text-base text-ink-700">No se pudo cargar. Se necesita conexión.</p>
        ) : faltan.data.length === 0 ? (
          <p className="text-base text-ink-700">Todos los productos tienen clase.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line-200">
            {faltan.data.map((p) => {
              const e = eleccion[p.id] ?? { familia: '', clase: '' };
              return (
                <li
                  key={p.id}
                  className="grid items-end gap-3 py-3 md:grid-cols-[2fr_1fr_1fr_auto]"
                >
                  <span className="text-base">
                    <span className="cifras font-semibold">{p.codigo}</span> · {p.descripcion}
                  </span>
                  <SelectCorto
                    etiqueta={`Familia · ${p.codigo}`}
                    textoVacio="Seleccione…"
                    opciones={familias}
                    value={e.familia}
                    onChange={(ev) =>
                      setEleccion((x) => ({
                        ...x,
                        [p.id]: { familia: ev.target.value, clase: '' },
                      }))
                    }
                  />
                  <SelectCorto
                    etiqueta={`Clase · ${p.codigo}`}
                    textoVacio="Seleccione…"
                    opciones={clases(e.familia)}
                    value={e.clase}
                    onChange={(ev) =>
                      setEleccion((x) => ({ ...x, [p.id]: { ...e, clase: ev.target.value } }))
                    }
                  />
                  <Boton
                    disabled={e.familia === '' || e.clase === ''}
                    onClick={() => guardar.mutate({ id: p.id, ...e })}
                  >
                    Guardar
                  </Boton>
                </li>
              );
            })}
          </ul>
        )}
      </Tarjeta>
    </div>
  );
}
