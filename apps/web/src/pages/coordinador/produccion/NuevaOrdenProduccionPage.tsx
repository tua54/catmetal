import {
  crearOrdenProduccionSchema,
  esRuta,
  pasosDeRuta,
  rutaConIngenieriaOpcional,
  type CrearOrdenProduccion,
} from '@catmetal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  Aviso,
  Boton,
  Campo,
  EnlaceBoton,
  EstadoVacio,
  Interruptor,
  SelectBuscable,
  SelectCorto,
  Tarjeta,
  useAvisos,
} from '../../../components/ui';
import { etapasCompletasActivo } from '../../../lib/modulos';
import { erroresDeCampo, esCodigo, mensajeDeError } from '../../../features/admin/errores';
import { Cargando, ErrorConsulta, SinConexionAdmin } from '../../../features/admin/EstadosConsulta';
import { useEnLinea } from '../../../features/admin/formularios';
import { apiCompras } from '../../../features/compras/api';
import { apiLogistica, CLAVES_LOGISTICA } from '../../../features/logistica/api';
import { etiquetaRuta, OPCIONES_RUTA } from '../../../features/logistica/etiquetas';
import { NOMBRE_ETAPA } from '../../../features/produccion/etiquetas';
import { leerPiezas } from '../../../features/produccion/formularios';
import { reintentarConsulta } from '../../../features/validacion/mensajes';

export const MENSAJE_ORDEN_DUPLICADA = 'Ya existe una orden con ese código.';

type Campos = 'producto' | 'codigo' | 'cantidad' | 'fecha_entrega' | 'ruta';
type Errores = Partial<Record<Campos, string>>;

const CAMPO_DE_ESQUEMA: Record<string, Campos> = {
  product_id: 'producto',
  codigo: 'codigo',
  cantidad: 'cantidad',
  fecha_entrega: 'fecha_entrega',
  ruta: 'ruta',
};

/**
 * `/coordinador/produccion/nueva`: crea una orden de producción (`POST /mfg-orders`). El producto
 * sugiere su ruta habitual, pero el coordinador elige entre las 7 rutas válidas; la ruta queda fija
 * y auditada. El código no puede terminar en -S seguido de números (exclusivo de las subórdenes).
 */
