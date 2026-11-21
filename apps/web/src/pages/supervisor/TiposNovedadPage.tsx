import type { CrearTipoNovedad, TipoNovedadEtapa } from '@catmetal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  Aviso,
  Boton,
  DialogoConfirmacion,
  EstadoVacio,
  IconoCandado,
  Tarjeta,
  useAvisos,
} from '../../components/ui';
import { cx } from '../../components/ui/clases';
import { esCodigo, esSinConexion, mensajeDeError } from '../../features/admin/errores';
import { Cargando, ErrorConsulta, SinConexionAdmin } from '../../features/admin/EstadosConsulta';
import { useEnLinea } from '../../features/admin/formularios';
import { apiTiposNovedad, CLAVES_TIPOS_NOVEDAD } from '../../features/produccion/api';
import { DialogoTipoNovedad } from '../../features/produccion/DialogoTipoNovedad';

type Accion = { tipo: 'crear' } | { tipo: 'editar' | 'desactivar'; tipoNovedad: TipoNovedadEtapa };

interface AvisoPagina {
  tono: 'error' | 'advertencia';
  titulo: string;
  mensaje: string;
}

const MENSAJE_CONFLICTO =
  'Otra persona cambió este tipo de novedad mientras usted trabajaba. Se recargó la lista con los datos actuales: revíselos y vuelva a intentarlo si aún es necesario.';

function Estado({ activo }: { activo: boolean }) {
  return (
    <span
      className={cx(
        'inline-flex min-h-8 items-center rounded-full border px-3 text-sm font-semibold',
        activo
          ? 'border-success-700/40 bg-success-100 text-success-700'
          : 'border-ink-400 bg-surface-200 text-ink-700',
      )}
    >
      {activo ? 'Activo' : 'Inactivo'}
    </span>
  );
}

/**
 * `/supervisor/tipos-novedad`: el supervisor mantiene los tipos de novedad (permiso
 * `tipos_novedad.gestionar`). Solo en línea: no hay copia editable en la tablet. Nunca se borran:
 * se desactivan. El tipo de sistema («Diferencia en recepción») está bloqueado.
 */
