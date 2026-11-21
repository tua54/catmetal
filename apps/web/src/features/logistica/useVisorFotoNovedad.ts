// Abre la foto de una novedad de etapa en el visor: la descarga con el token (`GET
// /incident-photos/:id`), la convierte en una URL `blob:` y la libera al cerrar o al desmontar.
// Nunca se usa `<img src="/api/...">`: el navegador no enviaría el token y el bucket es privado.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAvisos } from '../../components/ui';
import { mensajeDeError } from '../admin/errores';
import { descargarAutenticado } from '../validacion/descarga';

export interface FotoAbierta {
  url: string;
  titulo: string;
  alt: string;
}

export interface SolicitudFoto {
  id: string;
  titulo: string;
  alt: string;
}

export function useVisorFotoNovedad() {
  const avisos = useAvisos();
  const [abierta, setAbierta] = useState<FotoAbierta | null>(null);
  const [cargandoId, setCargandoId] = useState<string | null>(null);
  const urlVigente = useRef<string | null>(null);
  // Solo la última apertura pedida puede mostrarse (dos toques rápidos sobre fotos distintas).
  const ultimaSolicitud = useRef(0);

  const liberar = useCallback(() => {
    if (urlVigente.current !== null) {
      URL.revokeObjectURL(urlVigente.current);
      urlVigente.current = null;
    }
  }, []);

  useEffect(() => liberar, [liberar]);

  const cerrar = useCallback(() => {
    setAbierta(null);
    liberar();
  }, [liberar]);

  const abrir = useCallback(
    async ({ id, titulo, alt }: SolicitudFoto) => {
      ultimaSolicitud.current += 1;
      const solicitud = ultimaSolicitud.current;
      setCargandoId(id);
      try {
        const { blob } = await descargarAutenticado(`/incident-photos/${encodeURIComponent(id)}`);
        if (solicitud !== ultimaSolicitud.current) {
          return;
        }
        liberar();
        const url = URL.createObjectURL(blob);
        urlVigente.current = url;
        setAbierta({ url, titulo, alt });
      } catch (error) {
        if (solicitud === ultimaSolicitud.current) {
          avisos.mostrar({
            tono: 'error',
            titulo: 'No se pudo abrir la foto',
            mensaje: mensajeDeError(error),
          });
        }
      } finally {
        if (solicitud === ultimaSolicitud.current) {
          setCargandoId(null);
        }
      }
    },
    [avisos, liberar],
  );

  return { abierta, cargandoId, abrir, cerrar };
}
