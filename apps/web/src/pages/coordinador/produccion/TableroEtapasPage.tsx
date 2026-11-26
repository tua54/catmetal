import { ETAPAS, formatearCantidad, type EstadoNovedadEtapa, type Etapa } from '@catmetal/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Boton, EstadoVacio, SelectCorto, Tarjeta } from '../../../components/ui';
import { Cargando, ErrorConsulta, SinConexionAdmin } from '../../../features/admin/EstadosConsulta';
import { useEnLinea } from '../../../features/admin/formularios';
import {
  apiLogistica,
  CLAVES_LOGISTICA,
  type FiltrosNovedades,
} from '../../../features/logistica/api';
import { ListaNovedades } from '../../../features/logistica/ListaNovedades';
import { NOMBRE_ETAPA } from '../../../features/produccion/etiquetas';
import { reintentarConsulta } from '../../../features/validacion/mensajes';

const OPCIONES_ESTADO: readonly { valor: EstadoNovedadEtapa | 'todas'; etiqueta: string }[] = [
  { valor: 'todas', etiqueta: 'Todas' },
  { valor: 'pendiente', etiqueta: 'Pendientes' },
  { valor: 'aprobada', etiqueta: 'Aprobadas' },
  { valor: 'rechazada', etiqueta: 'Rechazadas' },
  { valor: 'corregida', etiqueta: 'Corregidas' },
];

interface FilaEtapa {
  etapa: Etapa;
  ordenes: number;
  enProceso: number;
  detenidas: number;
}

/**
 * `/coordinador/tablero`: todas las órdenes abiertas por etapa (cuántas órdenes están en cada una y
 * cuántas piezas hay en proceso o detenidas) y las novedades de producción para analizar los
 * rechazos, con filtros por estado y por orden. Solo lectura y solo en línea: aprobar o rechazar es
 * del administrador.
 */
