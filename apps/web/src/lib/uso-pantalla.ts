// v3.5 · J10 (I9): registro de uso de pantalla en la auditoría. Una aplicación web NO puede detectar
// de forma confiable los pantallazos del sistema operativo; solo puede notar la tecla Imprimir
// Pantalla con la ventana de la app enfocada. Por eso se complementa con la marca de agua y con el
// registro de cada impresión y descarga. Sin conexión, los eventos se guardan y se envían al volver.

import { uuidv7 } from '@catmetal/shared';
import { apiV3 } from '../features/v3/api';

export type TipoUso = 'captura_pantalla' | 'impresion' | 'descarga';
export interface EventoUso {
  id: string;
  tipo: TipoUso;
  pantalla: string;
  detalle?: string;
  ocurrido_at: string;
}

const CLAVE = 'catmetal.uso-pendiente';
const MAX_PENDIENTES = 200;

function leer(): EventoUso[] {
  try {
    const bruto = window.localStorage.getItem(CLAVE);
    return bruto === null ? [] : (JSON.parse(bruto) as EventoUso[]);
  } catch {
    return [];
  }
}
function guardar(lista: EventoUso[]): void {
  try {
    window.localStorage.setItem(CLAVE, JSON.stringify(lista.slice(-MAX_PENDIENTES)));
  } catch {
    // Sin almacenamiento: el registro de uso es de mejor esfuerzo.
  }
}

let enviando = false;
/** Envía lo pendiente en orden; se detiene en el primer fallo (se reintenta después). */
export async function vaciarUsoPendiente(): Promise<void> {
  if (enviando) {
    return;
  }
  enviando = true;
  try {
    for (let e = leer()[0]; e !== undefined; e = leer()[0]) {
      await apiV3.registrarUso(e);
      guardar(leer().filter((x) => x.id !== e.id));
    }
  } catch {
    // Sin conexión o sesión caída: queda en la cola.
  } finally {
    enviando = false;
  }
}

/** Registra un evento (cola local primero: nunca se pierde por falta de conexión). */
export function registrarUso(tipo: TipoUso, detalle?: string): void {
  const pantalla = window.location.pathname.slice(0, 160) || '/';
  const evento: EventoUso = {
    id: uuidv7(),
    tipo,
    pantalla,
    ...(detalle === undefined ? {} : { detalle: detalle.slice(0, 200) }),
    ocurrido_at: new Date().toISOString(),
  };
  guardar([...leer(), evento]);
  void vaciarUsoPendiente();
}
