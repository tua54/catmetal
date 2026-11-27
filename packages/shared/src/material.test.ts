import { describe, expect, it } from 'vitest';
import { FAMILIAS_MATERIAL } from './dominio';
import {
  ETIQUETAS_FAMILIA,
  esFamiliaMaterial,
  etiquetaDeFamilia,
  familiaDeMaterial,
} from './material';

describe('familiaDeMaterial (ADR 0046)', () => {
  it.each([
    ['ACERO AL CARBONO', 'acero'],
    ['Acero SAE 1045', 'acero'],
    ['ASTM A216 WCB', 'acero'],
    ['acero', 'acero'],
    ['ACERO INOXIDABLE 304', 'inoxidable'],
    ['SS 316', 'inoxidable'],
    ['AISI 304L', 'inoxidable'],
    ['CF8M', 'inoxidable'],
    ['Inox', 'inoxidable'],
    ['HIERRO GRIS FC250', 'hierro_gris'],
    ['Fundición gris', 'hierro_gris'],
    ['GG25', 'hierro_gris'],
    ['hierro', 'hierro_gris'],
    ['HIERRO NODULAR 65-45-12', 'nodular'],
    ['Hierro dúctil', 'nodular'],
    ['GGG50', 'nodular'],
    ['FCD450', 'nodular'],
    ['ACERO AL MANGANESO', 'acero_manganeso'],
    ['Hadfield 13% Mn', 'acero_manganeso'],
    ['ASTM A128', 'acero_manganeso'],
    ['ALTO CROMO', 'alto_cromo'],
    ['Alto-Cr 27%', 'alto_cromo'],
    ['HIERRO BLANCO ALTO CROMO', 'alto_cromo'],
    ['ASTM A532', 'alto_cromo'],
    ['NI-HARD 4', 'alto_cromo'],
  ])('%s → %s', (texto, familia) => {
    expect(familiaDeMaterial(texto)).toBe(familia);
  });

  it('prefiere la regla más específica (inoxidable antes que acero, nodular antes que hierro)', () => {
    expect(familiaDeMaterial('ACERO INOXIDABLE')).toBe('inoxidable');
    expect(familiaDeMaterial('ACERO AL MANGANESO')).toBe('acero_manganeso');
    expect(familiaDeMaterial('HIERRO NODULAR')).toBe('nodular');
    expect(familiaDeMaterial('HIERRO BLANCO')).toBe('alto_cromo');
  });

  it('un material irreconocible o vacío queda "sin familia"', () => {
    expect(familiaDeMaterial('BRONCE SAE 40')).toBeNull();
    expect(familiaDeMaterial('ALUMINIO')).toBeNull();
    expect(familiaDeMaterial('   ')).toBeNull();
    expect(familiaDeMaterial('')).toBeNull();
  });

  it('ignora tildes, mayúsculas y signos', () => {
    expect(familiaDeMaterial('Hierro Dúctil (GGG-40)')).toBe('nodular');
    expect(familiaDeMaterial('fundición, gris')).toBe('hierro_gris');
  });
});

describe('etiquetas y validación de familias', () => {
  it('cada familia tiene etiqueta y null es "Sin familia"', () => {
    for (const familia of FAMILIAS_MATERIAL) {
      expect(ETIQUETAS_FAMILIA[familia]).not.toBe('');
      expect(etiquetaDeFamilia(familia)).toBe(ETIQUETAS_FAMILIA[familia]);
      expect(esFamiliaMaterial(familia)).toBe(true);
    }
    expect(etiquetaDeFamilia(null)).toBe('Sin familia');
    expect(esFamiliaMaterial('bronce')).toBe(false);
    expect(esFamiliaMaterial(null)).toBe(false);
  });
});
