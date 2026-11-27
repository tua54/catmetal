// Vista sin conexión del tablero de planta (v2; ADR 0034): suma a la última foto del servidor las
// mutaciones de planta que aún no confirmó. Es PURA y solo para mostrar: no modifica lo recibido ni
// lo guardado; el servidor sigue siendo la autoridad (puede rechazar lo que aquí se ve aplicado).
//
// Por mutación, sobre el saldo de la etapa (mismas reglas que `saldosDeOrden` de shared):
// - `etapa.reportar` `inicio`: la etapa pendiente pasa a `en_proceso` (AR-10: idempotente).
// - `etapa.reportar` `avance`: `buenas` y `en_proceso −= buenas`; la etapa siguiente recibe esas
//   piezas (`entradas` y `en_proceso`); su novedad suma `detenidas` y resta de `en_proceso`; `fin`
//   marca la etapa terminada si queda en cero.
// - `novedad_etapa.crear`: suma `detenidas` y resta de `en_proceso`.
// - `novedad_etapa.corregir`: la original sale de `novedades_por_corregir` y lo detenido pasa de su
//   cantidad a la de la corrección.
//
// Límites conocidos (la próxima descarga los corrige): una etapa que el servidor muestra `en_proceso`
// con un `fin` ya declarado no pasa a `terminada` por el avance que la deja en cero, y `en_proceso`
// puede verse negativo si el registro pendiente no cabe en el saldo (el servidor lo rechazará con
// `CONSERVACION_ETAPA`).

import type { Etapa, Mutacion, NovedadEtapa, TableroPlanta } from '@catmetal/shared';

type OrdenTablero = TableroPlanta['ordenes'][number];
type SaldoTablero = OrdenTablero['saldos'][number];

/** Novedad registrada sin conexión que el servidor aún no confirmó. */
export interface NovedadPendienteVista {
  mutation_id: string;
  id: string;
  order_id: string;
  etapa: Etapa;
  tipo_id: string;
  cantidad: number;
  descripcion: string;
  /** `null` salvo en una corrección: id de la novedad rechazada que reemplaza. */
  corrige_a: string | null;
  estado: 'pendiente_sync';
  client_created_at: string;
}

export interface TableroVista extends TableroPlanta {
  /** Novedades registradas sin conexión, en orden de registro. */
  novedades_pendientes: NovedadPendienteVista[];
  /** Cantidad de mutaciones pendientes aplicadas a cada orden (por `order_id`). */
  pendientes_por_orden: Record<string, number>;
}

function aplicarNovedad(saldo: SaldoTablero | undefined, cantidad: number): void {
  if (saldo !== undefined) {
    saldo.detenidas += cantidad;
    saldo.en_proceso -= cantidad;
  }
}

