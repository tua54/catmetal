// Llamadas REST del coordinador de logística (v2, F4.2a): productos, órdenes de producción,
// recepción y novedades. Trabajan SIEMPRE contra el servidor (el coordinador no usa outbox): sin
// conexión, la pantalla lo explica. Contrato: apps/worker/src/rutas/{productos,ordenes-produccion,
// novedades-etapa,fotos-novedad-etapa}.ts y los esquemas de @catmetal/shared. Las ediciones llevan
// la `version` conocida (concurrencia optimista): si otra persona cambió el registro, el servidor
// responde 409 `CONFLICTO`.

import {
  LIMITE_PAGINA_MAXIMO,
  type AsignarResponsable,
  type ClasificarFamiliasResultado,
  type CrearOrdenProduccion,
  type CrearProducto,
  type DetalleOrdenProduccion,
  type EditarProducto,
  type EstadoNovedadEtapa,
  type ListaNovedadesEtapa,
  type ListaOrdenesProduccion,
  type ListaProductos,
  type OrdenProduccion,
  type Producto,
  type RegistrarRecepcion,
  type SupervisorResponsable,
} from '@catmetal/shared';
import { clienteApi, type ClienteApi } from '../../auth';

/** Tope de páginas al recorrer un listado completo (evita un bucle infinito ante un cursor roto). */
const MAX_PAGINAS = 50;

export type FiltroEstadoProducto = 'todos' | 'activos' | 'inactivos';
export type FiltroEstadoOrden = 'abierta' | 'cerrada' | 'todas';
export type FiltroTipoOrden = 'todas' | 'raiz' | 'suborden';

export type FiltroFamiliaProducto = 'todas' | 'sin_familia';

export interface FiltrosProductos {
  q: string;
  estado: FiltroEstadoProducto;
  /** v2.2 (ADR 0046): `sin_familia` lista solo los productos que el coordinador debe completar. */
  familia?: FiltroFamiliaProducto;
}

export interface FiltrosOrdenes {
  q: string;
  estado: FiltroEstadoOrden;
  tipo: FiltroTipoOrden;
}

export interface FiltrosNovedades {
  estado: EstadoNovedadEtapa | 'todas';
  /** Id de la orden, o `''` para todas. */
  orden: string;
}

