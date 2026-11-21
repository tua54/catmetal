import {
  ahoraIso,
  corregirNovedadEtapaSchema,
  uuidv7,
  type NovedadEtapa,
  type TipoNovedadEtapa,
} from '@catmetal/shared';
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
import { corregirNovedadEtapaLocal } from '../../datos/outbox-planta';
import { useFotosEvidencia } from '../../features/consumos/useFotosEvidencia';
import { CamposNovedadEtapa } from '../../features/produccion/CamposNovedadEtapa';
import { NOMBRE_ETAPA } from '../../features/produccion/etiquetas';
import {
  erroresPorCampo,
  leerPiezas,
  tiposElegibles,
  type ErroresNovedad,
  type ValoresNovedad,
} from '../../features/produccion/formularios';
import { useTableroPlanta } from '../../sync/use-tablero-planta';

interface PropsFormulario {
  original: NovedadEtapa;
  tipos: readonly TipoNovedadEtapa[];
  codigoOrden: string | null;
}

function FormularioCorreccion({ original, tipos, codigoOrden }: PropsFormulario) {
  const navegar = useNavigate();
  const avisos = useAvisos();
  const userId = useSesion((estado) => estado.usuario?.id ?? null);
  const { cambioLocal } = useSincronizacion();
  const fotos = useFotosEvidencia();
  const [valores, setValores] = useState<ValoresNovedad>({
    tipo_id: original.tipo_id,
    cantidad: String(original.cantidad),
    descripcion: original.descripcion,
  });
  const [errores, setErrores] = useState<ErroresNovedad>({});
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const elegibles = tiposElegibles(tipos);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (userId === null) {
      return;
    }
    setErrores({});
    setErrorGeneral(null);
    const piezas = leerPiezas(valores.cantidad);
    if (!piezas.ok) {
      setErrores({ cantidad: piezas.mensaje });
      return;
    }
    if (valores.tipo_id === '') {
      setErrores({ tipo_id: 'Elija el tipo de novedad.' });
      return;
    }
    const resultado = corregirNovedadEtapaSchema.safeParse({
      id: uuidv7(),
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
      await corregirNovedadEtapaLocal(
        userId,
        {
          corrige_a: original.id,
          tipo_id: resultado.data.tipo_id,
          cantidad: resultado.data.cantidad,
          descripcion: resultado.data.descripcion,
        },
        fotos.fotos.map((foto) => foto.blob),
      );
      cambioLocal();
      avisos.mostrar({
        tono: 'exito',
        titulo: 'Corrección guardada',
        mensaje:
          'Quedó guardada en esta tablet y se enviará cuando haya conexión. El administrador la revisará.',
      });
      void navegar('/supervisor');
    } catch {
      setEnviando(false);
      setErrorGeneral('No se pudo guardar en esta tablet. Intente de nuevo.');
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">Corregir novedad</h1>
      <Aviso tono="error" titulo="El administrador rechazó esta novedad">
        <p>
          {NOMBRE_ETAPA[original.etapa]}
          {codigoOrden !== null && ` · Orden ${codigoOrden}`}
        </p>
        <p className="mt-1 font-semibold text-danger-700">
          Motivo: {original.motivo_decision ?? 'sin motivo registrado'}
        </p>
      </Aviso>
      <p className="text-base text-ink-700">
        Funciona sin conexión. Envíe la novedad corregida: reemplaza a la rechazada y el
        administrador la revisa de nuevo.
      </p>
      <form noValidate onSubmit={(evento) => void enviar(evento)}>
        <Tarjeta titulo="Novedad corregida" acento>
          <div className="flex flex-col gap-5">
            <CamposNovedadEtapa
              tipos={elegibles}
              valores={valores}
              errores={errores}
              alCambiar={(cambios) => setValores((v) => ({ ...v, ...cambios }))}
              fotos={fotos}
            />
            {errorGeneral !== null && (
              <Aviso tono="error" anunciar titulo="No se guardó">
                {errorGeneral}
              </Aviso>
            )}
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <EnlaceBoton to="/supervisor">Cancelar</EnlaceBoton>
              <Boton type="submit" tamano="grande" cargando={enviando} textoCargando="Guardando…">
                Enviar corrección
              </Boton>
            </div>
          </div>
        </Tarjeta>
      </form>
    </div>
  );
}

/** `/supervisor/novedades/:id/corregir`: el autor corrige una novedad suya rechazada. */
export function CorregirNovedadPage() {
  const { id } = useParams();
  const userId = useSesion((estado) => estado.usuario?.id ?? null);
  const vista = useTableroPlanta(userId);
  const tablero = vista.tablero;
  const original = tablero?.novedades_por_corregir.find((n) => n.id === id);

  if (vista.cargando) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-bold text-ink-950">Corregir novedad</h1>
        <TextoCargando texto="Cargando el tablero…" />
      </div>
    );
  }
  if (tablero === null || original === undefined) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-bold text-ink-950">Corregir novedad</h1>
        <Tarjeta>
          <EstadoVacio
            nivelTitulo={2}
            titulo="Esta novedad ya no está por corregir"
            texto="Puede que ya la haya corregido, que otra persona la haya resuelto o que el tablero de esta tablet esté desactualizado."
            accion={<EnlaceBoton to="/supervisor">Volver al tablero</EnlaceBoton>}
          />
        </Tarjeta>
      </div>
    );
  }
  return (
    <FormularioCorreccion
      key={original.id}
      original={original}
      tipos={tablero.tipos_novedad}
      codigoOrden={tablero.ordenes.find((o) => o.id === original.order_id)?.codigo ?? null}
    />
  );
}