export function TableroEtapasPage() {
  const enLinea = useEnLinea();
  const [filtros, setFiltros] = useState<FiltrosNovedades>({ estado: 'todas', orden: '' });

  const ordenes = useQuery({
    retry: reintentarConsulta,
    queryKey: CLAVES_LOGISTICA.ordenesAbiertas,
    queryFn: () => apiLogistica.ordenesAbiertas(),
    enabled: enLinea,
  });
  const novedades = useInfiniteQuery({
    retry: reintentarConsulta,
    queryKey: CLAVES_LOGISTICA.novedadesLista(filtros),
    queryFn: ({ pageParam }) => apiLogistica.listarNovedades(filtros, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (ultima) => ultima.siguiente_cursor,
    enabled: enLinea,
  });
  const lista = novedades.data?.pages.flatMap((pagina) => pagina.novedades);

  const filas: FilaEtapa[] | undefined = useMemo(() => {
    if (ordenes.data === undefined) {
      return undefined;
    }
    return ETAPAS.map((etapa) => {
      const saldos = ordenes.data.flatMap((o) => o.saldos.filter((s) => s.etapa === etapa));
      return {
        etapa,
        ordenes: saldos.filter((s) => s.estado === 'en_proceso').length,
        enProceso: saldos.reduce((suma, s) => suma + s.en_proceso, 0),
        detenidas: saldos.reduce((suma, s) => suma + s.detenidas - s.en_suborden, 0),
      };
    });
  }, [ordenes.data]);

  // Análisis de rechazos sobre lo cargado: piezas detenidas por tipo (pendientes y aprobadas).
  const porTipo = useMemo(() => {
    const tipos = new Map<string, { novedades: number; piezas: number }>();
    for (const n of lista ?? []) {
      if (n.estado === 'rechazada' || n.estado === 'corregida') {
        continue;
      }
      const actual = tipos.get(n.tipo_nombre) ?? { novedades: 0, piezas: 0 };
      tipos.set(n.tipo_nombre, {
        novedades: actual.novedades + 1,
        piezas: actual.piezas + n.cantidad,
      });
    }
    return [...tipos.entries()].sort((a, b) => b[1].piezas - a[1].piezas);
  }, [lista]);

  let tablaEtapas;
  if (filas === undefined) {
    tablaEtapas = !enLinea ? (
      <SinConexionAdmin />
    ) : ordenes.isError ? (
      <ErrorConsulta
        error={ordenes.error}
        titulo="No se pudo cargar el tablero"
        alReintentar={() => void ordenes.refetch()}
      />
    ) : (
      <Cargando texto="Cargando el tablero…" />
    );
  } else {
    tablaEtapas = (
      <>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[28rem] border-collapse text-left text-[0.9375rem]">
            <caption className="sr-only">Piezas por etapa</caption>
            <thead>
              <tr className="bg-navy-800 text-white">
                <th scope="col" className="px-3 py-2 font-semibold">
                  Etapa
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Órdenes en la etapa
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Piezas en proceso
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Piezas detenidas
                </th>
              </tr>
            </thead>
            <tbody>
              {filas.map((fila) => (
                <tr key={fila.etapa} className="border-b border-line-200">
                  <th scope="row" className="px-3 py-2 font-semibold text-ink-950">
                    {NOMBRE_ETAPA[fila.etapa]}
                  </th>
                  <td className="cifras px-3 py-2 text-right">{fila.ordenes}</td>
                  <td className="cifras px-3 py-2 text-right">{fila.enProceso}</td>
                  <td className="cifras px-3 py-2 text-right">{fila.detenidas}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[0.9375rem] text-ink-500">
          {ordenes.data?.length ?? 0}{' '}
          {ordenes.data?.length === 1 ? 'orden abierta' : 'órdenes abiertas'}. Las piezas detenidas
          son las que no pasan a la etapa siguiente.
        </p>
      </>
    );
  }

  let contenidoNovedades;
  if (lista === undefined) {
    contenidoNovedades = !enLinea ? (
      <SinConexionAdmin />
    ) : novedades.isError ? (
      <ErrorConsulta
        error={novedades.error}
        titulo="No se pudieron cargar las novedades"
        alReintentar={() => void novedades.refetch()}
      />
    ) : (
      <Cargando texto="Cargando novedades…" />
    );
  } else if (lista.length === 0) {
    contenidoNovedades = (
      <EstadoVacio
        titulo="No hay novedades con estos filtros"
        texto="Cambie el estado o la orden para ver otras novedades."
      />
    );
  } else {
    contenidoNovedades = (
      <>
        <ListaNovedades etiqueta="Novedades" novedades={lista} />
        {novedades.hasNextPage && (
          <div className="mt-4 flex justify-center">
            <Boton
              variante="secundario"
              cargando={novedades.isFetchingNextPage}
              textoCargando="Cargando…"
              onClick={() => void novedades.fetchNextPage()}
            >
              Cargar más novedades
            </Boton>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">Tablero de etapas y rechazos</h1>
      <p className="text-base text-ink-700">
        Esta pantalla necesita conexión y es de consulta: el administrador decide las novedades.
      </p>

      <Tarjeta titulo="Órdenes abiertas por etapa" acento>
        {tablaEtapas}
      </Tarjeta>

      {porTipo.length > 0 && (
        <Tarjeta titulo="Rechazos por tipo de novedad">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[24rem] border-collapse text-left text-[0.9375rem]">
              <caption className="sr-only">Piezas detenidas por tipo de novedad</caption>
              <thead>
                <tr className="bg-navy-800 text-white">
                  <th scope="col" className="px-3 py-2 font-semibold">
                    Tipo
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    Novedades
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    Piezas detenidas
                  </th>
                </tr>
              </thead>
              <tbody>
                {porTipo.map(([tipo, datos]) => (
                  <tr key={tipo} className="border-b border-line-200">
                    <th scope="row" className="px-3 py-2 font-semibold text-ink-950">
                      {tipo}
                    </th>
                    <td className="cifras px-3 py-2 text-right">{datos.novedades}</td>
                    <td className="cifras px-3 py-2 text-right">
                      {formatearCantidad(datos.piezas)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-[0.9375rem] text-ink-500">
            Suma las novedades pendientes y aprobadas de la lista cargada, según los filtros de
            abajo.
          </p>
        </Tarjeta>
      )}

      <Tarjeta titulo="Novedades">
        <div className="mb-4 grid gap-4 sm:grid-cols-2">
          <SelectCorto
            etiqueta="Estado de la novedad"
            opciones={OPCIONES_ESTADO.map((o) => ({ valor: o.valor, etiqueta: o.etiqueta }))}
            value={filtros.estado}
            onChange={(evento) =>
              setFiltros((f) => ({
                ...f,
                estado: evento.target.value as FiltrosNovedades['estado'],
              }))
            }
          />
          <SelectCorto
            etiqueta="Orden"
            opciones={(ordenes.data ?? []).map((o) => ({ valor: o.id, etiqueta: o.codigo }))}
            textoVacio="Todas las órdenes"
            value={filtros.orden}
            onChange={(evento) => setFiltros((f) => ({ ...f, orden: evento.target.value }))}
          />
        </div>
        {contenidoNovedades}
      </Tarjeta>
    </div>
  );
}
