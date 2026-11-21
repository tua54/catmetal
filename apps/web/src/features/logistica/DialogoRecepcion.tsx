import {
  ahoraIso,
  formatearCantidad,
  MAX_DESCRIPCION_NOVEDAD_ETAPA,
  registrarRecepcionSchema,
  uuidv7,
  type RegistrarRecepcion,
  type SaldoEtapaApi,
  type TipoNovedadEtapa,
} from '@catmetal/shared';
import { useId, useRef, useState, type FormEvent } from 'react';
import { ErrorApi } from '../../auth';
import { AreaTexto, Aviso, Boton, Campo, CapaModal, Interruptor } from '../../components/ui';
import { prepararFotos, type FotoPreparada } from '../../datos/outbox';
import { DialogoFormulario } from '../admin/DialogoFormulario';
import { erroresDeCampo, mensajeDeError } from '../admin/errores';
import { SelectorFotos } from '../consumos/SelectorFotos';
import { useFotosEvidencia } from '../consumos/useFotosEvidencia';
import { erroresPorCampo, leerPiezas } from '../produccion/formularios';
import { apiLogistica, type ApiLogistica } from './api';

export interface ResultadoDialogoRecepcion {
  /** El servidor ya tenía esta recepción (reintento idempotente). */
  yaRegistrado: boolean;
  /** Fotos de la novedad que no se pudieron subir (la recepción sí quedó registrada). */
  fotosPendientes: number;
}

export interface PropsDialogoRecepcion {
  ordenId: string;
  codigoOrden: string;
  /** Saldo del paso `recepcion`: entradas (entregadas), buenas (recibidas), detenidas (diferencias). */
  saldo: Pick<SaldoEtapaApi, 'entradas' | 'buenas' | 'detenidas' | 'en_proceso'>;
  /** Tipo de sistema «Diferencia en recepción» de `GET /incident-types` (`null` si no está disponible). */
  tipoDiferencia: TipoNovedadEtapa | null;
  /** La recepción quedó registrada en el servidor (con o sin fotos pendientes). */
  alRegistrada: (resultado: ResultadoDialogoRecepcion) => void;
  alCancelar: () => void;
  api?: ApiLogistica;
}

interface Envio {
  /** Huella del formulario: si no cambió, un reintento reenvía exactamente lo mismo. */
  firma: string;
  cuerpo: RegistrarRecepcion;
  fotos: FotoPreparada[];
}

type Campos = 'recibidas' | 'cantidad' | 'descripcion' | 'tipo_id';

function Dato({ etiqueta, valor, id }: { etiqueta: string; valor: number; id?: string }) {
  return (
    <div className="rounded-lg border border-line-200 bg-surface-50 px-3 py-2">
      <dt className="text-sm text-ink-500">{etiqueta}</dt>
      <dd data-testid={id} className="cifras text-xl font-bold text-ink-950">
        {formatearCantidad(valor)}
      </dd>
    </div>
  );
}

/**
 * Registrar una recepción (`POST /mfg-orders/:id/receptions`, ADR 0038 AR-01): piezas recibidas
 * (entregas parciales), última entrega y, si llegó menos de lo entregado, la diferencia
 * **declarada** como novedad del tipo de sistema, con fotos. El `id` de la recepción se genera una
 * vez por formulario: un reintento tras un corte reenvía el mismo `id` (y la misma novedad y fotos)
 * y el servidor lo trata como idempotente.
 */
