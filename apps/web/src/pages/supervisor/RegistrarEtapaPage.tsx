import {
  ahoraIso,
  esEtapaProductiva,
  etapaSiguiente,
  MENSAJES_ERROR,
  reportarEtapaSchema,
  uuidv7,
  type EtapaProductiva,
} from '@catmetal/shared';
import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useSincronizacion } from '../../app/contexto-sincronizacion';
import { useSesion } from '../../auth';
import {
  Aviso,
  Boton,
  Campo,
  EnlaceBoton,
  EstadoVacio,
  Interruptor,
  Tarjeta,
  TextoCargando,
  useAvisos,
} from '../../components/ui';
import { useFotosEvidencia } from '../../features/consumos/useFotosEvidencia';
import { CamposNovedadEtapa } from '../../features/produccion/CamposNovedadEtapa';
import { NOMBRE_ETAPA } from '../../features/produccion/etiquetas';
import {
  erroresPorCampo,
  leerPiezas,
  NOVEDAD_VACIA,
  tiposElegibles,
  type ErroresNovedad,
  type ValoresNovedad,
} from '../../features/produccion/formularios';
import { registrarEtapaLocal } from '../../datos/outbox-planta';
import { useTableroPlanta } from '../../sync/use-tablero-planta';
import { RegistrarIngenieriaPage } from './RegistrarIngenieriaPage';

/**
 * Explica en lenguaje claro dónde están las piezas cuando se pide más de lo disponible (v2.1, A1):
 * por ejemplo, "Las 900 buenas ya pasaron a Recepción".
 */
function mensajeNoCuadran(
  saldo: { buenas: number; detenidas: number; en_suborden: number; en_proceso: number },
  siguiente: string,
): string {
  const disponible = Math.max(saldo.en_proceso, 0);
  const partes: string[] = [];
  if (saldo.buenas > 0) {
    partes.push(`Las ${String(saldo.buenas)} buenas ya pasaron a ${siguiente}`);
  }
  if (saldo.en_suborden > 0) {
    partes.push(`${String(saldo.en_suborden)} están en una suborden`);
  }
  const otras = saldo.detenidas - saldo.en_suborden;
  if (otras > 0) {
    partes.push(`${String(otras)} están detenidas por una novedad`);
  }
  const donde = partes.length === 0 ? '' : `${partes.join('; ')}. `;
  return `${donde}Disponible: ${String(disponible)}.`;
}

const MENSAJE_SIN_NADA = 'Indique las piezas buenas, una novedad o marque la última entrega.';

function Dato({ etiqueta, valor }: { etiqueta: string; valor: number }) {
  return (
    <li className="rounded-lg bg-surface-100 px-4 py-2">
      {etiqueta} <span className="cifras text-lg font-bold text-ink-950">{valor}</span>
    </li>
  );
}

function Volver({ texto = 'Volver al tablero' }: { texto?: string }) {
  return (
    <EnlaceBoton to="/supervisor" variante="secundario">
      {texto}
    </EnlaceBoton>
  );
}

/**
 * `/supervisor/planta/:ordenId/:etapa`: iniciar una etapa y registrar una entrega (piezas buenas,
 * última entrega y, si hay, la novedad con sus fotos). Se guarda en esta tablet (outbox) y se envía
 * cuando hay conexión; el servidor valida la conservación de piezas y puede rechazar el registro.
 */
