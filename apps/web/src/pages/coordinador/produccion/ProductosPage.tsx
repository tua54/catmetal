import { etiquetaDeFamilia, formatearCantidad, type Producto } from '@catmetal/shared';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  Aviso,
  Boton,
  Campo,
  DialogoConfirmacion,
  EnlaceBoton,
  EstadoVacio,
  SelectCorto,
  Tarjeta,
  useAvisos,
} from '../../../components/ui';
import { esCodigo, esSinConexion, mensajeDeError } from '../../../features/admin/errores';
import { Cargando, ErrorConsulta, SinConexionAdmin } from '../../../features/admin/EstadosConsulta';
import { useEnLinea } from '../../../features/admin/formularios';
import {
  apiLogistica,
  CLAVES_LOGISTICA,
  type FiltroEstadoProducto,
  type FiltroFamiliaProducto,
  type FiltrosProductos,
} from '../../../features/logistica/api';
import { DialogoProducto } from '../../../features/logistica/DialogoProducto';
import { etiquetaRuta } from '../../../features/logistica/etiquetas';
import { Insignia } from '../../../features/logistica/Insignia';
import { useDiferido } from '../../../features/logistica/useDiferido';
import { reintentarConsulta } from '../../../features/validacion/mensajes';

type Accion = { tipo: 'crear' } | { tipo: 'editar' | 'desactivar'; producto: Producto };

interface AvisoPagina {
  tono: 'error' | 'advertencia';
  titulo: string;
  mensaje: string;
}

const MENSAJE_CONFLICTO =
  'Otra persona cambió este producto mientras usted trabajaba. Se recargó la lista con los datos actuales: revíselos y vuelva a intentarlo si aún es necesario.';

const OPCIONES_FAMILIA_FILTRO = [
  { valor: 'todas', etiqueta: 'Todas las familias' },
  { valor: 'sin_familia', etiqueta: 'Solo sin familia' },
] as const;

const OPCIONES_ESTADO = [
  { valor: 'todos', etiqueta: 'Todos' },
  { valor: 'activos', etiqueta: 'Solo activos' },
  { valor: 'inactivos', etiqueta: 'Solo inactivos' },
] as const;

/**
 * `/coordinador/productos`: el coordinador crea y mantiene los productos (permiso
 * `productos.gestionar`). Solo en línea. Nunca se borran: se desactivan. Los cambios no alteran las
 * órdenes ya creadas (la orden guarda una copia del producto).
 */
