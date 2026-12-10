import {
  crearCorreccionSchema,
  diaBogota,
  etiquetaDeFamilia,
  formatearFechaHora,
  MAX_MOTIVO_V2,
  type Colada,
  type CrearCorreccion,
  type DetalleOrdenCompra,
  type DetalleOrdenProduccion,
} from '@catmetal/shared';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type FormEvent } from 'react';
import {
  AreaTexto,
  Aviso,
  Boton,
  Campo,
  EstadoVacio,
  SelectCorto,
  Tarjeta,
} from '../../../components/ui';
import { Cargando, ErrorConsulta, SinConexionAdmin } from '../../../features/admin/EstadosConsulta';
import { useEnLinea } from '../../../features/admin/formularios';
import { apiAprobacion, CLAVES_APROBACION } from '../../../features/aprobacion/api';
import { esDatoViejo, mensajeCorreccion, nombreCampo } from '../../../features/aprobacion/mensajes';
import { apiCompras, CLAVES_COMPRAS } from '../../../features/compras/api';
import { apiInformes } from '../../../features/informes/api';
import { apiLogistica, CLAVES_LOGISTICA } from '../../../features/logistica/api';
import { usuarioCorto } from '../../../features/logistica/etiquetas';
import { NOMBRE_ETAPA } from '../../../features/produccion/etiquetas';
import { reintentarConsulta } from '../../../features/validacion/mensajes';

type Tipo = 'produccion' | 'compra' | 'colada';

/** Valor interno del select de la orden de compra para «sin vínculo» (el servidor recibe `''`). */
const SIN_VINCULO = '__sin_vinculo__';

/** Desde cuándo se listan las coladas para corregir (las más recientes primero). */
const DESDE_COLADAS = '2020-01-01';

/** Un dato corregible de la orden elegida, con su valor ACTUAL leído del servidor. */
interface DatoCorregible {
  clave: string;
  etiqueta: string;
  entidad: string;
  campo: string;
  entidadId: string;
  actual: string;
  /** Valor nuevo fijo (la única transición corregible de la novedad: rechazada → corregida). */
  nuevoFijo?: string;
  ayuda: string;
  /** Cómo se muestra el valor actual si no es el crudo (p. ej. el número de la orden de compra). */
  actualTexto?: string;
  /** Kilogramos con decimales: se acepta la coma y se envía con punto. */
  decimal?: boolean;
  /** El valor nuevo se elige de la lista de órdenes de compra (v2.2, ADR 0047). */
  eligeOrdenCompra?: boolean;
}

