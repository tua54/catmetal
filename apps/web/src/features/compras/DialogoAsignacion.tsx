import {
  crearAsignacionSchema,
  formatearCantidad,
  type AsignacionOrdenCompra,
  type LineaOrdenCompra,
} from '@catmetal/shared';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Aviso, Campo, SelectCorto } from '../../components/ui';
import { DialogoFormulario } from '../admin/DialogoFormulario';
import { mensajeDeError } from '../admin/errores';
import { TextoCargando } from '../../components/ui';
import { apiLogistica, CLAVES_LOGISTICA } from '../logistica/api';
import { leerPiezas } from '../produccion/formularios';
import { apiCompras } from './api';

export interface PropsDialogoAsignacion {
  linea: LineaOrdenCompra;
  /** Asignaciones de esta orden de compra (para saber lo ya asignado de cada orden de producción). */
  asignaciones: readonly AsignacionOrdenCompra[];
  alAsignada: () => void;
  alCancelar: () => void;
}

/**
 * Asigna piezas recibidas de una orden de producción del MISMO producto a una línea (ADR 0037).
 * Muestra lo recibido (saldo de la recepción) y lo ya asignado en ESTA orden de compra; el total
 * asignado de la orden de producción a otras órdenes de compra no lo expone la API: el servidor
 * lo comprueba y responde `ASIGNACION_EXCEDE_RECIBIDO`.
 */
export function DialogoAsignacion({
  linea,
  asignaciones,
  alAsignada,
  alCancelar,
}: PropsDialogoAsignacion) {
  const [ordenId, setOrdenId] = useState('');
  const [cantidad, setCantidad] = useState('');
  const [errorCantidad, setErrorCantidad] = useState<string | null>(null);
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const ordenes = useQuery({
    queryKey: ['compras', 'ordenes-del-producto', linea.product_id],
    queryFn: async () => {
      const todas: Awaited<ReturnType<typeof apiLogistica.listarOrdenes>>['ordenes'] = [];
      let cursor: string | null = null;
      for (let i = 0; i < 50; i += 1) {
        const pagina: Awaited<ReturnType<typeof apiLogistica.listarOrdenes>> =
          await apiLogistica.listarOrdenes({ q: '', estado: 'todas', tipo: 'todas' }, cursor);
        todas.push(...pagina.ordenes);
        if (pagina.siguiente_cursor === null) {
          break;
        }
        cursor = pagina.siguiente_cursor;
      }
      return todas.filter((o) => o.product_id === linea.product_id);
    },
  });
  const detalle = useQuery({
    queryKey: CLAVES_LOGISTICA.orden(ordenId),
    queryFn: () => apiLogistica.detalleOrden(ordenId),
    enabled: ordenId !== '',
  });

  const recibidas = detalle.data?.saldos.find((s) => s.etapa === 'recepcion')?.buenas ?? null;
  const asignadasAqui = asignaciones
    .filter((a) => a.order_id === ordenId)
    .reduce((suma, a) => suma + a.cantidad, 0);
  const pendientesLinea = Math.max(0, linea.cantidad - linea.asignado);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErrorGeneral(null);
    setErrorCantidad(null);
    const piezas = leerPiezas(cantidad);
    if (!piezas.ok) {
      setErrorCantidad(piezas.mensaje);
      return;
    }
    const resultado = crearAsignacionSchema.safeParse({
      line_id: linea.id,
      order_id: ordenId,
      cantidad: piezas.valor,
    });
    if (!resultado.success) {
      const cantidadMala = resultado.error.issues.find((i) => i.path[0] === 'cantidad');
      if (cantidadMala !== undefined) {
        setErrorCantidad(cantidadMala.message);
      } else {
        setErrorGeneral('Elija la orden de producción de la que salen las piezas.');
      }
      return;
    }
    setEnviando(true);
    try {
      await apiCompras.asignar(resultado.data);
      alAsignada();
    } catch (error) {
      setErrorGeneral(mensajeDeError(error, true));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <DialogoFormulario
      titulo={`Asignar piezas: ${linea.descripcion}`}
      descripcion={`Pedidas ${formatearCantidad(linea.cantidad)}, ya asignadas ${formatearCantidad(linea.asignado)}.`}
      error={errorGeneral}
      textoConfirmar="Asignar"
      enviando={enviando}
      alEnviar={(e) => void enviar(e)}
      alCancelar={alCancelar}
    >
      {ordenes.isPending ? (
        <TextoCargando texto="Cargando órdenes de producción…" />
      ) : ordenes.isError ? (
        <Aviso tono="error" anunciar titulo="No se pudieron cargar las órdenes">
          {mensajeDeError(ordenes.error)}
        </Aviso>
      ) : ordenes.data.length === 0 ? (
        <Aviso tono="advertencia" titulo="No hay órdenes de este producto">
          Se necesita una orden de producción del mismo producto con piezas recibidas.
        </Aviso>
      ) : (
        <SelectCorto
          etiqueta="Orden de producción"
          requerido
          textoVacio="Seleccione…"
          opciones={ordenes.data.map((o) => ({ valor: o.id, etiqueta: o.codigo }))}
          value={ordenId}
          onChange={(e) => setOrdenId(e.target.value)}
        />
      )}
      {ordenId !== '' && (
        <div className="flex flex-col gap-1 rounded-lg border border-line-200 bg-surface-50 p-3 text-[0.9375rem]">
          {detalle.isPending ? (
            <TextoCargando texto="Cargando lo recibido…" />
          ) : detalle.isError ? (
            <p className="text-danger-700">{mensajeDeError(detalle.error)}</p>
          ) : (
            <>
              <p>
                Recibidas:{' '}
                <span className="cifras font-semibold">{formatearCantidad(recibidas ?? 0)}</span>
              </p>
              <p>
                Ya asignadas en esta orden de compra:{' '}
                <span className="cifras font-semibold">{formatearCantidad(asignadasAqui)}</span>
              </p>
              <p>
                Pendientes de la línea:{' '}
                <span className="cifras font-semibold">{formatearCantidad(pendientesLinea)}</span>
              </p>
            </>
          )}
        </div>
      )}
      <Campo
        etiqueta="Cantidad a asignar"
        requerido
        numerico
        sufijo="piezas"
        value={cantidad}
        error={errorCantidad ?? undefined}
        onChange={(e) => setCantidad(e.target.value)}
      />
    </DialogoFormulario>
  );
}
