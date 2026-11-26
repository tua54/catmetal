import {
  crearOrdenCompraSchema,
  type CrearOrdenCompra,
  parsearCantidad,
  UNIDADES,
  type OrdenCompra,
  type Unidad,
} from '@catmetal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  Aviso,
  AreaTexto,
  Boton,
  Campo,
  EnlaceBoton,
  EstadoVacio,
  SelectBuscable,
  SelectCorto,
  Tarjeta,
  useAvisos,
} from '../../../components/ui';
import { esCodigo, mensajeDeError } from '../../../features/admin/errores';
import { Cargando, ErrorConsulta, SinConexionAdmin } from '../../../features/admin/EstadosConsulta';
import { useEnLinea } from '../../../features/admin/formularios';
import { apiCompras, CLAVES_COMPRAS } from '../../../features/compras/api';
import {
  esPdfYaSubido,
  mensajeSubidaPdf,
  sha256Hex,
  validarPdfCliente,
} from '../../../features/compras/pdf';
import { apiLogistica, CLAVES_LOGISTICA } from '../../../features/logistica/api';
import { erroresPorCampo, leerPiezas } from '../../../features/produccion/formularios';
import { reintentarConsulta } from '../../../features/validacion/mensajes';

export const MENSAJE_OC_DUPLICADA =
  'Ya existe una orden de compra con ese número para este cliente.';

interface LineaForm {
  clave: number;
  product_id: string | null;
  descripcion: string;
  cantidad: string;
  unidad: Unidad;
  precio: string;
}

const lineaVacia = (clave: number): LineaForm => ({
  clave,
  product_id: null,
  descripcion: '',
  cantidad: '',
  unidad: 'und',
  precio: '',
});

type Errores = Record<string, string>;

/** Orden ya creada cuyo PDF falta por subir (reintento sin crear de nuevo la orden). */
interface PdfPendiente {
  orden: OrdenCompra;
  bytes: ArrayBuffer;
  error: string;
}

/**
 * `/coordinador/ordenes-compra/nueva`: registra una orden de compra con sus líneas y, si se
 * quiere, su PDF (`ordenes_compra.gestionar`). El cliente declara tamaño y sha256 del PDF al
 * crear; después lo sube. Si la subida falla, la orden ya existe: se reintenta solo la subida.
 */