/** Respuesta de la recepción (`ya_registrado`: el reintento ya estaba aplicado, ADR 0034). */
export interface ResultadoRecepcion {
  ya_registrado: boolean;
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

async function todasLasPaginas<T>(
  pedir: (cursor: string | undefined) => Promise<{ elementos: T[]; siguiente: string | null }>,
): Promise<T[]> {
  const todos: T[] = [];
  let cursor: string | undefined;
  for (let pagina = 0; pagina < MAX_PAGINAS; pagina += 1) {
    const { elementos, siguiente } = await pedir(cursor);
    todos.push(...elementos);
    if (siguiente === null) {
      break;
    }
    cursor = siguiente;
  }
  return todos;
}

export function crearApiLogistica(api: ClienteApi = clienteApi) {
  function listarProductos(
    filtros: FiltrosProductos,
    cursor?: string | null,
  ): Promise<ListaProductos> {
    const activo =
      filtros.estado === 'todos' ? undefined : filtros.estado === 'activos' ? 'true' : 'false';
    return api.peticion<ListaProductos>(
      `/products${consulta({
        q: filtros.q.trim(),
        activo,
        sin_familia: filtros.familia === 'sin_familia' ? 'true' : undefined,
        cursor: cursor ?? undefined,
        limite: String(LIMITE_PAGINA_MAXIMO),
      })}`,
    );
  }

  function listarOrdenes(
    filtros: FiltrosOrdenes,
    cursor?: string | null,
    limite: number = LIMITE_PAGINA_MAXIMO,
  ): Promise<ListaOrdenesProduccion> {
    return api.peticion<ListaOrdenesProduccion>(
      `/mfg-orders${consulta({
        estado: filtros.estado === 'todas' ? undefined : filtros.estado,
        q: filtros.q.trim(),
        raiz: filtros.tipo === 'todas' ? undefined : filtros.tipo === 'raiz' ? 'true' : 'false',
        cursor: cursor ?? undefined,
        limite: String(limite),
      })}`,
    );
  }

  return {
    listarProductos,
    listarOrdenes,

    /** Productos activos (todas las páginas): alimentan el selector de la orden. */
    async productosActivos(): Promise<Producto[]> {
      return todasLasPaginas(async (cursor) => {
        const pagina = await listarProductos({ q: '', estado: 'activos' }, cursor);
        return { elementos: pagina.productos, siguiente: pagina.siguiente_cursor };
      });
    },

    crearProducto(datos: CrearProducto): Promise<Producto> {
      return api.peticion<Producto>('/products', { metodo: 'POST', cuerpo: datos });
    },

    /** "Clasificar automáticamente" (ADR 0046): completa la familia de los productos que no la tienen. */
    clasificarFamilias(): Promise<ClasificarFamiliasResultado> {
      return api.peticion<ClasificarFamiliasResultado>('/products/classify-families', {
        metodo: 'POST',
        cuerpo: {},
      });
    },

    editarProducto(id: string, datos: EditarProducto): Promise<Producto> {
      return api.peticion<Producto>(`/products/${encodeURIComponent(id)}`, {
        metodo: 'PATCH',
        cuerpo: datos,
      });
    },

    /** Órdenes abiertas con sus saldos (todas las páginas): alimentan el tablero de etapas. */
    async ordenesAbiertas(): Promise<ListaOrdenesProduccion['ordenes']> {
      return todasLasPaginas(async (cursor) => {
        const pagina = await listarOrdenes({ q: '', estado: 'abierta', tipo: 'todas' }, cursor);
        return { elementos: pagina.ordenes, siguiente: pagina.siguiente_cursor };
      });
    },

    detalleOrden(id: string): Promise<DetalleOrdenProduccion> {
      return api.peticion<DetalleOrdenProduccion>(`/mfg-orders/${encodeURIComponent(id)}`);
    },

    crearOrden(datos: CrearOrdenProduccion): Promise<OrdenProduccion> {
      return api.peticion<OrdenProduccion>('/mfg-orders', { metodo: 'POST', cuerpo: datos });
    },

    /** Supervisores activos que pueden ser responsables de una orden (v2.1, A3). */
    async supervisores(): Promise<SupervisorResponsable[]> {
      return (
        await api.peticion<{ supervisores: SupervisorResponsable[] }>('/mfg-orders/supervisors')
      ).supervisores;
    },

    /** Asigna, cambia o quita el supervisor responsable (solo informativo, A3). */
    asignarResponsable(ordenId: string, datos: AsignarResponsable): Promise<OrdenProduccion> {
      return api.peticion<OrdenProduccion>(
        `/mfg-orders/${encodeURIComponent(ordenId)}/responsible`,
        { metodo: 'POST', cuerpo: datos },
      );
    },

    registrarRecepcion(ordenId: string, datos: RegistrarRecepcion): Promise<ResultadoRecepcion> {
      return api.peticion<ResultadoRecepcion>(
        `/mfg-orders/${encodeURIComponent(ordenId)}/receptions`,
        { metodo: 'POST', cuerpo: datos },
      );
    },

    /** Sube los bytes de una foto ya declarada en la novedad (`PUT /incident-photos/:id`). */
    async subirFotoNovedad(id: string, datos: ArrayBuffer, tipo: string): Promise<void> {
      await api.peticion<unknown>(`/incident-photos/${encodeURIComponent(id)}`, {
        metodo: 'PUT',
        binario: { datos, tipo },
      });
    },

    listarNovedades(
      filtros: FiltrosNovedades,
      cursor?: string | null,
    ): Promise<ListaNovedadesEtapa> {
      return api.peticion<ListaNovedadesEtapa>(
        `/stage-incidents${consulta({
          estado: filtros.estado === 'todas' ? undefined : filtros.estado,
          orden: filtros.orden,
          cursor: cursor ?? undefined,
          limite: String(LIMITE_PAGINA_MAXIMO),
        })}`,
      );
    },
  };
}

export type ApiLogistica = ReturnType<typeof crearApiLogistica>;

/** Instancia de la app (usa `clienteApi`, con el token de la sesión y el refresh automático). */
export const apiLogistica: ApiLogistica = crearApiLogistica();

/** Claves de TanStack Query del coordinador. */
export const CLAVES_LOGISTICA = {
  productos: ['logistica', 'productos'] as const,
  productosLista: (filtros: FiltrosProductos) => ['logistica', 'productos', filtros] as const,
  productosActivos: ['logistica', 'productos-activos'] as const,
  ordenes: ['logistica', 'ordenes'] as const,
  ordenesLista: (filtros: FiltrosOrdenes) => ['logistica', 'ordenes', filtros] as const,
  ordenesAbiertas: ['logistica', 'ordenes-abiertas'] as const,
  orden: (id: string) => ['logistica', 'orden', id] as const,
  supervisores: ['logistica', 'supervisores'] as const,
  novedades: ['logistica', 'novedades'] as const,
  novedadesLista: (filtros: FiltrosNovedades) => ['logistica', 'novedades', filtros] as const,
};