export function RegistrarEtapaPage() {
  const { ordenId, etapa: etapaParam } = useParams();
  const navegar = useNavigate();
  const avisos = useAvisos();
  const userId = useSesion((estado) => estado.usuario?.id ?? null);
  const { cambioLocal } = useSincronizacion();
  const vista = useTableroPlanta(userId);
  const fotos = useFotosEvidencia();
  const [buenas, setBuenas] = useState('');
  const [fin, setFin] = useState(false);
  const [conNovedad, setConNovedad] = useState(false);
  const [novedad, setNovedad] = useState<ValoresNovedad>(NOVEDAD_VACIA);
  const [errorBuenas, setErrorBuenas] = useState<string | null>(null);
  const [errorNovedad, setErrorNovedad] = useState<ErroresNovedad>({});
  const [errorConservacion, setErrorConservacion] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [iniciando, setIniciando] = useState(false);

  const tablero = vista.tablero;
  const orden = tablero?.ordenes.find((o) => o.id === ordenId);
  const saldo = orden?.saldos.find((s) => s.etapa === etapaParam);
  const etapa: EtapaProductiva | null =
    saldo !== undefined && esEtapaProductiva(saldo.etapa) ? saldo.etapa : null;

  if (vista.cargando) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-bold text-ink-950">Registrar etapa</h1>
        <TextoCargando texto="Cargando el tablero…" />
      </div>
    );
  }
  if (tablero === null || orden === undefined || saldo === undefined || etapa === null) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-bold text-ink-950">Registrar etapa</h1>
        <Tarjeta>
          <EstadoVacio
            nivelTitulo={2}
            titulo={
              orden === undefined && tablero !== null
                ? 'No encontramos la orden en el tablero'
                : 'No encontramos esa etapa'
            }
            texto="Puede que la orden ya se haya cerrado, que la etapa no esté en su ruta o que el tablero de esta tablet esté desactualizado."
            accion={<Volver />}
          />
        </Tarjeta>
      </div>
    );
  }

  // v2.2 (ADR 0048): Ingeniería no cuenta piezas; tiene su propia pantalla (plano, modelo y molde).
  if (etapa === 'ingenieria' && userId !== null) {
    return (
      <RegistrarIngenieriaPage userId={userId} orden={orden} saldo={saldo} vieja={vista.vieja} />
    );
  }

  const nombreEtapa = NOMBRE_ETAPA[etapa];
  const tipos = tiposElegibles(tablero.tipos_novedad);
  const siguiente = etapaSiguiente(orden.ruta, etapa);
  const nombreSiguiente = siguiente === null ? 'la siguiente etapa' : NOMBRE_ETAPA[siguiente];
  const sinPiezas = saldo.estado === 'en_proceso' && saldo.en_proceso === 0;
  // Piezas que quedarían en proceso con lo escrito en el formulario (v2.1, A1).
  const escritas = leerPiezas(buenas);
  const escritasNovedad = conNovedad
    ? leerPiezas(novedad.cantidad)
    : { ok: true as const, valor: 0 };
  const quedaEnCero =
    !sinPiezas &&
    escritas.ok &&
    escritasNovedad.ok &&
    escritas.valor + escritasNovedad.valor > 0 &&
    escritas.valor + escritasNovedad.valor === saldo.en_proceso;

  /** "Terminar etapa": entrega de 0 piezas con fin, solo cuando no queda nada en proceso. */
  async function terminar() {
    if (userId === null || orden === undefined || etapa === null) {
      return;
    }
    setEnviando(true);
    try {
      await registrarEtapaLocal(userId, {
        order_id: orden.id,
        etapa,
        tipo: 'avance',
        buenas: 0,
        fin: true,
      });
      cambioLocal();
      avisos.mostrar({
        tono: 'exito',
        titulo: 'Etapa terminada',
        mensaje: `${nombreEtapa} · ${orden.codigo}. Quedó guardado en esta tablet y se enviará cuando haya conexión.`,
      });
      void navegar('/supervisor');
    } catch {
      setEnviando(false);
      setErrorConservacion('No se pudo guardar en esta tablet. Intente de nuevo.');
    }
  }

  async function iniciar() {
    if (userId === null || orden === undefined || etapa === null) {
      return;
    }
    setIniciando(true);
    try {
      await registrarEtapaLocal(userId, { order_id: orden.id, etapa, tipo: 'inicio' });
      cambioLocal();
      avisos.mostrar({
        tono: 'exito',
        titulo: 'Etapa iniciada',
        mensaje: `${nombreEtapa} · ${orden.codigo}. Quedó guardado en esta tablet y se enviará cuando haya conexión.`,
      });
    } catch {
      avisos.mostrar({
        tono: 'error',
        titulo: 'No se pudo guardar',
        mensaje: 'No se pudo guardar en esta tablet. Intente de nuevo.',
      });
    } finally {
      setIniciando(false);
    }
  }

  async function guardar(evento: FormEvent) {
    evento.preventDefault();
    if (userId === null || orden === undefined || saldo === undefined || etapa === null) {
      return;
    }
    setErrorBuenas(null);
    setErrorNovedad({});
    setErrorConservacion(null);

    const lecturaBuenas = leerPiezas(buenas);
    const lecturaNovedad = conNovedad
      ? leerPiezas(novedad.cantidad)
      : { ok: true as const, valor: 0 };
    if (!lecturaBuenas.ok || !lecturaNovedad.ok) {
      setErrorBuenas(lecturaBuenas.ok ? null : lecturaBuenas.mensaje);
      setErrorNovedad(lecturaNovedad.ok ? {} : { cantidad: lecturaNovedad.mensaje });
      return;
    }
    if (conNovedad && novedad.tipo_id === '') {
      setErrorNovedad({ tipo_id: 'Elija el tipo de novedad.' });
      return;
    }
    if (conNovedad && novedad.cantidad.trim() === '') {
      setErrorNovedad({ cantidad: 'Escriba las piezas detenidas (0 si es solo informativa).' });
      return;
    }
    if (lecturaBuenas.valor === 0 && !conNovedad && !fin) {
      setErrorBuenas(MENSAJE_SIN_NADA);
      return;
    }

    // Validación con el esquema del contrato (los mismos límites que aplicará el servidor).
    const candidato = {
      id: uuidv7(),
      etapa,
      tipo: 'avance' as const,
      buenas: lecturaBuenas.valor,
      fin,
      client_created_at: ahoraIso(),
      ...(conNovedad
        ? {
            novedad: {
              id: uuidv7(),
              tipo_id: novedad.tipo_id,
              cantidad: lecturaNovedad.valor,
              descripcion: novedad.descripcion,
              fotos: [],
            },
          }
        : {}),
    };
    const resultado = reportarEtapaSchema.safeParse(candidato);
    if (!resultado.success) {
      const errores = erroresPorCampo(resultado.error.issues);
      const deNovedad = erroresPorCampo(resultado.error.issues, ['novedad']);
      setErrorBuenas(errores.buenas ?? errores.tipo ?? null);
      setErrorNovedad({
        ...(deNovedad.tipo_id !== undefined ? { tipo_id: deNovedad.tipo_id } : {}),
        ...(deNovedad.cantidad !== undefined ? { cantidad: deNovedad.cantidad } : {}),
        ...(deNovedad.descripcion !== undefined ? { descripcion: deNovedad.descripcion } : {}),
      });
      return;
    }

    // Conservación: no se reporta más de lo que hay en proceso. Con el tablero viejo solo se avisa
    // (el servidor es la autoridad y los saldos pueden haber cambiado).
    const total = resultado.data.buenas + (resultado.data.novedad?.cantidad ?? 0);
    if (total > saldo.en_proceso && !vista.vieja) {
      setErrorConservacion(mensajeNoCuadran(saldo, nombreSiguiente));
      return;
    }

    setEnviando(true);
    try {
      await registrarEtapaLocal(
        userId,
        {
          order_id: orden.id,
          etapa,
          tipo: 'avance',
          buenas: resultado.data.buenas,
          fin: resultado.data.fin,
          ...(resultado.data.novedad === undefined
            ? {}
            : {
                novedad: {
                  tipo_id: resultado.data.novedad.tipo_id,
                  cantidad: resultado.data.novedad.cantidad,
                  descripcion: resultado.data.novedad.descripcion,
                },
              }),
        },
        conNovedad ? fotos.fotos.map((foto) => foto.blob) : [],
      );
      cambioLocal();
      avisos.mostrar({
        tono: 'exito',
        titulo: 'Reporte guardado',
        mensaje: `${nombreEtapa} · ${orden.codigo}. Quedó guardado en esta tablet y se enviará cuando haya conexión.`,
      });
      void navegar('/supervisor');
    } catch {
      setEnviando(false);
      setErrorConservacion('No se pudo guardar en esta tablet. Intente de nuevo.');
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">
        Registrar etapa · {nombreEtapa} · {orden.codigo}
      </h1>
      <p className="text-base text-ink-700">
        Funciona sin conexión: el reporte se guarda en esta tablet y se envía solo. El servidor lo
        revisa al recibirlo y, si las piezas no cuadran, lo rechaza y lo verá en el tablero.
      </p>

      <section
        aria-label="Saldo de la etapa"
        className="rounded-xl border border-line-200 bg-white p-5 shadow-sm"
      >
        <ul className="flex flex-wrap gap-3 text-base text-ink-700">
          <Dato etiqueta="Entradas" valor={saldo.entradas} />
          <Dato etiqueta="Buenas" valor={saldo.buenas} />
          <Dato etiqueta="Detenidas" valor={saldo.detenidas - saldo.en_suborden} />
          {saldo.en_suborden > 0 && <Dato etiqueta="En suborden" valor={saldo.en_suborden} />}
          <Dato etiqueta="En proceso" valor={saldo.en_proceso} />
        </ul>
        {vista.vieja && (
          <p className="mt-3 text-[0.9375rem] font-semibold text-warning-800">
            El tablero tiene más de 10 minutos: el saldo puede no ser el vigente.
          </p>
        )}
      </section>

      {saldo.estado === 'pendiente' && (
        <Tarjeta titulo="La etapa aún no ha iniciado" acento>
          <p className="mb-4 text-base text-ink-700">
            Inicie la etapa para poder registrar piezas buenas y novedades.
          </p>
          <Boton
            tamano="grande"
            cargando={iniciando}
            textoCargando="Guardando…"
            motivoDeshabilitado={
              saldo.entradas === 0 ? MENSAJES_ERROR.ETAPA_SIN_ENTRADAS : undefined
            }
            onClick={() => void iniciar()}
          >
            Iniciar etapa
          </Boton>
        </Tarjeta>
      )}

      {saldo.estado === 'terminada' && (
        <Aviso tono="info" titulo="La etapa ya terminó">
          No quedan piezas en proceso en {nombreEtapa}
          {saldo.en_suborden > 0 && ` (${String(saldo.en_suborden)} en suborden)`}. Si falta algo,
          avise al coordinador.
        </Aviso>
      )}

      {sinPiezas && (
        <Tarjeta titulo="Terminar etapa" acento>
          <p className="mb-4 text-base text-ink-700">
            No quedan piezas en proceso en {nombreEtapa}.{' '}
            {saldo.buenas > 0 &&
              `Las ${String(saldo.buenas)} buenas ya pasaron a ${nombreSiguiente}. `}
            {saldo.en_suborden > 0 &&
              `Las ${String(saldo.en_suborden)} de la novedad aprobada están en una suborden. `}
            Marque el fin para que la etapa quede terminada.
          </p>
          {errorConservacion !== null && (
            <Aviso tono="error" anunciar titulo="No se pudo guardar">
              {errorConservacion}
            </Aviso>
          )}
          <Boton
            tamano="grande"
            cargando={enviando}
            textoCargando="Guardando…"
            onClick={() => void terminar()}
          >
            Terminar etapa
          </Boton>
        </Tarjeta>
      )}

      {saldo.estado === 'en_proceso' && !sinPiezas && (
        <form noValidate onSubmit={(evento) => void guardar(evento)}>
          <Tarjeta titulo="Registrar entrega" acento>
            <div className="flex flex-col gap-5">
              <Campo
                etiqueta="Piezas buenas entregadas"
                numerico
                sufijo="piezas"
                ayuda="Piezas buenas que pasan a la etapa siguiente en esta entrega (entero)."
                value={buenas}
                error={errorBuenas ?? undefined}
                onChange={(evento) => setBuenas(evento.target.value)}
              />
              <Interruptor
                etiqueta="Última entrega de esta etapa (fin)"
                ayuda="Es solo una marca: no impide registrar más entregas."
                activado={fin}
                alCambiar={setFin}
              />
              <Interruptor
                etiqueta="¿Hay una novedad en esta entrega?"
                activado={conNovedad}
                alCambiar={setConNovedad}
              />
              {conNovedad &&
                (tipos.length === 0 ? (
                  <Aviso tono="advertencia" titulo="No hay tipos de novedad disponibles">
                    Cree uno en «Tipos de novedad» (necesita conexión) y actualice el tablero.
                  </Aviso>
                ) : (
                  <CamposNovedadEtapa
                    tipos={tipos}
                    valores={novedad}
                    errores={errorNovedad}
                    alCambiar={(cambios) => setNovedad((v) => ({ ...v, ...cambios }))}
                    fotos={fotos}
                  />
                ))}
              {quedaEnCero && !fin && (
                <Aviso tono="info" titulo="Con este reporte no quedan piezas en proceso">
                  <p className="mb-2">Puede marcarlo como última entrega para terminar la etapa.</p>
                  <Boton variante="secundario" onClick={() => setFin(true)}>
                    Marcar como última entrega
                  </Boton>
                </Aviso>
              )}
              {errorConservacion !== null && (
                <Aviso tono="error" anunciar titulo="Las piezas no cuadran">
                  {errorConservacion}
                </Aviso>
              )}
              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <Volver texto="Cancelar" />
                <Boton type="submit" tamano="grande" cargando={enviando} textoCargando="Guardando…">
                  Guardar reporte
                </Boton>
              </div>
            </div>
          </Tarjeta>
        </form>
      )}

      <div>
        <EnlaceBoton to={`/supervisor/planta/${orden.id}/${etapa}/novedad`} variante="secundario">
          Registrar solo una novedad
        </EnlaceBoton>
      </div>
    </div>
  );
}
