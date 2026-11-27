import { useQuery } from '@tanstack/react-query';
import { formatearCantidad } from '@catmetal/shared';
import { Aviso } from '../../../components/ui';
import { BarraAvance } from '../../../components/ui/BarraAvance';
import { Cargando, ErrorConsulta, SinConexionAdmin } from '../../../features/admin/EstadosConsulta';
import { apiInformes } from '../../../features/informes/api';
import { reintentarConsulta } from '../../../features/validacion/mensajes';
import { Celda, Cifra, SeccionExportable, SinDatos, Tabla } from './comunes';
import { cliente, familia, kg, pct, toneladas, useContextoInformes } from './formato';

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];
const nombreMes = (mes: string) => {
  const [anio, numero] = mes.split('-');
  return `${MESES[Number(numero) - 1] ?? mes} ${anio ?? ''}`.trim();
};

/**
 * Tablero de eficiencia de material del período (v2.2, ADR 0045): toneladas brutas y netas,
 * eficiencia, retorno; neto por familia; ranking por referencia y por cliente. Eficiencia = Σ neto ÷
 * Σ bruto (el bruto de cada colada se reparte entre sus órdenes en proporción a su neto). No hay metas.
 */
export function EficienciaPage() {
  const { periodo, enLinea } = useContextoInformes();
  const consulta = useQuery({
    retry: reintentarConsulta,
    queryKey: ['informes', 'eficiencia', periodo.desde, periodo.hasta],
    queryFn: () => apiInformes.eficiencia(periodo),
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
      <Cargando texto="Calculando la eficiencia…" />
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
        <Cifra
          etiqueta="Toneladas brutas fundidas"
          valor={toneladas(r.bruto_kg)}
          ayuda={`${String(r.coladas)} coladas`}
        />
        <Cifra
          etiqueta="Toneladas netas (piezas)"
          valor={toneladas(r.neto_kg)}
          ayuda={`${formatearCantidad(r.piezas)} piezas`}
        />
        <Cifra etiqueta="Eficiencia" valor={pct(r.eficiencia_pct)} ayuda="Neto ÷ bruto" />
        <Cifra
          etiqueta="Retorno y alimentaciones"
          valor={toneladas(r.diferencia_kg)}
          ayuda="Bruto menos neto"
        />
      </section>
      {r.fuera_de_rango > 0 && (
        <Aviso tono="advertencia" titulo="Coladas con eficiencia poco común">
          {String(r.fuera_de_rango)} colada{r.fuera_de_rango === 1 ? '' : 's'} de este período
          quedan fuera del rango de 30 % a 95 %: puede haber errores de pesaje. Revise el detalle en
          «Coladas».
        </Aviso>
      )}
      {r.coladas === 0 && (
        <Aviso tono="info" titulo="Sin coladas en el período">
          Todavía no hay coladas registradas entre estas fechas.
        </Aviso>
      )}

      <SeccionExportable
        titulo="Neto por familia de material"
        exportar={exportar('eficiencia_familia')}
      >
        {datos.por_familia.length === 0 ? (
          <SinDatos />
        ) : (
          <Tabla
            nombre="Eficiencia por familia de material"
            columnas={['Familia', 'Coladas', 'Neto', 'Bruto asignado', 'Eficiencia']}
          >
            {datos.por_familia.map((f) => (
              <tr key={f.familia ?? 'sin'}>
                <th scope="row" className="px-3 py-2 font-semibold">
                  {familia(f.familia)}
                </th>
                <Celda>{f.coladas}</Celda>
                <Celda>{kg(f.neto_kg)}</Celda>
                <Celda>{kg(f.bruto_kg)}</Celda>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-3">
                    <span className="cifras w-20 font-semibold">{pct(f.eficiencia_pct)}</span>
                    {f.eficiencia_pct !== null && (
                      <BarraAvance
                        etiqueta={`Eficiencia de ${familia(f.familia)}`}
                        porcentaje={Math.min(100, f.eficiencia_pct)}
                        texto={pct(f.eficiencia_pct)}
                      />
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </Tabla>
        )}
      </SeccionExportable>

      <SeccionExportable
        titulo="Ranking por referencia"
        exportar={exportar('eficiencia_referencia')}
      >
        {datos.por_referencia.length === 0 ? (
          <SinDatos />
        ) : (
          <Tabla
            nombre="Eficiencia por referencia"
            columnas={['Referencia', 'Familia', 'Piezas', 'Neto', 'Bruto asignado', 'Eficiencia']}
          >
            {datos.por_referencia.map((f) => (
              <tr key={f.product_id}>
                <th scope="row" className="px-3 py-2 font-semibold">
                  <span className="cifras">{f.codigo}</span>
                  <span className="block text-[0.875rem] font-normal text-ink-500">
                    {f.descripcion}
                  </span>
                </th>
                <Celda texto>{familia(f.familia)}</Celda>
                <Celda>{formatearCantidad(f.piezas)}</Celda>
                <Celda>{kg(f.neto_kg)}</Celda>
                <Celda>{kg(f.bruto_kg)}</Celda>
                <Celda>{pct(f.eficiencia_pct)}</Celda>
              </tr>
            ))}
          </Tabla>
        )}
      </SeccionExportable>

      <SeccionExportable titulo="Por cliente" exportar={exportar('eficiencia_cliente')}>
        {datos.por_cliente.length === 0 ? (
          <SinDatos />
        ) : (
          <Tabla
            nombre="Eficiencia por cliente"
            columnas={['Cliente', 'Piezas', 'Neto', 'Bruto asignado', 'Eficiencia']}
          >
            {datos.por_cliente.map((f) => (
              <tr key={f.cliente ?? 'sin'}>
                <th scope="row" className="px-3 py-2 font-semibold">
                  {cliente(f.cliente)}
                </th>
                <Celda>{formatearCantidad(f.piezas)}</Celda>
                <Celda>{kg(f.neto_kg)}</Celda>
                <Celda>{kg(f.bruto_kg)}</Celda>
                <Celda>{pct(f.eficiencia_pct)}</Celda>
              </tr>
            ))}
          </Tabla>
        )}
      </SeccionExportable>

      <SeccionExportable titulo="Por orden" exportar={exportar('eficiencia_orden')}>
        {datos.por_orden.length === 0 ? (
          <SinDatos />
        ) : (
          <Tabla
            nombre="Eficiencia por orden"
            columnas={['Orden', 'Referencia', 'Cliente', 'Neto', 'Bruto asignado', 'Eficiencia']}
          >
            {datos.por_orden.map((f) => (
              <tr key={f.order_id}>
                <th scope="row" className="cifras px-3 py-2 font-semibold">
                  {f.codigo}
                </th>
                <Celda texto>{f.producto_codigo}</Celda>
                <Celda texto>{cliente(f.cliente)}</Celda>
                <Celda>{kg(f.neto_kg)}</Celda>
                <Celda>{kg(f.bruto_kg)}</Celda>
                <Celda>{pct(f.eficiencia_pct)}</Celda>
              </tr>
            ))}
          </Tabla>
        )}
      </SeccionExportable>

      <SeccionExportable
        titulo="Producción por mes (lo fundido ese mes)"
        exportar={exportar('eficiencia_mes')}
      >
        {datos.por_mes.length === 0 ? (
          <SinDatos />
        ) : (
          <Tabla
            nombre="Producción por mes"
            columnas={['Mes', 'Coladas', 'Bruto', 'Neto', 'Eficiencia']}
          >
            {datos.por_mes.map((f) => (
              <tr key={f.mes}>
                <th scope="row" className="px-3 py-2 font-semibold">
                  {nombreMes(f.mes)}
                </th>
                <Celda>{f.coladas}</Celda>
                <Celda>{toneladas(f.bruto_kg)}</Celda>
                <Celda>{toneladas(f.neto_kg)}</Celda>
                <Celda>{pct(f.eficiencia_pct)}</Celda>
              </tr>
            ))}
          </Tabla>
        )}
      </SeccionExportable>
    </div>
  );
}
