import { formatearHora, ETAPAS_PRODUCTIVAS, type Etapa } from '@catmetal/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useConsultaLocal } from '../../app/useConsultaLocal';
import { useSincronizacion } from '../../app/contexto-sincronizacion';
import { useSesion } from '../../auth';
import {
  Aviso,
  Boton,
  Campo,
  ErrorCarga,
  EstadoVacio,
  SelectCorto,
  TextoCargando,
} from '../../components/ui';
import { diaBogota, NOMBRE_ETAPA } from '../../features/produccion/etiquetas';
import { filtrarOrdenes } from '../../features/produccion/filtros';
import { NovedadesPorCorregir } from '../../features/produccion/NovedadesPorCorregir';
import { contarPorEnviar, leerRegistrosPlanta } from '../../features/produccion/registros';
import { RegistrosPlanta } from '../../features/produccion/RegistrosPlanta';
import { TarjetaOrdenPlanta } from '../../features/produccion/TarjetaOrdenPlanta';
import { useTableroPlanta } from '../../sync/use-tablero-planta';

const OPCIONES_ETAPA = ETAPAS_PRODUCTIVAS.map((etapa) => ({
  valor: etapa,
  etiqueta: NOMBRE_ETAPA[etapa],
}));

function esEtapaFiltro(valor: string): valor is Etapa {
  return (ETAPAS_PRODUCTIVAS as readonly string[]).includes(valor);
}

/**
 * `/supervisor`: tablero de planta. Órdenes abiertas con su ruta y el saldo de cada etapa, desde la
 * última foto descargada más los registros que aún no salieron de la tablet. Funciona sin conexión.
 */
