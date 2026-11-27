import { formatearCantidad, formatearCOP, formatearFechaHora } from '@catmetal/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ChangeEvent } from 'react';
import { Link, useParams } from 'react-router';
import { useSesion } from '../../../auth';
import { Aviso, Boton, Campo, Tarjeta, useAvisos } from '../../../components/ui';
import { BarraAvance } from '../../../components/ui/BarraAvance';
import { mensajeDeError } from '../../../features/admin/errores';
import { Cargando, ErrorConsulta, SinConexionAdmin } from '../../../features/admin/EstadosConsulta';
import { useEnLinea } from '../../../features/admin/formularios';
import { apiCompras, CLAVES_COMPRAS } from '../../../features/compras/api';
import { DialogoAsignacion } from '../../../features/compras/DialogoAsignacion';
import {
  esPdfYaSubido,
  mensajeSubidaPdf,
  sha256Hex,
  validarPdfCliente,
} from '../../../features/compras/pdf';
import { Insignia } from '../../../features/logistica/Insignia';
import { guardarArchivo } from '../../../features/validacion/descarga';
import { reintentarConsulta } from '../../../features/validacion/mensajes';
import { tienePermisoCacheado } from '../../../rutas/acceso';
import { NOMBRE_ESTADO_ORDEN_COMPRA, TONO_ESTADO_ORDEN_COMPRA } from './estado';

/**
 * `/coordinador/ordenes-compra/:id`: detalle con el avance por línea (asignado ÷ pedido), la
 * descarga del PDF (`ordenes_compra.ver`) y, solo para el coordinador (`ordenes_compra.gestionar`),
 * la subida del PDF pendiente y la asignación de piezas recibidas. El admin solo lee.
 */
