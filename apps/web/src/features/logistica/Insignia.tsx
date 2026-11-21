import type { ReactNode } from 'react';
import { cx } from '../../components/ui/clases';

export type TonoInsignia = 'advertencia' | 'exito' | 'peligro' | 'neutro' | 'marca';

const TONOS: Record<TonoInsignia, string> = {
  advertencia: 'border-warning-500 bg-warning-100 text-warning-800',
  exito: 'border-success-700/40 bg-success-100 text-success-700',
  peligro: 'border-danger-700 bg-danger-100 text-danger-700',
  neutro: 'border-ink-400 bg-surface-200 text-ink-700',
  marca: 'border-brand-600 bg-white text-brand-600',
};

/** Etiqueta corta con texto (el significado nunca depende solo del color). */
export function Insignia({ tono, children }: { tono: TonoInsignia; children: ReactNode }) {
  return (
    <span
      className={cx(
        'inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold',
        TONOS[tono],
      )}
    >
      {children}
    </span>
  );
}
