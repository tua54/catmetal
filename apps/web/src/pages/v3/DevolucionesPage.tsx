import { diaBogota, formatearCantidad, uuidv7 } from '@catmetal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  TituloPantalla,
  Boton,
  AreaTexto,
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
import { apiV3, type Devolucion, type DisponibleDevolucion } from '../../features/v3/api';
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

  // Formulario (v3.5, I5): cliente → productos entregados → varias líneas → datos comunes.
  const ocs = useQuery({
    queryKey: ['v3', 'ocs'],
    queryFn: () => apiCompras.listar(''),
    enabled: puedeGestionar,
  });
  const clientes = useQuery({
    queryKey: ['v3', 'clientes-devolucion'],
    queryFn: apiV3.clientesDevolucion,
    enabled: puedeGestionar,
  });
  const [clienteElegido, setClienteElegido] = useState<string | null>(null);
  const [ocFijada, setOcFijada] = useState<string | null>(null);
  const disponibles = useQuery({
    queryKey: ['v3', 'disponibles-cliente', clienteElegido],
    queryFn: () => apiV3.disponiblesCliente(clienteElegido ?? ''),
    enabled: clienteElegido !== null,
  });
  /** Líneas marcadas por producto: la orden de compra elegida y la cantidad. */
  const [marcadas, setMarcadas] = useState<Record<string, { ocId: string; cantidad: string }>>({});
  const [motivo, setMotivo] = useState('');
  const [observacion, setObservacion] = useState('');
  const [fecha, setFecha] = useState(hoy);
  const [entrega, setEntrega] = useState('');
  const [archivo, setArchivo] = useState<File | null>(null);
  const [errorArchivo, setErrorArchivo] = useState<string | null>(null);
  const [creada, setCreada] = useState<{ codigos: string[] } | null>(null);

  // Productos entregados al cliente (o a la orden de compra fijada), con sus órdenes de compra.
  const porProducto = new Map<string, DisponibleDevolucion[]>();
  for (const d of disponibles.data ?? []) {
    if (ocFijada !== null && d.purchase_order_id !== ocFijada) {
      continue;
    }
    porProducto.set(d.product_id, [...(porProducto.get(d.product_id) ?? []), d]);
  }
  const productos = [...porProducto.values()];
  const fila = (productoId: string) => {
    const m = marcadas[productoId];
    const d =
      m === undefined
        ? undefined
        : porProducto.get(productoId)?.find((x) => x.purchase_order_id === m.ocId);
    const n = m === undefined ? 0 : numeroDeTexto(m.cantidad, 'entero');
    return { m, d, n, excede: d !== undefined && n > d.disponible };
  };
  const ids = Object.keys(marcadas);
  const hayExceso = ids.some((id) => fila(id).excede);
  const hayVacias = ids.some((id) => fila(id).n < 1);
  const marcar = (productoId: string, opciones: DisponibleDevolucion[], sí: boolean) =>
    setMarcadas((prev) => {
      const { [productoId]: _quitada, ...resto } = prev;
      void _quitada;
      const primera = opciones.find((o) => o.disponible > 0) ?? opciones[0];
      return sí && primera?.purchase_order_id !== undefined
        ? { ...resto, [productoId]: { ocId: primera.purchase_order_id, cantidad: '' } }
        : resto;
    });

  const crear = useMutation({
    mutationFn: async () => {
      const id = uuidv7();
      const lineas = ids.map((productoId) => ({
        id: uuidv7(),
        purchase_order_id: marcadas[productoId]?.ocId ?? '',
        product_id: productoId,
        cantidad: fila(productoId).n,
        req_line_id: uuidv7(),
      }));
      const r = await apiV3.crearDevolucionGrupo({
        id,
        motivo,
        fecha,
        fecha_entrega: entrega,
        ...(observacion.trim() === '' ? {} : { observacion: observacion.trim() }),
        lineas,
      });
      if (archivo !== null && lineas[0] !== undefined) {
        await apiV3.subirEvidencia(lineas[0].id, await archivo.arrayBuffer(), archivo.type);
      }
      return r;
    },
    onSuccess: async (r) => {
      await cliente.invalidateQueries({ queryKey: ['v3'] });
      const lineas = await apiV3.lineas();
      setCreada({
        codigos: r.lineas
          .map((l) => lineas.find((x) => x.id === l.req_line_id)?.codigo ?? '')
          .filter((c) => c !== ''),
      });
      setMarcadas({});
      setObservacion('');
      setArchivo(null);
      avisos.mostrar({ tono: 'exito', titulo: 'Devolución registrada' });
    },
    onError: (e) =>
      avisos.mostrar({ tono: 'error', titulo: 'No se registró', mensaje: mensajeDeError(e) }),
  });
  const anular = useMutation({
    mutationFn: ({ id, motivo: m, completa }: { id: string; motivo: string; completa: boolean }) =>
      apiV3.anularDevolucion(id, m, completa),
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
  const pedirAnular = (d: Devolucion, completa: boolean) => {
    const m = window.prompt(
      completa
        ? 'Motivo para anular la devolución completa (todos sus productos):'
        : `Motivo para anular la devolución de ${d.codigo} (${String(d.cantidad)}):`,
    );
    if (m !== null && m.trim() !== '') {
      anular.mutate({ id: d.id, motivo: m.trim(), completa });
    }
  };

  const ind = indicador.data;
  return (
    <div className="flex flex-col gap-6">
      <TituloPantalla>Devoluciones</TituloPantalla>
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
            <div className="grid gap-3 md:grid-cols-2">
              <SelectBuscable
                etiqueta="Cliente"
                requerido
                valor={clienteElegido}
                opciones={(clientes.data ?? []).map((c) => ({ valor: c, etiqueta: c }))}
                alCambiar={(v) => {
                  setClienteElegido(v);
                  setOcFijada(null);
                  setMarcadas({});
                  setCreada(null);
                }}
                placeholder="Escriba el nombre del cliente"
              />
              <SelectBuscable
                etiqueta="O busque por orden de compra"
                valor={ocFijada}
                opciones={(ocs.data?.ordenes_compra ?? []).map((o) => ({
                  valor: o.id,
                  etiqueta: o.numero,
                  secundario: o.cliente,
                }))}
                alCambiar={(v) => {
                  // La orden de compra fija su cliente.
                  const o = ocs.data?.ordenes_compra.find((x) => x.id === v);
                  if (o !== undefined) {
                    setClienteElegido(o.cliente);
                    setOcFijada(v);
                    setMarcadas({});
                    setCreada(null);
                  }
                }}
                placeholder="Escriba el número"
              />
            </div>
            {clienteElegido !== null && (
              <div className="mt-4">
                <h3 className="text-base font-bold text-ink-950">
                  Productos entregados a {clienteElegido}
                </h3>
                {disponibles.isPending ? (
                  <TextoCargando texto="Cargando…" />
                ) : productos.length === 0 ? (
                  <p className="mt-2 text-base text-ink-700">
                    Este cliente no tiene productos entregados para devolver.
                  </p>
                ) : (
                  <table className="mt-2 w-full text-left text-base">
                    <caption className="sr-only">Productos entregados al cliente</caption>
                    <thead>
                      <tr>
                        <th scope="col">Devolver</th>
                        <th scope="col">Producto</th>
                        <th scope="col">Orden de compra</th>
                        <th scope="col">Entregado</th>
                        <th scope="col">Ya devuelto</th>
                        <th scope="col">Cantidad devuelta</th>
                      </tr>
                    </thead>
                    <tbody>
                      {productos.map((opciones) => {
                        const base = opciones[0];
                        if (base === undefined) {
                          return null;
                        }
                        const { m, d, excede } = fila(base.product_id);
                        return (
                          <tr key={base.product_id}>
                            <td>
                              <input
                                type="checkbox"
                                className="size-5"
                                aria-label={`Devolver ${base.codigo}`}
                                checked={m !== undefined}
                                onChange={(e) =>
                                  marcar(base.product_id, opciones, e.target.checked)
                                }
                              />
                            </td>
                            <td>
                              <span className="cifras font-semibold">{base.codigo}</span> ·{' '}
                              {base.descripcion}
                            </td>
                            <td className="cifras">
                              {opciones.length === 1 || m === undefined ? (
                                (d ?? base).numero_oc
                              ) : (
                                <select
                                  aria-label={`Orden de compra de ${base.codigo}`}
                                  className="rounded border border-ink-300 p-2"
                                  value={m.ocId}
                                  onChange={(e) =>
                                    setMarcadas((prev) => ({
                                      ...prev,
                                      [base.product_id]: { ...m, ocId: e.target.value },
                                    }))
                                  }
                                >
                                  {opciones.map((o) => (
                                    <option key={o.purchase_order_id} value={o.purchase_order_id}>
                                      {o.numero_oc} (disponible {formatearCantidad(o.disponible)})
                                    </option>
                                  ))}
                                </select>
                              )}
                            </td>
                            <td className="cifras">{formatearCantidad((d ?? base).entregado)}</td>
                            <td className="cifras">{formatearCantidad((d ?? base).devuelto)}</td>
                            <td>
                              {m !== undefined && (
                                <CampoNumerico
                                  etiqueta={`Cantidad de ${base.codigo}`}
                                  etiquetaOculta
                                  tipo="entero"
                                  requerido
                                  value={m.cantidad}
                                  onValor={(v) =>
                                    setMarcadas((prev) => ({
                                      ...prev,
                                      [base.product_id]: { ...m, cantidad: v },
                                    }))
                                  }
                                  ayuda={`Hasta ${formatearCantidad(d?.disponible ?? 0)}`}
                                  error={excede ? 'Supera lo que se puede devolver.' : undefined}
                                />
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            )}
            <div className="mt-4 grid gap-3 md:grid-cols-3">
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
            <div className="mt-3">
              <AreaTexto
                etiqueta="Observación (opcional)"
                maxLength={500}
                value={observacion}
                onChange={(e) => {
                  setObservacion(e.target.value);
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
                disabled={
                  ids.length === 0 ||
                  hayExceso ||
                  hayVacias ||
                  errorArchivo !== null ||
                  entrega === ''
                }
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
                  {creada.codigos.join(', ') || 'en el requerimiento'}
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
                        <span className="flex flex-wrap gap-2">
                          <Boton
                            variante="secundario"
                            onClick={() => {
                              pedirAnular(d, false);
                            }}
                          >
                            Anular
                          </Boton>
                          {d.group_id != null && (
                            <Boton
                              variante="secundario"
                              onClick={() => {
                                pedirAnular(d, true);
                              }}
                            >
                              Anular devolución completa
                            </Boton>
                          )}
                        </span>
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
