import { useEffect, useState } from 'react';

/** Valor que se actualiza `ms` milisegundos después del último cambio (búsqueda sin una consulta por tecla). */
export function useDiferido<T>(valor: T, ms = 300): T {
  const [diferido, setDiferido] = useState(valor);
  useEffect(() => {
    const temporizador = setTimeout(() => setDiferido(valor), ms);
    return () => clearTimeout(temporizador);
  }, [valor, ms]);
  return diferido;
}
