import { formatearCantidad } from '@catmetal/shared';
import { useQuery } from '@tanstack/react-query';
import { Tarjeta, TextoCargando } from '../../components/ui';
import { apiV3 } from '../../features/v3/api';

const CLASE = {
  verde: 'text-green-700',
  amarillo: 'text-amber-700',
  rojo: 'text-red-700',
} as const;
const TEXTO = { verde: 'En plazo', amarillo: 'Próxima', rojo: 'Urgente' } as const;

/** Consolidado de lo que falta producir por producto (V1b). El supervisor no ve órdenes ni clientes. */
export function ConsolidadoPage() {
  const q = useQuery({ queryKey: ['v3', 'consolidado'], queryFn: apiV3.consolidado });
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">Pendientes por producir</h1>
      <Tarjeta titulo="Consolidado por producto">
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
              {q.data.map((f) => (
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
                  <td>{f.clase ?? 'Sin clase'}</td>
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
