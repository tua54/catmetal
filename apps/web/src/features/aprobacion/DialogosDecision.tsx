import {
  aprobarNovedadEtapaSchema,
  MAX_MOTIVO_V2,
  MIN_MOTIVO_V2,
  rechazarNovedadEtapaSchema,
} from '@catmetal/shared';
import { useState, type FormEvent } from 'react';
import { AreaTexto, Interruptor } from '../../components/ui';
import { DialogoFormulario } from '../admin/DialogoFormulario';
import { textoPiezasDetenidas } from '../logistica/etiquetas';
import { apiAprobacion, type ApiAprobacion, type ResultadoDecision } from './api';
import { esDatoViejo, mensajeDecision } from './mensajes';

/** Datos mínimos de la novedad que se decide. */
export interface NovedadADecidir {
  id: string;
  version: number;
  cantidad: number;
  titulo: string;
}

interface PropsDialogo {
  novedad: NovedadADecidir;
  /** La decisión quedó registrada. */
  alDecidida: (resultado: ResultadoDecision) => void;
  /** El servidor dijo que la novedad cambió (otra persona decidió o cambió la versión): recargar. */
  alDatoViejo: () => void;
  alCancelar: () => void;
  api?: ApiAprobacion;
}

/**
 * Aprobar una novedad (`POST /stage-incidents/:id/approve`). Con piezas detenidas crea una
 * suborden ligada; «reponer desde el inicio» cambia su ruta a la completa de la orden raíz.
 */
export function DialogoAprobar({
  novedad,
  alDecidida,
  alDatoViejo,
  alCancelar,
  api = apiAprobacion,
}: PropsDialogo) {
  const [reponer, setReponer] = useState(false);
  const [comentario, setComentario] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [errorComentario, setErrorComentario] = useState<string | undefined>();
  const [enviando, setEnviando] = useState(false);
  const conPiezas = novedad.cantidad > 0;

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setError(null);
    setErrorComentario(undefined);
    const texto = comentario.trim();
    const resultado = aprobarNovedadEtapaSchema.safeParse({
      version: novedad.version,
      reponer_desde_inicio: conPiezas && reponer,
      ...(texto === '' ? {} : { motivo: texto }),
    });
    if (!resultado.success) {
      setErrorComentario(
        resultado.error.issues.find((i) => i.path[0] === 'motivo')?.message ??
          `El comentario debe tener entre ${MIN_MOTIVO_V2} y ${MAX_MOTIVO_V2} caracteres.`,
      );
      return;
    }
    setEnviando(true);
    try {
      alDecidida(await api.aprobar(novedad.id, resultado.data));
    } catch (falla) {
      setEnviando(false);
      setError(mensajeDecision(falla));
      if (esDatoViejo(falla)) {
        alDatoViejo();
      }
    }
  }

  return (
    <DialogoFormulario
      titulo="Aprobar novedad"
      descripcion={
        conPiezas ? (
          <>
            {novedad.titulo}. {textoPiezasDetenidas(novedad.cantidad)}. Al aprobar, se creará una
            suborden ligada con esas piezas, que repite las etapas de la orden.
          </>
        ) : (
          <>{novedad.titulo}. Es informativa: aprobarla no crea suborden y no cambia los saldos.</>
        )
      }
      textoConfirmar="Confirmar aprobación"
      enviando={enviando}
      error={error}
      alEnviar={(e) => void enviar(e)}
      alCancelar={alCancelar}
    >
      {conPiezas && (
        <Interruptor
          etiqueta="Reponer desde el inicio de la ruta completa"
          ayuda="La suborden arranca en la primera etapa de la ruta de la orden raíz (por ejemplo, fundición) en lugar de repetir solo la etapa de la novedad."
          activado={reponer}
          alCambiar={setReponer}
        />
      )}
      <AreaTexto
        etiqueta="Comentario (opcional)"
        mostrarContador
        maxLength={MAX_MOTIVO_V2}
        value={comentario}
        error={errorComentario}
        onChange={(e) => setComentario(e.target.value)}
      />
    </DialogoFormulario>
  );
}

/** Rechazar una novedad (`POST …/reject`): el motivo es obligatorio. */
export function DialogoRechazar({
  novedad,
  alDecidida,
  alDatoViejo,
  alCancelar,
  api = apiAprobacion,
}: PropsDialogo) {
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [errorMotivo, setErrorMotivo] = useState<string | undefined>();
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setError(null);
    setErrorMotivo(undefined);
    const texto = motivo.trim();
    if (texto === '') {
      setErrorMotivo('Escriba el motivo del rechazo: el supervisor lo verá.');
      return;
    }
    const resultado = rechazarNovedadEtapaSchema.safeParse({
      version: novedad.version,
      motivo: texto,
    });
    if (!resultado.success) {
      setErrorMotivo(
        resultado.error.issues[0]?.message ??
          `El motivo debe tener entre ${MIN_MOTIVO_V2} y ${MAX_MOTIVO_V2} caracteres.`,
      );
      return;
    }
    setEnviando(true);
    try {
      alDecidida(await api.rechazar(novedad.id, resultado.data));
    } catch (falla) {
      setEnviando(false);
      setError(mensajeDecision(falla));
      if (esDatoViejo(falla)) {
        alDatoViejo();
      }
    }
  }

  return (
    <DialogoFormulario
      titulo="Rechazar novedad"
      descripcion={
        <>
          {novedad.titulo}. La novedad vuelve a su autor para que la corrija y las piezas siguen
          detenidas hasta que se apruebe.
        </>
      }
      textoConfirmar="Confirmar rechazo"
      tono="peligro"
      enviando={enviando}
      error={error}
      alEnviar={(e) => void enviar(e)}
      alCancelar={alCancelar}
    >
      <AreaTexto
        etiqueta="Motivo del rechazo"
        requerido
        mostrarContador
        maxLength={MAX_MOTIVO_V2}
        value={motivo}
        error={errorMotivo}
        onChange={(e) => setMotivo(e.target.value)}
      />
    </DialogoFormulario>
  );
}
