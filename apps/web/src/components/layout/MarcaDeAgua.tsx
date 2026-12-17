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
  // Mosaico SVG de fondo (no es texto de la página: no entra en la revisión de contraste ni la leen
  // los lectores de pantalla) con el usuario y la hora en diagonal, muy tenue.
  const texto = `${nombre} · ${hora}`
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="200"><text x="20" y="120" transform="rotate(-20 180 100)" font-family="sans-serif" font-size="15" font-weight="600" fill="#0f172a" fill-opacity="0.07">${texto}</text></svg>`;
  return (
    <div
      aria-hidden="true"
      data-testid="marca-de-agua"
      data-usuario={nombre}
      className="pointer-events-none fixed inset-0 z-40 select-none"
      style={{ backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")` }}
    />
  );
}