export function NuevaOrdenCompraPage() {
  const enLinea = useEnLinea();
  const navegar = useNavigate();
  const queryClient = useQueryClient();
  const avisos = useAvisos();
  const [numero, setNumero] = useState('');
  const [cliente, setCliente] = useState('');
  const [fecha, setFecha] = useState('');
  const [fechaEnvio, setFechaEnvio] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [lineas, setLineas] = useState<LineaForm[]>([lineaVacia(1)]);
  const [pdf, setPdf] = useState<File | null>(null);
  const [errorPdf, setErrorPdf] = useState<string | null>(null);
  const [errores, setErrores] = useState<Errores>({});
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const [pendiente, setPendiente] = useState<PdfPendiente | null>(null);
  const [subiendo, setSubiendo] = useState(false);

  const productos = useQuery({
    retry: reintentarConsulta,
    queryKey: CLAVES_LOGISTICA.productosActivos,
    queryFn: () => apiLogistica.productosActivos(),
    enabled: enLinea,
  });
  const crear = useMutation({ mutationFn: (datos: CrearOrdenCompra) => apiCompras.crear(datos) });

  function cambiarLinea(clave: number, cambios: Partial<LineaForm>) {
    setLineas((actuales) => actuales.map((l) => (l.clave === clave ? { ...l, ...cambios } : l)));
  }

  function elegirProducto(clave: number, id: string) {
    const elegido = productos.data?.find((p) => p.id === id);
    const actual = lineas.find((l) => l.clave === clave);
    cambiarLinea(clave, {
      product_id: id,
      descripcion: actual?.descripcion === '' ? (elegido?.descripcion ?? '') : actual?.descripcion,
    });
  }

  async function alElegirPdf(evento: ChangeEvent<HTMLInputElement>) {
    const archivo = evento.target.files?.[0] ?? null;
    if (archivo === null) {
      setPdf(null);
      setErrorPdf(null);
      return;
    }
    const problema = await validarPdfCliente(archivo);
    setErrorPdf(problema);
    setPdf(problema === null ? archivo : null);
  }

  function terminar(orden: OrdenCompra) {
    void queryClient.invalidateQueries({ queryKey: CLAVES_COMPRAS.todas });
    avisos.mostrar({ tono: 'exito', titulo: 'Orden de compra creada', mensaje: orden.numero });
    void navegar(`/coordinador/ordenes-compra/${orden.id}`, { replace: true });
  }

  async function subir(p: PdfPendiente) {
    setSubiendo(true);
    try {
      await apiCompras.subirPdf(p.orden.id, p.bytes);
      terminar(p.orden);
    } catch (error) {
      if (esPdfYaSubido(error)) {
        terminar(p.orden);
        return;
      }
      setPendiente({ ...p, error: mensajeSubidaPdf(error) });
    } finally {
      setSubiendo(false);
    }
  }

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErrorGeneral(null);
    const bytes = pdf === null ? null : await pdf.arrayBuffer();
    const lineasLeidas = lineas.map((l) => {
      const piezas = leerPiezas(l.cantidad);
      const precio = l.precio.trim() === '' ? null : parsearCantidad(l.precio, 2);
      return { l, piezas, precio };
    });
    const resultado = crearOrdenCompraSchema.safeParse({
      numero,
      cliente,
      fecha,
      fecha_envio: fechaEnvio === '' ? null : fechaEnvio,
      observaciones: observaciones.trim() === '' ? null : observaciones,
      lineas: lineasLeidas.map(({ l, piezas, precio }) => ({
        product_id: l.product_id ?? '',
        descripcion: l.descripcion,
        cantidad: piezas.ok ? piezas.valor : 0,
        unidad: l.unidad,
        precio_unitario: precio,
      })),
      // v2.1 (A6): el PDF es obligatorio; sin archivo, el esquema responde con su mensaje.
      pdf:
        bytes === null
          ? undefined
          : { tamano_bytes: bytes.byteLength, sha256: await sha256Hex(bytes) },
    });
    const nuevos: Errores = resultado.success ? {} : erroresPorCampo(resultado.error.issues);
    lineasLeidas.forEach(({ l, piezas, precio }, i) => {
      if (l.product_id === null) {
        nuevos[`lineas.${String(i)}.product_id`] = 'Elija el producto de la línea.';
      }
      if (!piezas.ok) {
        nuevos[`lineas.${String(i)}.cantidad`] = piezas.mensaje;
      }
      if (l.precio.trim() !== '' && precio === null) {
        nuevos[`lineas.${String(i)}.precio_unitario`] = 'El precio debe ser un número.';
      }
    });
    setErrores(nuevos);
    if (!resultado.success || Object.keys(nuevos).length > 0) {
      return;
    }
    crear.mutate(resultado.data, {
      onSuccess: (orden) => {
        if (bytes === null) {
          terminar(orden);
          return;
        }
        const p = { orden, bytes, error: '' };
        setPendiente(p);
        void subir(p);
      },
      onError: (error) => {
        if (esCodigo(error, 'CODIGO_DUPLICADO')) {
          setErrores({ numero: MENSAJE_OC_DUPLICADA });
          return;
        }
        setErrorGeneral(mensajeDeError(error, true));
      },
    });
  }

  const error = (campo: string) => errores[campo];
  let cuerpo;
  if (pendiente !== null) {
    cuerpo = (
      <Tarjeta titulo="La orden se creó" acento>
        <div className="flex flex-col gap-4">
          {pendiente.error === '' ? (
            <p role="status" className="text-base text-ink-700">
              Subiendo el PDF de la orden {pendiente.orden.numero}…
            </p>
          ) : (
            <Aviso tono="error" anunciar titulo="No se pudo subir el PDF">
              {pendiente.error} La orden de compra {pendiente.orden.numero} ya quedó registrada:
              reintente la subida del PDF o súbalo después desde su detalle.
            </Aviso>
          )}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <EnlaceBoton to={`/coordinador/ordenes-compra/${pendiente.orden.id}`} tamano="grande">
              Ir a la orden sin el PDF
            </EnlaceBoton>
            <Boton
              tamano="grande"
              cargando={subiendo}
              textoCargando="Subiendo…"
              onClick={() => void subir({ ...pendiente, error: '' })}
            >
              Reintentar subida del PDF
            </Boton>
          </div>
        </div>
      </Tarjeta>
    );
  } else if (productos.data === undefined) {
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
        texto="Cree o importe productos para poder registrar órdenes de compra."
        accion={
          <EnlaceBoton to="/coordinador/productos" variante="primario">
            Ir a productos
          </EnlaceBoton>
        }
      />
    );
  } else {
    const opciones = productos.data.map((p) => ({
      valor: p.id,
      etiqueta: p.codigo,
      secundario: `${p.descripcion} · ${p.cliente}`,
    }));
    cuerpo = (
      <Tarjeta titulo="Datos de la orden de compra" acento>
        <form
          noValidate
          aria-label="Datos de la orden de compra"
          className="flex flex-col gap-5"
          onSubmit={(e) => void enviar(e)}
        >
          <div className="grid gap-5 md:grid-cols-2">
            <Campo
              etiqueta="Número"
              requerido
              autoComplete="off"
              value={numero}
              error={error('numero')}
              onChange={(e) => setNumero(e.target.value)}
            />
            <Campo
              etiqueta="Cliente"
              requerido
              autoComplete="off"
              value={cliente}
              error={error('cliente')}
              onChange={(e) => setCliente(e.target.value)}
            />
            <Campo
              etiqueta="Fecha de la orden"
              requerido
              type="date"
              value={fecha}
              error={error('fecha')}
              onChange={(e) => setFecha(e.target.value)}
            />
            <Campo
              etiqueta="Fecha de envío (opcional)"
              type="date"
              value={fechaEnvio}
              error={error('fecha_envio')}
              onChange={(e) => setFechaEnvio(e.target.value)}
            />
          </div>
          <AreaTexto
            etiqueta="Observaciones (opcional)"
            value={observaciones}
            error={error('observaciones')}
            onChange={(e) => setObservaciones(e.target.value)}
          />

          {lineas.map((l, i) => {
            const p = `lineas.${String(i)}.`;
            return (
              <fieldset
                key={l.clave}
                className="flex flex-col gap-4 rounded-lg border border-line-200 p-4"
              >
                <legend className="px-2 text-base font-semibold text-ink-950">Línea {i + 1}</legend>
                <SelectBuscable
                  etiqueta={`Producto (línea ${String(i + 1)})`}
                  requerido
                  placeholder="Escriba el código o la descripción…"
                  opciones={opciones}
                  valor={l.product_id}
                  error={error(`${p}product_id`)}
                  alCambiar={(id) => elegirProducto(l.clave, id)}
                />
                <Campo
                  etiqueta={`Descripción (línea ${String(i + 1)})`}
                  requerido
                  value={l.descripcion}
                  error={error(`${p}descripcion`)}
                  onChange={(e) => cambiarLinea(l.clave, { descripcion: e.target.value })}
                />
                <div className="grid gap-4 md:grid-cols-3">
                  <Campo
                    etiqueta={`Cantidad (línea ${String(i + 1)})`}
                    requerido
                    numerico
                    sufijo="piezas"
                    value={l.cantidad}
                    error={error(`${p}cantidad`)}
                    onChange={(e) => cambiarLinea(l.clave, { cantidad: e.target.value })}
                  />
                  <SelectCorto
                    etiqueta={`Unidad (línea ${String(i + 1)})`}
                    opciones={UNIDADES.map((u) => ({ valor: u, etiqueta: u }))}
                    value={l.unidad}
                    onChange={(e) => cambiarLinea(l.clave, { unidad: e.target.value as Unidad })}
                  />
                  <Campo
                    etiqueta={`Precio unitario (opcional, línea ${String(i + 1)})`}
                    numerico
                    sufijo="COP"
                    value={l.precio}
                    error={error(`${p}precio_unitario`)}
                    onChange={(e) => cambiarLinea(l.clave, { precio: e.target.value })}
                  />
                </div>
                {lineas.length > 1 && (
                  <div>
                    <Boton
                      variante="peligro"
                      aria-label={`Quitar la línea ${String(i + 1)}`}
                      onClick={() => setLineas((a) => a.filter((x) => x.clave !== l.clave))}
                    >
                      Quitar línea
                    </Boton>
                  </div>
                )}
              </fieldset>
            );
          })}
          {error('lineas') !== undefined && (
            <p role="alert" className="text-danger-700">
              {error('lineas')}
            </p>
          )}
          <div>
            <Boton
              variante="secundario"
              disabled={lineas.length >= 100}
              onClick={() =>
                setLineas((a) => [...a, lineaVacia(Math.max(...a.map((x) => x.clave)) + 1)])
              }
            >
              Agregar línea
            </Boton>
          </div>

          <Campo
            etiqueta="PDF de la orden de compra (obligatorio)"
            type="file"
            accept=".pdf,application/pdf"
            ayuda="Obligatorio. Máximo 10 MB."
            error={errorPdf ?? error('pdf') ?? error('pdf.tamano_bytes')}
            onChange={(e) => void alElegirPdf(e)}
          />
          {errorGeneral !== null && (
            <Aviso tono="error" anunciar titulo="No se creó la orden de compra">
              {errorGeneral}
            </Aviso>
          )}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <EnlaceBoton to="/coordinador/ordenes-compra" tamano="grande">
              Cancelar
            </EnlaceBoton>
            <Boton
              type="submit"
              tamano="grande"
              cargando={crear.isPending}
              textoCargando="Creando…"
              disabled={!enLinea}
            >
              Crear orden de compra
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
          to="/coordinador/ordenes-compra"
          className="inline-flex min-h-11 items-center text-base font-semibold text-brand-600 underline underline-offset-4"
        >
          ← Órdenes de compra
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-ink-950">Nueva orden de compra</h1>
      </div>
      <p className="text-base text-ink-700">
        Esta pantalla necesita conexión: la orden se crea directamente en el servidor.
      </p>
      {cuerpo}
    </div>
  );
}
