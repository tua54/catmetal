import { cx } from './clases';

export interface PropsBarraAvance {
  /** Nombre accesible de la barra. */
  etiqueta: string;
  /** Porcentaje (se acota a 0–100 para la barra). */
  porcentaje: number;
  /** Texto para lectores de pantalla ("40 de 100 piezas"). */
  texto: string;
  className?: string;
}

/** Barra de avance sencilla (`role="progressbar"`); el valor siempre se dice también con texto. */
export function BarraAvance({ etiqueta, porcentaje, texto, className }: PropsBarraAvance) {
  const visible = Math.max(0, Math.min(100, porcentaje));
  return (
    <div
      role="progressbar"
      aria-label={etiqueta}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(visible)}
      aria-valuetext={texto}
      className={cx(
        'h-3 w-full min-w-24 overflow-hidden rounded-full border border-ink-400 bg-surface-200',
        className,
      )}
    >
      {/* Ancho dinámico por CSSOM (no es un estilo en línea del HTML: no choca con la CSP). */}
      <div className="h-full rounded-full bg-brand-600" style={{ width: `${visible}%` }} />
    </div>
  );
}
