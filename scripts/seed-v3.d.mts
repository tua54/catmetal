// Tipos de seed-v3.mjs, para que la prueba del Worker (TypeScript) lo importe.
export interface SeedV3 {
  sql: string;
  sentencias: string[];
}
export function construirSqlV3(ahora?: Date): SeedV3;
