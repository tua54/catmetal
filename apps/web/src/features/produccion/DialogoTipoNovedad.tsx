import {
  crearTipoNovedadSchema,
  type CrearTipoNovedad,
  type EditarTipoNovedad,
  type TipoNovedadEtapa,
} from '@catmetal/shared';
import { useState, type FormEvent } from 'react';
import { Campo, Interruptor } from '../../components/ui';
import { DialogoFormulario } from '../admin/DialogoFormulario';
import { campoDuplicado, erroresDeCampo, esCodigo, mensajeDeError } from '../admin/errores';

export const MENSAJE_NOMBRE_DUPLICADO = 'Ya existe un tipo de novedad con ese nombre.';

export interface PropsDialogoTipoNovedad {
  /** `null`: crear. Con un tipo: editar su nombre y "exige foto". */
  tipo: TipoNovedadEtapa | null;
  /** Guarda en el servidor; lanza el error de la API si falla. */
  alGuardar: (datos: CrearTipoNovedad | Omit<EditarTipoNovedad, 'version'>) => Promise<void>;
  /** El servidor respondió 409 por versión: la pantalla cierra, avisa y recarga. */
  alConflictoDeVersion: () => void;
  alCancelar: () => void;
}

/**
 * Crear o editar un tipo de novedad (`POST` / `PATCH /incident-types`). El nombre se valida con el
 * esquema de shared; un nombre repetido (409 con campo) se marca en su campo y un 409 sin campo es
 * un conflicto de versión: alguien más cambió el tipo.
 */
export function DialogoTipoNovedad({
  tipo,
  alGuardar,
  alConflictoDeVersion,
  alCancelar,
}: PropsDialogoTipoNovedad) {
  const [nombre, setNombre] = useState(tipo?.nombre ?? '');
  const [exigeFoto, setExigeFoto] = useState(tipo?.exige_foto ?? false);
  const [errorNombre, setErrorNombre] = useState<string | undefined>(undefined);
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErrorNombre(undefined);
    setErrorGeneral(null);
    const resultado = crearTipoNovedadSchema.safeParse({ nombre, exige_foto: exigeFoto });
    if (!resultado.success) {
      setErrorNombre(resultado.error.issues[0]?.message ?? 'El nombre no es válido.');
      return;
    }
    if (
      tipo !== null &&
      resultado.data.nombre === tipo.nombre &&
      resultado.data.exige_foto === tipo.exige_foto
    ) {
      // Sin cambios: nada que enviar (el servidor exige al menos un campo).
      alCancelar();
      return;
    }
    setEnviando(true);
    try {
      await alGuardar(
        tipo === null
          ? resultado.data
          : {
              ...(resultado.data.nombre === tipo.nombre ? {} : { nombre: resultado.data.nombre }),
              ...(resultado.data.exige_foto === tipo.exige_foto
                ? {}
                : { exige_foto: resultado.data.exige_foto }),
            },
      );
    } catch (error) {
      setEnviando(false);
      if (campoDuplicado(error) !== null) {
        setErrorNombre(MENSAJE_NOMBRE_DUPLICADO);
      } else if (tipo !== null && esCodigo(error, 'CONFLICTO')) {
        alConflictoDeVersion();
      } else {
        const porCampo = erroresDeCampo(error);
        if (porCampo.nombre !== undefined) {
          setErrorNombre(porCampo.nombre);
        } else {
          setErrorGeneral(mensajeDeError(error, true));
        }
      }
    }
  }

  return (
    <DialogoFormulario
      titulo={tipo === null ? 'Crear tipo de novedad' : 'Editar tipo de novedad'}
      descripcion="Los tipos de novedad los usan los supervisores al reportar piezas detenidas."
      textoConfirmar="Guardar"
      enviando={enviando}
      error={errorGeneral}
      alEnviar={(evento) => void enviar(evento)}
      alCancelar={alCancelar}
    >
      <Campo
        etiqueta="Nombre"
        requerido
        autoComplete="off"
        value={nombre}
        error={errorNombre}
        onChange={(evento) => setNombre(evento.target.value)}
      />
      <Interruptor
        etiqueta="Exige foto"
        ayuda="Si se activa, la interfaz avisa cuando falta la foto; la novedad igual se puede enviar y queda marcada «falta foto» para el administrador."
        activado={exigeFoto}
        alCambiar={setExigeFoto}
      />
    </DialogoFormulario>
  );
}
