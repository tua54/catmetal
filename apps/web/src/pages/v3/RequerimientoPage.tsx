import { formatearCantidad, uuidv7 } from '@catmetal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Boton, Campo, Tarjeta, TextoCargando, useAvisos } from '../../components/ui';
import { mensajeDeError } from '../../features/admin/errores';
import { apiV3 } from '../../features/v3/api';

/** Requerimiento de producción (V1): líneas con prioridad y fecha, cumplimiento por cascada e impresión. */
export function RequerimientoPage() {
  const avisos = useAvisos();
  const cliente = useQueryClient();
  const q = useQuery({ queryKey: ['v3', 'lineas'], queryFn: apiV3.lineas });
  const [f, setF] = useState({
    cliente: '',
    product_id: '',
    unidades: '',
    fecha: '',
    prioridad: '2',
  });
  const crear = useMutation({
    mutationFn: () =>
      apiV3.crearLinea({
        lineas: [
          {
            id: uuidv7(),
            prioridad: Number(f.prioridad),
            cliente: f.cliente,
            product_id: f.product_id,
            unidades: Number(f.unidades),
            fecha_entrega: f.fecha,
          },
        ],
      }),
    onSuccess: () => {
      void cliente.invalidateQueries({ queryKey: ['v3'] });
      avisos.mostrar({ tono: 'exito', titulo: 'Línea creada' });
    },
    onError: (e) =>
      avisos.mostrar({ tono: 'error', titulo: 'No se creó', mensaje: mensajeDeError(e) }),
  });
  const imprimir = useMutation({
    mutationFn: () =>
      apiV3.imprimir((q.data ?? []).filter((l) => l.estado === 'nueva').map((l) => l.id)),
    onSuccess: () => {
      void cliente.invalidateQueries({ queryKey: ['v3'] });
      window.print();
    },
    onError: (e) =>
      avisos.mostrar({ tono: 'error', titulo: 'No se imprimió', mensaje: mensajeDeError(e) }),
  });
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    crear.mutate();
  };
  const campo = (k: keyof typeof f, etiqueta: string, tipo = 'text') => (
    <Campo
      etiqueta={etiqueta}
      type={tipo}
      value={f[k]}
      onChange={(ev) => setF((p) => ({ ...p, [k]: ev.target.value }))}
    />
  );
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">Requerimiento de producción</h1>
      <form onSubmit={enviar}>
        <Tarjeta titulo="Nueva línea">
          <div className="grid gap-3 md:grid-cols-5">
            {campo('cliente', 'Cliente')}
            {campo('product_id', 'Producto (id)')}
            {campo('unidades', 'Unidades', 'number')}
            {campo('fecha', 'Fecha de entrega', 'date')}
            {campo('prioridad', 'Prioridad', 'number')}
          </div>
          <div className="mt-4">
            <Boton type="submit" cargando={crear.isPending} textoCargando="Guardando…">
              Agregar línea
            </Boton>
          </div>
        </Tarjeta>
      </form>
      <Tarjeta titulo="Líneas">
        {q.isPending ? (
          <TextoCargando texto="Cargando…" />
        ) : q.isError ? (
          <p className="text-base text-ink-700">No se pudo cargar. Se necesita conexión.</p>
        ) : (
          <>
            <table className="w-full text-left text-base">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Prioridad</th>
                  <th>Cliente</th>
                  <th>Producto</th>
                  <th>Cumplidas</th>
                  <th>Entrega</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {q.data.map((l) => (
                  <tr key={l.id}>
                    <td className="cifras">{l.codigo}</td>
                    <td className="cifras">{l.prioridad}</td>
                    <td>{l.cliente}</td>
                    <td className="cifras">{l.producto_codigo}</td>
                    <td className="cifras">
                      {formatearCantidad(l.cumplidas)} / {formatearCantidad(l.unidades)}
                    </td>
                    <td className="cifras">{l.fecha_entrega}</td>
                    <td>{l.estado}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-4">
              <Boton
                variante="secundario"
                onClick={() => imprimir.mutate()}
                cargando={imprimir.isPending}
              >
                Imprimir líneas nuevas
              </Boton>
            </div>
          </>
        )}
      </Tarjeta>
    </div>
  );
}
