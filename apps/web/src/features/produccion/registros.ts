// Registros de planta del supervisor en esta tablet (v2): lo que hay en el outbox con el estado de
// cada uno (pendiente, enviado, rechazado con su motivo). Es solo lectura; la pantalla
// `/sincronizacion` tiene el detalle completo y las acciones.

import { ESTADOS_OUTBOX, type EstadoOutbox, type TipoMutacion } from '@catmetal/shared';
import { db, rangoDe } from '../../datos/db';
import type { ErrorSync, MutacionOutbox } from '../../datos/tipos';
import { NOMBRE_ETAPA } from './etiquetas';

const TIPOS_PLANTA: readonly TipoMutacion[] = [
  'etapa.reportar',
  'novedad_etapa.crear',
  'novedad_etapa.corregir',
];

/** De las ya enviadas solo se muestran las últimas: el resto está en `/sincronizacion`. */
const MAX_APLICADAS = 5;

export interface RegistroPlanta {
  mutation_id: string;
  seq_local: number;
  estado: EstadoOutbox;
  /** Texto corto de lo registrado ("Avance de Fundición: 20 buenas"). */
  descripcion: string;
  /** Código de la orden si el tablero guardado la conoce. */
  orden_codigo: string | null;
  error: ErrorSync | null;
  client_created_at: string;
}

function describir(m: MutacionOutbox): string {
  if (m.tipo === 'etapa.reportar') {
    const p = m.payload;
    const etapa = NOMBRE_ETAPA[p.etapa];
    if (p.tipo === 'inicio') {
      return `Inicio de ${etapa}`;
    }
    const partes = [`${p.buenas} ${p.buenas === 1 ? 'buena' : 'buenas'}`];
    if (p.novedad) {
      partes.push(`novedad de ${p.novedad.cantidad} detenidas`);
    }
    if (p.fin) {
      partes.push('última entrega');
    }
    return `Avance de ${etapa}: ${partes.join(', ')}`;
  }
  if (m.tipo === 'novedad_etapa.crear') {
    return `Novedad en ${NOMBRE_ETAPA[m.payload.etapa]}: ${m.payload.cantidad} detenidas`;
  }
  if (m.tipo === 'novedad_etapa.corregir') {
    return `Corrección de novedad: ${m.payload.cantidad} detenidas`;
  }
  return m.tipo;
}

function ordenDe(m: MutacionOutbox): string | null {
  if (m.tipo === 'etapa.reportar' || m.tipo === 'novedad_etapa.crear') {
    return m.payload.order_id;
  }
  return null;
}

/** Registros de planta del usuario: los que siguen en cola o fallaron y los últimos enviados. */
export async function leerRegistrosPlanta(userId: string): Promise<RegistroPlanta[]> {
  const tablero = (await db.tablero_planta.get(userId))?.tablero;
  const codigos = new Map(tablero?.ordenes.map((o) => [o.id, o.codigo]));
  const porEstado = await Promise.all(
    ESTADOS_OUTBOX.map((estado) =>
      db.outbox
        .where('[user_id+estado+seq_local]')
        .between(...rangoDe(userId, estado))
        .filter((m) => TIPOS_PLANTA.includes(m.tipo))
        .toArray(),
    ),
  );
  const todos = porEstado.flat().sort((a, b) => b.seq_local - a.seq_local);
  let aplicadas = 0;
  return todos
    .filter((m) => m.estado !== 'aplicada' || (aplicadas += 1) <= MAX_APLICADAS)
    .map((m) => {
      const orden = ordenDe(m);
      return {
        mutation_id: m.mutation_id,
        seq_local: m.seq_local,
        estado: m.estado,
        descripcion: describir(m),
        orden_codigo: orden === null ? null : (codigos.get(orden) ?? null),
        error: m.error,
        client_created_at: m.client_created_at,
      };
    });
}

/** Cantidad de registros que aún no salieron de la tablet (pendientes o enviándose). */
export function contarPorEnviar(registros: readonly RegistroPlanta[]): number {
  return registros.filter((r) => r.estado === 'pendiente' || r.estado === 'enviando').length;
}
