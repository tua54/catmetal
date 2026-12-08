import { Boton, Tarjeta } from '../../components/ui';
import { descargarXlsx } from '../requerimiento/xlsx-escribir';
import { formatear, type Formato } from './formato';

export interface Columna<T> {
  clave: keyof T & string;
  etiqueta: string;
  formato?: Formato;
}

export interface PropsSeccionTabla<T extends object> {
  titulo: string;
  columnas: readonly Columna<T>[];
  filas: readonly T[];
  /** Fila de totales (mismas claves; las que falten salen vacías). */
  totales?: Partial<T> | undefined;
  archivo: string;
  vacio?: string;
}

/** Sección del informe: tabla accesible con totales y descarga a Excel (con las cifras sin formato). */
export function SeccionTabla<T extends object>({
  titulo,
  columnas,
  filas,
  totales,
  archivo,
  vacio = 'Sin datos en el período.',
}: PropsSeccionTabla<T>) {
  const exportar = () => {
    descargarXlsx(`${archivo}.xlsx`, [
      {
        nombre: titulo,
        filas: [
          columnas.map((c) => c.etiqueta),
          ...filas.map((f) =>
            columnas.map((c) => {
              const v = f[c.clave] as unknown;
              return typeof v === 'number' || typeof v === 'string'
                ? v
                : v === true
                  ? 'Sí'
                  : v === false
                    ? 'No'
                    : null;
            }),
          ),
          ...(totales === undefined
            ? []
            : [
                columnas.map((c, i) => {
                  const v = totales[c.clave] as unknown;
                  return i === 0 && v === undefined
                    ? 'Total'
                    : typeof v === 'number' || typeof v === 'string'
                      ? v
                      : null;
                }),
              ]),
        ],
      },
    ]);
  };
  return (
    <Tarjeta titulo={titulo}>
      {filas.length === 0 ? (
        <p className="text-base text-ink-700">{vacio}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-base">
            <caption className="sr-only">{titulo}</caption>
            <thead>
              <tr>
                {columnas.map((c) => (
                  <th
                    key={c.clave}
                    scope="col"
                    className={c.formato && c.formato !== 'texto' ? 'text-right' : ''}
                  >
                    {c.etiqueta}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filas.map((f, i) => (
                <tr key={i}>
                  {columnas.map((c) => (
                    <td
                      key={c.clave}
                      className={c.formato && c.formato !== 'texto' ? 'cifras text-right' : ''}
                    >
                      {formatear(f[c.clave], c.formato ?? 'texto')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            {totales !== undefined && (
              <tfoot>
                <tr className="font-bold">
                  {columnas.map((c, i) => (
                    <td
                      key={c.clave}
                      className={c.formato && c.formato !== 'texto' ? 'cifras text-right' : ''}
                    >
                      {i === 0 && totales[c.clave] === undefined
                        ? 'Total'
                        : formatear(totales[c.clave], c.formato ?? 'texto')}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {filas.length > 0 && (
        <div className="mt-3">
          <Boton variante="secundario" onClick={exportar}>
            Descargar Excel · {titulo}
          </Boton>
        </div>
      )}
    </Tarjeta>
  );
}