function datosDeProduccion(detalle: DetalleOrdenProduccion): DatoCorregible[] {
  const { orden, reportes, novedades } = detalle;
  if (orden.estado === 'cerrada') {
    return [];
  }
  const datos: DatoCorregible[] = [
    {
      clave: 'orden-cantidad',
      etiqueta: 'Cantidad de la orden',
      entidad: 'mfg_orders',
      campo: 'cantidad',
      entidadId: orden.id,
      actual: String(orden.cantidad),
      ayuda: 'Piezas enteras, al menos 1.',
    },
    {
      clave: 'orden-fecha',
      etiqueta: 'Fecha de entrega',
      entidad: 'mfg_orders',
      campo: 'fecha_entrega',
      entidadId: orden.id,
      actual: orden.fecha_entrega,
      ayuda: 'Formato AAAA-MM-DD.',
    },
    {
      clave: 'orden-compra',
      etiqueta: `Orden de compra (cliente) de la orden (${orden.orden_compra_numero ?? 'sin vínculo'})`,
      entidad: 'mfg_orders',
      campo: 'purchase_order_id',
      entidadId: orden.id,
      actual: orden.purchase_order_id ?? '',
      actualTexto: orden.orden_compra_numero ?? 'Sin orden de compra',
      eligeOrdenCompra: true,
      ayuda: 'De ella sale el cliente de los informes de rechazos. Puede quitar el vínculo.',
    },
  ];
  for (const r of reportes) {
    if (r.tipo === 'inicio') {
      continue;
    }
    datos.push({
      clave: `reporte-${r.id}`,
      etiqueta: `Piezas buenas del reporte de ${NOMBRE_ETAPA[r.etapa]} (${r.buenas})`,
      entidad: 'stage_reports',
      campo: 'buenas',
      entidadId: r.id,
      actual: String(r.buenas),
      ayuda: 'Piezas enteras. El servidor revisa que las etapas sigan cuadrando.',
    });
  }
  for (const n of novedades) {
    datos.push({
      clave: `novedad-cantidad-${n.id}`,
      etiqueta: `Piezas detenidas de la novedad de ${NOMBRE_ETAPA[n.etapa]} (${n.cantidad})`,
      entidad: 'stage_incidents',
      campo: 'cantidad',
      entidadId: n.id,
      actual: String(n.cantidad),
      ayuda: 'Piezas enteras. El servidor revisa que las etapas sigan cuadrando.',
    });
    if (n.estado === 'rechazada') {
      datos.push({
        clave: `novedad-estado-${n.id}`,
        etiqueta: `Estado de la novedad de ${NOMBRE_ETAPA[n.etapa]}: rechazada → corregida`,
        entidad: 'stage_incidents',
        campo: 'estado',
        entidadId: n.id,
        actual: 'rechazada',
        nuevoFijo: 'corregida',
        ayuda: 'Marca como corregida una novedad rechazada. No se puede deshacer.',
      });
    }
  }
  return datos;
}

function datosDeColada(colada: Colada): DatoCorregible[] {
  const kgDe = (clave: string, etiqueta: string, campo: string, valor: number): DatoCorregible => ({
    clave,
    etiqueta: `${etiqueta} (${String(valor)} kg)`,
    entidad: 'heats',
    campo,
    entidadId: colada.id,
    actual: String(valor),
    decimal: true,
    ayuda: 'Kilogramos, hasta 3 decimales (coma o punto). El neto no puede superar el bruto.',
  });
  const datos: DatoCorregible[] = [
    kgDe('colada-chatarra', 'Chatarra de la colada', 'chatarra_kg', colada.chatarra_kg),
    kgDe('colada-retorno', 'Retorno de la colada', 'retorno_kg', colada.retorno_kg),
    kgDe('colada-aleaciones', 'Aleaciones de la colada', 'aleaciones_kg', colada.aleaciones_kg),
  ];
  for (const o of colada.ordenes) {
    datos.push({
      clave: `colada-piezas-${o.id}`,
      etiqueta: `Piezas de la orden ${o.codigo} en la colada (${String(o.piezas)})`,
      entidad: 'heat_orders',
      campo: 'piezas',
      entidadId: o.id,
      actual: String(o.piezas),
      ayuda: 'Piezas enteras, al menos 1. El neto no puede superar el bruto.',
    });
  }
  return datos;
}

function datosDeCompra(detalle: DetalleOrdenCompra): DatoCorregible[] {
  const datos: DatoCorregible[] = detalle.lineas.map((l) => ({
    clave: `linea-${l.id}`,
    etiqueta: `Cantidad de la línea «${l.descripcion}» (${l.cantidad})`,
    entidad: 'purchase_order_lines',
    campo: 'cantidad',
    entidadId: l.id,
    actual: String(l.cantidad),
    ayuda: 'Piezas enteras, al menos 1. No puede quedar por debajo de lo ya asignado.',
  }));
  for (const a of detalle.asignaciones) {
    const linea = detalle.lineas.find((l) => l.id === a.line_id);
    datos.push({
      clave: `asignacion-${a.id}`,
      etiqueta: `Cantidad de la asignación de «${linea?.descripcion ?? 'línea'}» (${a.cantidad})`,
      entidad: 'po_allocations',
      campo: 'cantidad',
      entidadId: a.id,
      actual: String(a.cantidad),
      ayuda: 'Piezas enteras. No puede superar lo recibido ni lo pedido en la línea.',
    });
  }
  return datos;
}

