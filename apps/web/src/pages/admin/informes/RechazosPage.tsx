import { formatearCantidad } from '@catmetal/shared';
import { useQuery } from '@tanstack/react-query';
import { Cargando, ErrorConsulta, SinConexionAdmin } from '../../../features/admin/EstadosConsulta';
import { apiInformes } from '../../../features/informes/api';
import { reintentarConsulta } from '../../../features/validacion/mensajes';
import { Celda, Cifra, SeccionExportable, SinDatos, Tabla } from './comunes';
import { cliente, familia, kg, pct, useContextoInformes } from './formato';

const COLUMNAS = ['Fundido', 'Rechazado', 'Rechazado %', 'Perdido', 'Perdido %'] as const;

function Cifras({
  fundido,
  rechazado,
  rechazadoPct,
  perdido,
  perdidoPct,
}: {
  fundido: number;
  rechazado: number;
  rechazadoPct: number | null;
  perdido: number;
  perdidoPct: number | null;
}) {
  return (
    <>
      <Celda>{kg(fundido)}</Celda>
      <Celda>{kg(rechazado)}</Celda>
      <Celda>{pct(rechazadoPct)}</Celda>
      <Celda>{kg(perdido)}</Celda>
      <Celda>{pct(perdidoPct)}</Celda>
    </>
  );
}

/**
 * Rechazos del período (v2.2, ADR 0047): kg y % por cliente, producto y familia, con dos cifras:
 * «rechazado» (toda pieza con novedad aprobada) y «perdido» (lo repuesto desde fundición, chatarra).
 * El porcentaje es sobre el metal fundido (bruto de las coladas, repartido por orden) del grupo.
 */
export function RechazosPage() {
  const { periodo, enLinea } = useContextoInformes();
  const consulta = useQuery({
    retry: reintentarConsulta,
    queryKey: ['informes', 'rechazos', periodo.desde, periodo.hasta],
    queryFn: () => apiInformes.rechazos(periodo),
    enabled: enLinea,
  });
  const datos = consulta.data;
  if (datos === undefined) {
    return !enLinea ? (
      <SinConexionAdmin />
    ) : consulta.isError ? (
      <ErrorConsulta
        error={consulta.error}
        titulo="No se pudo cargar el informe"
        alReintentar={() => void consulta.refetch()}
      />
    ) : (
      <Cargando texto="Calculando los rechazos…" />
    );
  }
  const r = datos.resumen;
  const exportar = (seccion: Parameters<typeof apiInformes.exportar>[0]) => () =>
    apiInformes.exportar(seccion, periodo);
  return (
    <div className="flex flex-col gap-6">
      <section
        aria-label="Resumen del período"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Cifra etiqueta="Metal fundido" valor={kg(r.fundido_kg)} ayuda="Bruto de las coladas" />
        <Cifra
          etiqueta="Rechazado"
          valor={kg(r.rechazado_kg)}
          ayuda={`${pct(r.rechazado_pct)} · ${formatearCantidad(r.rechazado_piezas)} piezas`}
        />
        <Cifra
          etiqueta="Perdido (repuesto desde fundición)"
          valor={kg(r.perdido_kg)}
          ayuda={`${pct(r.perdido_pct)} · ${formatearCantidad(r.perdido_piezas)} piezas`}
        />
        <Cifra
          etiqueta="Rechazo recuperable"
          valor={kg(r.rechazado_kg - r.perdido_kg)}
          ayuda="Rechazado que no vuelve a fundirse"
        />
      </section>

      <SeccionExportable
        titulo="Ranking: dónde se pierde más"
        exportar={exportar('rechazos_producto')}
      >
        {datos.ranking.length === 0 ? (
          <SinDatos />
        ) : (
          <Tabla
            nombre="Ranking de pérdida por referencia"
            columnas={['#', 'Referencia', 'Familia', ...COLUMNAS]}
          >
            {datos.ranking.map((f, i) => (
              <tr key={f.product_id}>
                <Celda>{i + 1}</Celda>
                <th scope="row" className="px-3 py-2 font-semibold">
                  <span className="cifras">{f.codigo}</span>
                  <span className="block text-[0.875rem] font-normal text-ink-500">
                    {f.descripcion}
                  </span>
                </th>
                <Celda texto>{familia(f.familia)}</Celda>
                <Cifras
                  fundido={f.fundido_kg}
                  rechazado={f.rechazado_kg}
                  rechazadoPct={f.rechazado_pct}
                  perdido={f.perdido_kg}
                  perdidoPct={f.perdido_pct}
                />
              </tr>
            ))}
          </Tabla>
        )}
      </SeccionExportable>

      <SeccionExportable titulo="Por cliente" exportar={exportar('rechazos_cliente')}>
        {datos.por_cliente.length === 0 ? (
          <SinDatos />
        ) : (
          <Tabla nombre="Rechazos por cliente" columnas={['Cliente', ...COLUMNAS]}>
            {datos.por_cliente.map((f) => (
              <tr key={f.cliente ?? 'sin'}>
                <th scope="row" className="px-3 py-2 font-semibold">
                  {cliente(f.cliente)}
                </th>
                <Cifras
                  fundido={f.fundido_kg}
                  rechazado={f.rechazado_kg}
                  rechazadoPct={f.rechazado_pct}
                  perdido={f.perdido_kg}
                  perdidoPct={f.perdido_pct}
                />
              </tr>
            ))}
          </Tabla>
        )}
      </SeccionExportable>

      <SeccionExportable titulo="Por referencia" exportar={exportar('rechazos_producto')}>
        {datos.por_producto.length === 0 ? (
          <SinDatos />
        ) : (
          <Tabla nombre="Rechazos por referencia" columnas={['Referencia', 'Familia', ...COLUMNAS]}>
            {datos.por_producto.map((f) => (
              <tr key={f.product_id}>
                <th scope="row" className="px-3 py-2 font-semibold">
                  <span className="cifras">{f.codigo}</span>
                  <span className="block text-[0.875rem] font-normal text-ink-500">
                    {f.descripcion}
                  </span>
                </th>
                <Celda texto>{familia(f.familia)}</Celda>
                <Cifras
                  fundido={f.fundido_kg}
                  rechazado={f.rechazado_kg}
                  rechazadoPct={f.rechazado_pct}
                  perdido={f.perdido_kg}
                  perdidoPct={f.perdido_pct}
                />
              </tr>
            ))}
          </Tabla>
        )}
      </SeccionExportable>

      <SeccionExportable titulo="Por familia de material" exportar={exportar('rechazos_familia')}>
        {datos.por_familia.length === 0 ? (
          <SinDatos />
        ) : (
          <Tabla nombre="Rechazos por familia" columnas={['Familia', ...COLUMNAS]}>
            {datos.por_familia.map((f) => (
              <tr key={f.familia ?? 'sin'}>
                <th scope="row" className="px-3 py-2 font-semibold">
                  {familia(f.familia)}
                </th>
                <Cifras
                  fundido={f.fundido_kg}
                  rechazado={f.rechazado_kg}
                  rechazadoPct={f.rechazado_pct}
                  perdido={f.perdido_kg}
                  perdidoPct={f.perdido_pct}
                />
              </tr>
            ))}
          </Tabla>
        )}
      </SeccionExportable>
    </div>
  );
}
