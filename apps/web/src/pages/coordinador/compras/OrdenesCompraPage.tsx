import { ESTADOS_ORDEN_COMPRA, type EstadoOrdenCompra } from '@catmetal/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSesion } from '../../../auth';
import {
  Boton,
  Campo,
  EnlaceBoton,
  EstadoVacio,
  SelectCorto,
  Tarjeta,
} from '../../../components/ui';
import { Cargando, ErrorConsulta, SinConexionAdmin } from '../../../features/admin/EstadosConsulta';
import { useEnLinea } from '../../../features/admin/formularios';
import { apiCompras, CLAVES_COMPRAS } from '../../../features/compras/api';
import { Insignia } from '../../../features/logistica/Insignia';
import { useDiferido } from '../../../features/logistica/useDiferido';
import { reintentarConsulta } from '../../../features/validacion/mensajes';
import { tienePermisoCacheado } from '../../../rutas/acceso';
import { NOMBRE_ESTADO_ORDEN_COMPRA, TONO_ESTADO_ORDEN_COMPRA } from './estado';

const OPCIONES_ESTADO = ESTADOS_ORDEN_COMPRA.map((e) => ({
  valor: e,
  etiqueta: NOMBRE_ESTADO_ORDEN_COMPRA[e],
}));

/**
 * `/coordinador/ordenes-compra`: lista con búsqueda por número o cliente (`ordenes_compra.ver`:
 * coordinador y admin). Crear es solo del coordinador (`ordenes_compra.gestionar`). Solo en línea.
 */
export function OrdenesCompraPage() {
  const enLinea = useEnLinea();
  const usuario = useSesion((s) => s.usuario);
  const permisos = useSesion((s) => s.permisos);
  const puedeCrear = tienePermisoCacheado({ usuario, permisos }, 'ordenes_compra.gestionar');
  const [texto, setTexto] = useState('');
  const q = useDiferido(texto);
  const [estado, setEstado] = useState<EstadoOrdenCompra | ''>('');

  const consulta = useInfiniteQuery({
    retry: reintentarConsulta,
    queryKey: CLAVES_COMPRAS.lista(q, estado),
    queryFn: ({ pageParam }) => apiCompras.listar(q, pageParam, estado),
    initialPageParam: null as string | null,
    getNextPageParam: (ultima) => ultima.siguiente_cursor,
    enabled: enLinea,
  });
  const ordenes = consulta.data?.pages.flatMap((p) => p.ordenes_compra);

  let contenido;
  if (ordenes === undefined) {
    contenido = !enLinea ? (
      <SinConexionAdmin />
    ) : consulta.isError ? (
      <ErrorConsulta
        error={consulta.error}
        titulo="No se pudieron cargar las órdenes de compra"
        alReintentar={() => void consulta.refetch()}
      />
    ) : (
      <Cargando texto="Cargando órdenes de compra…" />
    );
  } else if (ordenes.length === 0) {
    contenido = (
      <EstadoVacio
        titulo={
          q === '' && estado === '' ? 'No hay órdenes de compra' : 'No hay órdenes con este filtro'
        }
        texto={
          q === '' && estado === ''
            ? 'Aún no se ha registrado ninguna.'
            : 'Cambie el número, el cliente o el estado.'
        }
      />
    );
  } else {
    contenido = (
      <>
        <ul aria-label="Órdenes de compra" className="flex flex-col divide-y divide-line-200">
          {ordenes.map((o) => (
            <li
              key={o.id}
              aria-label={`${o.numero} · ${o.cliente}`}
              className="flex flex-col gap-2 py-4 lg:flex-row lg:items-center lg:justify-between"
            >
              <div>
                <p className="text-base font-semibold text-ink-950">
                  <span className="cifras">{o.numero}</span> · {o.cliente}
                </p>
                <p className="cifras text-[0.9375rem] text-ink-500">
                  Fecha {o.fecha}
                  {o.fecha_envio !== null && ` · Envío ${o.fecha_envio}`}
                </p>
                <p className="mt-2 flex flex-wrap gap-2">
                  <Insignia tono={TONO_ESTADO_ORDEN_COMPRA[o.estado]}>
                    {NOMBRE_ESTADO_ORDEN_COMPRA[o.estado]}
                  </Insignia>
                  {o.falta_pdf ? (
                    <Insignia tono="peligro">Falta PDF</Insignia>
                  ) : (
                    <Insignia tono={o.pdf_subido ? 'exito' : 'neutro'}>
                      {o.pdf_subido ? 'PDF adjunto' : 'PDF por subir'}
                    </Insignia>
                  )}
                </p>
              </div>
              <EnlaceBoton
                to={`/coordinador/ordenes-compra/${o.id}`}
                aria-label={`Ver detalle de la orden de compra ${o.numero}`}
              >
                Ver detalle
              </EnlaceBoton>
            </li>
          ))}
        </ul>
        {consulta.hasNextPage && (
          <div className="mt-4 flex justify-center">
            <Boton
              variante="secundario"
              cargando={consulta.isFetchingNextPage}
              textoCargando="Cargando…"
              onClick={() => void consulta.fetchNextPage()}
            >
              Cargar más órdenes
            </Boton>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-ink-950">Órdenes de compra</h1>
        {puedeCrear && (
          <EnlaceBoton to="/coordinador/ordenes-compra/nueva" variante="primario">
            Nueva orden de compra
          </EnlaceBoton>
        )}
      </div>
      <p className="text-base text-ink-700">
        Esta pantalla necesita conexión.{' '}
        {puedeCrear
          ? 'Cada orden de compra se registra a mano, con su PDF adjunto.'
          : 'Usted puede consultarlas, pero no crearlas.'}
      </p>
      <Tarjeta>
        <div className="mb-4 grid gap-4 sm:grid-cols-[1fr_16rem]">
          <Campo
            etiqueta="Buscar"
            type="search"
            autoComplete="off"
            ayuda="Por número o cliente."
            value={texto}
            onChange={(evento) => setTexto(evento.target.value)}
          />
          <SelectCorto
            etiqueta="Estado"
            opciones={OPCIONES_ESTADO}
            textoVacio="Todos los estados"
            value={estado}
            onChange={(evento) =>
              setEstado(
                (ESTADOS_ORDEN_COMPRA as readonly string[]).includes(evento.target.value)
                  ? (evento.target.value as EstadoOrdenCompra)
                  : '',
              )
            }
          />
        </div>
        {contenido}
      </Tarjeta>
    </div>
  );
}
