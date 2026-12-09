import { diaBogota, formatearCantidad, type Etapa } from '@catmetal/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState, type ReactNode } from 'react';
import { Aviso, Boton, Campo, SelectCorto, Tarjeta } from '../../../components/ui';
import { BarraAvance } from '../../../components/ui/BarraAvance';
import { mensajeDeError } from '../../../features/admin/errores';
import { Cargando, ErrorConsulta, SinConexionAdmin } from '../../../features/admin/EstadosConsulta';
import { useEnLinea } from '../../../features/admin/formularios';
import { apiIndicadores, type PeriodoConsulta } from '../../../features/indicadores/api';
import { apiLogistica, CLAVES_LOGISTICA } from '../../../features/logistica/api';
import type { FilaEficiencia, Indicadores, SeccionCsv } from '../../../features/indicadores/tipos';
import { Insignia } from '../../../features/logistica/Insignia';
import { NOMBRE_ETAPA } from '../../../features/produccion/etiquetas';
import { guardarArchivo } from '../../../features/validacion/descarga';
import { reintentarConsulta } from '../../../features/validacion/mensajes';
import { etapasCompletasActivo } from '../../../lib/modulos';

const DIA_MS = 24 * 60 * 60 * 1000;

/** Día de Bogotá de hace `dias` días (el día de hoy en Bogotá menos `dias`). */
function diaRelativo(dias: number): string {
  return diaBogota(new Date(Date.now() - dias * DIA_MS).toISOString());
}

const pct = (valor: number | null) => (valor === null ? '—' : `${formatearCantidad(valor)} %`);
const nombreEtapa = (clave: string) => NOMBRE_ETAPA[clave as Etapa] ?? clave;

function Seccion({
  titulo,
  seccion,
  exportando,
  alExportar,
  children,
}: {
  titulo: string;
  seccion: SeccionCsv | null;
  exportando: SeccionCsv | null;
  alExportar: (s: SeccionCsv, titulo: string) => void;
  children: ReactNode;
}) {
  return (
    <Tarjeta
      titulo={titulo}
      acciones={
        seccion === null ? undefined : (
          <Boton
            variante="secundario"
            aria-label={`Exportar CSV: ${titulo.toLowerCase()}`}
            cargando={exportando === seccion}
            textoCargando="Exportando…"
            onClick={() => alExportar(seccion, titulo)}
          >
            Exportar CSV
          </Boton>
        )
      }
    >
      {children}
    </Tarjeta>
  );
}

const SIN_DATOS = <p className="text-base text-ink-700">Sin datos en este período.</p>;

