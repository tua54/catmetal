// v3.4 · G2 (H8): una sola función para mostrar nombres en vez de claves internas («hierro_300» →
// «Hierro 300 kg», «aprobada» → «Aprobada»). Primero el nombre del catálogo (cubas, familias,
// clases, materiales, motivos…); después los estados fijos del sistema; por último, la clave
// humanizada (sin guion bajo y con mayúscula), para que nunca se vea una clave cruda.

/** Lo mínimo de un elemento del catálogo que se necesita para nombrarlo. */
export interface NombreCatalogo {
  clave: string;
  nombre: string;
}

/** Estados y valores fijos del sistema (coladas, aprobaciones, requerimiento, devoluciones). */
const FIJAS: Readonly<Record<string, string>> = {
  abierta: 'Abierta',
  cerrada: 'Cerrada',
  pendiente: 'Pendiente',
  aprobada: 'Aprobada',
  aprobado: 'Aprobado',
  rechazada: 'Rechazada',
  rechazo: 'Rechazo',
  reproceso: 'Reproceso',
  devuelta: 'Devuelta',
  parcial: 'Parcial',
  cumplida: 'Cumplida',
  anulada: 'Anulada',
  registrada: 'Registrada',
  repuesta: 'Repuesta',
  normal: 'Normal',
  nueva: 'Nueva',
  activa: 'Activa',
  devolucion: 'Devolución',
  gris: 'Gris',
  nodular: 'Nodular',
  aceros: 'Aceros',
  acero: 'Acero',
  hierro: 'Hierro',
  fundicion: 'Fundición',
  mecanizado: 'Mecanizado',
  alistamiento: 'Alistamiento',
  ingenieria: 'Ingeniería',
};

/** «inox_304» → «Inox 304»; «cl30» → «Cl30». Último recurso: nunca deja un guion bajo. */
export function humanizar(clave: string): string {
  const texto = clave.replaceAll('_', ' ').trim();
  return texto === '' ? '' : texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** Índice clave → nombre de un catálogo (el primero gana si una clave se repite entre tipos). */
export function indiceDeNombres(catalogo: readonly NombreCatalogo[]): ReadonlyMap<string, string> {
  const indice = new Map<string, string>();
  for (const item of catalogo) if (!indice.has(item.clave)) indice.set(item.clave, item.nombre);
  return indice;
}

/** Nombre para mostrar de una clave interna. Vacío o nulo → «—». */
export function etiqueta(
  clave: string | null | undefined,
  nombres: ReadonlyMap<string, string> = new Map(),
): string {
  if (clave === null || clave === undefined || clave === '') return '—';
  return nombres.get(clave) ?? FIJAS[clave] ?? humanizar(clave);
}

/** Clave interna a partir del nombre: minúsculas, sin tildes, con guion bajo («Chatarra HR» → chatarra_hr). */
export function claveDeNombre(nombre: string): string {
  return nombre
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
}
