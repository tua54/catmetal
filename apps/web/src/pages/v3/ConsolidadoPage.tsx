import { formatearCantidad } from '@catmetal/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { SelectCorto, Tarjeta, TextoCargando } from '../../components/ui';
import { apiV3 } from '../../features/v3/api';
import { useEtiquetas } from '../../features/v3/useEtiquetas';

const CLASE = {
  verde: 'text-green-700',
  amarillo: 'text-amber-700',
  rojo: 'text-red-700',
} as const;
const TEXTO = { verde: 'En plazo', amarillo: 'Próxima', rojo: 'Urgente' } as const;

/**
 * Qué producir (V1b; inicio del supervisor desde la v3.3): consolidado de lo que falta producir por producto, con
 * filtro por familia. «Nueva colada» abre el formulario con la familia elegida. El supervisor no ve órdenes ni clientes.
 */
export function ConsolidadoPage({ incrustado = false }: { incrustado?: boolean } = {}) {
  const q = useQuery({ queryKey: ['v3', 'consolidado'], queryFn: apiV3.consolidado });
  const et = useEtiquetas();
  const [familia, setFamilia] = useState('');
  const familias = [
    ...new Set((q.data ?? []).flatMap((f) => (f.familia === null ? [] : [f.familia]))),
  ];
  const filas = (q.data ?? []).filter((f) => familia === '' || f.familia === familia);
  return (
    <div className="flex flex-col gap-6">
      {/* v3.4 (G7): dentro del Tablero del coordinador va solo el consolidado (sin «Nueva colada»). */}
      {!incrustado && (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h1 className="text-2xl font-bold text-ink-950">Qué producir</h1>
          <Link
            to={
              familia === ''
                ? '/supervisor/coladas/v3'
                : `/supervisor/coladas/v3?familia=${familia}`
            }
            className="inline-flex min-h-12 items-center rounded-md bg-brand-600 px-5 text-base font-semibold text-white"
          >
            Nueva colada
          </Link>
        </div>
      )}
      {familias.length > 0 && (
        <div className="max-w-xs">
          <SelectCorto
            etiqueta="Familia"
            textoVacio="Todas"
            opciones={familias.map((f) => ({ valor: f, etiqueta: et(f) }))}
            value={familia}
            onChange={(e) => {
              setFamilia(e.target.value);
            }}
          />
        </div>
      )}
      <Tarjeta titulo="Pendientes por producto">
        {q.isPending ? (
          <TextoCargando texto="Cargando…" />
        ) : q.isError ? (
          <p className="text-base text-ink-700">No se pudo cargar. Se necesita conexión.</p>
        ) : (
          <table className="w-full text-left text-base">
            <thead>
              <tr>
                <th>Producto</th>
                <th>Clase</th>
                <th>Pendientes</th>
                <th>Por aprobar</th>
                <th>Entrega</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.product_id}>
                  <td className="cifras">
                    {f.codigo}
                    {f.lineas !== undefined && f.lineas.length > 0 && (
                      <details className="font-normal">
                        <summary>Órdenes ({f.lineas.length})</summary>
                        <ul>
                          {f.lineas.map((l) => (
                            <li key={l.codigo}>
                              {l.codigo} · {l.cliente} · {formatearCantidad(l.pendientes)} ·{' '}
                              {l.fecha_entrega}
                              {l.tipo === 'devolucion' ? ' · Devolución' : ''}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </td>
                  <td>{f.clase === null ? 'Sin clase' : et(f.clase)}</td>
                  <td className="cifras">{formatearCantidad(f.pendientes)}</td>
                  <td className="cifras">{formatearCantidad(f.por_aprobar)}</td>
                  <td className="cifras">{f.fecha_mas_cercana}</td>
                  <td>
                    <span className={`font-semibold ${CLASE[f.semaforo]}`}>
                      {TEXTO[f.semaforo]}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Tarjeta>
    </div>
  );
}
