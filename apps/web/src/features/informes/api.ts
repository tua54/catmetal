// Llamadas REST de los informes del administrador (v2.2, ADR 0045, 0047, 0049). Solo lectura y solo el
// administrador (`indicadores.ver`, en el servidor). Contrato: apps/worker/src/rutas/{informes,coladas}.ts.

import {
  LIMITE_PAGINA_MAXIMO,
  type InformeEficiencia,
  type InformeRechazos,
  type ListaColadas,
  type SeccionCsvInforme,
} from '@catmetal/shared';
import { clienteApi, type ClienteApi } from '../../auth';
import { descargarAutenticado, type ArchivoDescargado } from '../validacion/descarga';

/** Período en días de America/Bogota (`AAAA-MM-DD`, ambos incluidos). */
export interface PeriodoInforme {
  desde: string;
  hasta: string;
}

function consulta(periodo: PeriodoInforme, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams({ desde: periodo.desde, hasta: periodo.hasta });
  for (const [clave, valor] of Object.entries(extra)) {
    if (valor !== '') {
      q.set(clave, valor);
    }
  }
  return `?${q.toString()}`;
}

export function crearApiInformes(api: ClienteApi = clienteApi) {
  return {
    eficiencia(periodo: PeriodoInforme): Promise<InformeEficiencia> {
      return api.peticion<InformeEficiencia>(`/analytics/efficiency${consulta(periodo)}`);
    },
    rechazos(periodo: PeriodoInforme): Promise<InformeRechazos> {
      return api.peticion<InformeRechazos>(`/analytics/rejections${consulta(periodo)}`);
    },
    coladas(periodo: PeriodoInforme, cursor?: string | null): Promise<ListaColadas> {
      return api.peticion<ListaColadas>(
        `/heats${consulta(periodo, { cursor: cursor ?? '', limite: String(LIMITE_PAGINA_MAXIMO) })}`,
      );
    },
    /** CSV de una tabla (descarga autenticada), con el mismo período de la pantalla. */
    exportar(seccion: SeccionCsvInforme, periodo: PeriodoInforme): Promise<ArchivoDescargado> {
      return descargarAutenticado(`/analytics/export.csv${consulta(periodo, { seccion })}`);
    },
  };
}

export const apiInformes = crearApiInformes();
