// Hook del tablero de planta (v2; ADR 0034): la última foto guardada con las mutaciones pendientes
// del outbox aplicadas encima. Se actualiza solo (Dexie `liveQuery`: la foto nueva, un registro
// local o un resultado del push). Avisa si la foto es vieja o si el servidor la truncó (más de
// `MAX_ORDENES_TABLERO` órdenes abiertas).

import { useCallback, useEffect, useState } from 'react';
import { useConsultaLocal } from '../app/useConsultaLocal';
import { EDAD_TABLERO_VIEJO_MS, leerVistaTablero, tableroEsViejo } from '../datos/tablero-planta';
import type { TableroVista } from '../datos/vista-planta';

/** Cada cuánto se recalcula si la foto ya es vieja (sin esperar a otro cambio). */
const REVISION_EDAD_MS = 30_000;

export interface OpcionesTableroPlanta {
  /** Edad desde la que la foto se considera vieja (por defecto, `EDAD_TABLERO_VIEJO_MS`). */
  umbralViejaMs?: number;
}

export interface VistaTableroPlanta {
  cargando: boolean;
  /** `null`: nunca se descargó un tablero en este dispositivo. */
  tablero: TableroVista | null;
  /** Hora (ISO) de la última descarga. */
  descargado_at: string | null;
  /** El servidor devolvió solo las primeras órdenes abiertas: la pantalla debe avisarlo. */
  truncado: boolean;
  /** La foto tiene más de `umbralViejaMs`: los saldos pueden no ser los vigentes. */
  vieja: boolean;
  /** Registros de planta pendientes de confirmar que se están sumando a la vista. */
  pendientes: number;
  error: unknown;
  reintentar: () => void;
}

export function useTableroPlanta(
  userId: string | null,
  opciones: OpcionesTableroPlanta = {},
): VistaTableroPlanta {
  const umbral = opciones.umbralViejaMs ?? EDAD_TABLERO_VIEJO_MS;
  const consulta = useCallback(
    () => (userId === null ? Promise.resolve(null) : leerVistaTablero(userId)),
    [userId],
  );
  const { datos, cargando, error, reintentar } = useConsultaLocal(
    userId === null ? null : consulta,
  );
  const [reloj, setReloj] = useState(() => Date.now());
  useEffect(() => {
    const intervalo = setInterval(() => setReloj(Date.now()), REVISION_EDAD_MS);
    return () => clearInterval(intervalo);
  }, []);

  const tablero = datos?.tablero ?? null;
  return {
    cargando,
    tablero,
    descargado_at: datos?.descargado_at ?? null,
    truncado: tablero?.truncado ?? false,
    vieja:
      datos === undefined || datos === null
        ? false
        : tableroEsViejo(datos.descargado_at, reloj, umbral),
    pendientes:
      tablero === null ? 0 : Object.values(tablero.pendientes_por_orden).reduce((a, b) => a + b, 0),
    error,
    reintentar,
  };
}
