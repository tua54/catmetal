// v3.4 · G2 (H8): el catálogo de la v3 (misma clave y función que el resto de pantallas) convertido
// en la función `etiqueta` de lib/etiquetas. Sin catálogo (sin conexión y sin caché) se humaniza.
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { etiqueta, indiceDeNombres } from '../../lib/etiquetas';
import { apiV3 } from './api';

export function useEtiquetas(): (clave: string | null | undefined) => string {
  const cat = useQuery({
    queryKey: ['v3', 'catalogos'],
    queryFn: apiV3.catalogos,
    staleTime: 3_600_000,
  });
  return useMemo(() => {
    const nombres = indiceDeNombres(cat.data ?? []);
    return (clave) => etiqueta(clave, nombres);
  }, [cat.data]);
}
