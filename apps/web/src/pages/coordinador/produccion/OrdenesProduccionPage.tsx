import { formatearCantidad } from '@catmetal/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  Boton,
  Campo,
  EnlaceBoton,
  EstadoVacio,
  IconoAdvertencia,
  SelectCorto,
  Tarjeta,
} from '../../../components/ui';
import { Cargando, ErrorConsulta, SinConexionAdmin } from '../../../features/admin/EstadosConsulta';
import { useEnLinea } from '../../../features/admin/formularios';
import {
  apiLogistica,
  CLAVES_LOGISTICA,
  type FiltroEstadoOrden,
  type FiltroTipoOrden,
  type FiltrosOrdenes,
} from '../../../features/logistica/api';
import { etiquetaRuta, resumenSaldo } from '../../../features/logistica/etiquetas';
import { Insignia } from '../../../features/logistica/Insignia';
import { useDiferido } from '../../../features/logistica/useDiferido';
import {
  diaBogota,
  esSuborden,
  estaVencida,
  formatearDia,
  NOMBRE_ETAPA,
} from '../../../features/produccion/etiquetas';
import { reintentarConsulta } from '../../../features/validacion/mensajes';

const OPCIONES_ESTADO = [
  { valor: 'abierta', etiqueta: 'Abiertas' },
  { valor: 'cerrada', etiqueta: 'Cerradas' },
  { valor: 'todas', etiqueta: 'Todas' },
] as const;

const OPCIONES_TIPO = [
  { valor: 'todas', etiqueta: 'Todas' },
  { valor: 'raiz', etiqueta: 'Solo órdenes principales' },
  { valor: 'suborden', etiqueta: 'Solo subórdenes' },
] as const;

/**
 * `/coordinador` (inicio): órdenes de producción con filtros (estado, principal o suborden,
 * búsqueda), el saldo de cada etapa de la ruta y la marca de vencida. Solo en línea.
 */
export function OrdenesProduccionPage() {
  const enLinea = useEnLinea();
  const [texto, setTexto] = useState('');
  const [estado, setEstado] = useState<FiltroEstadoOrden>('abierta');
  const [tipo, setTipo] = useState<FiltroTipoOrden>('todas');
  const filtros: FiltrosOrdenes = { q: useDiferido(texto), estado, tipo };

  const consulta = useInfiniteQuery({
    retry: reintentarConsulta,
    queryKey: CLAVES_LOGISTICA.ordenesLista(filtros),
    queryFn: ({ pageParam }) => apiLogistica.listarOrdenes(filtros, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (ultima) => ultima.siguiente_cursor,
    enabled: enLinea,
  });
  const ordenes = consulta.data?.pages.flatMap((pagina) => pagina.ordenes);
  const hoy = diaBogota();

  let contenido;
  if (ordenes === undefined) {
    contenido = !enLinea ? (
      <SinConexionAdmin />
    ) : consulta.isError ? (
      <ErrorConsulta
        error={consulta.error}
        titulo="No se pudieron cargar las órdenes"
        alReintentar={() => void consulta.refetch()}
      />
    ) : (
      <Cargando texto="Cargando órdenes…" />
    );
  } else if (ordenes.length === 0) {
    contenido = (
      <EstadoVacio
        titulo="No hay órdenes con estos filtros"
        texto="Cambie la búsqueda o los filtros, o cree una orden nueva."
        accion={
          <EnlaceBoton to="/coordinador/produccion/nueva" variante="primario">
            Nueva orden
          </EnlaceBoton>
        }
      />
    );
  } else {
    contenido = (
      <>
        <ul aria-label="Órdenes de producción" className="flex flex-col divide-y divide-line-200">
          {ordenes.map((orden) => (
            <li
              key={orden.id}
              aria-label={`Orden ${orden.codigo}`}
              className="flex flex-col gap-3 py-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-lg font-semibold text-ink-950">Orden {orden.codigo}</p>
                  <p className="text-base text-ink-700">
                    <span className="cifras font-semibold">{orden.producto_codigo}</span> ·{' '}
                    {orden.producto_descripcion}
                  </p>
                  <p className="cifras text-[0.9375rem] text-ink-500">
                    {orden.producto_cliente} · {formatearCantidad(orden.cantidad)}{' '}
                    {orden.cantidad === 1 ? 'pieza' : 'piezas'} · Entrega{' '}
                    {formatearDia(orden.fecha_entrega)} · Ruta {etiquetaRuta(orden.ruta)}
                  </p>
                </div>
                <p className="flex flex-wrap items-center gap-2">
                  {esSuborden(orden) && <Insignia tono="marca">Suborden</Insignia>}
                  {orden.estado === 'cerrada' && <Insignia tono="neutro">Cerrada</Insignia>}
                  {estaVencida(orden, hoy) && (
                    <Insignia tono="peligro">
                      <IconoAdvertencia className="size-4" />
                      Vencida
                    </Insignia>
                  )}
                </p>
              </div>
              <ul
                aria-label={`Etapas de la orden ${orden.codigo}`}
                className="flex flex-wrap gap-2 text-[0.9375rem]"
              >
                {orden.saldos.map((saldo) => (
                  <li
                    key={saldo.etapa}
                    className="rounded-lg border border-line-200 bg-surface-50 px-3 py-1.5"
                  >
                    <span className="font-semibold text-ink-950">{NOMBRE_ETAPA[saldo.etapa]}</span>
                    <span className="cifras text-ink-700">: {resumenSaldo(saldo)}</span>
                  </li>
                ))}
              </ul>
              <div>
                <Link
                  to={`/coordinador/produccion/${orden.id}`}
                  aria-label={`Ver detalle de la orden ${orden.codigo}`}
                  className="inline-flex min-h-11 items-center text-base font-semibold text-brand-600 underline underline-offset-4"
                >
                  Ver detalle
                </Link>
              </div>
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
        <h1 className="text-2xl font-bold text-ink-950">Órdenes de producción</h1>
        <EnlaceBoton to="/coordinador/produccion/nueva" variante="primario">
          Nueva orden
        </EnlaceBoton>
      </div>
      <p className="text-base text-ink-700">
        Esta pantalla necesita conexión: las órdenes se leen y se crean directamente en el servidor.
      </p>
      <Tarjeta>
        <div className="mb-4 grid gap-4 md:grid-cols-3">
          <Campo
            etiqueta="Buscar"
            type="search"
            autoComplete="off"
            ayuda="Por código, producto o cliente."
            value={texto}
            onChange={(evento) => setTexto(evento.target.value)}
          />
          <SelectCorto
            etiqueta="Estado"
            opciones={OPCIONES_ESTADO}
            value={estado}
            onChange={(evento) => setEstado(evento.target.value as FiltroEstadoOrden)}
          />
          <SelectCorto
            etiqueta="Tipo de orden"
            opciones={OPCIONES_TIPO}
            value={tipo}
            onChange={(evento) => setTipo(evento.target.value as FiltroTipoOrden)}
          />
        </div>
        {contenido}
      </Tarjeta>
    </div>
  );
}
