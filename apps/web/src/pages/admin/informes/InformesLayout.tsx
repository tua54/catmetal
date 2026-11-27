import { diaBogota } from '@catmetal/shared';
import { useMemo, useState } from 'react';
import { NavLink, Outlet } from 'react-router';
import { Aviso, Boton, Campo, Tarjeta } from '../../../components/ui';
import { cx } from '../../../components/ui/clases';
import { useEnLinea } from '../../../features/admin/formularios';
import type { ContextoInformes } from './formato';

const DIA_MS = 24 * 60 * 60 * 1000;

/** Día de Bogotá de hace `dias` días. */
function diaRelativo(dias: number): string {
  return diaBogota(new Date(Date.now() - dias * DIA_MS).toISOString());
}

const PESTANAS = [
  { ruta: '/admin/informes', texto: 'Eficiencia de material', exacta: true },
  { ruta: '/admin/informes/rechazos', texto: 'Rechazos', exacta: false },
  { ruta: '/admin/informes/coladas', texto: 'Coladas', exacta: false },
  { ruta: '/coordinador/indicadores', texto: 'Indicadores de etapas', exacta: false },
] as const;

/**
 * `/admin/informes` (v2.2, ADR 0049): informes solo para el administrador. El período (mes en curso
 * por defecto, o un rango de fechas en hora de Colombia) es común a las pantallas de eficiencia,
 * rechazos y coladas. Necesita conexión.
 */
export function InformesLayout() {
  const enLinea = useEnLinea();
  const hoy = useMemo(() => diaRelativo(0), []);
  const [desde, setDesde] = useState(() => `${hoy.slice(0, 7)}-01`);
  const [hasta, setHasta] = useState(hoy);
  const rangoValido = /^\d{4}-\d{2}-\d{2}$/.test(desde) && /^\d{4}-\d{2}-\d{2}$/.test(hasta);
  const invertido = rangoValido && desde > hasta;
  const contexto: ContextoInformes = { periodo: { desde, hasta }, enLinea };

  function preajuste(dias: number | 'mes') {
    setHasta(hoy);
    setDesde(dias === 'mes' ? `${hoy.slice(0, 7)}-01` : diaRelativo(dias - 1));
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">Informes</h1>
      <p className="text-base text-ink-700">
        Solo el administrador ve los informes. Los días se cuentan en hora de Colombia. Estas
        pantallas necesitan conexión.
      </p>
      <nav aria-label="Informes">
        <ul className="flex flex-nowrap gap-2 overflow-x-auto overflow-y-hidden border-b border-line-200">
          {PESTANAS.map((p) => (
            <li key={p.ruta}>
              <NavLink
                to={p.ruta}
                end={p.exacta}
                className={({ isActive }) =>
                  cx(
                    '-mb-px inline-flex min-h-12 items-center whitespace-nowrap border-b-[3px] px-4 text-base font-semibold',
                    isActive
                      ? 'border-brand-600 text-brand-600'
                      : 'border-transparent text-ink-700 active:bg-surface-200',
                  )
                }
              >
                {p.texto}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <Tarjeta titulo="Período">
        <div className="grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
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
          <div className="flex flex-wrap gap-2">
            <Boton variante="secundario" onClick={() => preajuste('mes')}>
              Este mes
            </Boton>
            <Boton variante="secundario" onClick={() => preajuste(30)}>
              Últimos 30 días
            </Boton>
            <Boton variante="secundario" onClick={() => preajuste(90)}>
              Últimos 90 días
            </Boton>
          </div>
        </div>
      </Tarjeta>
      {!rangoValido ? (
        <Aviso tono="advertencia" titulo="Elija las dos fechas">
          Indique el día inicial y el final.
        </Aviso>
      ) : invertido ? (
        <Aviso tono="error" anunciar titulo="Período no válido">
          La fecha inicial no puede ser posterior a la final.
        </Aviso>
      ) : (
        <Outlet context={contexto} />
      )}
    </div>
  );
}