export function DialogoRecepcion({
  ordenId,
  codigoOrden,
  saldo,
  tipoDiferencia,
  alRegistrada,
  alCancelar,
  api = apiLogistica,
}: PropsDialogoRecepcion) {
  const idRecepcion = useRef(uuidv7());
  const idNovedad = useRef(uuidv7());
  const instante = useRef(ahoraIso());
  const ultimoEnvio = useRef<Envio | null>(null);
  const idTituloFotos = useId();
  const fotos = useFotosEvidencia();
  const [recibidas, setRecibidas] = useState('');
  const [fin, setFin] = useState(false);
  const [conDiferencia, setConDiferencia] = useState(false);
  const [faltantes, setFaltantes] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [errores, setErrores] = useState<Partial<Record<Campos, string>>>({});
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  /** Fotos por subir tras registrar la recepción (la recepción ya existe en el servidor). */
  const [porSubir, setPorSubir] = useState<FotoPreparada[] | null>(null);
  const [yaRegistrado, setYaRegistrado] = useState(false);
  const [subiendo, setSubiendo] = useState(false);

  const exigeFoto = tipoDiferencia?.exige_foto === true;

  async function subirFotos(lista: readonly FotoPreparada[]): Promise<FotoPreparada[]> {
    const fallidas: FotoPreparada[] = [];
    for (const foto of lista) {
      try {
        await api.subirFotoNovedad(foto.meta.id, foto.datos, foto.meta.mime);
      } catch (error) {
        // Una foto ya subida (reintento) cuenta como subida.
        if (!(error instanceof ErrorApi && error.code === 'EVIDENCIA_YA_SUBIDA')) {
          fallidas.push(foto);
        }
      }
    }
    return fallidas;
  }

  async function terminarConFotos(lista: readonly FotoPreparada[], ya: boolean) {
    const fallidas = await subirFotos(lista);
    if (fallidas.length === 0) {
      alRegistrada({ yaRegistrado: ya, fotosPendientes: 0 });
      return;
    }
    setPorSubir(fallidas);
    setYaRegistrado(ya);
    setSubiendo(false);
    setEnviando(false);
    // La recepción ya existe: la pantalla se actualiza aunque falten fotos.
    alRegistrada({ yaRegistrado: ya, fotosPendientes: fallidas.length });
  }

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErrores({});
    setErrorGeneral(null);
    const piezas = leerPiezas(recibidas);
    const faltantesLeidas = leerPiezas(faltantes);
    const nuevos: Partial<Record<Campos, string>> = {};
    if (!piezas.ok) {
      nuevos.recibidas = piezas.mensaje;
    }
    if (conDiferencia) {
      if (!faltantesLeidas.ok) {
        nuevos.cantidad = faltantesLeidas.mensaje;
      } else if (faltantes.trim() === '') {
        nuevos.cantidad = 'Escriba las piezas faltantes (0 si es solo informativa).';
      }
      if (tipoDiferencia === null) {
        nuevos.tipo_id = 'El tipo «Diferencia en recepción» no está disponible.';
      }
    }
    const firma = JSON.stringify([
      recibidas,
      fin,
      conDiferencia,
      faltantes,
      descripcion,
      fotos.fotos.map((f) => f.id),
    ]);
    const previo = ultimoEnvio.current;
    let envio: Envio | null = previo !== null && previo.firma === firma ? previo : null;

    if (envio === null) {
      const candidato = {
        id: idRecepcion.current,
        recibidas: piezas.ok ? piezas.valor : 0,
        fin,
        ...(conDiferencia
          ? {
              novedad: {
                id: idNovedad.current,
                tipo_id: tipoDiferencia?.id ?? '',
                cantidad: faltantesLeidas.ok ? faltantesLeidas.valor : 0,
                descripcion,
                fotos: [],
              },
            }
          : {}),
        client_created_at: instante.current,
      };
      const resultado = registrarRecepcionSchema.safeParse(candidato);
      if (!resultado.success) {
        const propios = erroresPorCampo(resultado.error.issues);
        const deNovedad = erroresPorCampo(resultado.error.issues, ['novedad']);
        if (propios.recibidas !== undefined) {
          nuevos.recibidas ??= propios.recibidas;
        }
        if (deNovedad.cantidad !== undefined) {
          nuevos.cantidad ??= deNovedad.cantidad;
        }
        if (deNovedad.descripcion !== undefined) {
          nuevos.descripcion = deNovedad.descripcion;
        }
        if (deNovedad.tipo_id !== undefined) {
          nuevos.tipo_id ??= deNovedad.tipo_id;
        }
      }
      if (!resultado.success || Object.keys(nuevos).length > 0) {
        setErrores(nuevos);
        return;
      }
      setEnviando(true);
      // Las fotos se preparan UNA vez (ids y sha256 fijos): el reintento declara las mismas.
      const preparadas = conDiferencia ? await prepararFotos(fotos.fotos.map((f) => f.blob)) : [];
      envio = {
        firma,
        fotos: preparadas,
        cuerpo: {
          ...resultado.data,
          ...(resultado.data.novedad === undefined
            ? {}
            : {
                novedad: { ...resultado.data.novedad, fotos: preparadas.map((p) => p.meta) },
              }),
        },
      };
      ultimoEnvio.current = envio;
    } else {
      setEnviando(true);
    }

    let ya: boolean;
    try {
      ya = (await api.registrarRecepcion(ordenId, envio.cuerpo)).ya_registrado === true;
    } catch (error) {
      setEnviando(false);
      const porCampo = erroresDeCampo(error);
      if (porCampo.recibidas !== undefined) {
        setErrores({ recibidas: porCampo.recibidas });
      } else {
        setErrorGeneral(mensajeDeError(error, true));
      }
      return;
    }
    setSubiendo(true);
    await terminarConFotos(envio.fotos, ya);
  }

  if (porSubir !== null) {
    return (
      <CapaModal
        abierto
        alCerrar={alCancelar}
        idTitulo={idTituloFotos}
        className="flex w-full max-w-lg flex-col gap-4 rounded-xl bg-white p-6 shadow-xl"
      >
        <h2 id={idTituloFotos} className="text-xl font-bold text-ink-950">
          Recepción registrada: faltan fotos por subir
        </h2>
        <p className="text-base text-ink-700">
          La recepción de la orden {codigoOrden} quedó registrada
          {yaRegistrado ? ' (ya estaba registrada)' : ''}, pero{' '}
          {porSubir.length === 1 ? 'una foto' : `${porSubir.length} fotos`} de la diferencia no
          llegaron al servidor. Revise la conexión y vuelva a intentarlo: la novedad aparece como
          «falta foto» hasta que suban.
        </p>
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Boton variante="secundario" tamano="grande" onClick={alCancelar}>
            Cerrar
          </Boton>
          <Boton
            tamano="grande"
            cargando={subiendo}
            textoCargando="Subiendo…"
            onClick={() => {
              setSubiendo(true);
              void subirFotos(porSubir).then((fallidas) => {
                setSubiendo(false);
                if (fallidas.length === 0) {
                  alRegistrada({ yaRegistrado, fotosPendientes: 0 });
                } else {
                  setPorSubir(fallidas);
                }
              });
            }}
          >
            Reintentar subida
          </Boton>
        </div>
      </CapaModal>
    );
  }

  return (
    <DialogoFormulario
      titulo="Registrar recepción"
      descripcion={`Orden ${codigoOrden}. Registre las piezas que llegaron; puede recibir por partes.`}
      textoConfirmar="Guardar recepción"
      enviando={enviando}
      error={errorGeneral}
      alEnviar={(evento) => void enviar(evento)}
      alCancelar={alCancelar}
    >
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Dato etiqueta="Entregadas a recepción" valor={saldo.entradas} />
        <Dato etiqueta="Ya recibidas" valor={saldo.buenas} />
        <Dato etiqueta="Diferencias declaradas" valor={saldo.detenidas} />
        <Dato etiqueta="Por recibir" valor={saldo.en_proceso} id="saldo-por-recibir" />
      </dl>
      <Campo
        etiqueta="Piezas recibidas"
        numerico
        sufijo="piezas"
        ayuda="Piezas buenas que recibe ahora, en piezas enteras."
        value={recibidas}
        error={errores.recibidas}
        onChange={(evento) => setRecibidas(evento.target.value)}
      />
      <Interruptor
        etiqueta="Última entrega"
        ayuda="Márquela si no van a llegar más piezas de esta orden."
        activado={fin}
        alCambiar={setFin}
      />
      <Interruptor
        etiqueta="Declarar una diferencia como novedad"
        ayuda="Si llegaron menos piezas de las entregadas, decláreselo al administrador."
        activado={conDiferencia}
        alCambiar={setConDiferencia}
        deshabilitado={tipoDiferencia === null}
      />
      {tipoDiferencia === null && (
        <Aviso tono="advertencia" titulo="No se puede declarar la diferencia">
          El tipo de novedad del sistema «Diferencia en recepción» no está disponible. Actualice la
          pantalla e intente de nuevo.
        </Aviso>
      )}
      {conDiferencia && tipoDiferencia !== null && (
        <div className="flex flex-col gap-5 rounded-lg border border-warning-500 bg-warning-100/40 p-4">
          <p className="text-base text-ink-700">
            Tipo de novedad: <strong>{tipoDiferencia.nombre}</strong>
          </p>
          <Campo
            etiqueta="Piezas faltantes"
            requerido
            numerico
            sufijo="piezas"
            ayuda="Piezas entregadas que no llegaron. Escriba 0 si es solo informativa."
            value={faltantes}
            error={errores.cantidad ?? errores.tipo_id}
            onChange={(evento) => setFaltantes(evento.target.value)}
          />
          <AreaTexto
            etiqueta="Descripción"
            requerido
            ayuda="Explique la diferencia."
            maxLength={MAX_DESCRIPCION_NOVEDAD_ETAPA}
            mostrarContador
            value={descripcion}
            error={errores.descripcion}
            onChange={(evento) => setDescripcion(evento.target.value)}
          />
          {exigeFoto && fotos.fotos.length === 0 && (
            <Aviso tono="advertencia" titulo="Falta la foto">
              Este tipo de novedad exige foto. Puede guardar sin ella, pero quedará marcada como
              «falta foto» para el administrador.
            </Aviso>
          )}
          <SelectorFotos fotos={fotos} />
        </div>
      )}
    </DialogoFormulario>
  );
}
