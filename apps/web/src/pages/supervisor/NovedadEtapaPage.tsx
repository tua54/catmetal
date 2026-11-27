import { ahoraIso, crearNovedadEtapaSchema, esEtapaProductiva, uuidv7 } from '@catmetal/shared';
import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useSincronizacion } from '../../app/contexto-sincronizacion';
import { useSesion } from '../../auth';
import {
  Aviso,
  Boton,
  EnlaceBoton,
  EstadoVacio,
  Tarjeta,
  TextoCargando,
  useAvisos,
} from '../../components/ui';
import { registrarNovedadEtapaLocal } from '../../datos/outbox-planta';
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
import { useTableroPlanta } from '../../sync/use-tablero-planta';

/**
 * `/supervisor/planta/:ordenId/:etapa/novedad`: novedad suelta de una etapa (sin reporte de
 * piezas), con fotos. Una novedad con 0 piezas es informativa. Funciona sin conexión.
 */
export function NovedadEtapaPage() {
  const { ordenId, etapa: etapaParam } = useParams();
  const navegar = useNavigate();
  const avisos = useAvisos();
  const userId = useSesion((estado) => estado.usuario?.id ?? null);
  const { cambioLocal } = useSincronizacion();
  const vista = useTableroPlanta(userId);
  const fotos = useFotosEvidencia();
  const [valores, setValores] = useState<ValoresNovedad>(NOVEDAD_VACIA);
  const [errores, setErrores] = useState<ErroresNovedad>({});
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const tablero = vista.tablero;
  const orden = tablero?.ordenes.find((o) => o.id === ordenId);
  const saldo = orden?.saldos.find((s) => s.etapa === etapaParam);
  const etapa = saldo !== undefined && esEtapaProductiva(saldo.etapa) ? saldo.etapa : null;

  if (vista.cargando) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-bold text-ink-950">Novedad de etapa</h1>
        <TextoCargando texto="Cargando el tablero…" />
      </div>
    );
  }
  if (tablero === null || orden === undefined || etapa === null) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-bold text-ink-950">Novedad de etapa</h1>
        <Tarjeta>
          <EstadoVacio
            nivelTitulo={2}
            titulo="No encontramos esa etapa"
            texto="Puede que la orden ya se haya cerrado, que la etapa no esté en su ruta o que el tablero de esta tablet esté desactualizado."
            accion={<EnlaceBoton to="/supervisor">Volver al tablero</EnlaceBoton>}
          />
        </Tarjeta>
      </div>
    );
  }

  const tipos = tiposElegibles(tablero.tipos_novedad);
  const nombreEtapa = NOMBRE_ETAPA[etapa];

  async function guardar(evento: FormEvent) {
    evento.preventDefault();
    if (userId === null || orden === undefined || etapa === null) {
      return;
    }
    setErrores({});
    setErrorGeneral(null);
    // Ingeniería no cuenta piezas: la novedad no detiene ninguna (ADR 0048).
    const piezas =
      etapa === 'ingenieria' ? { ok: true as const, valor: 0 } : leerPiezas(valores.cantidad);
    if (!piezas.ok) {
      setErrores({ cantidad: piezas.mensaje });
      return;
    }
    if (valores.tipo_id === '') {
      setErrores({ tipo_id: 'Elija el tipo de novedad.' });
      return;
    }
    if (etapa !== 'ingenieria' && valores.cantidad.trim() === '') {
      setErrores({ cantidad: 'Escriba las piezas detenidas (0 si es solo informativa).' });
      return;
    }
    const resultado = crearNovedadEtapaSchema.safeParse({
      id: uuidv7(),
      etapa,
      tipo_id: valores.tipo_id,
      cantidad: piezas.valor,
      descripcion: valores.descripcion,
      fotos: [],
      client_created_at: ahoraIso(),
    });
    if (!resultado.success) {
      const porCampo = erroresPorCampo(resultado.error.issues);
      setErrores({
        ...(porCampo.tipo_id !== undefined ? { tipo_id: porCampo.tipo_id } : {}),
        ...(porCampo.cantidad !== undefined ? { cantidad: porCampo.cantidad } : {}),
        ...(porCampo.descripcion !== undefined ? { descripcion: porCampo.descripcion } : {}),
      });
      return;
    }
    setEnviando(true);
    try {
      await registrarNovedadEtapaLocal(
        userId,
        {
          order_id: orden.id,
          etapa,
          tipo_id: resultado.data.tipo_id,
          cantidad: resultado.data.cantidad,
          descripcion: resultado.data.descripcion,
        },
        fotos.fotos.map((foto) => foto.blob),
      );
      cambioLocal();
      avisos.mostrar({
        tono: 'exito',
        titulo: 'Novedad guardada',
        mensaje: `${nombreEtapa} · ${orden.codigo}. Quedó guardada en esta tablet y se enviará cuando haya conexión.`,
      });
      void navegar('/supervisor');
    } catch {
      setEnviando(false);
      setErrorGeneral('No se pudo guardar en esta tablet. Intente de nuevo.');
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">
        Novedad · {nombreEtapa} · {orden.codigo}
      </h1>
      <p className="text-base text-ink-700">
        Funciona sin conexión: la novedad se guarda en esta tablet y se envía sola. El administrador
        la aprueba o la rechaza.
      </p>
      <form noValidate onSubmit={(evento) => void guardar(evento)}>
        <Tarjeta titulo="Nueva novedad" acento>
          <div className="flex flex-col gap-5">
            {tipos.length === 0 ? (
              <Aviso tono="advertencia" titulo="No hay tipos de novedad disponibles">
                Cree uno en «Tipos de novedad» (necesita conexión) y actualice el tablero.
              </Aviso>
            ) : (
              <CamposNovedadEtapa
                tipos={tipos}
                valores={valores}
                errores={errores}
                alCambiar={(cambios) => setValores((v) => ({ ...v, ...cambios }))}
                fotos={fotos}
                sinPiezas={etapa === 'ingenieria'}
              />
            )}
            {errorGeneral !== null && (
              <Aviso tono="error" anunciar titulo="No se guardó">
                {errorGeneral}
              </Aviso>
            )}
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <EnlaceBoton to="/supervisor">Cancelar</EnlaceBoton>
              <Boton type="submit" tamano="grande" cargando={enviando} textoCargando="Guardando…">
                Guardar novedad
              </Boton>
            </div>
          </div>
        </Tarjeta>
      </form>
    </div>
  );
}