export function NuevaOrdenProduccionPage() {
  const enLinea = useEnLinea();
  const navegar = useNavigate();
  const queryClient = useQueryClient();
  const avisos = useAvisos();
  const [productoId, setProductoId] = useState<string | null>(null);
  const [codigo, setCodigo] = useState('');
  const [cantidad, setCantidad] = useState('');
  const [fecha, setFecha] = useState('');
  const [ruta, setRuta] = useState('');
  const [rutaElegida, setRutaElegida] = useState(false);
  const [responsable, setResponsable] = useState('');
  // v2.2 (ADR 0048): la etapa de Ingeniería es opcional y se decide en cada orden.
  const [ingenieria, setIngenieria] = useState(false);
  // v2.2 (ADR 0047): orden de compra (cliente) para la que se fabrica; opcional.
  const [ordenCompra, setOrdenCompra] = useState('');
  const [errores, setErrores] = useState<Errores>({});
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);

  const productos = useQuery({
    retry: reintentarConsulta,
    queryKey: CLAVES_LOGISTICA.productosActivos,
    queryFn: () => apiLogistica.productosActivos(),
    enabled: enLinea,
  });
  const producto = productos.data?.find((p) => p.id === productoId) ?? null;
  // v2.1 (A3): supervisor responsable opcional (solo informativo). Si falla la carga, se omite.
  const supervisores = useQuery({
    retry: false,
    queryKey: CLAVES_LOGISTICA.supervisores,
    queryFn: () => apiLogistica.supervisores(),
    enabled: enLinea,
  });

  // Órdenes de compra a las que se puede vincular (las cerradas ya tienen todo asignado). Si la carga
  // falla, la orden se puede crear igual, sin cliente.
  const compras = useQuery({
    retry: false,
    queryKey: ['logistica', 'compras-para-vincular'] as const,
    queryFn: () => apiCompras.listar('', null, ''),
    enabled: enLinea,
  });
  const opcionesCompra = (compras.data?.ordenes_compra ?? [])
    .filter((oc) => oc.estado !== 'cerrada')
    .map((oc) => ({ valor: oc.id, etiqueta: `${oc.numero} · ${oc.cliente}` }));

  const crear = useMutation({
    mutationFn: (datos: CrearOrdenProduccion) => apiLogistica.crearOrden(datos),
  });

  function elegirProducto(id: string) {
    setProductoId(id);
    const elegido = productos.data?.find((p) => p.id === id);
    // La ruta habitual solo se sugiere: si el coordinador ya eligió una, no se la cambiamos.
    if (!rutaElegida && elegido?.ruta_habitual != null) {
      setRuta(elegido.ruta_habitual);
    }
  }

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErrorGeneral(null);
    const piezas = leerPiezas(cantidad);
    const resultado = crearOrdenProduccionSchema.safeParse({
      codigo,
      product_id: productoId ?? '',
      cantidad: piezas.ok ? piezas.valor : 0,
      fecha_entrega: fecha,
      ruta: esRuta(ruta) ? rutaConIngenieriaOpcional(ruta, ingenieria) : ruta,
      responsable_id: responsable === '' ? null : responsable,
      purchase_order_id: ordenCompra === '' ? null : ordenCompra,
    });
    const nuevos: Errores = {};
    if (!resultado.success) {
      for (const problema of resultado.error.issues) {
        const campo = CAMPO_DE_ESQUEMA[String(problema.path[0])];
        if (campo !== undefined) {
          nuevos[campo] ??= problema.message;
        }
      }
    }
    if (productoId === null) {
      nuevos.producto = 'Elija el producto de la orden.';
    }
    if (!esRuta(ruta)) {
      nuevos.ruta = 'Elija la ruta de la orden.';
    }
    if (!piezas.ok) {
      nuevos.cantidad = piezas.mensaje;
    }
    setErrores(nuevos);
    if (!resultado.success || Object.keys(nuevos).length > 0) {
      return;
    }
    crear.mutate(resultado.data, {
      onSuccess: (orden) => {
        void queryClient.invalidateQueries({ queryKey: CLAVES_LOGISTICA.ordenes });
        void queryClient.invalidateQueries({ queryKey: CLAVES_LOGISTICA.ordenesAbiertas });
        avisos.mostrar({
          tono: 'exito',
          titulo: 'Orden creada',
          mensaje: `${orden.codigo} · ruta ${etiquetaRuta(orden.ruta)}.`,
        });
        void navegar(`/coordinador/produccion/${orden.id}`, { replace: true });
      },
      onError: (error) => {
        if (esCodigo(error, 'CODIGO_DUPLICADO')) {
          setErrores({ codigo: MENSAJE_ORDEN_DUPLICADA });
          return;
        }
        if (esCodigo(error, 'CODIGO_RESERVADO')) {
          setErrores({
            codigo:
              'El código no puede terminar en -S seguido de números: es exclusivo de las subórdenes.',
          });
          return;
        }
        const porCampo = erroresDeCampo(error);
        const mapeados: Errores = {};
        for (const [campo, mensaje] of Object.entries(porCampo)) {
          const destino = CAMPO_DE_ESQUEMA[campo];
          if (destino !== undefined) {
            mapeados[destino] = mensaje;
          }
        }
        if (Object.keys(mapeados).length > 0) {
          setErrores(mapeados);
        } else {
          setErrorGeneral(mensajeDeError(error, true));
        }
      },
    });
  }

  let cuerpo;
  if (productos.data === undefined) {
    cuerpo = !enLinea ? (
      <SinConexionAdmin />
    ) : productos.isError ? (
      <ErrorConsulta
        error={productos.error}
        titulo="No se pudieron cargar los productos"
        alReintentar={() => void productos.refetch()}
      />
    ) : (
      <Cargando texto="Cargando productos…" />
    );
  } else if (productos.data.length === 0) {
    cuerpo = (
      <EstadoVacio
        titulo="No hay productos activos"
        texto="Cree o reactive un producto para poder armar una orden de producción."
        accion={
          <EnlaceBoton to="/coordinador/productos" variante="primario">
            Ir a productos
          </EnlaceBoton>
        }
      />
    );
  } else {
    const pasos = esRuta(ruta) ? pasosDeRuta(rutaConIngenieriaOpcional(ruta, ingenieria)) : [];
    cuerpo = (
      <Tarjeta titulo="Datos de la orden" acento>
        <form
          noValidate
          aria-label="Datos de la orden"
          className="flex flex-col gap-5"
          onSubmit={enviar}
        >
          <SelectBuscable
            etiqueta="Producto"
            requerido
            placeholder="Escriba el código o la descripción…"
            opciones={productos.data.map((p) => ({
              valor: p.id,
              etiqueta: p.codigo,
              secundario: `${p.descripcion} · ${p.cliente}`,
            }))}
            valor={productoId}
            error={errores.producto}
            alCambiar={elegirProducto}
          />
          <div className="grid gap-5 md:grid-cols-3">
            <Campo
              etiqueta="Código / lote de la orden"
              requerido
              autoComplete="off"
              value={codigo}
              error={errores.codigo}
              onChange={(evento) => setCodigo(evento.target.value)}
            />
            <Campo
              etiqueta="Cantidad (piezas)"
              requerido
              numerico
              sufijo="piezas"
              value={cantidad}
              error={errores.cantidad}
              onChange={(evento) => setCantidad(evento.target.value)}
            />
            <Campo
              etiqueta="Fecha de entrega"
              requerido
              type="date"
              value={fecha}
              error={errores.fecha_entrega}
              onChange={(evento) => setFecha(evento.target.value)}
            />
          </div>
          <SelectCorto
            etiqueta="Orden de compra (cliente)"
            opciones={opcionesCompra}
            textoVacio="Sin cliente (inventario o varios clientes)"
            value={ordenCompra}
            ayuda="Opcional. El cliente de los informes sale de la orden de compra. Las subórdenes heredan el vínculo; cambiarlo después es una corrección del administrador."
            onChange={(evento) => setOrdenCompra(evento.target.value)}
          />
          {/* v3.3 (H4): sin asignación de supervisores mientras las demás etapas estén apagadas. */}
          {etapasCompletasActivo() && (
            <SelectCorto
              etiqueta="Supervisor responsable (opcional)"
              opciones={(supervisores.data ?? []).map((sup) => ({
                valor: sup.id,
                etiqueta: sup.nombre,
              }))}
              textoVacio="Sin responsable"
              value={responsable}
              ayuda="Solo informativo: cualquier supervisor puede reportar cualquier etapa."
              onChange={(evento) => setResponsable(evento.target.value)}
            />
          )}
          <div className="flex flex-col gap-3">
            <SelectCorto
              etiqueta="Ruta"
              requerido
              opciones={OPCIONES_RUTA.map((o) => ({ valor: o.valor, etiqueta: o.etiqueta }))}
              textoVacio="Seleccione…"
              value={ruta}
              error={errores.ruta}
              onChange={(evento) => {
                setRuta(evento.target.value);
                setRutaElegida(true);
              }}
            />
            <Interruptor
              etiqueta="Incluir la etapa de Ingeniería"
              ayuda="Plano, modelo y molde: el supervisor los marca y la fundición espera a que Ingeniería termine. Es opcional, como el mecanizado."
              activado={ingenieria}
              alCambiar={setIngenieria}
            />
            {producto !== null && (
              <p className="text-[0.9375rem] text-ink-700">
                {producto.ruta_habitual === null
                  ? 'Este producto no tiene ruta habitual: elija la ruta de esta orden.'
                  : `Ruta habitual de este producto: ${etiquetaRuta(producto.ruta_habitual)}. Es solo una sugerencia.`}
              </p>
            )}
            {pasos.length > 0 && (
              <ol
                aria-label="Etapas de la ruta"
                className="flex flex-wrap items-center gap-2 text-[0.9375rem] font-semibold text-ink-950"
              >
                {pasos.map((etapa, indice) => (
                  <li
                    key={etapa}
                    className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-line-200 bg-surface-50 px-3"
                  >
                    <span aria-hidden="true" className="cifras text-ink-500">
                      {indice + 1}
                    </span>
                    {NOMBRE_ETAPA[etapa]}
                  </li>
                ))}
              </ol>
            )}
            <Aviso tono="advertencia" titulo="La ruta no se podrá cambiar">
              La ruta queda fija y auditada una vez creada la orden. Revísela antes de guardar.
            </Aviso>
          </div>
          {errorGeneral !== null && (
            <Aviso tono="error" anunciar titulo="No se creó la orden">
              {errorGeneral}
            </Aviso>
          )}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <EnlaceBoton to="/coordinador" tamano="grande">
              Cancelar
            </EnlaceBoton>
            <Boton
              type="submit"
              tamano="grande"
              cargando={crear.isPending}
              textoCargando="Creando…"
              disabled={!enLinea}
            >
              Crear orden
            </Boton>
          </div>
        </form>
      </Tarjeta>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          to="/coordinador"
          className="inline-flex min-h-11 items-center text-base font-semibold text-brand-600 underline underline-offset-4"
        >
          ← Órdenes de producción
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-ink-950">Nueva orden de producción</h1>
      </div>
      <p className="text-base text-ink-700">
        Esta pantalla necesita conexión: la orden se crea directamente en el servidor.
      </p>
      {cuerpo}
    </div>
  );
}
