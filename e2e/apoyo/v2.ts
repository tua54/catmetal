// Apoyo de los E2E de la v2 (producción por etapas): actores nuevos por prueba, datos preparados por
// API (productos, órdenes, reportes, recepciones, decisiones) y lectura del estado final desde el
// servidor. La UI se usa para lo esencial de cada flujo; la API (con tokens reales de login) prepara
// el escenario y verifica el resultado en la base.

import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Browser, BrowserContext, Page, APIRequestContext } from '@playwright/test';
import type {
  DetalleOrdenCompra,
  DetalleOrdenProduccion,
  ListaNovedadesEtapa,
  OrdenProduccion,
  Producto,
  SaldoEtapaApi,
  TipoNovedadEtapa,
} from '../../packages/shared/src/esquemas-produccion';
import { ORIGEN_E2E } from '../../scripts/e2e-config.mjs';
import { ENCABEZADOS_ORIGEN, uuidV7 } from './api';
import { codigoDeError, crearUsuarioPorApi, llamarApi, llamarApiOk, sesionDe } from './fase5';
import { RUTA_FOTO_CON_EXIF } from './consumos';
import type { UsuarioSeed } from './usuarios';

export { RUTA_FOTO_CON_EXIF, codigoDeError, llamarApi, llamarApiOk, uuidV7 };

/** Los tres actores de una prueba: usuarios nuevos (ningún correo del seed acumula inicios de sesión). */
export interface ActoresV2 {
  supervisor: UsuarioSeed;
  coordinador: UsuarioSeed;
  admin: UsuarioSeed;
}

export async function crearActores(
  request: APIRequestContext,
  etiqueta: string,
): Promise<ActoresV2> {
  const [supervisor, coordinador, admin] = await Promise.all([
    crearUsuarioPorApi(request, 'supervisor', etiqueta),
    crearUsuarioPorApi(request, 'coordinador_logistica', etiqueta),
    crearUsuarioPorApi(request, 'admin', etiqueta),
  ]);
  return { supervisor, coordinador, admin };
}

/** Código único (mayúsculas y sin espacios) para productos y órdenes de una prueba. */
export function codigoUnico(prefijo: string): string {
  return `${prefijo}-${randomBytes(4).toString('hex').toUpperCase()}`;
}

/** Contexto y página de un rol: mismas opciones que el proyecto (tablet horizontal, es-CO, Bogotá). */
export async function paginaNueva(
  browser: Browser,
): Promise<{ contexto: BrowserContext; page: Page }> {
  const contexto = await browser.newContext({
    baseURL: ORIGEN_E2E,
    viewport: { width: 1180, height: 820 },
    hasTouch: true,
    locale: 'es-CO',
    timezoneId: 'America/Bogota',
  });
  return { contexto, page: await contexto.newPage() };
}

// ---------------------------------------------------------------------------------------------
// Preparación por API
// ---------------------------------------------------------------------------------------------

export async function crearProductoApi(
  request: APIRequestContext,
  coordinador: UsuarioSeed,
  prefijo = 'E2E-PRD',
): Promise<Producto> {
  return await llamarApiOk<Producto>(request, coordinador, 'POST', '/products', {
    codigo: codigoUnico(prefijo),
    cliente: 'CLI-E2E',
    descripcion: 'Buje de bronce E2E',
    material: 'Bronce',
    peso_kg: 1.5,
  });
}

export async function crearOrdenApi(
  request: APIRequestContext,
  coordinador: UsuarioSeed,
  producto: Producto,
  cantidad: number,
  ruta: string,
  prefijo = 'E2E-OP',
): Promise<OrdenProduccion> {
  return await llamarApiOk<OrdenProduccion>(request, coordinador, 'POST', '/mfg-orders', {
    codigo: codigoUnico(prefijo),
    product_id: producto.id,
    cantidad,
    fecha_entrega: '2027-12-31',
    ruta,
  });
}

/** Tipo de novedad propio de la prueba (el supervisor los mantiene). */
export async function crearTipoNovedadApi(
  request: APIRequestContext,
  supervisor: UsuarioSeed,
  exigeFoto = false,
): Promise<TipoNovedadEtapa> {
  return await llamarApiOk<TipoNovedadEtapa>(request, supervisor, 'POST', '/incident-types', {
    nombre: codigoUnico('Poros'),
    exige_foto: exigeFoto,
  });
}

/** Reporte de etapa del supervisor (`inicio` o `avance`). Devuelve el estado HTTP y el cuerpo. */
export async function reportarApi(
  request: APIRequestContext,
  supervisor: UsuarioSeed,
  ordenId: string,
  cuerpo: Record<string, unknown>,
) {
  const respuesta = await llamarApi(request, supervisor, 'POST', `/mfg-orders/${ordenId}/reports`, {
    id: uuidV7(),
    client_created_at: new Date().toISOString(),
    ...cuerpo,
  });
  return respuesta;
}

/** Inicia la etapa y entrega `buenas` piezas (última entrega): la etapa siguiente ya puede arrancar. */
export async function producirApi(
  request: APIRequestContext,
  supervisor: UsuarioSeed,
  ordenId: string,
  etapa: string,
  buenas: number,
): Promise<void> {
  const inicio = await reportarApi(request, supervisor, ordenId, { etapa, tipo: 'inicio' });
  if (!inicio.ok()) {
    throw new Error(`inicio de ${etapa}: HTTP ${inicio.status()} ${await inicio.text()}`);
  }
  const avance = await reportarApi(request, supervisor, ordenId, {
    etapa,
    tipo: 'avance',
    buenas,
    fin: true,
  });
  if (!avance.ok()) {
    throw new Error(`avance de ${etapa}: HTTP ${avance.status()} ${await avance.text()}`);
  }
}

