// Llamadas REST del administrador sobre la producción por etapas (v2, F4.3): decidir novedades,
// correcciones auditadas e historial. Trabajan SIEMPRE contra el servidor (sin outbox). Contrato:
// apps/worker/src/rutas/{novedades-etapa,correcciones,auditoria}.ts y los esquemas de
// @catmetal/shared. Las decisiones llevan la `version` conocida (concurrencia optimista).

import {
  LIMITE_PAGINA_MAXIMO,
  type AprobarNovedadEtapa,
  type CrearCorreccion,
  type EstadoNovedadEtapa,
  type ListaAuditoria,
  type ListaCorrecciones,
  type RechazarNovedadEtapa,
} from '@catmetal/shared';
import { clienteApi, type ClienteApi } from '../../auth';

/** Respuesta de aprobar o rechazar (`suborden_id` solo si la aprobación creó una suborden). */
export interface ResultadoDecision {
  novedad_id: string;
  estado: EstadoNovedadEtapa;
  version: number;
  suborden_id: string | null;
}

function consulta(parametros: Record<string, string | undefined>): string {
  const busqueda = new URLSearchParams();
  for (const [clave, valor] of Object.entries(parametros)) {
    if (valor !== undefined && valor !== '') {
      busqueda.set(clave, valor);
    }
  }
  const texto = busqueda.toString();
  return texto === '' ? '' : `?${texto}`;
}

export function crearApiAprobacion(api: ClienteApi = clienteApi) {
  return {
    aprobar(id: string, datos: AprobarNovedadEtapa): Promise<ResultadoDecision> {
      return api.peticion<ResultadoDecision>(`/stage-incidents/${encodeURIComponent(id)}/approve`, {
        metodo: 'POST',
        cuerpo: datos,
      });
    },

    rechazar(id: string, datos: RechazarNovedadEtapa): Promise<ResultadoDecision> {
      return api.peticion<ResultadoDecision>(`/stage-incidents/${encodeURIComponent(id)}/reject`, {
        metodo: 'POST',
        cuerpo: datos,
      });
    },

    crearCorreccion(datos: CrearCorreccion): Promise<unknown> {
      return api.peticion<unknown>('/corrections', { metodo: 'POST', cuerpo: datos });
    },

    listarCorrecciones(orden: string, cursor?: string | null): Promise<ListaCorrecciones> {
      return api.peticion<ListaCorrecciones>(
        `/corrections${consulta({
          orden,
          cursor: cursor ?? undefined,
          limite: String(LIMITE_PAGINA_MAXIMO),
        })}`,
      );
    },

    listarAuditoria(cursor?: number | null): Promise<ListaAuditoria> {
      return api.peticion<ListaAuditoria>(
        `/audit${consulta({ cursor: cursor == null ? undefined : String(cursor), limite: '50' })}`,
      );
    },
  };
}

export type ApiAprobacion = ReturnType<typeof crearApiAprobacion>;
export const apiAprobacion: ApiAprobacion = crearApiAprobacion();

export const CLAVES_APROBACION = {
  correcciones: ['aprobacion', 'correcciones'] as const,
  correccionesDe: (orden: string) => ['aprobacion', 'correcciones', orden] as const,
  historial: ['aprobacion', 'historial'] as const,
  ordenesTodas: ['aprobacion', 'ordenes-todas'] as const,
};
