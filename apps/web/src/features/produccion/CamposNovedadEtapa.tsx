import type { TipoNovedadEtapa } from '@catmetal/shared';
import { MAX_DESCRIPCION_NOVEDAD_ETAPA } from '@catmetal/shared';
import { AreaTexto, Aviso, Campo, SelectCorto } from '../../components/ui';
import { SelectorFotos } from '../consumos/SelectorFotos';
import type { EstadoFotos } from '../consumos/useFotosEvidencia';
import type { ErroresNovedad, ValoresNovedad } from './formularios';

export interface PropsCamposNovedadEtapa {
  /** Tipos elegibles (ya filtrados). */
  tipos: readonly TipoNovedadEtapa[];
  valores: ValoresNovedad;
  errores: ErroresNovedad;
  alCambiar: (cambios: Partial<ValoresNovedad>) => void;
  fotos: EstadoFotos;
  /** Ingeniería no cuenta piezas (ADR 0048): la novedad no detiene piezas y no se pregunta. */
  sinPiezas?: boolean;
}

/**
 * Campos de una novedad de etapa: tipo, piezas detenidas (0 = informativa), descripción y fotos.
 * Si el tipo exige foto y no hay ninguna, avisa pero deja enviar: el servidor la acepta y la marca
 * "falta foto" para el administrador (ADR 0038, AR-10).
 */
export function CamposNovedadEtapa({
  tipos,
  valores,
  errores,
  alCambiar,
  fotos,
  sinPiezas = false,
}: PropsCamposNovedadEtapa) {
  const tipo = tipos.find((t) => t.id === valores.tipo_id);
  return (
    <>
      <SelectCorto
        etiqueta="Tipo de novedad"
        requerido
        opciones={tipos.map((t) => ({ valor: t.id, etiqueta: t.nombre }))}
        textoVacio="Seleccione…"
        value={valores.tipo_id}
        error={errores.tipo_id}
        onChange={(evento) => alCambiar({ tipo_id: evento.target.value })}
      />
      {!sinPiezas && (
        <Campo
          etiqueta="Piezas detenidas"
          requerido
          numerico
          sufijo="piezas"
          ayuda="Piezas que no pasan a la etapa siguiente. Escriba 0 si la novedad es solo informativa."
          value={valores.cantidad}
          error={errores.cantidad}
          onChange={(evento) => alCambiar({ cantidad: evento.target.value })}
        />
      )}
      <AreaTexto
        etiqueta="Descripción"
        requerido
        ayuda="Explique qué pasó."
        maxLength={MAX_DESCRIPCION_NOVEDAD_ETAPA}
        mostrarContador
        value={valores.descripcion}
        error={errores.descripcion}
        onChange={(evento) => alCambiar({ descripcion: evento.target.value })}
      />
      {tipo?.exige_foto === true && fotos.fotos.length === 0 && (
        <Aviso tono="advertencia" titulo="Falta la foto">
          Este tipo de novedad exige foto. Puede guardar sin ella, pero quedará marcada como «falta
          foto» para el administrador.
        </Aviso>
      )}
      <SelectorFotos fotos={fotos} />
    </>
  );
}
