// Llamadas REST de los tipos de novedad (v2). Trabajan SIEMPRE contra el servidor (no hay copia
// editable local ni outbox): sin conexión, la pantalla lo explica. Contrato: `/incident-types` del
// Worker y los esquemas de @catmetal/shared. La edición lleva la `version` conocida (concurrencia
// optimista): si otra persona cambió el tipo, el servidor responde 409 `CONFLICTO`.

import type {
  CrearTipoNovedad,
  EditarTipoNovedad,
  ListaTiposNovedad,
  TipoNovedadEtapa,
} from '@catmetal/shared';
import { clienteApi, type ClienteApi } from '../../auth';

export function crearApiTiposNovedad(api: ClienteApi = clienteApi) {
  return {
    async listar(): Promise<TipoNovedadEtapa[]> {
      return (await api.peticion<ListaTiposNovedad>('/incident-types')).tipos;
    },

    crear(datos: CrearTipoNovedad): Promise<TipoNovedadEtapa> {
      return api.peticion<TipoNovedadEtapa>('/incident-types', { metodo: 'POST', cuerpo: datos });
    },

    editar(id: string, datos: EditarTipoNovedad): Promise<TipoNovedadEtapa> {
      return api.peticion<TipoNovedadEtapa>(`/incident-types/${encodeURIComponent(id)}`, {
        metodo: 'PATCH',
        cuerpo: datos,
      });
    },
  };
}

export const apiTiposNovedad = crearApiTiposNovedad();

export const CLAVES_TIPOS_NOVEDAD = { todos: ['tipos-novedad'] as const };