function Tabla({
  nombre,
  columnas,
  children,
}: {
  nombre: string;
  columnas: readonly string[];
  children: ReactNode;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line-200">
      <table
        aria-label={nombre}
        className="w-full min-w-[32rem] border-collapse text-left text-[0.9375rem]"
      >
        <thead className="bg-navy-800 text-white">
          <tr>
            {columnas.map((c) => (
              <th key={c} scope="col" className="px-3 py-2 font-semibold">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line-200 bg-white">{children}</tbody>
      </table>
    </div>
  );
}

function TablaEficiencia({
  nombre,
  filas,
  porEtapa = false,
}: {
  nombre: string;
  filas: readonly FilaEficiencia[];
  porEtapa?: boolean;
}) {
  if (filas.length === 0) {
    return SIN_DATOS;
  }
  return (
    <Tabla nombre={nombre} columnas={['Nombre', 'Buenas', 'Rechazadas', '% buenas']}>
      {filas.map((f) => (
        <tr key={f.clave}>
          <th scope="row" className="px-3 py-2 font-semibold">
            {porEtapa ? nombreEtapa(f.clave) : f.nombre}
          </th>
          <td className="cifras px-3 py-2">{formatearCantidad(f.buenas)}</td>
          <td className="cifras px-3 py-2">{formatearCantidad(f.rechazadas)}</td>
          <td className="px-3 py-2">
            <div className="flex items-center gap-3">
              <span className="cifras w-20 font-semibold">{pct(f.pct_buenas)}</span>
              {f.pct_buenas !== null && (
                <BarraAvance
                  etiqueta={`% de piezas buenas de ${porEtapa ? nombreEtapa(f.clave) : f.nombre}`}
                  porcentaje={f.pct_buenas}
                  texto={pct(f.pct_buenas)}
                />
              )}
            </div>
          </td>
        </tr>
      ))}
    </Tabla>
  );
}

function Contenido({
  datos,
  exportando,
  alExportar,
}: {
  datos: Indicadores;
  exportando: SeccionCsv | null;
  alExportar: (s: SeccionCsv, titulo: string) => void;
}) {
  const p = { exportando, alExportar };
  const c = datos.cumplimiento;
  const terminadas = c.a_tiempo + c.tarde;
  return (
    <>
      <Seccion titulo="Piezas buenas por etapa" seccion="eficiencia_etapa" {...p}>
        <TablaEficiencia
          nombre="Piezas buenas por etapa"
          filas={datos.eficiencia.por_etapa}
          porEtapa
        />
      </Seccion>
      <Seccion titulo="Piezas buenas por producto" seccion="eficiencia_producto" {...p}>
        <TablaEficiencia
          nombre="Piezas buenas por producto"
          filas={datos.eficiencia.por_producto}
        />
      </Seccion>
      <Seccion titulo="Piezas buenas por supervisor" seccion="eficiencia_supervisor" {...p}>
        <TablaEficiencia
          nombre="Piezas buenas por supervisor"
          filas={datos.eficiencia.por_supervisor}
        />
      </Seccion>
      <Seccion titulo="Rechazos por tipo de novedad" seccion="rechazos_tipo" {...p}>
        {datos.rechazos_por_tipo.length === 0 ? (
          SIN_DATOS
        ) : (
          <Tabla
            nombre="Rechazos por tipo de novedad"
            columnas={[
              'Tipo',
              'Novedades',
              'Piezas aprobadas',
              'Piezas pendientes',
              'Rechazadas por el admin',
            ]}
          >
            {datos.rechazos_por_tipo.map((f) => (
              <tr key={f.tipo_id}>
                <th scope="row" className="px-3 py-2 font-semibold">
                  {f.tipo}
                </th>
                <td className="cifras px-3 py-2">{formatearCantidad(f.novedades)}</td>
                <td className="cifras px-3 py-2">{formatearCantidad(f.piezas_aprobadas)}</td>
                <td className="cifras px-3 py-2">{formatearCantidad(f.piezas_pendientes)}</td>
                <td className="cifras px-3 py-2">{formatearCantidad(f.rechazadas_por_admin)}</td>
              </tr>
            ))}
          </Tabla>
        )}
      </Seccion>
      <Seccion titulo="Tiempo por etapa" seccion="tiempos_etapa" {...p}>
        {datos.tiempos_por_etapa.length === 0 ? (
          SIN_DATOS
        ) : (
          <Tabla
            nombre="Tiempo por etapa"
            columnas={['Etapa', 'Órdenes', 'Horas (promedio)', 'Horas (mínimo)', 'Horas (máximo)']}
          >
            {datos.tiempos_por_etapa.map((f) => (
              <tr key={f.etapa}>
                <th scope="row" className="px-3 py-2 font-semibold">
                  {nombreEtapa(f.etapa)}
                </th>
                <td className="cifras px-3 py-2">{formatearCantidad(f.ordenes)}</td>
                <td className="cifras px-3 py-2">{formatearCantidad(f.horas_promedio)}</td>
                <td className="cifras px-3 py-2">{formatearCantidad(f.horas_minimo)}</td>
                <td className="cifras px-3 py-2">{formatearCantidad(f.horas_maximo)}</td>
              </tr>
            ))}
          </Tabla>
        )}
      </Seccion>

      <section aria-label="Cumplimiento de entrega" className="rounded-xl bg-white p-6 shadow-sm">
        <h2 className="text-xl font-bold text-ink-950">Cumplimiento de entrega</h2>
        {terminadas === 0 && c.abiertas_vencidas === 0 ? (
          <div className="mt-3">{SIN_DATOS}</div>
        ) : (
          <div className="mt-4 flex flex-col gap-4">
            <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
              {(
                [
                  ['Cerradas', formatearCantidad(c.cerradas)],
                  ['A tiempo', formatearCantidad(c.a_tiempo)],
                  ['Tarde', formatearCantidad(c.tarde)],
                  ['% a tiempo', pct(c.pct_a_tiempo)],
                  ['Vencidas abiertas', formatearCantidad(c.abiertas_vencidas)],
                ] as const
              ).map(([etiqueta, valor]) => (
                <div
                  key={etiqueta}
                  className="rounded-lg border border-line-200 bg-surface-50 px-3 py-2"
                >
                  <dt className="text-sm text-ink-500">{etiqueta}</dt>
                  <dd className="cifras text-xl font-bold text-ink-950">{valor}</dd>
                </div>
              ))}
            </dl>
            {c.pct_a_tiempo !== null && (
              <BarraAvance
                etiqueta="Órdenes entregadas a tiempo"
                porcentaje={c.pct_a_tiempo}
                texto={`${formatearCantidad(c.a_tiempo)} de ${formatearCantidad(terminadas)} a tiempo`}
              />
            )}
          </div>
        )}
      </section>

      <Seccion titulo="Avance por orden de producción" seccion="avance_ordenes" {...p}>
        {datos.avance_ordenes.length === 0 ? (
          SIN_DATOS
        ) : (
          <Tabla
            nombre="Avance por orden de producción"
            columnas={['Orden', 'Producto', 'Cliente', 'Responsable', 'Entrega', 'Avance']}
          >
            {datos.avance_ordenes.map((f) => (
              <tr key={f.orden_id}>
                <th scope="row" className="px-3 py-2 font-semibold">
                  {f.codigo}
                </th>
                <td className="px-3 py-2">{f.producto_codigo}</td>
                <td className="px-3 py-2">{f.cliente}</td>
                <td className="px-3 py-2">{f.responsable ?? '—'}</td>
                <td className="px-3 py-2">
                  <span className="cifras">{f.fecha_entrega}</span>{' '}
                  {f.vencida && <Insignia tono="peligro">Vencida</Insignia>}
                </td>
                <td className="px-3 py-2">
                  <BarraAvance
                    etiqueta={`Avance de la orden ${f.codigo}`}
                    porcentaje={f.pct_recibido}
                    texto={`${formatearCantidad(f.recibidas)} de ${formatearCantidad(f.cantidad)} recibidas`}
                  />
                  <span className="cifras text-sm text-ink-700">
                    {formatearCantidad(f.recibidas)} de {formatearCantidad(f.cantidad)} ·{' '}
                    {pct(f.pct_recibido)}
                  </span>
                </td>
              </tr>
            ))}
          </Tabla>
        )}
      </Seccion>
      <Seccion titulo="Avance por orden de compra" seccion="avance_ordenes_compra" {...p}>
        {datos.avance_ordenes_compra.length === 0 ? (
          SIN_DATOS
        ) : (
          <Tabla
            nombre="Avance por orden de compra"
            columnas={['Orden de compra', 'Cliente', 'Estado', 'Avance']}
          >
            {datos.avance_ordenes_compra.map((f) => (
              <tr key={f.orden_compra_id}>
                <th scope="row" className="px-3 py-2 font-semibold">
                  {f.numero}
                </th>
                <td className="px-3 py-2">{f.cliente}</td>
                <td className="px-3 py-2">
                  <Insignia
                    tono={
                      f.estado === 'cerrada' ? 'exito' : f.estado === 'parcial' ? 'marca' : 'neutro'
                    }
                  >
                    {f.estado === 'cerrada'
                      ? 'Cerrada'
                      : f.estado === 'parcial'
                        ? 'Parcial'
                        : 'Abierta'}
                  </Insignia>{' '}
                  {f.falta_pdf && <Insignia tono="peligro">Falta PDF</Insignia>}
                </td>
                <td className="px-3 py-2">
                  <BarraAvance
                    etiqueta={`Avance de la orden de compra ${f.numero}`}
                    porcentaje={f.pct_asignado}
                    texto={`${formatearCantidad(f.asignado)} de ${formatearCantidad(f.pedido)} asignadas`}
                  />
                  <span className="cifras text-sm text-ink-700">
                    {formatearCantidad(f.asignado)} de {formatearCantidad(f.pedido)} ·{' '}
                    {pct(f.pct_asignado)}
                  </span>
                </td>
              </tr>
            ))}
          </Tabla>
        )}
      </Seccion>
    </>
  );
}

/**
 * `/coordinador/indicadores`: indicadores de producción del período (`indicadores.ver`:
 * coordinador y admin, solo lectura). Días en America/Bogota. Tablas con barras accesibles (el
 * valor siempre va también en texto) y exportación CSV por sección.
 */
export function IndicadoresPage() {
  const enLinea = useEnLinea();
  const inicial = useMemo(() => ({ desde: diaRelativo(29), hasta: diaRelativo(0) }), []);
  const [desde, setDesde] = useState(inicial.desde);
  const [hasta, setHasta] = useState(inicial.hasta);
  // v2.1 (A3): filtro por supervisor responsable (solo informativo).
  const [responsable, setResponsable] = useState('');
  const supervisores = useQuery({
    retry: false,
    queryKey: CLAVES_LOGISTICA.supervisores,
    queryFn: () => apiLogistica.supervisores(),
    enabled: enLinea,
  });
  const [exportando, setExportando] = useState<SeccionCsv | null>(null);
  const [errorExportar, setErrorExportar] = useState<string | null>(null);

  const rangoValido = /^\d{4}-\d{2}-\d{2}$/.test(desde) && /^\d{4}-\d{2}-\d{2}$/.test(hasta);
  const invertido = rangoValido && desde > hasta;
  const periodo: PeriodoConsulta = { desde, hasta };

  const consulta = useQuery({
    retry: reintentarConsulta,
    queryKey: ['indicadores', desde, hasta, responsable],
    queryFn: () => apiIndicadores.obtener(periodo, responsable),
    enabled: enLinea && rangoValido && !invertido,
  });

  function preajuste(dias: number | 'mes') {
    const hoy = diaRelativo(0);
    setHasta(hoy);
    setDesde(dias === 'mes' ? `${hoy.slice(0, 8)}01` : diaRelativo(dias - 1));
  }

  async function exportar(seccion: SeccionCsv, titulo: string) {
    setErrorExportar(null);
    setExportando(seccion);
    try {
      const { blob, nombre } = await apiIndicadores.exportar(seccion, periodo, responsable);
      guardarArchivo(blob, nombre ?? `indicadores-${seccion}.csv`);
    } catch (error) {
      setErrorExportar(`No se pudo exportar «${titulo}». ${mensajeDeError(error)}`);
    } finally {
      setExportando(null);
    }
  }

  let cuerpo;
  if (!rangoValido) {
    cuerpo = (
      <Aviso tono="advertencia" titulo="Elija las dos fechas">
        Indique el día inicial y el final.
      </Aviso>
    );
  } else if (invertido) {
    cuerpo = (
      <Aviso tono="error" anunciar titulo="Período no válido">
        La fecha inicial no puede ser posterior a la final.
      </Aviso>
    );
  } else if (consulta.data === undefined) {
    cuerpo = !enLinea ? (
      <SinConexionAdmin />
    ) : consulta.isError ? (
      <ErrorConsulta
        error={consulta.error}
        titulo="No se pudieron cargar los indicadores"
        alReintentar={() => void consulta.refetch()}
      />
    ) : (
      <Cargando texto="Calculando indicadores…" />
    );
  } else {
    cuerpo = (
      <Contenido
        datos={consulta.data}
        exportando={exportando}
        alExportar={(s, t) => void exportar(s, t)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">Indicadores de producción</h1>
      <p className="text-base text-ink-700">
        Solo lectura. Los días se cuentan en hora de Colombia. Esta pantalla necesita conexión.
      </p>
      <Tarjeta titulo="Período">
        <div className="grid gap-4 md:grid-cols-[1fr_1fr_1fr_auto] md:items-end">
          <Campo
            etiqueta="Desde"
            type="date"
            value={desde}
            onChange={(e) => setDesde(e.target.value)}
          />
          <Campo
            etiqueta="Hasta"
            type="date"
            value={hasta}
            onChange={(e) => setHasta(e.target.value)}
          />
          {etapasCompletasActivo() && (
            <SelectCorto
              etiqueta="Supervisor responsable"
              opciones={(supervisores.data ?? []).map((sup) => ({
                valor: sup.id,
                etiqueta: sup.nombre,
              }))}
              textoVacio="Todos"
              value={responsable}
              onChange={(e) => setResponsable(e.target.value)}
            />
          )}
          <div className="flex flex-wrap gap-2">
            <Boton variante="secundario" onClick={() => preajuste(7)}>
              Últimos 7 días
            </Boton>
            <Boton variante="secundario" onClick={() => preajuste(30)}>
              Últimos 30 días
            </Boton>
            <Boton variante="secundario" onClick={() => preajuste('mes')}>
              Este mes
            </Boton>
          </div>
        </div>
      </Tarjeta>
      {errorExportar !== null && (
        <Aviso tono="error" anunciar titulo="No se exportó" alCerrar={() => setErrorExportar(null)}>
          {errorExportar}
        </Aviso>
      )}
      {cuerpo}
    </div>
  );
}