/**
 * `/admin/correcciones`: correcciones auditadas (R11). Se elige la orden y el dato; se muestra el
 * valor ACTUAL leído del servidor (el servidor rechaza con `CORRECCION_DESACTUALIZADA` si cambió) y
 * se piden el valor nuevo y el motivo. Ninguna corrección borra nada: queda el valor anterior, el
 * nuevo, quién y por qué. Solo en línea.
 */
export function CorreccionesPage() {
  const enLinea = useEnLinea();
  const queryClient = useQueryClient();
  const [tipo, setTipo] = useState<Tipo>('produccion');
  const [ordenId, setOrdenId] = useState('');
  const [claveDato, setClaveDato] = useState('');
  const [nuevo, setNuevo] = useState('');
  const [motivo, setMotivo] = useState('');
  const [errores, setErrores] = useState<{ valor_nuevo?: string; motivo?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [hecha, setHecha] = useState(false);
  const [enviando, setEnviando] = useState(false);

  const ordenes = useQuery({
    retry: reintentarConsulta,
    queryKey: CLAVES_APROBACION.ordenesTodas,
    queryFn: () => apiLogistica.listarOrdenes({ q: '', estado: 'todas', tipo: 'todas' }),
    enabled: enLinea && tipo === 'produccion',
  });
  const compras = useQuery({
    retry: reintentarConsulta,
    // Clave propia: CLAVES_COMPRAS.lista('') la usa la lista paginada (useInfiniteQuery) de
    // Órdenes de compra; compartirla dejaba en caché una forma sin `pages` y esa pantalla fallaba.
    queryKey: [...CLAVES_COMPRAS.todas, 'opciones-correccion'] as const,
    queryFn: () => apiCompras.listar(''),
    enabled: enLinea && (tipo === 'compra' || tipo === 'produccion'),
  });
  const coladas = useQuery({
    retry: reintentarConsulta,
    queryKey: ['correcciones', 'coladas'],
    queryFn: () =>
      apiInformes.coladas({ desde: DESDE_COLADAS, hasta: diaBogota(new Date().toISOString()) }),
    enabled: enLinea && tipo === 'colada',
  });
  const detalleProduccion = useQuery({
    retry: reintentarConsulta,
    queryKey: CLAVES_LOGISTICA.orden(ordenId),
    queryFn: () => apiLogistica.detalleOrden(ordenId),
    enabled: enLinea && tipo === 'produccion' && ordenId !== '',
  });
  const detalleCompra = useQuery({
    retry: reintentarConsulta,
    queryKey: CLAVES_COMPRAS.detalle(ordenId),
    queryFn: () => apiCompras.detalle(ordenId),
    enabled: enLinea && tipo === 'compra' && ordenId !== '',
  });
  const correcciones = useInfiniteQuery({
    retry: reintentarConsulta,
    queryKey: CLAVES_APROBACION.correccionesDe(tipo === 'produccion' ? ordenId : ''),
    queryFn: ({ pageParam }) =>
      apiAprobacion.listarCorrecciones(tipo === 'produccion' ? ordenId : '', pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (ultima) => ultima.siguiente_cursor,
    enabled: enLinea,
  });

  const coladaElegida = coladas.data?.coladas.find((c) => c.id === ordenId) ?? null;
  const datos = useMemo(() => {
    if (tipo === 'produccion') {
      return detalleProduccion.data === undefined ? [] : datosDeProduccion(detalleProduccion.data);
    }
    if (tipo === 'colada') {
      return coladaElegida === null ? [] : datosDeColada(coladaElegida);
    }
    return detalleCompra.data === undefined ? [] : datosDeCompra(detalleCompra.data);
  }, [tipo, detalleProduccion.data, detalleCompra.data, coladaElegida]);
  const dato = datos.find((d) => d.clave === claveDato) ?? null;
  const cerrada = tipo === 'produccion' && detalleProduccion.data?.orden.estado === 'cerrada';
  const detalle = tipo === 'produccion' ? detalleProduccion : detalleCompra;
  const numeroDeOrdenCompra = (id: string) =>
    id === ''
      ? 'Sin orden de compra'
      : (compras.data?.ordenes_compra.find((o) => o.id === id)?.numero ?? id);

  function limpiarFormulario() {
    setClaveDato('');
    setNuevo('');
    setMotivo('');
    setErrores({});
  }

  function recargarDatos() {
    void queryClient.invalidateQueries({ queryKey: CLAVES_LOGISTICA.orden(ordenId) });
    void queryClient.invalidateQueries({ queryKey: CLAVES_COMPRAS.detalle(ordenId) });
  }

  function elegirDato(clave: string) {
    setClaveDato(clave);
    setErrores({});
    setError(null);
    setHecha(false);
    const elegido = datos.find((d) => d.clave === clave);
    setNuevo(elegido?.nuevoFijo ?? '');
  }

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (dato === null) {
      return;
    }
    setError(null);
    setHecha(false);
    if (dato.eligeOrdenCompra === true && nuevo === '') {
      setErrores({ valor_nuevo: 'Elija la orden de compra o «Sin orden de compra».' });
      return;
    }
    let valorNuevo = nuevo.trim();
    if (dato.eligeOrdenCompra === true && nuevo === SIN_VINCULO) {
      valorNuevo = '';
    } else if (dato.decimal === true) {
      valorNuevo = valorNuevo.replace(',', '.');
    }
    const candidato: CrearCorreccion = {
      entidad: dato.entidad,
      entidad_id: dato.entidadId,
      campo: dato.campo,
      valor_anterior: dato.actual,
      valor_nuevo: valorNuevo,
      motivo: motivo.trim(),
    };
    const resultado = crearCorreccionSchema.safeParse(candidato);
    const nuevosErrores: { valor_nuevo?: string; motivo?: string } = {};
    if (!resultado.success) {
      for (const i of resultado.error.issues) {
        const campo = i.path[0];
        if (campo === 'valor_nuevo' || campo === 'motivo') {
          nuevosErrores[campo] ??= i.message;
        }
      }
    } else if (candidato.valor_nuevo === dato.actual) {
      nuevosErrores.valor_nuevo = 'El valor nuevo es igual al actual: no hay nada que corregir.';
    }
    if (!resultado.success || nuevosErrores.valor_nuevo !== undefined) {
      setErrores(nuevosErrores);
      return;
    }
    setErrores({});
    setEnviando(true);
    try {
      await apiAprobacion.crearCorreccion(resultado.data);
      limpiarFormulario();
      setHecha(true);
      recargarDatos();
      void queryClient.invalidateQueries({ queryKey: CLAVES_APROBACION.correcciones });
      void queryClient.invalidateQueries({ queryKey: CLAVES_LOGISTICA.ordenes });
      void queryClient.invalidateQueries({ queryKey: CLAVES_LOGISTICA.ordenesAbiertas });
    } catch (falla) {
      setError(mensajeCorreccion(falla));
      if (esDatoViejo(falla)) {
        recargarDatos();
        setClaveDato('');
        setNuevo('');
      }
    } finally {
      setEnviando(false);
    }
  }

  const opcionesOrden =
    tipo === 'produccion'
      ? (ordenes.data?.ordenes ?? []).map((o) => ({
          valor: o.id,
          etiqueta: o.codigo,
        }))
      : tipo === 'colada'
        ? (coladas.data?.coladas ?? []).map((c) => ({
            valor: c.id,
            etiqueta: `${formatearFechaHora(c.fecha_hora)} · ${etiquetaDeFamilia(c.familia)} · ${String(c.bruto_kg)} kg`,
          }))
        : (compras.data?.ordenes_compra ?? []).map((o) => ({ valor: o.id, etiqueta: o.numero }));
  const listaOrdenes = tipo === 'produccion' ? ordenes : tipo === 'colada' ? coladas : compras;
  const lista = correcciones.data?.pages.flatMap((p) => p.correcciones);

  let formulario;
  if (ordenId === '') {
    formulario = null;
  } else if (tipo === 'colada' && coladaElegida === null) {
    formulario = !enLinea ? <SinConexionAdmin /> : <Cargando texto="Cargando la colada…" />;
  } else if (tipo !== 'colada' && detalle.data === undefined) {
    formulario = !enLinea ? (
      <SinConexionAdmin />
    ) : detalle.isError ? (
      <ErrorConsulta
        error={detalle.error}
        titulo="No se pudo cargar la orden"
        alReintentar={() => void detalle.refetch()}
      />
    ) : (
      <Cargando texto="Cargando la orden…" />
    );
  } else if (cerrada) {
    formulario = (
      <Aviso tono="info" titulo="Orden cerrada">
        En una orden cerrada solo se corrigen las órdenes de compra y las asignaciones. Elija «Orden
        de compra» para corregirlas.
      </Aviso>
    );
  } else if (datos.length === 0) {
    formulario = (
      <EstadoVacio
        titulo="No hay datos corregibles"
        texto="Esta orden no tiene datos corregibles."
      />
    );
  } else {
    formulario = (
      <form noValidate className="flex flex-col gap-5" onSubmit={(e) => void enviar(e)}>
        <SelectCorto
          etiqueta="Dato a corregir"
          textoVacio="Elija el dato…"
          value={claveDato}
          opciones={datos.map((d) => ({ valor: d.clave, etiqueta: d.etiqueta }))}
          onChange={(e) => elegirDato(e.target.value)}
        />
        {dato !== null && (
          <>
            <Campo
              etiqueta="Valor actual"
              readOnly
              value={dato.actualTexto ?? dato.actual}
              ayuda="Es el valor vigente que leyó esta pantalla. Si cambia mientras corrige, el servidor lo rechaza."
            />
            {dato.eligeOrdenCompra === true ? (
              <SelectCorto
                etiqueta="Valor nuevo"
                textoVacio="Elija la orden de compra…"
                value={nuevo}
                ayuda={dato.ayuda}
                error={errores.valor_nuevo}
                opciones={[
                  { valor: SIN_VINCULO, etiqueta: 'Sin orden de compra (quitar el vínculo)' },
                  ...(compras.data?.ordenes_compra ?? []).map((o) => ({
                    valor: o.id,
                    etiqueta: `${o.numero} · ${o.cliente}`,
                  })),
                ]}
                onChange={(e) => setNuevo(e.target.value)}
              />
            ) : (
              <Campo
                etiqueta="Valor nuevo"
                numerico={dato.campo !== 'fecha_entrega' && dato.campo !== 'estado'}
                readOnly={dato.nuevoFijo !== undefined}
                value={nuevo}
                ayuda={dato.ayuda}
                error={errores.valor_nuevo}
                onChange={(e) => setNuevo(e.target.value)}
              />
            )}
            <AreaTexto
              etiqueta="Motivo de la corrección"
              mostrarContador
              maxLength={MAX_MOTIVO_V2}
              ayuda="Queda registrado con su nombre. Mínimo 5 caracteres."
              value={motivo}
              error={errores.motivo}
              onChange={(e) => setMotivo(e.target.value)}
            />
            <div className="flex justify-end">
              <Boton type="submit" tamano="grande" cargando={enviando} textoCargando="Guardando…">
                Registrar corrección
              </Boton>
            </div>
          </>
        )}
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <h2 className="text-xl font-bold text-ink-950">Corregir un dato</h2>
      <p className="text-base text-ink-700">
        Una corrección no borra nada: queda el valor anterior, el nuevo, quién la hizo y por qué. En
        las órdenes de producción cerradas solo se corrigen las compras y las asignaciones.
      </p>

      <Tarjeta titulo="Nueva corrección" acento>
        <div className="flex flex-col gap-5">
          <SelectCorto
            etiqueta="Tipo de orden"
            value={tipo}
            opciones={[
              { valor: 'produccion', etiqueta: 'Orden de producción' },
              { valor: 'compra', etiqueta: 'Orden de compra' },
              { valor: 'colada', etiqueta: 'Colada (carga al horno)' },
            ]}
            onChange={(e) => {
              setTipo(e.target.value as Tipo);
              setOrdenId('');
              limpiarFormulario();
              setError(null);
              setHecha(false);
            }}
          />
          <SelectCorto
            etiqueta={
              tipo === 'produccion' ? 'Orden' : tipo === 'colada' ? 'Colada' : 'Orden de compra'
            }
            textoVacio={tipo === 'colada' ? 'Elija la colada…' : 'Elija la orden…'}
            value={ordenId}
            disabled={listaOrdenes.isPending}
            opciones={opcionesOrden}
            onChange={(e) => {
              setOrdenId(e.target.value);
              limpiarFormulario();
              setError(null);
              setHecha(false);
            }}
          />
          {hecha && (
            <Aviso tono="exito" titulo="Corrección registrada" alCerrar={() => setHecha(false)}>
              El dato quedó actualizado y la corrección aparece en la lista.
            </Aviso>
          )}
          {error !== null && (
            <Aviso tono="error" anunciar titulo="No se guardó la corrección">
              {error}
            </Aviso>
          )}
          {formulario}
        </div>
      </Tarjeta>

      <Tarjeta titulo="Correcciones registradas">
        {lista === undefined ? (
          !enLinea ? (
            <SinConexionAdmin />
          ) : correcciones.isError ? (
            <ErrorConsulta
              error={correcciones.error}
              titulo="No se pudieron cargar las correcciones"
              alReintentar={() => void correcciones.refetch()}
            />
          ) : (
            <Cargando texto="Cargando correcciones…" />
          )
        ) : lista.length === 0 ? (
          <EstadoVacio
            titulo="Sin correcciones"
            texto={
              tipo === 'produccion' && ordenId !== ''
                ? 'Esta orden no tiene correcciones.'
                : 'Todavía no se ha corregido ningún dato.'
            }
          />
        ) : (
          <>
            <ul
              aria-label="Correcciones registradas"
              className="flex flex-col divide-y divide-line-200"
            >
              {lista.map((c) => (
                <li key={c.id} className="flex flex-col gap-1 py-3">
                  <p className="text-base font-semibold text-ink-950">
                    {nombreCampo(c.entidad, c.campo)}
                  </p>
                  <p className="cifras text-base text-ink-950">
                    {c.campo === 'purchase_order_id'
                      ? `${numeroDeOrdenCompra(c.valor_anterior)} → ${numeroDeOrdenCompra(c.valor_nuevo)}`
                      : `${c.valor_anterior} → ${c.valor_nuevo}`}
                  </p>
                  <p className="text-base text-ink-700">{c.motivo}</p>
                  <p className="cifras text-[0.9375rem] text-ink-500">
                    {formatearFechaHora(c.created_at)} · {usuarioCorto(c.corregido_por)}
                  </p>
                </li>
              ))}
            </ul>
            {correcciones.hasNextPage && (
              <div className="mt-4 flex justify-center">
                <Boton
                  variante="secundario"
                  cargando={correcciones.isFetchingNextPage}
                  textoCargando="Cargando…"
                  onClick={() => void correcciones.fetchNextPage()}
                >
                  Cargar más correcciones
                </Boton>
              </div>
            )}
          </>
        )}
      </Tarjeta>
    </div>
  );
}
