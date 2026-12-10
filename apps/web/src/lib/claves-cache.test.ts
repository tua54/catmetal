// @vitest-environment node
// v3.4 · G1 (H10): una clave de TanStack Query no puede servir a la vez a `useQuery` y a
// `useInfiniteQuery`: la caché guarda formas distintas (datos sueltos o `{ pages, pageParams }`) y la
// pantalla que llega segunda falla («Algo salió mal») hasta refrescar. Prueba estática sobre todo
// `apps/web/src`: resuelve cada `queryKey` a su forma (literales, fábricas `CLAVES_*` y parámetros)
// y exige que ninguna clave de una consulta infinita pueda coincidir con la de una consulta normal.

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const RAIZ = join(__dirname, '..');

function archivos(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const ruta = join(dir, e.name);
    if (e.isDirectory()) return archivos(ruta);
    return /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [ruta] : [];
  });
}

/** Elemento de una clave: un literal de texto, `*` (texto cualquiera) o `{Tipo}` (un objeto). */
type Elemento = string;
const CUALQUIERA = '*';

/** Divide por comas de primer nivel (fuera de paréntesis, corchetes y llaves). */
function partes(texto: string): string[] {
  const salida: string[] = [];
  let nivel = 0;
  let actual = '';
  for (const c of texto) {
    if ('([{'.includes(c)) nivel++;
    if (')]}'.includes(c)) nivel--;
    if (c === ',' && nivel === 0) {
      salida.push(actual.trim());
      actual = '';
    } else actual += c;
  }
  if (actual.trim() !== '') salida.push(actual.trim());
  return salida;
}

/** Contenido entre el corchete que abre en `inicio` y su pareja. */
function hastaCierre(texto: string, inicio: number, abre: string, cierra: string): string {
  let nivel = 0;
  for (let i = inicio; i < texto.length; i++) {
    if (texto[i] === abre) nivel++;
    if (texto[i] === cierra && --nivel === 0) return texto.slice(inicio + 1, i);
  }
  throw new Error(`Sin cierre de ${abre}`);
}

const fuentes = archivos(RAIZ).map((ruta) => ({
  ruta: relative(RAIZ, ruta).replaceAll('\\', '/'),
  // Sin comentarios de línea ni de bloque: pueden llevar comas y paréntesis sueltos.
  texto: readFileSync(ruta, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, ''),
}));

/** Fábricas de claves: `CLAVES_X.nombre` → forma (con los parámetros ya traducidos). */
const fabricas = new Map<string, Elemento[]>();
for (const { texto } of fuentes) {
  for (const m of texto.matchAll(/export const (CLAVES_\w+) = \{/g)) {
    const cuerpo = hastaCierre(texto, (m.index ?? 0) + m[0].length - 1, '{', '}');
    for (const p of partes(cuerpo)) {
      const def = /^(\w+):\s*(?:\(([^)]*)\)\s*=>\s*)?\[([\s\S]*)\]\s*as const$/.exec(p);
      if (!def?.[1] || def[3] === undefined) continue;
      const tipos = new Map<string, Elemento>();
      for (const param of partes(def[2] ?? '')) {
        const [nombre, resto = ''] = param.split(/[:=]/).map((s) => s.trim());
        const esTexto = resto === '' || /^(string( \| null)?|''|'[^']*')$/.test(resto);
        if (nombre) tipos.set(nombre, esTexto ? CUALQUIERA : `{${resto}}`);
      }
      fabricas.set(
        `${m[1]}.${def[1]}`,
        partes(def[3]).map((e) => {
          const lit = /^'([^']*)'$/.exec(e);
          return lit?.[1] ?? tipos.get(e) ?? CUALQUIERA;
        }),
      );
    }
  }
}

function forma(expresion: string): Elemento[] {
  const e = expresion.replace(/\s+as const$/, '').trim();
  const fabrica = /^(CLAVES_\w+\.\w+)(\(.*\))?$/s.exec(e);
  if (fabrica?.[1]) {
    const f = fabricas.get(fabrica[1]);
    if (!f) throw new Error(`Fábrica de claves desconocida: ${fabrica[1]}`);
    return f;
  }
  if (e.startsWith('[')) {
    return partes(hastaCierre(e, 0, '[', ']')).flatMap((el) => {
      if (el.startsWith('...')) return forma(el.slice(3));
      const lit = /^'([^']*)'$/.exec(el);
      return [lit?.[1] ?? CUALQUIERA];
    });
  }
  throw new Error(`Clave sin resolver: ${e}`);
}

interface Uso {
  donde: string;
  expresion: string;
  forma: Elemento[];
}

function usos(gancho: 'useQuery' | 'useInfiniteQuery'): Uso[] {
  const re = new RegExp(`\\b${gancho}(?:<[^>]*>)?\\(\\{`, 'g');
  return fuentes.flatMap(({ ruta, texto }) =>
    [...texto.matchAll(re)].map((m) => {
      const cuerpo = hastaCierre(texto, (m.index ?? 0) + m[0].length - 1, '{', '}');
      const clave = partes(cuerpo).find((p) => p.startsWith('queryKey:'));
      if (!clave) throw new Error(`${ruta}: ${gancho} sin queryKey`);
      const expresion = clave.slice('queryKey:'.length).trim();
      return { donde: ruta, expresion, forma: forma(expresion) };
    }),
  );
}

function puedenCoincidir(a: Elemento[], b: Elemento[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((x, i) => {
    const y = b[i] ?? '';
    if (x === CUALQUIERA || y === CUALQUIERA) {
      // Un texto cualquiera no coincide con un objeto de filtros.
      return !(x.startsWith('{') || y.startsWith('{'));
    }
    return x === y;
  });
}

describe('claves de caché (H10)', () => {
  const normales = usos('useQuery');
  const infinitas = usos('useInfiniteQuery');

  it('encuentra las consultas de la app (la prueba no está vacía)', () => {
    expect(normales.length).toBeGreaterThan(30);
    expect(infinitas.length).toBeGreaterThan(10);
    expect(fabricas.get('CLAVES_COMPRAS.lista')).toEqual(['compras', 'lista', '*', '*']);
  });

  it('detecta el choque de la v3.3 (Correcciones con CLAVES_COMPRAS.lista)', () => {
    expect(
      puedenCoincidir(forma("CLAVES_COMPRAS.lista('')"), forma('CLAVES_COMPRAS.lista(q, estado)')),
    ).toBe(true);
  });

  it('ninguna clave de useInfiniteQuery puede coincidir con una de useQuery', () => {
    const choques = infinitas.flatMap((inf) =>
      normales
        .filter((n) => puedenCoincidir(inf.forma, n.forma))
        .map((n) => `${inf.donde} (${inf.expresion}) ↔ ${n.donde} (${n.expresion})`),
    );
    expect(choques).toEqual([]);
  });
});
