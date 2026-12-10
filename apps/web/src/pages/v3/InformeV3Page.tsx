import { diaBogota } from '@catmetal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Boton, Campo, Tarjeta, TextoCargando } from '../../components/ui';
import { GraficoBarras } from '../../features/informes-v3/GraficoBarras';
import { SeccionTabla } from '../../features/informes-v3/SeccionTabla';
import { formatear } from '../../features/informes-v3/formato';
import { apiV3, type InformeV3 } from '../../features/v3/api';
import { etiqueta, indiceDeNombres } from '../../lib/etiquetas';

const FAMILIAS = [
  ['', 'Todas'],
  ['nodular', 'Hierro nodular'],
  ['gris', 'Hierro gris'],
  ['aceros', 'Aceros'],
] as const;

const selectCls = 'mt-1 block w-full rounded border border-ink-300 p-2';

/** Informes de la colada del administrador (V5, ADR 0053/0064): filtros, secciones con totales, gráficos y Excel. */
export function InformeV3Page() {
  const cliente = useQueryClient();
  const hoy = diaBogota(new Date().toISOString());
  const [desde, setDesde] = useState(`${hoy.slice(0, 8)}01`);
  const [hasta, setHasta] = useState(hoy);
  const [f, setF] = useState({ familia: '', clase: '', cuba: '', producto: '', cliente: '' });
  const informe = useQuery({
    queryKey: ['v3', 'informe', desde, hasta, f.familia, f.clase, f.cuba, f.producto],
    queryFn: () =>
      apiV3.informe(desde, hasta, {
        familia: f.familia,
        clase: f.clase,
        cuba: f.cuba,
        producto: f.producto,
      }),
  });
  const devs = useQuery({
    queryKey: ['v3', 'informe-devoluciones', desde, hasta, f.cliente],
    queryFn: () => apiV3.indicadorDevoluciones(desde, hasta, f.cliente),
  });
  const catalogos = useQuery({ queryKey: ['v3', 'catalogos'], queryFn: apiV3.catalogos });
  const sw = useQuery({ queryKey: ['v3', 'switches'], queryFn: apiV3.interruptores });
  const fijar = useMutation({
    mutationFn: (v: { etapa: string; activa: boolean }) =>
      apiV3.fijarInterruptor(v.etapa, v.activa),
    onSuccess: () => void cliente.invalidateQueries({ queryKey: ['v3'] }),
  });
  const clases = (catalogos.data ?? []).filter(
    (c) => c.tipo === 'clase' && c.activo === 1 && (f.familia === '' || c.familia === f.familia),
  );
  const cubas = (catalogos.data ?? []).filter((c) => c.tipo === 'cuba' && c.activo === 1);
  const set = (k: keyof typeof f, v: string) => {
    setF((p) => ({ ...p, [k]: v }));
  };
  // H8: cubas, familias, clases y materiales con su nombre del catálogo (pantalla y Excel).
  const nombres = useMemo(() => indiceDeNombres(catalogos.data ?? []), [catalogos.data]);
  const et = (clave: string | null | undefined) => etiqueta(clave, nombres);
  const d = useMemo(
    () => (informe.data === undefined ? undefined : nombrarInforme(informe.data, nombres)),
    [informe.data, nombres],
  );
  const totalEfTotal =
    d !== undefined && d.total.kg_bruto > 0
      ? ((d.total.kg_buenos + d.total.kg_malos) / d.total.kg_bruto) * 100
      : null;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">Informes de coladas</h1>
      <Tarjeta titulo="Filtros">
        <div className="grid gap-3 md:grid-cols-4">
          <Campo
            etiqueta="Desde"
            type="date"
            value={desde}
            onChange={(e) => {
              setDesde(e.target.value);
            }}
          />
          <Campo
            etiqueta="Hasta"
            type="date"
            value={hasta}
            onChange={(e) => {
              setHasta(e.target.value);
            }}
          />
          <label className="text-base font-medium text-ink-950">
            Familia
            <select
              className={selectCls}
              value={f.familia}
              onChange={(e) => {
                setF((p) => ({ ...p, familia: e.target.value, clase: '' }));
              }}
            >
              {FAMILIAS.map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label className="text-base font-medium text-ink-950">
            Clase
            <select
              className={selectCls}
              value={f.clase}
              onChange={(e) => {
                set('clase', e.target.value);
              }}
            >
              <option value="">Todas</option>
              {clases.map((c) => (
                <option key={c.clave} value={c.clave}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="text-base font-medium text-ink-950">
            Cuba
            <select
              className={selectCls}
              value={f.cuba}
              onChange={(e) => {
                set('cuba', e.target.value);
              }}
            >
              <option value="">Todas</option>
              {cubas.map((c) => (
                <option key={c.clave} value={c.clave}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </label>
          <Campo
            etiqueta="Producto (código)"
            value={f.producto}
            onChange={(e) => {
              set('producto', e.target.value);
            }}
          />
          <Campo
            etiqueta="Cliente (devoluciones)"
            value={f.cliente}
            onChange={(e) => {
              set('cliente', e.target.value);
            }}
          />
        </div>
        <p className="mt-2 text-sm text-ink-700">
          Con un producto elegido se muestran las coladas que lo incluyen y su tabla de producto. El
          cliente solo aplica a las devoluciones. Solo cuentan coladas aprobadas.
        </p>
      </Tarjeta>

      {informe.isPending ? (
        <TextoCargando texto="Cargando…" />
      ) : informe.isError || d === undefined ? (
        <p className="text-base text-ink-700">No se pudo cargar. Se necesita conexión.</p>
      ) : (
        <>
          <Tarjeta titulo="Totales del período">
            <dl className="grid gap-3 text-base md:grid-cols-5">
              {[
                ['Coladas', formatear(d.total.coladas, 'entero')],
                ['Bruto cargado', formatear(d.total.kg_bruto, 'kg')],
                ['Neto bueno', formatear(d.total.kg_buenos, 'kg')],
                ['Neto malo', formatear(d.total.kg_malos, 'kg')],
                ['Eficiencia de buenas', formatear(d.total.eficiencia_buenas_pct, 'pct')],
                ['Eficiencia total', formatear(totalEfTotal, 'pct')],
                ['Piezas buenas', formatear(d.total.buenas, 'entero')],
                ['Piezas malas', formatear(d.total.malas, 'entero')],
                ['Rechazadas', formatear(d.total.rechazadas, 'entero')],
                ['Coladas de sinterización', formatear(d.coladas_de_sinterizacion, 'entero')],
              ].map(([t, v]) => (
                <div key={t}>
                  <dt className="text-ink-700">{t}</dt>
                  <dd className="cifras text-xl font-bold">{v}</dd>
                </div>
              ))}
            </dl>
          </Tarjeta>

          <SeccionTabla
            titulo="Por colada"
            archivo="informe-por-colada"
            filas={d.por_colada.map((c) => ({
              ...c,
              colada: `${c.fecha} · C${String(c.numero)}`,
              marca: c.cambios_pendientes ? 'Cambios pendientes' : '',
            }))}
            columnas={[
              { clave: 'colada', etiqueta: 'Colada' },
              { clave: 'cuba', etiqueta: 'Cuba' },
              { clave: 'clase', etiqueta: 'Clase' },
              { clave: 'bruto_kg', etiqueta: 'Bruto', formato: 'kg' },
              { clave: 'neto_bueno_kg', etiqueta: 'Neto bueno', formato: 'kg' },
              { clave: 'neto_malo_kg', etiqueta: 'Neto malo', formato: 'kg' },
              { clave: 'eficiencia_buenas_pct', etiqueta: 'Ef. buenas', formato: 'pct' },
              { clave: 'eficiencia_total_pct', etiqueta: 'Ef. total', formato: 'pct' },
              { clave: 'marca', etiqueta: 'Corrección' },
            ]}
          />

          <div>
            <SeccionTabla
              titulo="Por clase (reparto del bruto)"
              archivo="informe-por-clase"
              filas={d.por_clase}
              totales={{
                clase: 'Total',
                coladas: d.total.coladas,
                buenas: d.total.buenas,
                malas: d.total.malas,
                kg_buenos: d.total.kg_buenos,
                kg_malos: d.total.kg_malos,
                kg_bruto: d.total.kg_bruto,
                eficiencia_buenas_pct: d.total.eficiencia_buenas_pct,
              }}
              columnas={[
                { clave: 'familia', etiqueta: 'Familia' },
                { clave: 'clase', etiqueta: 'Clase' },
                { clave: 'coladas', etiqueta: 'Coladas', formato: 'entero' },
                { clave: 'buenas', etiqueta: 'Buenas', formato: 'entero' },
                { clave: 'malas', etiqueta: 'Malas', formato: 'entero' },
                { clave: 'kg_buenos', etiqueta: 'Kg buenos', formato: 'kg' },
                { clave: 'kg_malos', etiqueta: 'Kg malos', formato: 'kg' },
                { clave: 'kg_bruto', etiqueta: 'Bruto', formato: 'kg' },
                { clave: 'eficiencia_buenas_pct', etiqueta: 'Ef. buenas', formato: 'pct' },
              ]}
            />
            <GraficoBarras
              titulo="Kilos netos buenos por clase"
              formato="kg"
              datos={d.por_clase.map((c) => ({ etiqueta: c.clase, valor: c.kg_buenos }))}
            />
          </div>

          <div>
            <SeccionTabla
              titulo="Tendencia por mes"
              archivo="informe-por-mes"
              filas={d.por_mes}
              columnas={[
                { clave: 'mes', etiqueta: 'Mes' },
                { clave: 'coladas', etiqueta: 'Coladas', formato: 'entero' },
                { clave: 'bruto_kg', etiqueta: 'Bruto', formato: 'kg' },
                { clave: 'neto_bueno_kg', etiqueta: 'Neto bueno', formato: 'kg' },
                { clave: 'eficiencia_buenas_pct', etiqueta: 'Ef. buenas', formato: 'pct' },
              ]}
            />
            <GraficoBarras
              titulo="Eficiencia de buenas por mes"
              formato="pct"
              datos={d.por_mes.map((m) => ({
                etiqueta: m.mes,
                valor: m.eficiencia_buenas_pct ?? 0,
              }))}
            />
          </div>

          <SeccionTabla
            titulo="Consumo de materiales"
            archivo="informe-consumo"
            filas={d.consumo.map((c) => ({ ...c, material: c.nombre ?? et(c.clave) }))}
            columnas={[
              { clave: 'material', etiqueta: 'Material' },
              { clave: 'unidad', etiqueta: 'Unidad' },
              { clave: 'cantidad', etiqueta: 'Cantidad', formato: 'entero' },
              { clave: 'coladas', etiqueta: 'Coladas', formato: 'entero' },
              { clave: 'piezas', etiqueta: 'Piezas buenas', formato: 'entero' },
              { clave: 'kg_netos', etiqueta: 'Kg netos', formato: 'kg' },
            ]}
          />

          <SeccionTabla
            titulo="Por cuba"
            archivo="informe-por-cuba"
            filas={d.por_cuba}
            columnas={[
              { clave: 'cuba', etiqueta: 'Cuba' },
              { clave: 'coladas', etiqueta: 'Coladas', formato: 'entero' },
              { clave: 'bruto_kg', etiqueta: 'Bruto', formato: 'kg' },
            ]}
          />
          <SeccionTabla
            titulo="Campañas por cuba"
            archivo="informe-campanas"
            filas={d.campanas}
            columnas={[
              { clave: 'cuba', etiqueta: 'Cuba' },
              { clave: 'campana', etiqueta: 'Campaña', formato: 'entero' },
              { clave: 'coladas', etiqueta: 'Coladas entre sinterizaciones', formato: 'entero' },
            ]}
          />
          <SeccionTabla
            titulo="Sinterización (aparte)"
            archivo="informe-sinterizacion"
            filas={d.por_colada
              .filter((c) => c.sinterizacion)
              .map((c) => ({
                colada: `${c.fecha} · C${String(c.numero)}`,
                cuba: c.cuba,
                campana: c.campana,
                bruto_kg: c.bruto_kg,
              }))}
            columnas={[
              { clave: 'colada', etiqueta: 'Colada' },
              { clave: 'cuba', etiqueta: 'Cuba' },
              { clave: 'campana', etiqueta: 'Campaña', formato: 'entero' },
              { clave: 'bruto_kg', etiqueta: 'Bruto', formato: 'kg' },
            ]}
            vacio="No hubo coladas de sinterización."
          />
          <SeccionTabla
            titulo="Por producto"
            archivo="informe-por-producto"
            filas={d.por_producto}
            columnas={[
              { clave: 'codigo', etiqueta: 'Producto' },
              { clave: 'buenas', etiqueta: 'Buenas', formato: 'entero' },
              { clave: 'malas', etiqueta: 'Malas', formato: 'entero' },
              { clave: 'kg_buenos', etiqueta: 'Kg buenos', formato: 'kg' },
            ]}
          />
          <SeccionTabla
            titulo="Costo de reproceso"
            archivo="informe-reproceso"
            filas={[d.reproceso]}
            columnas={[
              { clave: 'piezas_en_reproceso', etiqueta: 'Piezas en reproceso', formato: 'entero' },
              { clave: 'kg_en_reproceso', etiqueta: 'Kg en reproceso', formato: 'kg' },
              { clave: 'piezas_recuperadas', etiqueta: 'Recuperadas', formato: 'entero' },
              { clave: 'kg_recuperados', etiqueta: 'Kg recuperados', formato: 'kg' },
              { clave: 'piezas_a_rechazo', etiqueta: 'Pasaron a rechazo', formato: 'entero' },
              { clave: 'costo_total', etiqueta: 'Costo total', formato: 'cop' },
            ]}
          />
          <SeccionTabla
            titulo="Rechazos del coordinador"
            archivo="informe-rechazos"
            filas={d.rechazos}
            columnas={[
              { clave: 'codigo', etiqueta: 'Producto' },
              { clave: 'piezas', etiqueta: 'Piezas', formato: 'entero' },
              { clave: 'kg', etiqueta: 'Kg', formato: 'kg' },
              { clave: 'pct_sobre_producido', etiqueta: '% sobre producido', formato: 'pct' },
            ]}
          />
        </>
      )}

      {devs.data !== undefined && (
        <>
          <SeccionTabla
            titulo="Devoluciones y reposición no cobrable"
            archivo="informe-devoluciones"
            filas={[devs.data]}
            columnas={[
              { clave: 'piezas_devueltas', etiqueta: 'Piezas devueltas', formato: 'entero' },
              { clave: 'kg_devueltos', etiqueta: 'Kg devueltos', formato: 'kg' },
              { clave: 'pct_sobre_entregado', etiqueta: '% sobre entregado', formato: 'pct' },
              {
                clave: 'reposiciones_pendientes',
                etiqueta: 'Reposiciones pendientes',
                formato: 'entero',
              },
              {
                clave: 'costo_reposicion_no_cobrable',
                etiqueta: 'Costo de reposición no cobrable',
                formato: 'cop',
              },
            ]}
          />
          <SeccionTabla
            titulo="Devoluciones por cliente"
            archivo="informe-devoluciones-cliente"
            filas={devs.data.por_cliente ?? []}
            columnas={[
              { clave: 'clave', etiqueta: 'Cliente' },
              { clave: 'piezas', etiqueta: 'Piezas', formato: 'entero' },
              { clave: 'kg', etiqueta: 'Kg', formato: 'kg' },
            ]}
          />
        </>
      )}

      <Tarjeta titulo="Etapas posteriores a la fundición">
        <ul className="flex flex-col gap-2">
          {(sw.data ?? []).map((s) => (
            <li key={s.etapa} className="flex items-center justify-between gap-3 text-base">
              <span>
                {et(s.etapa)} · {s.activa === 1 ? 'encendida' : 'apagada'}
              </span>
              {s.etapa !== 'fundicion' && (
                <Boton
                  variante="secundario"
                  onClick={() => {
                    fijar.mutate({ etapa: s.etapa, activa: s.activa !== 1 });
                  }}
                >
                  {s.activa === 1 ? 'Apagar' : 'Encender'}
                </Boton>
              )}
            </li>
          ))}
        </ul>
      </Tarjeta>
    </div>
  );
}

/** H8: el informe con nombres del catálogo en vez de claves internas (cuba, familia, clase). */
function nombrarInforme(d: InformeV3, nombres: ReadonlyMap<string, string>): InformeV3 {
  const et = (clave: string) => etiqueta(clave, nombres);
  return {
    ...d,
    por_colada: d.por_colada.map((c) => ({
      ...c,
      cuba: et(c.cuba),
      familia: et(c.familia),
      clase: et(c.clase),
    })),
    por_clase: d.por_clase.map((c) => ({ ...c, familia: et(c.familia), clase: et(c.clase) })),
    por_cuba: d.por_cuba.map((c) => ({ ...c, cuba: et(c.cuba) })),
    campanas: d.campanas.map((c) => ({ ...c, cuba: et(c.cuba) })),
  };
}
