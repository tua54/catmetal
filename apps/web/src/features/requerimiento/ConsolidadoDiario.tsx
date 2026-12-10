import { diaBogota } from '@catmetal/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Boton, Campo, Tarjeta, TextoCargando } from '../../components/ui';
import { apiV3 } from '../v3/api';
import { useEtiquetas } from '../v3/useEtiquetas';
import { hojaConsolidadoDiario } from './exportar';
import { descargarXlsx } from './xlsx-escribir';

/** Consolidado diario: solo las líneas con producción ese día, con selector de fecha y Excel. */
export function ConsolidadoDiario() {
  const [fecha, setFecha] = useState(() => diaBogota(new Date().toISOString()));
  const et = useEtiquetas();
  const q = useQuery({
    queryKey: ['v3', 'consolidado-diario', fecha],
    queryFn: () => apiV3.consolidadoDiario(fecha),
    enabled: /^\d{4}-\d{2}-\d{2}$/.test(fecha),
  });
  return (
    <Tarjeta titulo="Consolidado diario">
      <div className="flex flex-wrap items-end gap-3">
        <Campo
          etiqueta="Fecha"
          type="date"
          value={fecha}
          onChange={(e) => {
            setFecha(e.target.value);
          }}
        />
        <Boton
          variante="secundario"
          disabled={q.data === undefined || q.data.length === 0}
          onClick={() => {
            if (q.data !== undefined) {
              descargarXlsx(`consolidado-${fecha}.xlsx`, [
                hojaConsolidadoDiario(q.data, fecha, et),
              ]);
            }
          }}
        >
          Descargar Excel
        </Boton>
      </div>
      {q.isPending ? (
        <TextoCargando texto="Cargando…" />
      ) : q.isError ? (
        <p className="mt-3 text-base text-ink-700">No se pudo cargar. Se necesita conexión.</p>
      ) : q.data.length === 0 ? (
        <p className="mt-3 text-base text-ink-700">No hubo producción para líneas ese día.</p>
      ) : (
        <table className="mt-3 w-full text-left text-base">
          <caption className="sr-only">Producción del día {fecha} por línea</caption>
          <thead>
            <tr>
              <th scope="col">Código OP</th>
              <th scope="col">Cliente</th>
              <th scope="col">Producto</th>
              <th scope="col">Buenas</th>
              <th scope="col">Malas</th>
              <th scope="col">Kg buenos</th>
              <th scope="col">Coladas</th>
            </tr>
          </thead>
          <tbody>
            {q.data.map((f) => (
              <tr key={f.codigo}>
                <td className="cifras">{f.codigo}</td>
                <td>{f.cliente}</td>
                <td className="cifras">{f.codigo_producto}</td>
                <td className="cifras">{f.buenas_dia}</td>
                <td className="cifras">{f.malas_dia}</td>
                <td className="cifras">{f.kg_dia}</td>
                <td className="cifras">{f.coladas_dia}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Tarjeta>
  );
}
