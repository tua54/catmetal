// Llamadas REST de los indicadores (v2, F6.1; ADR 0039). Solo lectura. Contrato:
// apps/worker/src/rutas/indicadores.ts.

import { clienteApi, type ClienteApi } from '../../auth';
import { descargarAutenticado, type ArchivoDescargado } from '../validacion/descarga';
import type { Indicadores, SeccionCsv } from './tipos';

/** Período en días de America/Bogota (`AAAA-MM-DD`, ambos incluidos). */
export interface PeriodoConsulta {
  desde: string;
  hasta: string;
}

function consulta(periodo: PeriodoConsulta, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams({ desde: periodo.desde, hasta: periodo.hasta });
  for (const [clave, valor] of Object.entries(extra)) {
    if (valor !== '') {
      q.set(clave, valor);
    }
  }
  return `?${q.toString()}`;
}

export function crearApiIndicadores(api: ClienteApi = clienteApi) {
  return {
    obtener(periodo: PeriodoConsulta, responsable = ''): Promise<Indicadores> {
      return api.peticion<Indicadores>(`/indicators${consulta(periodo, { responsable })}`);
    },
    /** CSV de una sección (descarga autenticada), con el mismo período de la pantalla. */
    exportar(
      seccion: SeccionCsv,
      periodo: PeriodoConsulta,
      responsable = '',
    ): Promise<ArchivoDescargado> {
      return descargarAutenticado(
        `/indicators/export.csv${consulta(periodo, { seccion, responsable })}`,
      );
    },
  };
}

export const apiIndicadores = crearApiIndicadores();
