import { TIPOS_NOVEDAD, type TipoNovedad } from '@catmetal/shared';
import { AreaTexto, SelectCorto } from '../../components/ui';
import { ETIQUETAS_TIPO_NOVEDAD } from './reglas';
import { SelectorFotos } from './SelectorFotos';
import type { EstadoFotos } from './useFotosEvidencia';

export const MAX_DESCRIPCION_NOVEDAD = 2000;

const OPCIONES_TIPO = TIPOS_NOVEDAD.map((tipo) => ({
  valor: tipo,
  etiqueta: ETIQUETAS_TIPO_NOVEDAD[tipo],
}));

export interface PropsCamposNovedad {
  tipo: TipoNovedad | '';
  alCambiarTipo: (tipo: TipoNovedad | '') => void;
  descripcion: string;
  alCambiarDescripcion: (descripcion: string) => void;
  errorTipo?: string;
  errorDescripcion?: string;
  fotos: EstadoFotos;
}

/**
 * Campos de la novedad (tipo, justificación y fotos). Las fotos se toman con la cámara trasera o se
 * eligen de la galería; se recomprimen a JPEG sin metadatos antes de guardarlas.
 */
export function CamposNovedad({
  tipo,
  alCambiarTipo,
  descripcion,
  alCambiarDescripcion,
  errorTipo,
  errorDescripcion,
  fotos,
}: PropsCamposNovedad) {
  return (
    <>
      <SelectCorto
        etiqueta="Tipo de novedad"
        requerido
        opciones={OPCIONES_TIPO}
        textoVacio="Seleccione…"
        value={tipo}
        error={errorTipo}
        onChange={(evento) => alCambiarTipo(evento.target.value as TipoNovedad | '')}
      />
      <AreaTexto
        etiqueta="Justificación"
        requerido
        ayuda="Explique qué pasó (por ejemplo: reproceso por sellado defectuoso en el lote anterior)."
        maxLength={MAX_DESCRIPCION_NOVEDAD}
        mostrarContador
        value={descripcion}
        error={errorDescripcion}
        onChange={(evento) => alCambiarDescripcion(evento.target.value)}
      />
      <SelectorFotos fotos={fotos} />
    </>
  );
}
