// v2.2 (B5, ADR 0050): para asignar piezas a una orden de compra, su PDF debe estar efectivamente
// subido. Las pruebas que asignan usan este PDF mínimo y válido (`%PDF-`, tamaño y sha256 reales) y
// lo suben con `PUT /purchase-orders/:id/pdf` justo después de crear la orden de compra.
import { exports } from 'cloudflare:workers';
import { expect } from 'vitest';
import { sha256Hex } from '../src/dominio/evidencias';
import { BASE, cabecerasCliente, ORIGEN } from './auth-helpers';

const BYTES = new TextEncoder().encode('%PDF-1.4\n% orden de compra de prueba\n%%EOF\n');

/** Bytes del PDF de prueba y sus metadatos tal como los declara `POST /purchase-orders`. */
export const PDF_PRUEBA = {
  bytes: BYTES,
  meta: { tamano_bytes: BYTES.byteLength, sha256: await sha256Hex(BYTES) },
} as const;

/** Sube el PDF de prueba a una orden de compra creada con `PDF_PRUEBA.meta`. */
export async function subirPdfPrueba(token: string, ordenCompraId: string): Promise<void> {
  const headers = cabecerasCliente({ Origin: ORIGEN });
  headers.set('Content-Type', 'application/pdf');
  headers.set('Authorization', `Bearer ${token}`);
  const r = await exports.default.fetch(
    new Request(`${BASE}/api/v1/purchase-orders/${ordenCompraId}/pdf`, {
      method: 'PUT',
      headers,
      body: PDF_PRUEBA.bytes,
    }),
  );
  expect(r.status).toBe(200);
}
