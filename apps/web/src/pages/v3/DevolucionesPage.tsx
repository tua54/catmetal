import { diaBogota, formatearCantidad, uuidv7 } from '@catmetal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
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
import { mensajeDeError } from '../../features/admin/errores';
import { crearApiCompras } from '../../features/compras/api';
import { useEtiquetas } from '../../features/v3/useEtiquetas';
import { apiV3, type Devolucion } from '../../features/v3/api';
import { useSesion } from '../../auth';

const apiCompras = crearApiCompras();
const REPOSICION = {
  pendiente: 'Sin reponer',
  parcial: 'Reposición parcial',
  repuesta: 'Repuesta',
  anulada: 'Anulada',
} as const;
const TIPOS_EVIDENCIA = ['image/jpeg', 'image/png', 'application/pdf'];
const MAX_EVIDENCIA = 5 * 1024 * 1024;

/** Devoluciones del cliente (V3c): lista con filtros, formulario con tope y orden de reposición. */
export function DevolucionesPage() {
  const avisos = useAvisos();
  const cliente = useQueryClient();
  const permisos = useSesion((e) => e.permisos);
  const puedeGestionar = permisos.includes('ordenes_compra.gestionar');
  const lista = useQuery({ queryKey: ['v3', 'devoluciones'], queryFn: apiV3.devoluciones });
  const hoy = diaBogota(new Date().toISOString());
  const indicador = useQuery({
    queryKey: ['v3', 'ind-devoluciones'],
    queryFn: () => apiV3.indicadorDevoluciones(`${hoy.slice(0, 8)}01`, hoy),
  });
  const catalogos = useQuery({ queryKey: ['v3', 'catalogos'], queryFn: apiV3.catalogos });
  const et = useEtiquetas();
  const motivos = (catalogos.data ?? []).filter(
    (c) => c.tipo === 'motivo_devolucion' && c.activo === 1,
  );

  // Filtros
  const [fCliente, setFCliente] = useState('');
  const [fOc, setFOc] = useState('');
  const [fProducto, setFProducto] = useState('');
  const [fDesde, setFDesde] = useState('');
  const [fHasta, setFHasta] = useState('');
  const [fRepo, setFRepo] = useState('');
  const visibles = (lista.data ?? []).filter(
    (d) =>
      d.cliente.toLowerCase().includes(fCliente.toLowerCase()) &&
      d.numero_oc.toLowerCase().includes(fOc.toLowerCase()) &&
      d.codigo.toLowerCase().includes(fProducto.toLowerCase()) &&
      (fDesde === '' || d.fecha >= fDesde) &&
      (fHasta === '' || d.fecha <= fHasta) &&
      (fRepo === '' || d.reposicion === fRepo),
  );

  // Formulario
  const ocs = useQuery({
    queryKey: ['v3', 'ocs'],
    queryFn: () => apiCompras.listar(''),
    enabled: puedeGestionar,
  });
  const [ocId, setOcId] = useState<string | null>(null);
  const disponibles = useQuery({
    queryKey: ['v3', 'disponibles', ocId],
    queryFn: () => apiV3.disponibles(ocId ?? ''),
    enabled: ocId !== null,
  });
  const [productoId, setProductoId] = useState('');
  const [cantidad, setCantidad] = useState('');
  const [motivo, setMotivo] = useState('');
  const [fecha, setFecha] = useState(hoy);
  const [entrega, setEntrega] = useState('');
  const [archivo, setArchivo] = useState<File | null>(null);
  const [errorArchivo, setErrorArchivo] = useState<string | null>(null);
  const [creada, setCreada] = useState<{ codigo: string } | null>(null);

  const elegido = disponibles.data?.find((d) => d.product_id === productoId);
  const excede = elegido !== undefined && numeroDeTexto(cantidad, 'entero') > elegido.disponible;

  const crear = useMutation({
    mutationFn: async () => {
      const id = uuidv7();
      const r = await apiV3.crearDevolucion({
        id,
        purchase_order_id: ocId,
        product_id: productoId,
        cantidad: numeroDeTexto(cantidad, 'entero'),
        motivo,
        fecha,
        fecha_entrega: entrega,
        req_line_id: uuidv7(),
      });
      if (archivo !== null) {
        await apiV3.subirEvidencia(id, await archivo.arrayBuffer(), archivo.type);
      }
      return r;
    },
    onSuccess: async (r) => {
      await cliente.invalidateQueries({ queryKey: ['v3'] });
      const lineas = await apiV3.lineas();
      setCreada({ codigo: lineas.find((l) => l.id === r.req_line_id)?.codigo ?? '' });
      setCantidad('');
      setArchivo(null);
      avisos.mostrar({ tono: 'exito', titulo: 'Devolución registrada' });
    },
    onError: (e) =>
      avisos.mostrar({ tono: 'error', titulo: 'No se registró', mensaje: mensajeDeError(e) }),
  });
  const anular = useMutation({
    mutationFn: ({ id, motivo: m }: { id: string; motivo: string }) =>
      apiV3.anularDevolucion(id, m),
    onSuccess: () => {
      void cliente.invalidateQueries({ queryKey: ['v3'] });
      avisos.mostrar({ tono: 'exito', titulo: 'Devolución anulada' });
    },
    onError: (e) =>
      avisos.mostrar({ tono: 'error', titulo: 'No se anuló', mensaje: mensajeDeError(e) }),
  });

  const elegirArchivo = (f: File | undefined) => {
    setErrorArchivo(null);
    setArchivo(null);
    if (f === undefined) {
      return;
    }
    if (!TIPOS_EVIDENCIA.includes(f.type)) {
      setErrorArchivo('La evidencia debe ser una foto (JPG o PNG) o un PDF.');
    } else if (f.size > MAX_EVIDENCIA) {
      setErrorArchivo('La evidencia pesa más de 5 MB.');
    } else {
      setArchivo(f);
    }
  };
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    setCreada(null);
    crear.mutate();
  };
  const pedirAnular = (d: Devolucion) => {
    const m = window.prompt(
      `Motivo para anular la devolución de ${d.codigo} (${String(d.cantidad)}):`,
    );
    if (m !== null && m.trim() !== '') {
      anular.mutate({ id: d.id, motivo: m.trim() });
    }
  };

  const ind = indicador.data;
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">Devoluciones</h1>
      {ind !== undefined && (
        <Tarjeta titulo="Devoluciones del mes">
          <dl className="grid gap-3 text-base md:grid-cols-5">
            <div>
              <dt className="text-ink-700">Piezas devueltas</dt>
              <dd className="cifras text-xl font-bold">
                {formatearCantidad(ind.piezas_devueltas)}
              </dd>
            </div>
            <div>
              <dt className="text-ink-700">Kg devueltos</dt>
              <dd className="cifras text-xl font-bold">{formatearCantidad(ind.kg_devueltos)}</dd>
            </div>
            <div>
              <dt className="text-ink-700">% sobre lo entregado</dt>
              <dd className="cifras text-xl font-bold">
                {ind.pct_sobre_entregado === null
                  ? '—'
                  : `${ind.pct_sobre_entregado.toLocaleString('es-CO', { maximumFractionDigits: 1 })} %`}
              </dd>
            </div>
            <div>
              <dt className="text-ink-700">Reposiciones pendientes</dt>
              <dd className="cifras text-xl font-bold">{ind.reposiciones_pendientes}</dd>
            </div>
            <div>
              <dt className="text-ink-700">Costo de reposición no cobrable</dt>
              <dd className="cifras text-xl font-bold">
                {ind.costo_reposicion_no_cobrable.toLocaleString('es-CO', {
                  style: 'currency',
                  currency: 'COP',
                  maximumFractionDigits: 0,
                })}
              </dd>
            </div>
          </dl>
        </Tarjeta>
      )}
      {puedeGestionar && (
        <form onSubmit={enviar}>
          <Tarjeta titulo="Registrar devolución">
            <div className="grid gap-3 md:grid-cols-3">
              <SelectBuscable
                etiqueta="Orden de compra"
                requerido
                valor={ocId}
                opciones={(ocs.data?.ordenes_compra ?? []).map((o) => ({
                  valor: o.id,
                  etiqueta: o.numero,
                  secundario: o.cliente,
                }))}
                alCambiar={(v) => {
                  setOcId(v);
                  setProductoId('');
                  setCreada(null);
                }}
                placeholder="Escriba el número o el cliente"
              />
              <label className="text-base font-medium text-ink-950">
                Producto
                <select
                  className="mt-1 block w-full rounded border border-ink-300 p-2"
                  value={productoId}
                  required
                  disabled={ocId === null}
                  onChange={(e) => {
                    setProductoId(e.target.value);
                  }}
                >
                  <option value="">Elija…</option>
                  {(disponibles.data ?? []).map((d) => (
                    <option key={d.product_id} value={d.product_id}>
                      {d.codigo} · {d.descripcion}
                    </option>
                  ))}
                </select>
              </label>
              <CampoNumerico
                etiqueta="Cantidad (piezas)"
                tipo="entero"
                requerido
                value={cantidad}
                onValor={setCantidad}
                ayuda={
                  elegido === undefined
                    ? undefined
                    : `Entregado ${formatearCantidad(elegido.entregado)} · ya devuelto ${formatearCantidad(elegido.devuelto)} · disponible ${formatearCantidad(elegido.disponible)}`
                }
                error={excede ? 'Supera lo que se puede devolver.' : undefined}
              />
              <label className="text-base font-medium text-ink-950">
                Motivo
                <select
                  className="mt-1 block w-full rounded border border-ink-300 p-2"
                  value={motivo}
                  required
                  onChange={(e) => {
                    setMotivo(e.target.value);
                  }}
                >
                  <option value="">Elija…</option>
                  {motivos.map((m) => (
                    <option key={m.clave} value={m.clave}>
                      {m.nombre}
                    </option>
                  ))}
                </select>
              </label>
              <Campo
                etiqueta="Fecha de la devolución"
                type="date"
                requerido
                value={fecha}
                onChange={(e) => {
                  setFecha(e.target.value);
                }}
              />
              <Campo
                etiqueta="Fecha de entrega de la reposición"
                type="date"
                requerido
                value={entrega}
                onChange={(e) => {
                  setEntrega(e.target.value);
                }}
              />
            </div>
            <label className="mt-3 block text-base font-medium text-ink-950">
              Evidencia (opcional: foto o PDF, máximo 5 MB)
              <input
                type="file"
                accept="image/jpeg,image/png,application/pdf"
                className="mt-1 block"
                onChange={(e) => {
                  elegirArchivo(e.target.files?.[0]);
                }}
              />
            </label>
            {errorArchivo !== null && (
              <p role="alert" className="mt-2 text-base text-danger-700">
                {errorArchivo}
              </p>
            )}
            <div className="mt-4">
              <Boton
                type="submit"
                disabled={excede || ocId === null || errorArchivo !== null}
                cargando={crear.isPending}
                textoCargando="Guardando…"
              >
                Registrar devolución
              </Boton>
            </div>
            {creada !== null && (
              <p role="status" className="mt-3 text-base text-ink-950">
                Se creó la orden de reposición{' '}
                <Link className="font-bold underline" to="/coordinador/requerimiento">
                  {creada.codigo || 'en el requerimiento'}
                </Link>{' '}
                (marcada «Devolución»).
              </p>
            )}
          </Tarjeta>
        </form>
      )}
      <Tarjeta titulo="Lista de devoluciones">
        <div className="mb-3 grid gap-3 md:grid-cols-6">
          <Campo
            etiqueta="Cliente"
            value={fCliente}
            onChange={(e) => {
              setFCliente(e.target.value);
            }}
          />
          <Campo
            etiqueta="Orden de compra"
            value={fOc}
            onChange={(e) => {
              setFOc(e.target.value);
            }}
          />
          <Campo
            etiqueta="Producto"
            value={fProducto}
            onChange={(e) => {
              setFProducto(e.target.value);
            }}
          />
          <Campo
            etiqueta="Desde"
            type="date"
            value={fDesde}
            onChange={(e) => {
              setFDesde(e.target.value);
            }}
          />
          <Campo
            etiqueta="Hasta"
            type="date"
            value={fHasta}
            onChange={(e) => {
              setFHasta(e.target.value);
            }}
          />
          <label className="text-base font-medium text-ink-950">
            Reposición
            <select
              className="mt-1 block w-full rounded border border-ink-300 p-2"
              value={fRepo}
              onChange={(e) => {
                setFRepo(e.target.value);
              }}
            >
              <option value="">Todas</option>
              {Object.entries(REPOSICION).map(([k, t]) => (
                <option key={k} value={k}>
                  {t}
                </option>
              ))}
            </select>
          </label>
        </div>
        {lista.isPending ? (
          <TextoCargando texto="Cargando…" />
        ) : lista.isError ? (
          <p className="text-base text-ink-700">No se pudo cargar. Se necesita conexión.</p>
        ) : visibles.length === 0 ? (
          <p className="text-base text-ink-700">No hay devoluciones con esos filtros.</p>
        ) : (
          <table className="w-full text-left text-base">
            <caption className="sr-only">Devoluciones del cliente</caption>
            <thead>
              <tr>
                <th scope="col">Fecha</th>
                <th scope="col">Cliente</th>
                <th scope="col">Orden de compra</th>
                <th scope="col">Producto</th>
                <th scope="col">Cantidad</th>
                <th scope="col">Motivo</th>
                <th scope="col">Reposición</th>
                <th scope="col">Evidencia</th>
                {puedeGestionar && <th scope="col">Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {visibles.map((d) => (
                <tr key={d.id}>
                  <td className="cifras">{d.fecha}</td>
                  <td>{d.cliente}</td>
                  <td className="cifras">{d.numero_oc}</td>
                  <td className="cifras">{d.codigo}</td>
                  <td className="cifras">{formatearCantidad(d.cantidad)}</td>
                  <td>{et(d.motivo)}</td>
                  <td>
                    {REPOSICION[d.reposicion]}
                    {d.req_codigo !== null && ` · ${d.req_codigo} (Devolución)`}
                    {d.reposicion !== 'anulada' &&
                      ` · ${formatearCantidad(d.repuestas)}/${formatearCantidad(d.cantidad)}`}
                  </td>
                  <td>{d.tiene_evidencia === 1 ? 'Sí' : 'No'}</td>
                  {puedeGestionar && (
                    <td>
                      {d.estado === 'registrada' && d.repuestas === 0 && (
                        <Boton
                          variante="secundario"
                          onClick={() => {
                            pedirAnular(d);
                          }}
                        >
                          Anular
                        </Boton>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Tarjeta>
    </div>
  );
}
