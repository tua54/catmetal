import { formatearCantidad, uuidv7 } from '@catmetal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  Boton,
  Campo,
  CampoNumerico,
  SelectBuscable,
  Tarjeta,
  TextoCargando,
  useAvisos,
} from '../../components/ui';
import { numeroDeTexto } from '../../lib/numero';
import { crearApiLogistica } from '../../features/logistica/api';
import { mensajeDeError } from '../../features/admin/errores';
import { ConsolidadoDiario } from '../../features/requerimiento/ConsolidadoDiario';
import { hojaOrdenes, porcentajeCumplido } from '../../features/requerimiento/exportar';
import { ImportarRequerimiento } from '../../features/requerimiento/ImportarRequerimiento';
import { descargarXlsx } from '../../features/requerimiento/xlsx-escribir';
import { apiV3, type ResultadoImpresion } from '../../features/v3/api';
import { useEtiquetas } from '../../features/v3/useEtiquetas';

/** Requerimiento de producción (V1): líneas con prioridad y fecha, cumplimiento por cascada e impresión. */
const apiLogistica = crearApiLogistica();

export function RequerimientoPage() {
  const avisos = useAvisos();
  const cliente = useQueryClient();
  const q = useQuery({ queryKey: ['v3', 'lineas'], queryFn: apiV3.lineas });
  const et = useEtiquetas();
  const productos = useQuery({
    queryKey: ['v3', 'productos-activos'],
    queryFn: () => apiLogistica.productosActivos(),
  });
  const [filtro, setFiltro] = useState('');
  const visibles = (q.data ?? [])
    .filter((l) => filtro === '' || l.estado === filtro)
    .sort((a, b) => (a.orden_codigo === b.orden_codigo ? a.linea - b.linea : 0));
  // v3.5 (I1): las líneas se muestran agrupadas por orden de producción.
  const ordenes = [...new Set(visibles.map((l) => l.orden_codigo))].map((codigo) => ({
    codigo,
    lineas: visibles.filter((l) => l.orden_codigo === codigo),
  }));
  const clientesQ = useQuery({
    queryKey: ['v3', 'clientes-req'],
    queryFn: apiV3.clientesDevolucion,
  });
  const clientes = [
    ...new Set([...(clientesQ.data ?? []), ...(q.data ?? []).map((l) => l.cliente)]),
  ].sort((a, b) => a.localeCompare(b, 'es'));
  const [clienteNuevo, setClienteNuevo] = useState('');
  const [ordenDestino, setOrdenDestino] = useState('');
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
        ...(ordenDestino === '' ? {} : { orden_codigo: ordenDestino }),
        lineas: [
          {
            id: uuidv7(),
            prioridad: numeroDeTexto(f.prioridad, 'entero'),
            cliente: clienteNuevo.trim() === '' ? f.cliente : clienteNuevo.trim(),
            product_id: f.product_id,
            unidades: numeroDeTexto(f.unidades, 'entero'),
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
  const [lote, setLote] = useState('');
  const [paraImprimir, setParaImprimir] = useState<ResultadoImpresion | null>(null);
  const imprimir = useMutation({
    mutationFn: (v: { formato: 'pdf' | 'excel'; copia?: number }) =>
      apiV3.imprimir(v.formato, v.copia),
    onSuccess: (r, v) => {
      void cliente.invalidateQueries({ queryKey: ['v3'] });
      if (r.lineas.length === 0) {
        avisos.mostrar({
          tono: 'info',
          titulo: 'No hay órdenes nuevas',
          mensaje: 'Las que ya se imprimieron o descargaron no se repiten.',
        });
        return;
      }
      const etiqueta = r.copia ? 'COPIA' : undefined;
      if (v.formato === 'excel') {
        descargarXlsx(
          `ordenes-lote-${String(r.lote?.numero ?? 0)}${r.copia ? '-COPIA' : ''}.xlsx`,
          [hojaOrdenes(r.lineas, etiqueta, et)],
        );
      } else {
        setParaImprimir(r);
        setTimeout(() => {
          window.print();
        }, 100);
      }
    },
    onError: (e) =>
      avisos.mostrar({ tono: 'error', titulo: 'No se imprimió', mensaje: mensajeDeError(e) }),
  });
  const clienteElegido = clienteNuevo.trim() === '' ? f.cliente : clienteNuevo.trim();
  const ordenesDelCliente = ordenes.filter(
    (o) =>
      o.lineas[0]?.cliente === clienteElegido &&
      o.lineas[0].tipo === 'normal' &&
      o.lineas.some((l) => l.estado !== 'anulada'),
  );
  const productoElegido = (productos.data ?? []).find((p) => p.id === f.product_id);
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    crear.mutate();
  };
  const entero = (k: 'unidades' | 'prioridad', etiqueta: string) => (
    <CampoNumerico
      etiqueta={etiqueta}
      tipo="entero"
      value={f[k]}
      onValor={(t) => setF((p) => ({ ...p, [k]: t }))}
    />
  );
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
            <SelectBuscable
              etiqueta="Cliente"
              valor={f.cliente === '' ? null : f.cliente}
              opciones={clientes.map((c) => ({ valor: c, etiqueta: c }))}
              alCambiar={(v) => {
                setF((prev) => ({ ...prev, cliente: v }));
                setOrdenDestino('');
              }}
              placeholder="Elija el cliente"
            />
            <SelectBuscable
              etiqueta="Producto"
              requerido
              valor={f.product_id === '' ? null : f.product_id}
              opciones={(productos.data ?? []).map((p) => ({
                valor: p.id,
                etiqueta: p.codigo,
                secundario: p.descripcion,
              }))}
              alCambiar={(v) => {
                setF((prev) => ({ ...prev, product_id: v }));
              }}
              placeholder="Escriba el código o la descripción"
            />
            {entero('unidades', 'Unidades')}
            {campo('fecha', 'Fecha de entrega', 'date')}
            {entero('prioridad', 'Prioridad')}
          </div>
          <div className="mt-3 grid gap-3 md:grid-cols-3">
            <Campo
              etiqueta="Cliente nuevo (solo si no está en la lista)"
              value={clienteNuevo}
              onChange={(ev) => {
                setClienteNuevo(ev.target.value);
                setOrdenDestino('');
              }}
            />
            <label className="text-base font-medium text-ink-950">
              Orden de producción
              <select
                className="mt-1 block w-full rounded border border-ink-300 p-2"
                value={ordenDestino}
                onChange={(ev) => {
                  setOrdenDestino(ev.target.value);
                }}
              >
                <option value="">Orden nueva</option>
                {ordenesDelCliente.map((o) => (
                  <option key={o.codigo} value={o.codigo}>
                    Agregar a {o.codigo} ({o.lineas.length} líneas)
                  </option>
                ))}
              </select>
            </label>
            {productoElegido !== undefined && (
              <p className="self-end text-base text-ink-700">
                {productoElegido.descripcion}
                {productoElegido.ruta_habitual
                  ? ' · Etapas: ' +
                    productoElegido.ruta_habitual
                      .split(',')
                      .map((e) => et(e))
                      .join(' → ')
                  : ''}
              </p>
            )}
          </div>
          <div className="mt-4">
            <Boton type="submit" cargando={crear.isPending} textoCargando="Guardando…">
              Agregar línea
            </Boton>
          </div>
        </Tarjeta>
      </form>
      <ImportarRequerimiento />
      <ConsolidadoDiario />
      <Tarjeta titulo="Líneas">
        {q.isPending ? (
          <TextoCargando texto="Cargando…" />
        ) : q.isError ? (
          <p className="text-base text-ink-700">No se pudo cargar. Se necesita conexión.</p>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-end gap-3">
              <label className="text-base font-medium text-ink-950">
                Estado
                <select
                  className="ml-2 rounded border border-ink-300 p-2"
                  value={filtro}
                  onChange={(e) => {
                    setFiltro(e.target.value);
                  }}
                >
                  <option value="">Todos</option>
                  <option value="nueva">Nueva</option>
                  <option value="activa">Activa</option>
                  <option value="anulada">Anulada</option>
                </select>
              </label>
              <Boton
                variante="secundario"
                onClick={() => {
                  descargarXlsx('ordenes-de-produccion.xlsx', [
                    hojaOrdenes(visibles, undefined, et),
                  ]);
                }}
              >
                Descargar Excel
              </Boton>
            </div>
            <table className="w-full text-left text-base">
              <thead>
                <tr>
                  <th>Línea</th>
                  <th>Prioridad</th>
                  <th>Cliente</th>
                  <th>Producto</th>
                  <th>Etapas</th>
                  <th>Solicitado</th>
                  <th>Producido bueno</th>
                  <th>Malas</th>
                  <th>Pendiente</th>
                  <th>% cumplido</th>
                  <th>Por aprobar</th>
                  <th>Entrega</th>
                  <th>Semáforo</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {ordenes.flatMap((o) => [
                  <tr key={`orden-${o.codigo}`} className="bg-ink-100">
                    <th colSpan={14} scope="colgroup" className="cifras">
                      Orden {o.codigo} · {o.lineas[0]?.cliente} · {o.lineas.length}{' '}
                      {o.lineas.length === 1 ? 'línea' : 'líneas'} · Solicitado{' '}
                      {formatearCantidad(o.lineas.reduce((a, l) => a + l.unidades, 0))} · Producido{' '}
                      {formatearCantidad(
                        o.lineas.reduce((a, l) => a + l.cumplidas - (l.por_aprobar ?? 0), 0),
                      )}{' '}
                      · Malas {formatearCantidad(o.lineas.reduce((a, l) => a + (l.malas ?? 0), 0))}
                    </th>
                  </tr>,
                  ...o.lineas.map((l) => (
                    <tr key={l.id}>
                      <td className="cifras">{l.codigo}</td>
                      <td className="cifras">{l.prioridad}</td>
                      <td>{l.cliente}</td>
                      <td>
                        <span className="cifras">{l.producto_codigo}</span>
                        {l.producto_descripcion === undefined ? '' : ` · ${l.producto_descripcion}`}
                      </td>
                      <td>
                        {l.ruta === undefined || l.ruta === null
                          ? '—'
                          : l.ruta
                              .split(',')
                              .map((e) => et(e))
                              .join(' → ')}
                      </td>
                      <td className="cifras">{formatearCantidad(l.unidades)}</td>
                      <td className="cifras">
                        {formatearCantidad(l.cumplidas - (l.por_aprobar ?? 0))}
                      </td>
                      <td className="cifras">{formatearCantidad(l.malas ?? 0)}</td>
                      <td className="cifras">
                        {formatearCantidad(l.pendientes ?? Math.max(0, l.unidades - l.cumplidas))}
                      </td>
                      <td className="cifras">{porcentajeCumplido(l).toLocaleString('es-CO')} %</td>
                      <td className="cifras">{formatearCantidad(l.por_aprobar ?? 0)}</td>
                      <td className="cifras">{l.fecha_entrega}</td>
                      <td>{l.semaforo === undefined ? '' : et(l.semaforo)}</td>
                      <td>{et(l.estado)}</td>
                    </tr>
                  )),
                ])}
              </tbody>
            </table>
            <div className="mt-4 flex flex-wrap items-end gap-3">
              <Boton
                variante="secundario"
                onClick={() => {
                  imprimir.mutate({ formato: 'pdf' });
                }}
                cargando={imprimir.isPending}
              >
                Imprimir líneas nuevas (PDF)
              </Boton>
              <Boton
                variante="secundario"
                onClick={() => {
                  imprimir.mutate({ formato: 'excel' });
                }}
                cargando={imprimir.isPending}
              >
                Descargar líneas nuevas (Excel)
              </Boton>
              <CampoNumerico
                etiqueta="N.º de lote a reimprimir"
                tipo="entero"
                value={lote}
                onValor={setLote}
              />
              <Boton
                variante="secundario"
                disabled={lote === ''}
                onClick={() => {
                  imprimir.mutate({ formato: 'excel', copia: numeroDeTexto(lote, 'entero') });
                }}
              >
                Reimprimir lote (COPIA, Excel)
              </Boton>
            </div>
            {paraImprimir !== null && (
              <section aria-label="Lote impreso" className="mt-4">
                <h2 className="text-lg font-bold">
                  Lote {String(paraImprimir.lote?.numero ?? '')}
                  {paraImprimir.copia ? ' · COPIA' : ''}
                </h2>
                <ul>
                  {paraImprimir.lineas.map((l) => (
                    <li key={l.id} className="cifras">
                      {l.codigo} · {l.cliente} · {l.producto_codigo} · {l.unidades}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </Tarjeta>
    </div>
  );
}
