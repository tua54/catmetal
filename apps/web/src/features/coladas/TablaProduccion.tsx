import { formatearCantidad } from '@catmetal/shared';
import { useState } from 'react';
import { Boton, CampoNumerico, SelectBuscable, Tarjeta } from '../../components/ui';
import { numeroDeTexto } from '../../lib/numero';
import type { FilaConsolidado, ProductoFamilia } from '../v3/api';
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
  /** v3.5 (I3): productos de la familia, de cualquier clase (para «Agregar producto»). */
  catalogo?: readonly ProductoFamilia[];
  /** Productos agregados a mano (sin orden de producción), en el orden en que se agregaron. */
  agregados?: readonly ProductoFamilia[];
  onAgregar?: (producto: ProductoFamilia) => void;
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
  catalogo = [],
  agregados = [],
  onAgregar,
}: Props) {
  const [agregando, setAgregando] = useState(false);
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
  const filasTotal = [...todos, ...agregados];
  const total = filasTotal.reduce(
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

  // v3.5 (I3): productos sin orden de producción, agregados a mano.
  const tablaAgregados = (
    <table className="w-full text-left text-base">
      <caption className="sr-only">Productos agregados sin orden de producción</caption>
      <thead>
        <tr className="text-ink-700">
          <th scope="col">Producto</th>
          <th scope="col">Buenas</th>
          <th scope="col">Malas</th>
          <th scope="col">Kg buenos</th>
          <th scope="col">Kg malos</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line-200">
        {agregados.map((p) => {
          const v = valores[p.product_id] ?? { buenas: '', malas: '' };
          return (
            <tr key={p.product_id} className="align-middle">
              <th scope="row" className="py-2 pr-3 font-normal">
                <span className="cifras font-semibold">{p.codigo}</span> · {p.descripcion}
                <span className="block text-sm text-ink-700">
                  Sin orden de producción: queda como inventario del producto y se cuenta en la
                  clase {nombreClase(p.clase)}
                </span>
              </th>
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

  // Los que ya están en la tabla o ya se agregaron no se ofrecen otra vez.
  const yaEstan = new Set([...filasTotal.map((p) => p.product_id)]);
  const ofrecidos = catalogo.filter((p) => !yaEstan.has(p.product_id));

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
      {todos.length === 0 && agregados.length === 0 ? (
        <p className="text-base text-ink-700">
          No hay órdenes de producción pendientes para esta familia. Pida al coordinador que cree la
          orden, o agregue un producto de la familia.
        </p>
      ) : null}
      {todos.length === 0 && agregados.length === 0 ? null : (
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
          {agregados.length > 0 && tablaAgregados}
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
      {onAgregar !== undefined && (
        <div className="mt-4 flex flex-col gap-2">
          {agregando ? (
            <>
              <SelectBuscable
                etiqueta="Agregar producto de la familia"
                valor={null}
                opciones={ofrecidos.map((p) => ({
                  valor: p.product_id,
                  etiqueta: `${p.codigo} · ${p.descripcion}`,
                  secundario: nombreClase(p.clase),
                }))}
                alCambiar={(v) => {
                  const p = ofrecidos.find((x) => x.product_id === v);
                  if (p !== undefined) {
                    onAgregar(p);
                    setAgregando(false);
                  }
                }}
                placeholder="Escriba el código o la descripción"
                textoSinResultados="No hay un producto así en esta familia. Pida al coordinador crear el producto."
              />
              <p className="text-sm text-ink-700">
                Para piezas sin orden de producción: quedan como inventario del producto. Si no
                aparece, pida al coordinador crear el producto.
              </p>
            </>
          ) : (
            <div>
              <Boton
                variante="secundario"
                onClick={() => {
                  setAgregando(true);
                }}
              >
                Agregar producto
              </Boton>
            </div>
          )}
        </div>
      )}
    </Tarjeta>
  );
}
