import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import { cx } from './clases';

/**
 * v3.4 (H6): título de una pantalla que también se abre dentro de la Administración. Allí va como h2,
 * bajo el h1 «Administración» del layout; en su área propia sigue siendo h1.
 */
export function TituloPantalla({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const enAdmin = useLocation().pathname.startsWith('/admin');
  const clase = cx('text-2xl font-bold text-ink-950', className);
  return enAdmin ? <h2 className={clase}>{children}</h2> : <h1 className={clase}>{children}</h1>;
}
