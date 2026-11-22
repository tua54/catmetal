// E-08 (revisión de esquema F1.5): los triggers de conservación consultan la vista `stage_balance`
// por orden en cada escritura. Si SQLite la evaluara recorriendo todas las órdenes, cada reporte
// costaría O(órdenes). Esta prueba fija que la consulta busca la orden por su clave primaria y las
// subconsultas por sus índices (nada de recorridos completos de tablas grandes).
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

async function plan(sql: string, ...valores: unknown[]): Promise<string[]> {
  const { results } = await env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`)
    .bind(...valores)
    .all<{ detail: string }>();
  return results.map((fila) => fila.detail);
}

describe('plan de consulta de stage_balance', () => {
  it('la comprobación de conservación busca la orden por clave primaria y no recorre las tablas de eventos', async () => {
    const detalle = await plan(
      'SELECT 1 FROM stage_balance AS b WHERE b.order_id = ? AND b.en_proceso < 0',
      'x',
    );
    const texto = detalle.join('\n');
    // La orden se localiza por PK (o por el índice de su id), nunca con un SCAN de `mfg_orders`.
    expect(texto).toMatch(
      /SEARCH o USING (INTEGER PRIMARY KEY|INDEX sqlite_autoindex_mfg_orders_1|COVERING INDEX)/,
    );
    expect(texto).not.toMatch(/SCAN o\b/);
    // Las sumas de eventos usan sus índices por (orden, etapa) y por orden.
    expect(texto).not.toMatch(/SCAN (r|i)\b(?! USING)/);
  });

  it('la consulta por etapa (reporte) también parte de la orden', async () => {
    const texto = (
      await plan(
        'SELECT b.entradas FROM stage_balance AS b WHERE b.order_id = ? AND b.etapa = ?',
        'x',
        'fundicion',
      )
    ).join('\n');
    expect(texto).not.toMatch(/SCAN o\b/);
  });
});
