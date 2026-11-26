// PDF de una orden de compra en R2 (v2, ADR 0037, 0038 AR-13): tipo por magic bytes (`%PDF-`), no
// solo por la cabecera; tamaño y sha256 iguales a los declarados al crear la orden. No se lee ni se
// interpreta su contenido (fuera de alcance). B4: el Worker nunca borra objetos de R2.

import { nuevaMarca, porMarca, sentenciaAuditoriaCondicional } from '../auditoria/auditar';
import { ErrorApi } from '../errores';
import type { Contexto } from './contexto';
import { sha256Hex } from './evidencias';
import type { PlanDeEscritura } from './plan';

const FIRMA_PDF = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // "%PDF-"

export function esPdf(bytes: Uint8Array): boolean {
  return FIRMA_PDF.every((byte, i) => bytes[i] === byte);
}

/** Valida el archivo contra lo declarado y devuelve su sha256. */
export async function validarPdf(
  declarado: { sha256: string; tamano_bytes: number },
  bytes: Uint8Array,
  contentType: string | null,
): Promise<string> {
  if (contentType !== 'application/pdf' || !esPdf(bytes)) {
    throw new ErrorApi('EVIDENCIA_TIPO_INVALIDO', { mime_declarado: 'application/pdf' });
  }
  if (bytes.byteLength !== declarado.tamano_bytes) {
    throw new ErrorApi('VALIDACION', [
      { campo: 'tamano_bytes', mensaje: 'El tamaño del PDF no coincide con el declarado.' },
    ]);
  }
  const sha256 = await sha256Hex(bytes);
  if (sha256 !== declarado.sha256) {
    throw new ErrorApi('VALIDACION', [
      { campo: 'sha256', mensaje: 'El contenido del PDF no coincide con el sha256 declarado.' },
    ]);
  }
  return sha256;
}

interface OrdenCompraConPdf {
  id: string;
  numero: string;
  cliente: string;
  fecha: string;
  fecha_envio: string | null;
  observaciones: string | null;
  creada_por: string;
  pdf_tamano_bytes: number | null;
  pdf_sha256: string | null;
  pdf_subido: number;
  pdf_subido_at: string | null;
  estado: 'abierta' | 'parcial' | 'cerrada';
  cerrada_at: string | null;
  created_at: string;
  updated_at: string;
}

/** Marca el PDF como subido (guarda `pdf_subido = 0`) con su auditoría condicionada a la marca. */
export function planMarcarPdfSubido(
  ctx: Contexto,
  orden: OrdenCompraConPdf,
): PlanDeEscritura<
  Omit<OrdenCompraConPdf, 'pdf_subido'> & { pdf_subido: boolean; falta_pdf: boolean }
> {
  const marca = nuevaMarca();
  const aplicada = porMarca('purchase_orders', { id: orden.id }, marca);
  const { pdf_subido: _antes, ...resto } = orden;
  void _antes;
  const despues = {
    ...resto,
    pdf_subido: true,
    pdf_subido_at: ctx.ahora,
    updated_at: ctx.ahora,
    falta_pdf: false,
  };
  return {
    sentencias: [
      ctx.db
        .prepare(
          `UPDATE purchase_orders SET pdf_subido = 1, pdf_subido_at = ?, updated_at = ?,
             escritura_id = ?
           WHERE id = ? AND pdf_subido = 0 AND pdf_storage_key IS NOT NULL`,
        )
        .bind(ctx.ahora, ctx.ahora, marca, orden.id),
      sentenciaAuditoriaCondicional(
        ctx.db,
        {
          entidad: 'purchase_orders',
          entidad_id: orden.id,
          accion: 'orden_compra.pdf_subido',
          actor_id: ctx.actor.id,
          device_id: ctx.deviceId,
          antes: { pdf_subido: false },
          despues: { pdf_subido: true, pdf_subido_at: ctx.ahora },
          server_at: ctx.ahora,
          alerta_reloj: ctx.alertaReloj,
        },
        aplicada,
      ),
    ],
    principal: { indice: 0, cambiosEsperados: 1 },
    aplicada,
    respuesta: despues,
    siNoAplica: new ErrorApi('EVIDENCIA_YA_SUBIDA'),
  };
}
