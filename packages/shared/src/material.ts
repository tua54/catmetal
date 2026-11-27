// Familias de material (v2.2, ADR 0046): regla automática que agrupa el texto libre de
// `products.material` ("ACERO AL CARBONO", "HIERRO GRIS FC250", "SS 304"…) en una de seis familias.
// Es una función pura: la usan el Worker (al crear o importar un producto y en "Clasificar
// automáticamente") y la PWA (vista previa). El coordinador puede corregir la familia de un producto.

import { FAMILIAS_MATERIAL, type FamiliaMaterial } from './dominio';

export const ETIQUETAS_FAMILIA: Readonly<Record<FamiliaMaterial, string>> = {
  acero: 'Acero',
  hierro_gris: 'Hierro gris',
  nodular: 'Nodular',
  inoxidable: 'Inoxidable',
  acero_manganeso: 'Acero al manganeso',
  alto_cromo: 'Alto cromo',
};

/** Etiqueta para mostrar; `null` es "Sin familia". */
export function etiquetaDeFamilia(familia: FamiliaMaterial | null): string {
  return familia === null ? 'Sin familia' : ETIQUETAS_FAMILIA[familia];
}

/** `true` si el valor es una de las seis familias. */
export function esFamiliaMaterial(valor: unknown): valor is FamiliaMaterial {
  return typeof valor === 'string' && (FAMILIAS_MATERIAL as readonly string[]).includes(valor);
}

/** Mayúsculas, sin tildes y con espacios simples: la base de la comparación por palabras clave. */
function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9%.\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// De la más específica a la más general: "acero inoxidable" es inoxidable (no acero) y "hierro
// nodular" es nodular (no hierro gris).
const REGLAS: readonly { familia: FamiliaMaterial; patron: RegExp }[] = [
  {
    familia: 'alto_cromo',
    patron: /ALTO[\s-]*CR(OMO|\b)|HIERRO BLANCO|\bA532\b|NI[\s-]?HARD|HI[\s-]?CHROM|\bHCCI\b/,
  },
  {
    familia: 'acero_manganeso',
    patron: /MANGANESO|HADFIELD|\bA128\b|\bMN[\s-]?(12|13|14)\b|\b(12|13|14)[\s-]?%?[\s-]?MN\b/,
  },
  {
    familia: 'inoxidable',
    patron:
      /INOXIDABLE|\bINOX\b|\bSS[\s-]?3\d\d\b|\bAISI[\s-]?3\d\d\b|\bCF[\s-]?[38]M?\b|\bA351\b|\b(304|316)L?\b/,
  },
  {
    familia: 'nodular',
    patron: /NODULAR|DUCTIL|ESFEROIDAL|SPHEROIDAL|\bGGG\d*|\bGJS\b|\bFCD\d*|\bA536\b/,
  },
  {
    familia: 'hierro_gris',
    patron: /HIERRO|GRIS|\bGG[\s-]?\d{2}\b|\bGJL\b|\bFC[\s-]?\d{2,3}\b|\bA48\b|\bFUNDICION\b/,
  },
  {
    familia: 'acero',
    patron:
      /ACERO|\bSAE[\s-]?(10|41|43|86)\d\d\b|\bAISI[\s-]?(10|41|43|86)\d\d\b|\b(1020|1045|4140|4340|8620)\b|\bWCB\b|\bLCC\b|\bA216\b|\bA217\b|CARBONO/,
  },
];

/**
 * Familia de un texto de material por palabras clave, o `null` si no se reconoce ("sin familia").
 * No inventa: ante la duda, `null`, y el coordinador la completa.
 */
export function familiaDeMaterial(material: string): FamiliaMaterial | null {
  const texto = normalizar(material);
  if (texto === '') {
    return null;
  }
  for (const { familia, patron } of REGLAS) {
    if (patron.test(texto)) {
      return familia;
    }
  }
  return null;
}