/** El tablero que se muestra: la foto del servidor con las mutaciones pendientes aplicadas encima. */
export function aplicarPendientes(
  tablero: TableroPlanta,
  mutaciones: readonly Mutacion[],
): TableroVista {
  const vista: TableroVista = {
    ...structuredClone(tablero),
    novedades_pendientes: [],
    pendientes_por_orden: {},
  };
  const ordenes = new Map<string, OrdenTablero>(vista.ordenes.map((o) => [o.id, o]));
  const tocados = new Set<SaldoTablero>();
  const conFin = new Set<SaldoTablero>(
    vista.ordenes.flatMap((o) => o.saldos.filter((s) => s.estado === 'terminada')),
  );
  const contar = (orderId: string): void => {
    vista.pendientes_por_orden[orderId] = (vista.pendientes_por_orden[orderId] ?? 0) + 1;
  };

  for (const m of mutaciones) {
    if (m.tipo === 'etapa.reportar') {
      const p = m.payload;
      const orden = ordenes.get(p.order_id);
      const indice = orden?.saldos.findIndex((s) => s.etapa === p.etapa) ?? -1;
      const saldo = orden?.saldos[indice];
      if (orden === undefined || saldo === undefined) {
        continue;
      }
      contar(orden.id);
      tocados.add(saldo);
      if (saldo.estado === 'pendiente') {
        saldo.estado = 'en_proceso';
      }
      if (p.tipo === 'avance' && p.etapa === 'ingenieria') {
        // ADR 0048: Ingeniería no cuenta piezas; al terminar entrega la cantidad completa de la orden.
        if (p.fin && !conFin.has(saldo)) {
          saldo.buenas = orden.cantidad;
          saldo.en_proceso = 0;
          const siguiente = orden.saldos[indice + 1];
          if (siguiente !== undefined) {
            siguiente.entradas += orden.cantidad;
            siguiente.en_proceso += orden.cantidad;
            tocados.add(siguiente);
          }
          conFin.add(saldo);
        }
      } else if (p.tipo === 'avance') {
        saldo.buenas += p.buenas;
        saldo.en_proceso -= p.buenas;
        const siguiente = orden.saldos[indice + 1];
        if (siguiente !== undefined) {
          siguiente.entradas += p.buenas;
          siguiente.en_proceso += p.buenas;
          tocados.add(siguiente);
        }
        if (p.fin) {
          conFin.add(saldo);
        }
        if (p.novedad !== undefined) {
          aplicarNovedad(saldo, p.novedad.cantidad);
          vista.novedades_pendientes.push({
            mutation_id: m.mutation_id,
            id: p.novedad.id,
            order_id: orden.id,
            etapa: p.etapa,
            tipo_id: p.novedad.tipo_id,
            cantidad: p.novedad.cantidad,
            descripcion: p.novedad.descripcion,
            corrige_a: null,
            estado: 'pendiente_sync',
            client_created_at: p.client_created_at,
          });
        }
      }
    } else if (m.tipo === 'novedad_etapa.crear') {
      const p = m.payload;
      const orden = ordenes.get(p.order_id);
      if (orden === undefined) {
        continue;
      }
      contar(orden.id);
      const saldo = orden.saldos.find((s) => s.etapa === p.etapa);
      if (saldo !== undefined) {
        aplicarNovedad(saldo, p.cantidad);
        tocados.add(saldo);
      }
      vista.novedades_pendientes.push({
        mutation_id: m.mutation_id,
        id: p.id,
        order_id: orden.id,
        etapa: p.etapa,
        tipo_id: p.tipo_id,
        cantidad: p.cantidad,
        descripcion: p.descripcion,
        corrige_a: null,
        estado: 'pendiente_sync',
        client_created_at: p.client_created_at,
      });
    } else if (m.tipo === 'novedad_etapa.corregir') {
      const p = m.payload;
      const original: NovedadEtapa | undefined = vista.novedades_por_corregir.find(
        (n) => n.id === p.corrige_a,
      );
      if (original === undefined) {
        // La foto ya no la lista como por corregir (otra descarga o ya corregida): nada que mostrar.
        continue;
      }
      vista.novedades_por_corregir = vista.novedades_por_corregir.filter(
        (n) => n.id !== original.id,
      );
      const orden = ordenes.get(original.order_id);
      if (orden !== undefined) {
        contar(orden.id);
        const saldo = orden.saldos.find((s) => s.etapa === original.etapa);
        aplicarNovedad(saldo, p.cantidad - original.cantidad);
        if (saldo !== undefined) {
          tocados.add(saldo);
        }
      }
      vista.novedades_pendientes.push({
        mutation_id: m.mutation_id,
        id: p.id,
        order_id: original.order_id,
        etapa: original.etapa,
        tipo_id: p.tipo_id,
        cantidad: p.cantidad,
        descripcion: p.descripcion,
        corrige_a: original.id,
        estado: 'pendiente_sync',
        client_created_at: p.client_created_at,
      });
    }
  }

  // Estado derivado (ADR 0032): terminada = con fin y sin piezas en proceso.
  for (const saldo of tocados) {
    if (saldo.estado === 'pendiente') {
      continue;
    }
    saldo.estado = conFin.has(saldo) && saldo.en_proceso === 0 ? 'terminada' : 'en_proceso';
  }
  return vista;
}
