import { formatear, type Formato } from './formato';

export interface DatoBarra {
  etiqueta: string;
  valor: number;
}

/**
 * Gráfico de barras horizontal en SVG. Accesible: `role="img"` con un resumen en texto; las mismas
 * cifras están en la tabla de la sección, que es la alternativa para lectores de pantalla.
 */
export function GraficoBarras({
  titulo,
  datos,
  formato,
}: {
  titulo: string;
  datos: readonly DatoBarra[];
  formato: Formato;
}) {
  const max = Math.max(...datos.map((d) => d.valor), 0);
  if (datos.length === 0 || max <= 0) {
    return null;
  }
  const alto = 28;
  const resumen = `${titulo}: ${datos.map((d) => `${d.etiqueta} ${formatear(d.valor, formato)}`).join('; ')}.`;
  return (
    <figure className="mt-4">
      <svg
        role="img"
        aria-label={resumen}
        viewBox={`0 0 600 ${String(datos.length * alto)}`}
        className="w-full"
      >
        <title>{resumen}</title>
        {datos.map((d, i) => {
          const ancho = Math.max(2, (d.valor / max) * 330);
          return (
            <g key={d.etiqueta} transform={`translate(0 ${String(i * alto)})`}>
              <text x="0" y="18" fontSize="13" fill="currentColor">
                {d.etiqueta}
              </text>
              <rect x="160" y="4" width={ancho} height="18" rx="2" className="fill-brand-600" />
              <text x={160 + ancho + 6} y="18" fontSize="13" fill="currentColor">
                {formatear(d.valor, formato)}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="text-sm text-ink-700">{titulo}</figcaption>
    </figure>
  );
}