export async function recibirApi(
  request: APIRequestContext,
  coordinador: UsuarioSeed,
  ordenId: string,
  recibidas: number,
  extra: Record<string, unknown> = {},
) {
  return await llamarApi(request, coordinador, 'POST', `/mfg-orders/${ordenId}/receptions`, {
    id: uuidV7(),
    recibidas,
    client_created_at: new Date().toISOString(),
    ...extra,
  });
}

/** Foto de prueba (JPEG del fixture) con los metadatos que declara una novedad y sus bytes. */
export function fotoDeFixture(): {
  meta: { id: string; mime: 'image/jpeg'; tamano_bytes: number; sha256: string };
  bytes: Buffer;
} {
  const bytes = readFileSync(RUTA_FOTO_CON_EXIF);
  return {
    meta: {
      id: uuidV7(),
      mime: 'image/jpeg',
      tamano_bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    },
    bytes,
  };
}

/** PDF mínimo válido (firma `%PDF-`, una página en blanco y trailer) de unos 300 bytes. */
export function pdfMinimo(marca: string): Buffer {
  const cuerpo = [
    '%PDF-1.4',
    '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj',
    '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj',
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj',
    `% ${marca}`,
    'trailer<</Root 1 0 R/Size 4>>',
    '%%EOF',
    '',
  ].join('\n');
  return Buffer.from(cuerpo, 'latin1');
}

// ---------------------------------------------------------------------------------------------
// Lectura del estado en el servidor
// ---------------------------------------------------------------------------------------------

export async function detalleOrdenApi(
  request: APIRequestContext,
  usuario: UsuarioSeed,
  ordenId: string,
): Promise<DetalleOrdenProduccion> {
  return await llamarApiOk<DetalleOrdenProduccion>(
    request,
    usuario,
    'GET',
    `/mfg-orders/${ordenId}`,
  );
}

export function saldoDe(detalle: DetalleOrdenProduccion, etapa: string): SaldoEtapaApi {
  const saldo = detalle.saldos.find((s) => s.etapa === etapa);
  if (saldo === undefined) {
    throw new Error(`La orden ${detalle.orden.codigo} no tiene la etapa ${etapa} en su ruta.`);
  }
  return saldo;
}

/** Resumen `[entradas, buenas, detenidas, en_proceso]` de una etapa, para comparar de una vez. */
export function cifras(detalle: DetalleOrdenProduccion, etapa: string): number[] {
  const s = saldoDe(detalle, etapa);
  return [s.entradas, s.buenas, s.detenidas, s.en_proceso];
}

/** Novedades de una orden vistas por el administrador (cola filtrada por orden, todos los estados). */
export async function novedadesDeOrdenApi(
  request: APIRequestContext,
  admin: UsuarioSeed,
  ordenId: string,
): Promise<ListaNovedadesEtapa['novedades']> {
  const lista = await llamarApiOk<ListaNovedadesEtapa>(
    request,
    admin,
    'GET',
    `/stage-incidents?orden=${ordenId}&limite=100`,
  );
  return lista.novedades;
}

export async function detalleOrdenCompraApi(
  request: APIRequestContext,
  usuario: UsuarioSeed,
  id: string,
): Promise<DetalleOrdenCompra> {
  return await llamarApiOk<DetalleOrdenCompra>(request, usuario, 'GET', `/purchase-orders/${id}`);
}

/** Decide una novedad por API como administrador (aprobar o rechazar). */
export async function decidirApi(
  request: APIRequestContext,
  admin: UsuarioSeed,
  novedadId: string,
  version: number,
  decision: { aprobar: true; reponerDesdeInicio?: boolean } | { aprobar: false; motivo: string },
): Promise<{ estado: string; suborden_id: string | null }> {
  return await llamarApiOk(
    request,
    admin,
    'POST',
    `/stage-incidents/${novedadId}/${decision.aprobar ? 'approve' : 'reject'}`,
    decision.aprobar
      ? { version, reponer_desde_inicio: decision.reponerDesdeInicio ?? false }
      : { version, motivo: decision.motivo },
  );
}

/**
 * Crea una orden de compra de una línea por API; si se pasa `pdf`, declara sus metadatos y sube los
 * bytes (`PUT /purchase-orders/:id/pdf`) como lo haría el cliente.
 */
export async function crearOrdenCompraApi(
  request: APIRequestContext,
  coordinador: UsuarioSeed,
  datos: {
    numero: string;
    producto: Producto;
    descripcion: string;
    cantidad: number;
    pdf?: Buffer;
  },
): Promise<DetalleOrdenCompra> {
  const detalle = await llamarApiOk<DetalleOrdenCompra>(
    request,
    coordinador,
    'POST',
    '/purchase-orders',
    {
      numero: datos.numero,
      cliente: 'CLI-E2E',
      fecha: '2027-06-01',
      lineas: [
        { product_id: datos.producto.id, descripcion: datos.descripcion, cantidad: datos.cantidad },
      ],
      pdf:
        datos.pdf === undefined
          ? null
          : {
              tamano_bytes: datos.pdf.length,
              sha256: createHash('sha256').update(datos.pdf).digest('hex'),
            },
    },
  );
  if (datos.pdf !== undefined) {
    const sesion = await sesionDe(request, coordinador);
    const subida = await request.put(`/api/v1/purchase-orders/${detalle.orden_compra.id}/pdf`, {
      headers: {
        Authorization: `Bearer ${sesion.accessToken}`,
        'Content-Type': 'application/pdf',
        ...ENCABEZADOS_ORIGEN,
      },
      data: datos.pdf,
    });
    if (!subida.ok()) {
      throw new Error(`Subida del PDF: HTTP ${subida.status()} ${await subida.text()}`);
    }
  }
  return detalle;
}