export function DetalleOrdenCompraPage() {
  const { id = '' } = useParams();
  const enLinea = useEnLinea();
  const queryClient = useQueryClient();
  const avisos = useAvisos();
  const usuario = useSesion((s) => s.usuario);
  const permisos = useSesion((s) => s.permisos);
  const sesion = { usuario, permisos };
  const puedeGestionar = tienePermisoCacheado(sesion, 'ordenes_compra.gestionar');
  const puedeVerOrdenes = tienePermisoCacheado(sesion, 'ordenes_produccion.gestionar');
  const [lineaAsignar, setLineaAsignar] = useState<string | null>(null);
  const [errorPdf, setErrorPdf] = useState<string | null>(null);
  const [descargando, setDescargando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);

  const consulta = useQuery({
    retry: reintentarConsulta,
    queryKey: CLAVES_COMPRAS.detalle(id),
    queryFn: () => apiCompras.detalle(id),
    enabled: enLinea && id !== '',
  });

  function recargar() {
    void queryClient.invalidateQueries({ queryKey: CLAVES_COMPRAS.todas });
  }

  async function descargar(numero: string) {
    setErrorPdf(null);
    setDescargando(true);
    try {
      const { blob, nombre } = await apiCompras.descargarPdf(id);
      guardarArchivo(blob, nombre ?? `orden-de-compra-${numero}.pdf`);
    } catch (error) {
      setErrorPdf(mensajeDeError(error));
    } finally {
      setDescargando(false);
    }
  }

  async function subir(evento: ChangeEvent<HTMLInputElement>, sha256Declarado: string | null) {
    const archivo = evento.target.files?.[0];
    if (archivo === undefined) {
      return;
    }
    setErrorPdf(null);
    const problema = await validarPdfCliente(archivo);
    if (problema !== null) {
      setErrorPdf(problema);
      return;
    }
    const bytes = await archivo.arrayBuffer();
    if (sha256Declarado !== null && (await sha256Hex(bytes)) !== sha256Declarado) {
      setErrorPdf('Este PDF no es el declarado al crear la orden. Elija el mismo archivo.');
      return;
    }
    setSubiendo(true);
    try {
      await apiCompras.subirPdf(id, bytes);
      avisos.mostrar({ tono: 'exito', titulo: 'PDF subido', mensaje: archivo.name });
      recargar();
    } catch (error) {
      if (esPdfYaSubido(error)) {
        recargar();
      } else {
        setErrorPdf(mensajeSubidaPdf(error));
      }
    } finally {
      setSubiendo(false);
    }
  }

  /** v2.1 (A6): adjunta el PDF a una orden que no lo tiene (declara tamaño y huella, y lo sube). */
  async function adjuntar(evento: ChangeEvent<HTMLInputElement>) {
    const archivo = evento.target.files?.[0];
    if (archivo === undefined) {
      return;
    }
    setErrorPdf(null);
    const problema = await validarPdfCliente(archivo);
    if (problema !== null) {
      setErrorPdf(problema);
      return;
    }
    const bytes = await archivo.arrayBuffer();
    setSubiendo(true);
    try {
      await apiCompras.adjuntarPdf(id, {
        tamano_bytes: bytes.byteLength,
        sha256: await sha256Hex(bytes),
      });
      await apiCompras.subirPdf(id, bytes);
      avisos.mostrar({ tono: 'exito', titulo: 'PDF adjuntado', mensaje: archivo.name });
      recargar();
    } catch (error) {
      if (esPdfYaSubido(error)) {
        recargar();
      } else {
        setErrorPdf(mensajeSubidaPdf(error));
        // El PDF quedó declarado pero no subido: se vuelve a mostrar la subida pendiente.
        recargar();
      }
    } finally {
      setSubiendo(false);
    }
  }

  let cuerpo;
  if (consulta.data === undefined) {
    cuerpo = !enLinea ? (
      <SinConexionAdmin />
    ) : consulta.isError ? (
      <ErrorConsulta
        error={consulta.error}
        titulo="No se pudo cargar la orden de compra"
        alReintentar={() => void consulta.refetch()}
      />
    ) : (
      <Cargando texto="Cargando la orden de compra…" />
    );
  } else {
    const { orden_compra: oc, lineas, asignaciones } = consulta.data;
    const linea = lineas.find((l) => l.id === lineaAsignar) ?? null;
    const cerrada = oc.estado === 'cerrada';
    cuerpo = (
      <>
        {oc.falta_pdf && (
          <Aviso tono="advertencia" titulo="Falta el PDF de esta orden de compra">
            No admite asignaciones hasta que su PDF esté subido (adjuntarlo o terminar la subida
            pendiente).
            {puedeGestionar ? '' : ' Pida al coordinador que lo adjunte.'}
          </Aviso>
        )}
        {cerrada && (
          <Aviso tono="info" titulo="Orden de compra cerrada">
            Ya tiene asignado todo lo que pidió el cliente: no admite más asignaciones. Si el
            administrador corrige una asignación y vuelve a faltar cantidad, se reabre sola.
          </Aviso>
        )}
        <Tarjeta titulo="Datos" acento>
          <dl className="grid gap-3 text-base md:grid-cols-2">
            <div>
              <dt className="text-sm text-ink-500">Cliente</dt>
              <dd className="font-semibold text-ink-950">{oc.cliente}</dd>
            </div>
            <div>
              <dt className="text-sm text-ink-500">Fecha de la orden</dt>
              <dd className="cifras">{oc.fecha}</dd>
            </div>
            <div>
              <dt className="text-sm text-ink-500">Fecha de envío</dt>
              <dd className="cifras">{oc.fecha_envio ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-sm text-ink-500">Observaciones</dt>
              <dd>{oc.observaciones ?? '—'}</dd>
            </div>
          </dl>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Insignia tono={TONO_ESTADO_ORDEN_COMPRA[oc.estado]}>
              {NOMBRE_ESTADO_ORDEN_COMPRA[oc.estado]}
            </Insignia>
            {oc.falta_pdf && oc.pdf_tamano_bytes === null ? (
              <Insignia tono="peligro">Falta PDF</Insignia>
            ) : (
              <Insignia tono={oc.pdf_subido ? 'exito' : 'neutro'}>
                {oc.pdf_subido ? 'PDF adjunto' : 'PDF por subir'}
              </Insignia>
            )}
            {oc.pdf_subido && (
              <Boton
                variante="secundario"
                cargando={descargando}
                textoCargando="Descargando…"
                disabled={!enLinea}
                onClick={() => void descargar(oc.numero)}
              >
                Descargar PDF
              </Boton>
            )}
          </div>
          {oc.falta_pdf && oc.pdf_tamano_bytes === null && puedeGestionar && (
            <div className="mt-4 max-w-xl">
              <Campo
                etiqueta="Adjuntar PDF"
                type="file"
                accept=".pdf,application/pdf"
                disabled={!enLinea || subiendo}
                ayuda="Máximo 10 MB. Queda registrado quién lo adjuntó."
                onChange={(e) => void adjuntar(e)}
              />
            </div>
          )}
          {!oc.pdf_subido && oc.pdf_tamano_bytes !== null && puedeGestionar && (
            <div className="mt-4 max-w-xl">
              <Campo
                etiqueta="Subir el PDF pendiente"
                type="file"
                accept=".pdf,application/pdf"
                disabled={!enLinea || subiendo}
                ayuda={
                  oc.pdf_tamano_bytes === null
                    ? 'Máximo 10 MB.'
                    : `Debe ser el mismo archivo declarado al crear la orden (${formatearCantidad(oc.pdf_tamano_bytes)} bytes).`
                }
                onChange={(e) => void subir(e, oc.pdf_sha256)}
              />
            </div>
          )}
          {errorPdf !== null && (
            <div className="mt-4">
              <Aviso tono="error" anunciar titulo="PDF">
                {errorPdf}
              </Aviso>
            </div>
          )}
        </Tarjeta>

        <Tarjeta titulo="Líneas y avance">
          <ul
            aria-label="Líneas de la orden de compra"
            className="flex flex-col divide-y divide-line-200"
          >
            {lineas.map((l) => {
              const pct = l.cantidad === 0 ? 0 : (l.asignado / l.cantidad) * 100;
              const texto = `${formatearCantidad(l.asignado)} de ${formatearCantidad(l.cantidad)} ${l.unidad}`;
              return (
                <li
                  key={l.id}
                  aria-label={`Línea: ${l.descripcion}`}
                  className="flex flex-col gap-2 py-4 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-semibold text-ink-950">{l.descripcion}</p>
                    <p className="cifras text-[0.9375rem] text-ink-500">
                      {l.precio_unitario === null
                        ? 'Sin precio'
                        : `${formatearCOP(l.precio_unitario)} por ${l.unidad}`}
                    </p>
                    <div className="mt-2 flex max-w-md flex-col gap-1">
                      <BarraAvance
                        etiqueta={`Avance de ${l.descripcion}`}
                        porcentaje={pct}
                        texto={texto}
                      />
                      <p className="cifras text-[0.9375rem] text-ink-700">{texto} asignadas</p>
                    </div>
                  </div>
                  {puedeGestionar && (
                    <Boton
                      variante="secundario"
                      aria-label={`Asignar piezas de la línea: ${l.descripcion}`}
                      disabled={!enLinea || l.asignado >= l.cantidad || cerrada || oc.falta_pdf}
                      onClick={() => setLineaAsignar(l.id)}
                    >
                      Asignar piezas
                    </Boton>
                  )}
                </li>
              );
            })}
          </ul>
        </Tarjeta>

        {asignaciones.length > 0 && (
          <Tarjeta titulo="Asignaciones">
            <ul aria-label="Asignaciones" className="flex flex-col gap-2 text-base">
              {asignaciones.map((a) => {
                const l = lineas.find((x) => x.id === a.line_id);
                return (
                  <li key={a.id} className="flex flex-wrap items-center gap-x-3">
                    <span className="cifras font-semibold">{formatearCantidad(a.cantidad)}</span>
                    <span>{l?.descripcion ?? 'Línea'}</span>
                    <span className="text-ink-500">{formatearFechaHora(a.created_at)}</span>
                    {puedeVerOrdenes && (
                      <Link
                        to={`/coordinador/produccion/${a.order_id}`}
                        className="font-semibold text-brand-600 underline underline-offset-4"
                      >
                        Ver la orden de producción
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          </Tarjeta>
        )}

        {linea !== null && (
          <DialogoAsignacion
            linea={linea}
            asignaciones={asignaciones}
            alAsignada={() => {
              setLineaAsignar(null);
              avisos.mostrar({
                tono: 'exito',
                titulo: 'Piezas asignadas',
                mensaje: linea.descripcion,
              });
              recargar();
            }}
            alCancelar={() => setLineaAsignar(null)}
          />
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          to="/coordinador/ordenes-compra"
          className="inline-flex min-h-11 items-center text-base font-semibold text-brand-600 underline underline-offset-4"
        >
          ← Órdenes de compra
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-ink-950">
          {consulta.data === undefined
            ? 'Orden de compra'
            : `Orden de compra ${consulta.data.orden_compra.numero}`}
        </h1>
      </div>
      {cuerpo}
    </div>
  );
}