export function ProductosPage() {
  const enLinea = useEnLinea();
  const queryClient = useQueryClient();
  const avisos = useAvisos();
  const [accion, setAccion] = useState<Accion | null>(null);
  const [aviso, setAviso] = useState<AvisoPagina | null>(null);
  const [texto, setTexto] = useState('');
  const [estado, setEstado] = useState<FiltroEstadoProducto>('todos');
  const [familia, setFamilia] = useState<FiltroFamiliaProducto>('todas');
  const filtros: FiltrosProductos = { q: useDiferido(texto), estado, familia };

  const consulta = useInfiniteQuery({
    retry: reintentarConsulta,
    queryKey: CLAVES_LOGISTICA.productosLista(filtros),
    queryFn: ({ pageParam }) => apiLogistica.listarProductos(filtros, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (ultima) => ultima.siguiente_cursor,
    enabled: enLinea,
  });
  const productos = consulta.data?.pages.flatMap((pagina) => pagina.productos);

  // Cada llamada pasa su petición ya armada: el estado de la mutación es el de cualquiera de ellas.
  const guardar = useMutation({ mutationFn: (peticion: () => Promise<Producto>) => peticion() });

  function recargar() {
    void queryClient.invalidateQueries({ queryKey: CLAVES_LOGISTICA.productos });
    void queryClient.invalidateQueries({ queryKey: CLAVES_LOGISTICA.productosActivos });
  }

  function terminar(titulo: string, mensaje: string) {
    setAccion(null);
    setAviso(null);
    avisos.mostrar({ tono: 'exito', titulo, mensaje });
    recargar();
  }

  function conflicto() {
    setAccion(null);
    setAviso({ tono: 'advertencia', titulo: 'El producto cambió', mensaje: MENSAJE_CONFLICTO });
    recargar();
  }

  /** "Clasificar automáticamente" (ADR 0046): solo completa los productos sin familia reconocible. */
  const clasificar = useMutation({ mutationFn: () => apiLogistica.clasificarFamilias() });

  function clasificarAutomaticamente() {
    clasificar.mutate(undefined, {
      onSuccess: ({ clasificados, sin_familia }) => {
        recargar();
        avisos.mostrar({
          tono: 'exito',
          titulo: 'Familias clasificadas',
          mensaje:
            sin_familia === 0
              ? `Se completó la familia de ${String(clasificados)} productos. Todos tienen familia.`
              : `Se completó la familia de ${String(clasificados)} productos. Quedan ${String(sin_familia)} sin familia: complételos con Editar.`,
        });
      },
      onError: (error) =>
        setAviso({
          tono: 'error',
          titulo: 'No se clasificó',
          mensaje: mensajeDeError(error, true),
        }),
    });
  }

  function cambiarEstado(producto: Producto, activo: boolean) {
    guardar.mutate(
      () => apiLogistica.editarProducto(producto.id, { version: producto.version, activo }),
      {
        onSuccess: (guardado) =>
          terminar(activo ? 'Producto reactivado' : 'Producto desactivado', guardado.codigo),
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
      },
    );
  }

  let contenido;
  if (productos === undefined) {
    contenido = !enLinea ? (
      <SinConexionAdmin />
    ) : consulta.isError ? (
      <ErrorConsulta
        error={consulta.error}
        titulo="No se pudieron cargar los productos"
        alReintentar={() => void consulta.refetch()}
      />
    ) : (
      <Cargando texto="Cargando productos…" />
    );
  } else if (productos.length === 0) {
    const filtrado = filtros.q !== '' || estado !== 'todos' || familia !== 'todas';
    contenido = (
      <EstadoVacio
        titulo={filtrado ? 'No hay productos con estos filtros' : 'No hay productos'}
        texto={
          filtrado
            ? 'Cambie la búsqueda o el filtro de estado.'
            : 'Cree el primero para poder armar órdenes de producción.'
        }
        accion={
          filtrado ? undefined : (
            <Boton onClick={() => setAccion({ tipo: 'crear' })} disabled={!enLinea}>
              Crear el primer producto
            </Boton>
          )
        }
      />
    );
  } else {
    contenido = (
      <>
        <ul aria-label="Productos" className="flex flex-col divide-y divide-line-200">
          {productos.map((p) => (
            <li
              key={p.id}
              aria-label={`${p.codigo} · ${p.descripcion}`}
              className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between"
            >
              <div className="min-w-0">
                <p className="text-base font-semibold text-ink-950">
                  <span className="cifras">{p.codigo}</span> · {p.descripcion}
                </p>
                <p className="text-[0.9375rem] text-ink-500">
                  {p.cliente} · {p.material}
                </p>
                <p className="cifras mt-1 text-[0.9375rem] text-ink-700">
                  {p.peso_kg === null ? 'Sin peso' : `${formatearCantidad(p.peso_kg)} kg`} ·{' '}
                  {p.ruta_habitual === null
                    ? 'Sin ruta habitual'
                    : `Ruta habitual: ${etiquetaRuta(p.ruta_habitual)}`}
                </p>
                <p className="mt-2 flex flex-wrap gap-2">
                  <Insignia tono={p.activo ? 'exito' : 'neutro'}>
                    {p.activo ? 'Activo' : 'Inactivo'}
                  </Insignia>
                  <Insignia tono={p.familia === null ? 'advertencia' : 'neutro'}>
                    Familia: {etiquetaDeFamilia(p.familia)}
                  </Insignia>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Boton
                  variante="secundario"
                  aria-label={`Editar el producto ${p.codigo}`}
                  disabled={!enLinea}
                  onClick={() => setAccion({ tipo: 'editar', producto: p })}
                >
                  Editar
                </Boton>
                {p.activo ? (
                  <Boton
                    variante="peligro"
                    aria-label={`Desactivar el producto ${p.codigo}`}
                    disabled={!enLinea}
                    onClick={() => setAccion({ tipo: 'desactivar', producto: p })}
                  >
                    Desactivar
                  </Boton>
                ) : (
                  <Boton
                    variante="exito"
                    aria-label={`Reactivar el producto ${p.codigo}`}
                    disabled={!enLinea}
                    onClick={() => cambiarEstado(p, true)}
                  >
                    Reactivar
                  </Boton>
                )}
              </div>
            </li>
          ))}
        </ul>
        {consulta.hasNextPage && (
          <div className="mt-4 flex justify-center">
            <Boton
              variante="secundario"
              cargando={consulta.isFetchingNextPage}
              textoCargando="Cargando…"
              onClick={() => void consulta.fetchNextPage()}
            >
              Cargar más productos
            </Boton>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-ink-950">Productos</h1>
        <div className="flex flex-wrap gap-3">
          <EnlaceBoton to="/coordinador/productos/importar">Importar desde Excel o CSV</EnlaceBoton>
          {/* v3.4 (G7): «Productos sin clase» ya no es pestaña; se abre desde aquí. */}
          <EnlaceBoton to="/coordinador/productos/clases">Productos sin clase</EnlaceBoton>
          <Boton
            variante="secundario"
            disabled={!enLinea}
            cargando={clasificar.isPending}
            textoCargando="Clasificando…"
            onClick={clasificarAutomaticamente}
          >
            Clasificar automáticamente
          </Boton>
          <Boton onClick={() => setAccion({ tipo: 'crear' })} disabled={!enLinea}>
            Crear producto
          </Boton>
        </div>
      </div>
      <p className="text-base text-ink-700">
        Esta pantalla necesita conexión: los cambios se guardan directamente en el servidor. Los
        cambios de un producto no alteran las órdenes ya creadas.
      </p>
      {aviso && (
        <Aviso tono={aviso.tono} anunciar titulo={aviso.titulo} alCerrar={() => setAviso(null)}>
          {aviso.mensaje}
        </Aviso>
      )}
      <Tarjeta>
        <div className="mb-4 grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <Campo
            etiqueta="Buscar"
            type="search"
            autoComplete="off"
            ayuda="Por código, descripción, cliente o material."
            value={texto}
            onChange={(evento) => setTexto(evento.target.value)}
          />
          <SelectCorto
            etiqueta="Estado"
            opciones={OPCIONES_ESTADO}
            value={estado}
            onChange={(evento) => setEstado(evento.target.value as FiltroEstadoProducto)}
          />
          <SelectCorto
            etiqueta="Familia de material"
            opciones={OPCIONES_FAMILIA_FILTRO}
            value={familia}
            onChange={(evento) => setFamilia(evento.target.value as FiltroFamiliaProducto)}
          />
        </div>
        {contenido}
      </Tarjeta>

      {accion !== null && (accion.tipo === 'crear' || accion.tipo === 'editar') && (
        <DialogoProducto
          producto={accion.tipo === 'editar' ? accion.producto : null}
          alGuardar={async (datos) => {
            const editando = accion.tipo === 'editar' ? accion.producto : null;
            const guardado = await guardar.mutateAsync(() =>
              editando === null
                ? apiLogistica.crearProducto(
                    datos as Parameters<typeof apiLogistica.crearProducto>[0],
                  )
                : apiLogistica.editarProducto(editando.id, {
                    ...datos,
                    codigo: undefined, // I8: el código no se edita
                    version: editando.version,
                  }),
            );
            terminar(
              editando === null ? 'Producto creado' : 'Producto actualizado',
              guardado.codigo,
            );
          }}
          alConflictoDeVersion={conflicto}
          alCancelar={() => setAccion(null)}
        />
      )}
      {accion?.tipo === 'desactivar' && (
        <DialogoConfirmacion
          abierto
          titulo="Desactivar producto"
          descripcion={`Los cambios no alteran las órdenes ya creadas: «${accion.producto.codigo}» solo dejará de ofrecerse al crear órdenes nuevas, y puede reactivarlo cuando quiera.`}
          textoConfirmar="Desactivar"
          tono="peligro"
          cargando={guardar.isPending}
          alConfirmar={() => cambiarEstado(accion.producto, false)}
          alCancelar={() => setAccion(null)}
        />
      )}
    </div>
  );
}
