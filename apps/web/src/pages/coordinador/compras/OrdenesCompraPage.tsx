import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSesion } from '../../../auth';
import { Boton, Campo, EnlaceBoton, EstadoVacio, Tarjeta } from '../../../components/ui';
import { Cargando, ErrorConsulta, SinConexionAdmin } from '../../../features/admin/EstadosConsulta';
import { useEnLinea } from '../../../features/admin/formularios';
import { apiCompras, CLAVES_COMPRAS } from '../../../features/compras/api';
import { Insignia } from '../../../features/logistica/Insignia';
import { useDiferido } from '../../../features/logistica/useDiferido';
import { reintentarConsulta } from '../../../features/validacion/mensajes';
import { tienePermisoCacheado } from '../../../rutas/acceso';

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

  const consulta = useInfiniteQuery({
    retry: reintentarConsulta,
    queryKey: CLAVES_COMPRAS.lista(q),
    queryFn: ({ pageParam }) => apiCompras.listar(q, pageParam),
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
        titulo={q === '' ? 'No hay órdenes de compra' : 'No hay órdenes con esta búsqueda'}
        texto={q === '' ? 'Aún no se ha registrado ninguna.' : 'Cambie el número o el cliente.'}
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
                <p className="mt-2">
                  <Insignia tono={o.pdf_subido ? 'exito' : 'neutro'}>
                    {o.pdf_subido ? 'PDF adjunto' : 'Sin PDF'}
                  </Insignia>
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
        <div className="mb-4 max-w-xl">
          <Campo
            etiqueta="Buscar"
            type="search"
            autoComplete="off"
            ayuda="Por número o cliente."
            value={texto}
            onChange={(evento) => setTexto(evento.target.value)}
          />
        </div>
        {contenido}
      </Tarjeta>
    </div>
  );
}