export function TableroPlantaPage() {
  const userId = useSesion((estado) => estado.usuario?.id ?? null);
  const { refrescarTablero } = useSincronizacion();
  const vista = useTableroPlanta(userId);
  const consultaRegistros = useCallback(
    () => (userId === null ? Promise.resolve([]) : leerRegistrosPlanta(userId)),
    [userId],
  );
  const { datos: registros } = useConsultaLocal(consultaRegistros);
  const [texto, setTexto] = useState('');
  const [etapa, setEtapa] = useState<Etapa | ''>('');
  // v2.1 (A3): "Mis órdenes" = donde soy el supervisor responsable; "Todas" por defecto.
  const [alcance, setAlcance] = useState<'todas' | 'mias'>('todas');
  const [actualizando, setActualizando] = useState(false);
  const [falloActualizar, setFalloActualizar] = useState(false);

  // Mientras termina el primer intento de descarga no se muestra el vacío: evita el parpadeo de
  // "Aún no se ha descargado" y el salto de diseño cuando llega el tablero.
  const [descargaInicial, setDescargaInicial] = useState(true);

  // Foto nueva al entrar (sin conexión no hace nada y se queda la última guardada).
  useEffect(() => {
    void refrescarTablero()
      .catch(() => undefined)
      .finally(() => setDescargaInicial(false));
    // Solo al montar: el botón "Actualizar tablero" repite la llamada a pedido.
  }, [refrescarTablero]);

  async function actualizar() {
    setActualizando(true);
    setFalloActualizar(false);
    try {
      const resultado = await refrescarTablero();
      setFalloActualizar(!resultado.actualizado);
    } catch {
      setFalloActualizar(true);
    } finally {
      setActualizando(false);
    }
  }

  const tablero = vista.tablero;
  const cargandoTablero = vista.cargando || (descargaInicial && tablero === null);
  const ordenes = useMemo(
    () =>
      tablero === null
        ? []
        : filtrarOrdenes(tablero.ordenes, {
            texto,
            etapa,
            responsable: alcance,
            usuarioId: userId,
          }),
    [tablero, texto, etapa, alcance, userId],
  );
  const hoy = diaBogota();
  const porEnviar = registros === undefined ? 0 : contarPorEnviar(registros);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-ink-950">Tablero de planta</h1>
        <Boton
          variante="secundario"
          cargando={actualizando}
          textoCargando="Actualizando…"
          onClick={() => void actualizar()}
        >
          Actualizar tablero
        </Boton>
      </div>

      <p className="text-base text-ink-700">
        <strong className="font-semibold">Sin conexión puede:</strong> iniciar etapas, registrar
        piezas buenas y novedades con fotos y corregir novedades rechazadas; todo queda en esta
        tablet y se envía solo. <strong className="font-semibold">Requiere conexión:</strong>{' '}
        descargar el tablero nuevo y administrar los tipos de novedad.
      </p>

      {vista.descargado_at !== null && (
        <p className="cifras text-[0.9375rem] text-ink-500">
          Tablero descargado a las {formatearHora(vista.descargado_at)}
        </p>
      )}
      {falloActualizar && (
        <Aviso tono="advertencia" anunciar titulo="No se pudo actualizar el tablero">
          Se muestra la última descarga guardada en esta tablet. Intente de nuevo cuando haya
          conexión.
        </Aviso>
      )}
      {vista.vieja && (
        <Aviso tono="advertencia" titulo="El tablero puede estar desactualizado">
          Los saldos se descargaron hace más de 10 minutos. Si tiene conexión, toque «Actualizar
          tablero».
        </Aviso>
      )}
      {vista.truncado && (
        <Aviso tono="advertencia" titulo="El tablero está incompleto">
          Hay más órdenes abiertas de las que caben en el tablero. Use el buscador para encontrar
          una orden concreta o pida al coordinador que cierre las terminadas.
        </Aviso>
      )}
      {porEnviar > 0 && (
        <Aviso
          tono="info"
          titulo={`${porEnviar} ${porEnviar === 1 ? 'registro pendiente' : 'registros pendientes'} de enviar`}
        >
          Están guardados en esta tablet y se enviarán solos cuando haya conexión.
        </Aviso>
      )}

      {vista.error !== undefined && (
        <ErrorCarga
          titulo="No se pudo leer el tablero guardado en esta tablet"
          alReintentar={vista.reintentar}
        >
          Sus registros no se han borrado. Si el problema sigue, cierre y vuelva a abrir la
          aplicación.
        </ErrorCarga>
      )}
      {cargandoTablero && vista.error === undefined && (
        <TextoCargando texto="Cargando el tablero…" />
      )}

      {tablero !== null && tablero.novedades_por_corregir.length > 0 && (
        <NovedadesPorCorregir
          novedades={tablero.novedades_por_corregir}
          tipos={tablero.tipos_novedad}
          ordenes={tablero.ordenes}
        />
      )}

      {!vista.cargando && !descargaInicial && vista.error === undefined && tablero === null && (
        <EstadoVacio
          nivelTitulo={2}
          titulo="Aún no se ha descargado el tablero"
          texto="Conecte la tablet a la red y toque «Actualizar tablero» para traer las órdenes abiertas."
        />
      )}

      {tablero !== null && (
        <>
          <div className="grid gap-4 sm:grid-cols-[1fr_16rem_14rem]">
            <Campo
              etiqueta="Buscar orden"
              type="search"
              ayuda="Por código de orden, producto, material o cliente."
              value={texto}
              onChange={(evento) => setTexto(evento.target.value)}
            />
            <SelectCorto
              etiqueta="Órdenes"
              opciones={[{ valor: 'mias', etiqueta: 'Mis órdenes (soy responsable)' }]}
              textoVacio="Todas"
              value={alcance === 'mias' ? 'mias' : ''}
              onChange={(evento) => setAlcance(evento.target.value === 'mias' ? 'mias' : 'todas')}
            />
            <SelectCorto
              etiqueta="Etapa"
              opciones={OPCIONES_ETAPA}
              textoVacio="Todas las etapas"
              value={etapa}
              onChange={(evento) =>
                setEtapa(esEtapaFiltro(evento.target.value) ? evento.target.value : '')
              }
            />
          </div>

          {ordenes.length === 0 ? (
            <EstadoVacio
              nivelTitulo={2}
              titulo={
                tablero.ordenes.length === 0
                  ? 'No hay órdenes abiertas'
                  : 'Ninguna orden coincide con la búsqueda'
              }
              texto={
                tablero.ordenes.length === 0
                  ? 'Cuando el coordinador cree una orden, aparecerá aquí.'
                  : 'Cambie el texto, la etapa o «Órdenes» en el filtro.'
              }
            />
          ) : (
            <ul aria-label="Órdenes abiertas" className="flex flex-col gap-6">
              {ordenes.map((orden) => (
                <li key={orden.id} id={`orden-${orden.id}`}>
                  <TarjetaOrdenPlanta
                    orden={orden}
                    subordenes={tablero.ordenes
                      .filter((o) => o.parent_id === orden.id)
                      .map((o) => ({ id: o.id, codigo: o.codigo }))}
                    hoy={hoy}
                    codigoPadre={
                      orden.parent_id === null
                        ? null
                        : (tablero.ordenes.find((o) => o.id === orden.parent_id)?.codigo ?? null)
                    }
                    responsable={
                      tablero.responsables?.find((r) => r.id === orden.responsable_id)?.nombre ??
                      null
                    }
                    pendientes={tablero.pendientes_por_orden[orden.id] ?? 0}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {/* Debajo del tablero: si se pintara mientras carga, el listado la empujaría (salto de diseño). */}
      {!cargandoTablero && <RegistrosPlanta registros={registros ?? []} />}
    </div>
  );
}
