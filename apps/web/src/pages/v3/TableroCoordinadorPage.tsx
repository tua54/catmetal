import { formatearCantidad } from '@catmetal/shared';
import { useQuery } from '@tanstack/react-query';
import { Aviso, Tarjeta, TextoCargando } from '../../components/ui';
import { apiV3 } from '../../features/v3/api';
import { useEtiquetas } from '../../features/v3/useEtiquetas';
import { ConsolidadoPage } from './ConsolidadoPage';

/**
 * v3.4 (G7): Tablero del coordinador (su inicio). Indicador del día —lo producido hoy, lo pendiente
 * y, en rojo, las coladas de días anteriores que siguen sin piezas (H9)— y el consolidado de lo que
 * falta producir por producto.
 */
export function TableroCoordinadorPage() {
  const et = useEtiquetas();
  const q = useQuery({ queryKey: ['v3', 'indicador-dia'], queryFn: apiV3.indicadorDia });
  const d = q.data;
  const sinPiezas = d?.coladas_sin_piezas ?? [];
  const dato = (titulo: string, valor: string) => (
    <div className="flex flex-col">
      <dt className="text-sm text-ink-700">{titulo}</dt>
      <dd className="cifras text-2xl font-bold text-ink-950">{valor}</dd>
    </div>
  );
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">Tablero</h1>
      {sinPiezas.length > 0 && (
        <Aviso tono="error" titulo="Colada sin piezas de ayer">
          <p>Pida al supervisor que registre las piezas al desmoldar:</p>
          <ul className="list-disc pl-5">
            {sinPiezas.map((c) => (
              <li key={c.id} className="cifras">
                {c.fecha} · C{c.numero} · {et(c.cuba)} · {et(c.familia)} {et(c.clase)}
              </li>
            ))}
          </ul>
        </Aviso>
      )}
      <Tarjeta titulo="Indicador del día">
        {q.isPending ? (
          <TextoCargando texto="Cargando…" />
        ) : d === undefined ? (
          <p className="text-base text-ink-700">No se pudo cargar. Se necesita conexión.</p>
        ) : (
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {dato('Coladas de hoy', formatearCantidad(d.producido.total.coladas))}
            {dato('Coladas abiertas hoy', formatearCantidad(d.producido.coladas_en_curso))}
            {dato('Kg buenos de hoy', formatearCantidad(d.producido.total.kg_buenos))}
            {dato('Piezas buenas de hoy', formatearCantidad(d.producido.total.buenas))}
            {dato('Piezas pendientes', formatearCantidad(d.pendiente.piezas))}
            {dato('Kg netos pendientes', formatearCantidad(d.pendiente.kg_netos))}
            {dato('Órdenes urgentes', formatearCantidad(d.pendiente.lineas_en_rojo))}
            {dato('Piezas por devolución', formatearCantidad(d.pendiente.piezas_devolucion))}
          </dl>
        )}
      </Tarjeta>
      <ConsolidadoPage incrustado />
    </div>
  );
}
