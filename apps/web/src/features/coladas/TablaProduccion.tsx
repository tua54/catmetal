import { formatearCantidad } from '@catmetal/shared';
import { CampoNumerico, Tarjeta } from '../../components/ui';
import { numeroDeTexto } from '../../lib/numero';
import type { FilaConsolidado } from '../v3/api';
import { productosDeLaColada, type PiezasPorProducto } from './produccion';

const fmtKg = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 3 });

interface Props {
  /** Lo pendiente por producto (órdenes de producción con piezas por producir). */
  pendientes: readonly FilaConsolidado[];
  familia: string;
  clase: string;
  valores: PiezasPorProducto;
  onCambio: (v: PiezasPorProducto) => void;
  /** Nombre para mostrar de una clase (H8). */
  nombreClase: (clave: string | null) => string;
}

const kg = (piezas: string, peso: number | null) => numeroDeTexto(piezas, 'entero') * (peso ?? 0);

/**
 * «Qué se produjo» (v3.4, H5 corregido por H5-bis): los productos salen solos de las órdenes de
 * producción pendientes, una fila por producto con encabezados una sola vez. Primero la clase
 * elegida; debajo, plegable, «Otras clases» de la misma familia. Sin buscador ni «Agregar producto».
 * Las filas que se dejan vacías no se guardan.
 */
export function TablaProduccion({
  pendientes,
  familia,
  clase,
  valores,
  onCambio,
  nombreClase,
}: Props) {
  if (familia === '' || clase === '') {
    return (
      <Tarjeta titulo="Qué se produjo">
        <p className="text-base text-ink-700">
          Elija la familia y la clase para ver los productos.
        </p>
      </Tarjeta>
    );
  }
  const { deLaClase, otras } = productosDeLaColada(pendientes, familia, clase);
  const todos = [...deLaClase, ...otras];
  const total = todos.reduce(
    (a, p) => {
      const v = valores[p.product_id];
      return {
        buenas: a.buenas + numeroDeTexto(v?.buenas ?? '', 'entero'),
        kgBuenos: a.kgBuenos + kg(v?.buenas ?? '', p.peso_kg),
        kgMalos: a.kgMalos + kg(v?.malas ?? '', p.peso_kg),
      };
    },
    { buenas: 0, kgBuenos: 0, kgMalos: 0 },
  );
  const cambiar = (id: string, campo: 'buenas' | 'malas', texto: string) => {
    const previo = valores[id] ?? { buenas: '', malas: '' };
    onCambio({ ...valores, [id]: { ...previo, [campo]: texto } });
  };

  const tabla = (filas: readonly FilaConsolidado[], titulo: string, otraClase: boolean) => (
    <table className="w-full text-left text-base">
      <caption className="sr-only">{titulo}</caption>
      <thead>
        <tr className="text-ink-700">
          <th scope="col">Producto</th>
          <th scope="col">Pendientes</th>
          <th scope="col">Entrega</th>
          <th scope="col">Buenas</th>
          <th scope="col">Malas</th>
          <th scope="col">Kg buenos</th>
          <th scope="col">Kg malos</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line-200">
        {filas.map((p) => {
          const v = valores[p.product_id] ?? { buenas: '', malas: '' };
          return (
            <tr key={p.product_id} className="align-middle">
              <th scope="row" className="py-2 pr-3 font-normal">
                <span className="cifras font-semibold">{p.codigo}</span> · {p.descripcion}
                {otraClase && (
                  <span className="block text-sm text-ink-700">
                    Se contará en la clase {nombreClase(p.clase)}
                  </span>
                )}
              </th>
              <td className="cifras">{formatearCantidad(p.pendientes)}</td>
              <td
                className={`cifras ${p.semaforo === 'rojo' ? 'font-semibold text-danger-700' : ''}`}
              >
                {p.fecha_mas_cercana}
              </td>
              <td className="w-28 py-2 pr-2">
                <CampoNumerico
                  etiqueta={`Buenas de ${p.codigo}`}
                  etiquetaOculta
                  tipo="entero"
                  value={v.buenas}
                  onValor={(t) => {
                    cambiar(p.product_id, 'buenas', t);
                  }}
                />
              </td>
              <td className="w-28 py-2 pr-2">
                <CampoNumerico
                  etiqueta={`Malas de ${p.codigo}`}
                  etiquetaOculta
                  tipo="entero"
                  value={v.malas}
                  onValor={(t) => {
                    cambiar(p.product_id, 'malas', t);
                  }}
                />
              </td>
              <td className="cifras">{fmtKg.format(kg(v.buenas, p.peso_kg))} kg</td>
              <td className="cifras">{fmtKg.format(kg(v.malas, p.peso_kg))} kg</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  return (
    <Tarjeta titulo="Qué se produjo">
      {todos.length === 0 ? (
        <p className="text-base text-ink-700">
          No hay órdenes de producción pendientes para esta familia. Pida al coordinador que cree la
          orden.
        </p>
      ) : (
        <div className="flex flex-col gap-4 overflow-x-auto">
          {deLaClase.length > 0 ? (
            tabla(deLaClase, 'Productos de la clase elegida', false)
          ) : (
            <p className="text-base text-ink-700">No hay pendientes de esta clase.</p>
          )}
          {otras.length > 0 && (
            <details>
              <summary className="min-h-12 cursor-pointer py-2 text-base font-semibold text-ink-950">
                Otras clases ({otras.length})
              </summary>
              {tabla(otras, 'Productos de otras clases de la familia', true)}
            </details>
          )}
          <p
            data-testid="total-produccion"
            aria-live="polite"
            className="cifras text-lg font-semibold"
          >
            Total: piezas buenas {formatearCantidad(total.buenas)} · kg buenos{' '}
            {fmtKg.format(total.kgBuenos)} · kg malos {fmtKg.format(total.kgMalos)}
          </p>
        </div>
      )}
    </Tarjeta>
  );
}