export function TiposNovedadPage() {
  const enLinea = useEnLinea();
  const queryClient = useQueryClient();
  const avisos = useAvisos();
  const [accion, setAccion] = useState<Accion | null>(null);
  const [aviso, setAviso] = useState<AvisoPagina | null>(null);

  const consulta = useQuery({
    queryKey: CLAVES_TIPOS_NOVEDAD.todos,
    queryFn: () => apiTiposNovedad.listar(),
    enabled: enLinea,
  });
  const tipos = consulta.data;

  // Cada llamada pasa su petición ya armada: el estado de la mutación es el de cualquiera de ellas.
  const guardar = useMutation({
    mutationFn: (peticion: () => Promise<TipoNovedadEtapa>) => peticion(),
  });

  function recargar() {
    void queryClient.invalidateQueries({ queryKey: CLAVES_TIPOS_NOVEDAD.todos });
  }

  function terminar(titulo: string, mensaje: string) {
    setAccion(null);
    setAviso(null);
    avisos.mostrar({ tono: 'exito', titulo, mensaje });
    recargar();
  }

  function conflicto() {
    setAccion(null);
    setAviso({
      tono: 'advertencia',
      titulo: 'El tipo de novedad cambió',
      mensaje: MENSAJE_CONFLICTO,
    });
    recargar();
  }

  function cambiarEstado(tipo: TipoNovedadEtapa, activo: boolean) {
    guardar.mutate(() => apiTiposNovedad.editar(tipo.id, { version: tipo.version, activo }), {
      onSuccess: (guardado) =>
        terminar(activo ? 'Tipo reactivado' : 'Tipo desactivado', guardado.nombre),
      onError: (error) => {
        setAccion(null);
        if (esCodigo(error, 'CONFLICTO')) {
          conflicto();
          return;
        }
        setAviso({ tono: 'error', titulo: 'No se guardó', mensaje: mensajeDeError(error, true) });
        if (!esSinConexion(error)) {
          recargar();
        }
      },
    });
  }

  let contenido;
  if (tipos === undefined) {
    contenido = !enLinea ? (
      <SinConexionAdmin />
    ) : consulta.isError ? (
      <ErrorConsulta
        error={consulta.error}
        titulo="No se pudieron cargar los tipos de novedad"
        alReintentar={() => void consulta.refetch()}
      />
    ) : (
      <Cargando texto="Cargando tipos de novedad…" />
    );
  } else if (tipos.length === 0) {
    contenido = (
      <EstadoVacio
        titulo="No hay tipos de novedad"
        texto="Cree el primero para poder registrar novedades en las etapas."
        accion={
          <Boton onClick={() => setAccion({ tipo: 'crear' })} disabled={!enLinea}>
            Crear el primer tipo
          </Boton>
        }
      />
    );
  } else {
    contenido = (
      <ul aria-label="Tipos de novedad" className="flex flex-col divide-y divide-line-200">
        {tipos.map((tipo) => (
          <li
            key={tipo.id}
            aria-label={tipo.nombre}
            className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between"
          >
            <div className="min-w-0">
              <p className="text-base font-semibold text-ink-950">{tipo.nombre}</p>
              <p className="mt-2 flex flex-wrap items-center gap-2">
                <Estado activo={tipo.activo} />
                {tipo.exige_foto && (
                  <span className="inline-flex min-h-8 items-center rounded-full border border-warning-500 bg-warning-100 px-3 text-sm font-semibold text-warning-800">
                    Exige foto
                  </span>
                )}
                {tipo.sistema && (
                  <span className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-ink-400 bg-surface-200 px-3 text-sm font-semibold text-ink-700">
                    <IconoCandado className="size-4" />
                    Tipo de sistema
                  </span>
                )}
              </p>
              {tipo.sistema && (
                <p className="mt-1 text-[0.9375rem] text-ink-500">
                  Lo usa el sistema en la recepción: no se puede modificar ni desactivar.
                </p>
              )}
            </div>
            {!tipo.sistema && (
              <div className="flex flex-wrap gap-2">
                <Boton
                  variante="secundario"
                  aria-label={`Editar el tipo ${tipo.nombre}`}
                  disabled={!enLinea}
                  onClick={() => setAccion({ tipo: 'editar', tipoNovedad: tipo })}
                >
                  Editar
                </Boton>
                {tipo.activo ? (
                  <Boton
                    variante="peligro"
                    aria-label={`Desactivar el tipo ${tipo.nombre}`}
                    disabled={!enLinea}
                    onClick={() => setAccion({ tipo: 'desactivar', tipoNovedad: tipo })}
                  >
                    Desactivar
                  </Boton>
                ) : (
                  <Boton
                    variante="exito"
                    aria-label={`Reactivar el tipo ${tipo.nombre}`}
                    disabled={!enLinea}
                    onClick={() => cambiarEstado(tipo, true)}
                  >
                    Reactivar
                  </Boton>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-ink-950">Tipos de novedad</h1>
        <Boton onClick={() => setAccion({ tipo: 'crear' })} disabled={!enLinea}>
          Crear tipo de novedad
        </Boton>
      </div>
      <p className="text-base text-ink-700">
        Esta pantalla necesita conexión: los cambios se guardan directamente en el servidor. Los
        tipos nuevos llegan a las tablets en la próxima descarga del tablero.
      </p>
      {aviso && (
        <Aviso tono={aviso.tono} anunciar titulo={aviso.titulo} alCerrar={() => setAviso(null)}>
          {aviso.mensaje}
        </Aviso>
      )}
      <Tarjeta>{contenido}</Tarjeta>

      {accion !== null && (accion.tipo === 'crear' || accion.tipo === 'editar') && (
        <DialogoTipoNovedad
          tipo={accion.tipo === 'editar' ? accion.tipoNovedad : null}
          alGuardar={async (datos) => {
            const editando = accion.tipo === 'editar' ? accion.tipoNovedad : null;
            // Sin tipo en edición el diálogo entrega los datos de creación (nombre y exige_foto).
            const guardado = await guardar.mutateAsync(() =>
              editando === null
                ? apiTiposNovedad.crear(datos as CrearTipoNovedad)
                : apiTiposNovedad.editar(editando.id, { ...datos, version: editando.version }),
            );
            terminar(editando === null ? 'Tipo creado' : 'Tipo actualizado', guardado.nombre);
          }}
          alConflictoDeVersion={conflicto}
          alCancelar={() => setAccion(null)}
        />
      )}
      {accion?.tipo === 'desactivar' && (
        <DialogoConfirmacion
          abierto
          titulo="Desactivar tipo de novedad"
          descripcion={`«${accion.tipoNovedad.nombre}» dejará de ofrecerse al registrar novedades. Las novedades ya registradas no cambian y puede reactivarlo cuando quiera.`}
          textoConfirmar="Desactivar"
          tono="peligro"
          cargando={guardar.isPending}
          alConfirmar={() => cambiarEstado(accion.tipoNovedad, false)}
          alCancelar={() => setAccion(null)}
        />
      )}
    </div>
  );
}
