import { formatearCantidad, formatearFechaHora } from '@catmetal/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Aviso, Boton } from '../../../components/ui';
import { Cargando, ErrorConsulta, SinConexionAdmin } from '../../../features/admin/EstadosConsulta';
import { apiInformes } from '../../../features/informes/api';
import { Insignia } from '../../../features/logistica/Insignia';
import { reintentarConsulta } from '../../../features/validacion/mensajes';
import { Celda, SeccionExportable, SinDatos, Tabla } from './comunes';
import { cliente, familia, kg, pct, useContextoInformes } from './formato';

/**
 * Detalle de coladas del período (v2.2, ADR 0045): cada colada con su familia, chatarra, retorno,
 * aleaciones, peso bruto, neto y eficiencia, y las órdenes que se vaciaron en ella con sus piezas. Las
 * correcciones (kilogramos y piezas) las hace el administrador en «Correcciones»; nada se borra.
 */
export function ColadasPage() {
  const { periodo, enLinea } = useContextoInformes();
  const consulta = useInfiniteQuery({
    retry: reintentarConsulta,
    queryKey: ['informes', 'coladas', periodo.desde, periodo.hasta],
    queryFn: ({ pageParam }) => apiInformes.coladas(periodo, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (ultima) => ultima.siguiente_cursor,
    enabled: enLinea,
  });
  const coladas = consulta.data?.pages.flatMap((p) => p.coladas);
  if (coladas === undefined) {
    return !enLinea ? (
      <SinConexionAdmin />
    ) : consulta.isError ? (
      <ErrorConsulta
        error={consulta.error}
        titulo="No se pudieron cargar las coladas"
        alReintentar={() => void consulta.refetch()}
      />
    ) : (
      <Cargando texto="Cargando las coladas…" />
    );
  }
  return (
    <SeccionExportable
      titulo="Coladas del período"
      exportar={() => apiInformes.exportar('coladas', periodo)}
    >
      {coladas.length === 0 ? (
        <SinDatos />
      ) : (
        <div className="flex flex-col gap-5">
          {coladas.map((c) => (
            <article
              key={c.id}
              aria-label={`Colada del ${formatearFechaHora(c.fecha_hora)}`}
              className="rounded-lg border border-line-200 bg-white p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-base font-semibold text-ink-950">
                  <span className="cifras">{formatearFechaHora(c.fecha_hora)}</span> ·{' '}
                  {familia(c.familia)}
                  {c.version > 1 && (
                    <span className="ml-2 align-middle">
                      <Insignia tono="marca">Corregida</Insignia>
                    </span>
                  )}
                </p>
                <p className="cifras text-base text-ink-700">
                  Bruto <strong className="text-ink-950">{kg(c.bruto_kg)}</strong> · Neto{' '}
                  <strong className="text-ink-950">{kg(c.neto_kg)}</strong> · Eficiencia{' '}
                  <strong className="text-ink-950">{pct(c.eficiencia_pct)}</strong>
                </p>
              </div>
              <p className="cifras mt-1 text-[0.9375rem] text-ink-500">
                Chatarra {kg(c.chatarra_kg)} · Retorno {kg(c.retorno_kg)} · Aleaciones{' '}
                {kg(c.aleaciones_kg)} · Diferencia (retorno y alimentaciones) {kg(c.diferencia_kg)}
              </p>
              {c.fuera_de_rango && (
                <div className="mt-3">
                  <Aviso tono="advertencia" titulo="Eficiencia poco común">
                    Queda fuera del rango de 30 % a 95 %: revise el pesaje.
                  </Aviso>
                </div>
              )}
              <div className="mt-3">
                <Tabla
                  nombre={`Órdenes de la colada ${formatearFechaHora(c.fecha_hora)}`}
                  columnas={['Orden', 'Referencia', 'Cliente', 'Piezas', 'Neto', 'Bruto asignado']}
                >
                  {c.ordenes.map((o) => (
                    <tr key={o.id}>
                      <th scope="row" className="cifras px-3 py-2 font-semibold">
                        {o.codigo}
                      </th>
                      <Celda texto>{o.producto_codigo}</Celda>
                      <Celda texto>{cliente(o.cliente)}</Celda>
                      <Celda>{formatearCantidad(o.piezas)}</Celda>
                      <Celda>{kg(o.neto_kg)}</Celda>
                      <Celda>{kg(o.bruto_asignado_kg)}</Celda>
                    </tr>
                  ))}
                </Tabla>
              </div>
            </article>
          ))}
          {consulta.hasNextPage && (
            <div className="flex justify-center">
              <Boton
                variante="secundario"
                cargando={consulta.isFetchingNextPage}
                textoCargando="Cargando…"
                onClick={() => void consulta.fetchNextPage()}
              >
                Cargar más coladas
              </Boton>
            </div>
          )}
        </div>
      )}
    </SeccionExportable>
  );
}
