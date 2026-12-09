/** Campos numéricos (v3.2, H3): kg con coma o punto (hasta 3 decimales); unidades y piezas enteras. */
export type TipoNumero = 'kg' | 'entero';

export const MAX_DECIMALES_KG = 3;

/**
 * Filtra lo que escribe la persona: quita letras y símbolos, deja un solo separador decimal
 * (el primero que escribió) y recorta a 3 decimales. `descartado` indica que se quitó algo.
 */
export function limpiarNumero(
  entrada: string,
  tipo: TipoNumero,
): { texto: string; descartado: boolean } {
  let texto = '';
  let separador = false;
  let decimales = 0;
  for (const c of entrada) {
    if (c >= '0' && c <= '9') {
      if (separador) {
        if (decimales >= MAX_DECIMALES_KG) continue;
        decimales += 1;
      }
      texto += c;
    } else if ((c === ',' || c === '.') && tipo === 'kg' && !separador) {
      separador = true;
      texto += c;
    }
  }
  // Separadores repetidos ("1,2,3") se descartan y siguen contando como decimales ("1,23").
  return { texto, descartado: texto !== entrada };
}

export type ResultadoNumero = { ok: true; valor: number | null } | { ok: false; mensaje: string };

/** Valida el texto completo antes de guardar. Vacío es válido y no tiene valor (no se guarda). */
export function validarNumero(texto: string, tipo: TipoNumero): ResultadoNumero {
  const t = texto.trim();
  if (t === '') return { ok: true, valor: null };
  if (tipo === 'entero') {
    if (!/^\d+$/.test(t)) return { ok: false, mensaje: 'Escriba un número entero, sin decimales.' };
    return { ok: true, valor: Number(t) };
  }
  if (!/^\d*[.,]?\d*$/.test(t) || !/\d/.test(t)) {
    return { ok: false, mensaje: 'Escriba solo números, con coma o punto decimal.' };
  }
  const [, dec = ''] = t.split(/[.,]/);
  if (dec.length > MAX_DECIMALES_KG) {
    return { ok: false, mensaje: 'Use hasta 3 decimales.' };
  }
  return { ok: true, valor: Number(t.replace(',', '.')) };
}

/** Valor numérico de un texto ya validado (0 si está vacío o es inválido). */
export function numeroDeTexto(texto: string, tipo: TipoNumero): number {
  const r = validarNumero(texto, tipo);
  return r.ok && r.valor !== null ? r.valor : 0;
}
