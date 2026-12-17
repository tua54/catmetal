import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { useSesion } from '../../auth';

/** Pantallas donde cualquier captura debe llevar quién y cuándo (v3.5, J10 / I9). */
const PANTALLAS_CON_MARCA = /informe|indicadores|ordenes-compra|devoluciones|requerimiento/;

function ahoraTexto(): string {
  return new Date().toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });
}

/**
 * Marca de agua discreta con el usuario y la fecha y hora, repetida sobre la pantalla; no estorba el
 * uso (`pointer-events-none`) y sale también al imprimir.
 */
export function MarcaDeAgua() {
  const { pathname } = useLocation();
  const nombre = useSesion((s) => s.usuario?.nombre ?? null);
  const [hora, setHora] = useState(ahoraTexto);
  useEffect(() => {
    const t = setInterval(() => {
      setHora(ahoraTexto());
    }, 30_000);
    return () => {
      clearInterval(t);
    };
  }, []);
  if (nombre === null || !PANTALLAS_CON_MARCA.test(pathname)) {
    return null;
  }
  return (
    <div
      aria-hidden="true"
      data-testid="marca-de-agua"
      className="pointer-events-none fixed inset-0 z-40 grid grid-cols-2 content-around gap-y-24 overflow-hidden select-none sm:grid-cols-3"
    >
      {Array.from({ length: 12 }, (_, i) => (
        <span
          key={i}
          className="-rotate-20 text-center text-sm font-semibold whitespace-nowrap text-ink-950 opacity-[0.07]"
        >
          {nombre} · {hora}
        </span>
      ))}
    </div>
  );
}
