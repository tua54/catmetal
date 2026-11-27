// Tipos de seed-v2.mjs, para que la prueba del Worker (TypeScript) lo importe.

export const USUARIOS_SEED: {
  admin: string;
  coordinador: string;
  supervisor1: string;
  supervisor2: string;
};
export const BUCKET_LOCAL_EVIDENCIAS: string;
export interface SeedV2 {
  sql: string;
  sentencias: string[];
  conteos: Record<string, number>;
  ids: { ordenes: string[]; compra: string; compras: string[] };
  pdf: { bytes: Uint8Array; sha256: string; clave: string; claves: string[] };
  auditoria: number;
}
export function construirSqlV2(ahora?: Date): SeedV2;
