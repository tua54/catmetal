// Interruptor del módulo de consumo de materia prima de la v1 (v2.1, A4, ADR 0044).
//
// El módulo está APAGADO por defecto: sus rutas de API (`/materials`, `/orders`, `/consumptions`,
// `/evidences`, `/validations` y `/reports`) responden 404 `MODULO_NO_DISPONIBLE`. No se borró
// nada: con la variable `MODULO_CONSUMO = "true"` en wrangler.jsonc el módulo vuelve a funcionar tal
// cual (sus pruebas lo activan). Debe coincidir con `VITE_MODULO_CONSUMO` de la PWA.

import type { MiddlewareHandler } from 'hono';
import { ErrorApi } from '../errores';
import type { AppEnv } from '../tipos';

/** `true` si el módulo de consumo está activo en este entorno. */
export function moduloConsumoActivo(env: { MODULO_CONSUMO?: string }): boolean {
  return env.MODULO_CONSUMO === 'true';
}

export const exigirModuloConsumo: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!moduloConsumoActivo(c.env)) {
    throw new ErrorApi('MODULO_NO_DISPONIBLE');
  }
  await next();
};

/** Prefijos de la API que pertenecen al módulo de consumo. */
export const PREFIJOS_MODULO_CONSUMO = [
  '/materials',
  '/orders',
  '/consumptions',
  '/evidences',
  '/validations',
  '/reports',
] as const;
