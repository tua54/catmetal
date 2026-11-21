// Tipos de verificar-despliegue.mjs, para que la prueba del Worker (TypeScript) lo importe.

export const VERSION_CLIENTE_VERIFICACION: string;
export const RUTAS_V2_PROTEGIDAS: string[];
export interface ResultadoVerificacion {
  nombre: string;
  ok: boolean;
  detalle: string;
}
export function verificar(
  base: string,
  peticion?: (url: string, init?: RequestInit) => Promise<Response>,
  opciones?: { estaticos?: boolean },
): Promise<ResultadoVerificacion[]>;
