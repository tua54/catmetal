import { CampoNumerico, Tarjeta } from '../../components/ui';
import type { ItemCatalogo } from '../v3/api';
import { materialesDeFamilia, pesoBruto, type ValoresCarga } from './carga';

const fmt = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 3 });

interface Props {
  catalogo: ItemCatalogo[];
  familia: string;
  /** v3.5 (I7): solo los materiales y consumibles que aplican a esta clase (vacío = los de la familia). */
  clase?: string;
  valores: ValoresCarga;
  onCambio: (v: ValoresCarga) => void;
}

/**
 * Carga de una colada (v3.2, H1): una fila fija por material de la familia, con su campo de kg al
 * frente; consumibles en unidades y un renglón «Adicional (si aplica)». Sin listas desplegables.
 */
export function SeccionCarga({ catalogo, familia, clase = '', valores, onCambio }: Props) {
  const materiales = materialesDeFamilia(catalogo, 'material', familia, clase);
  const consumibles = materialesDeFamilia(catalogo, 'consumible', familia, clase);
  const adicional = valores.adicional ?? { nombre: '', cantidad: '', unidad: 'kg' };
  if (familia === '') {
    return (
      <Tarjeta titulo="Carga">
        <p className="text-base text-ink-700">Elija la familia para ver los materiales.</p>
      </Tarjeta>
    );
  }
  const fila = (tipo: 'material' | 'consumible', i: ItemCatalogo, unidad: 'kg' | 'und') => (
    <li key={i.clave} className="grid grid-cols-[1fr_9rem] items-center gap-3 py-2">
      <span className="text-base font-medium text-ink-950">{i.nombre}</span>
      <CampoNumerico
        etiqueta={i.nombre}
        etiquetaOculta
        tipo={unidad === 'kg' ? 'kg' : 'entero'}
        sufijo={unidad}
        value={valores[tipo][i.clave] ?? ''}
        onValor={(t) => onCambio({ ...valores, [tipo]: { ...valores[tipo], [i.clave]: t } })}
      />
    </li>
  );
  return (
    <>
      <Tarjeta titulo="Carga (kg)">
        <ul className="flex flex-col divide-y divide-line-200">
          {materiales.map((m) => fila('material', m, 'kg'))}
        </ul>
        <p
          data-testid="peso-bruto"
          aria-live="polite"
          className="cifras mt-4 text-lg font-semibold text-ink-950"
        >
          Peso bruto total: {fmt.format(pesoBruto(valores))} kg
        </p>
      </Tarjeta>
      <Tarjeta titulo="Consumibles (unidades)">
        <ul className="flex flex-col divide-y divide-line-200">
          {consumibles.map((c) => fila('consumible', c, 'und'))}
        </ul>
        <div className="mt-3 grid gap-3 md:grid-cols-[2fr_1fr_8rem]">
          <label className="flex flex-col gap-1 text-base font-medium">
            Adicional (si aplica)
            <input
              className="min-h-12 rounded-lg border border-line-300 px-3 text-base"
              value={adicional.nombre}
              maxLength={120}
              onChange={(e) =>
                onCambio({ ...valores, adicional: { ...adicional, nombre: e.target.value } })
              }
            />
          </label>
          <CampoNumerico
            etiqueta="Cantidad adicional"
            tipo={adicional.unidad === 'und' ? 'entero' : 'kg'}
            value={adicional.cantidad}
            onValor={(t) => onCambio({ ...valores, adicional: { ...adicional, cantidad: t } })}
          />
          <fieldset className="flex flex-col gap-1">
            <legend className="text-base font-medium">Unidad</legend>
            <div className="flex min-h-12 flex-wrap items-center gap-3">
              {['kg', 'und', 'g', 'l', 'ml', 'm'].map((u) => (
                <label key={u} className="flex min-h-12 items-center gap-1 text-base">
                  <input
                    type="radio"
                    name="unidad-adicional"
                    value={u}
                    checked={adicional.unidad === u}
                    onChange={() =>
                      onCambio({
                        ...valores,
                        adicional: { ...adicional, unidad: u, cantidad: '' },
                      })
                    }
                  />
                  {u}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      </Tarjeta>
    </>
  );
}
