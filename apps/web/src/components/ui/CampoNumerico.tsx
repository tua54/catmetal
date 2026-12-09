import { useState, type ReactNode } from 'react';
import { limpiarNumero, validarNumero, type TipoNumero } from '../../lib/numero';
import { Campo } from './Campo';

export interface PropsCampoNumerico {
  etiqueta: ReactNode;
  /** `kg`: decimales con coma o punto (hasta 3). `entero`: unidades y piezas. */
  tipo: TipoNumero;
  value: string;
  /** Recibe siempre el texto ya filtrado (sin letras). */
  onValor: (texto: string) => void;
  sufijo?: ReactNode;
  ayuda?: ReactNode;
  /** Error externo (p. ej. «supera lo disponible»); tiene prioridad sobre el aviso interno. */
  error?: ReactNode;
  requerido?: boolean;
  etiquetaOculta?: boolean;
  className?: string;
  id?: string;
  disabled?: boolean;
}

/**
 * Campo numérico único de la v3.2 (H3): bloquea letras al escribir, muestra un mensaje claro y
 * usa el teclado numérico. El texto inválido que aún pueda quedar se revisa con `validarNumero`.
 */
export function CampoNumerico({ tipo, value, onValor, error, ...resto }: PropsCampoNumerico) {
  const [aviso, setAviso] = useState(false);
  const invalido = validarNumero(value, tipo);
  const mensaje =
    error ?? (aviso ? 'Solo se admiten números.' : !invalido.ok ? invalido.mensaje : undefined);
  return (
    <Campo
      {...resto}
      numerico
      inputMode={tipo === 'kg' ? 'decimal' : 'numeric'}
      pattern={tipo === 'kg' ? '[0-9]*[.,]?[0-9]*' : '[0-9]*'}
      value={value}
      error={mensaje}
      onChange={(e) => {
        const { texto, descartado } = limpiarNumero(e.target.value, tipo);
        setAviso(descartado);
        onValor(texto);
      }}
    />
  );
}
