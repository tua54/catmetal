// Interacciones de las pantallas v2 (supervisor, coordinador y administrador) compartidas por los E2E.

import { expect, type Locator, type Page } from '@playwright/test';
import { RUTA_FOTO_CON_EXIF } from './consumos';

export type EtapaUI = 'Ingeniería' | 'Fundición' | 'Mecanizado' | 'Alistamiento';

// ---------------------------------------------------------------------------------------------
// Supervisor
// ---------------------------------------------------------------------------------------------

/** Toca «Actualizar tablero» y espera a que la descarga termine (el botón vuelve a estar libre). */
export async function actualizarTablero(page: Page): Promise<void> {
  const boton = page.getByRole('button', { name: 'Actualizar tablero' });
  await boton.click();
  await expect(boton).toBeEnabled();
}

/** Filtra el tablero por código de orden y espera la tarjeta de la orden. */
export async function buscarOrdenEnTablero(page: Page, codigo: string): Promise<void> {
  await page.getByLabel('Buscar orden').fill(codigo);
  await expect(page.getByRole('heading', { name: `Orden ${codigo}`, exact: true })).toBeVisible();
}

/** Abre «Registrar» de una etapa de la orden desde el tablero (sin recargar la página). */
export async function abrirRegistroDeEtapa(
  page: Page,
  codigo: string,
  etapa: EtapaUI,
): Promise<void> {
  await buscarOrdenEnTablero(page, codigo);
  await page
    .getByRole('link', { name: `Registrar etapa ${etapa} de la orden ${codigo}`, exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: `Registrar etapa · ${etapa} · ${codigo}`, level: 1 }),
  ).toBeVisible();
}

/** Inicia la etapa abierta en `RegistrarEtapaPage` y espera el formulario de entrega. */
export async function iniciarEtapaAbierta(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Iniciar etapa' }).click();
  await expect(page.getByRole('button', { name: 'Guardar reporte' })).toBeVisible();
}

export interface NovedadUI {
  /** Nombre del tipo, tal como lo lista el select. */
  tipo: string;
  piezas: string;
  descripcion: string;
  conFoto?: boolean;
}

/** Adjunta la foto del fixture y espera a que la app la recomprima. */
export async function adjuntarFoto(page: Page): Promise<void> {
  await page.locator('input[type="file"]').setInputFiles(RUTA_FOTO_CON_EXIF);
  await expect(page.getByText('1 foto adjunta')).toBeVisible({ timeout: 30_000 });
}

/** Llena los campos de una novedad de etapa (tipo, piezas, descripción y foto). */
export async function llenarNovedad(page: Page, novedad: NovedadUI): Promise<void> {
  await page.getByLabel('Tipo de novedad').selectOption({ label: novedad.tipo });
  await page.getByLabel('Piezas detenidas').fill(novedad.piezas);
  await page.getByLabel('Descripción').fill(novedad.descripcion);
  if (novedad.conFoto === true) {
    await adjuntarFoto(page);
  }
}

/**
 * Registra una entrega en `RegistrarEtapaPage` (etapa ya iniciada): piezas buenas, última entrega y
 * una novedad opcional. Termina al volver al tablero.
 */
export async function guardarEntrega(
  page: Page,
  datos: { buenas: string; fin?: boolean; novedad?: NovedadUI },
): Promise<void> {
  await page.getByLabel('Piezas buenas entregadas').fill(datos.buenas);
  if (datos.fin === true) {
    await page.getByRole('switch', { name: /Última entrega de esta etapa/ }).click();
  }
  if (datos.novedad !== undefined) {
    await page.getByRole('switch', { name: /¿Hay una novedad en esta entrega\?/ }).click();
    await llenarNovedad(page, datos.novedad);
  }
  await page.getByRole('button', { name: 'Guardar reporte' }).click();
}

// ---------------------------------------------------------------------------------------------
// Coordinador
// ---------------------------------------------------------------------------------------------

/** Crea un producto desde «Productos → Crear producto» (el coordinador ya inició sesión). */
export async function crearProductoPorUI(
  page: Page,
  datos: { codigo: string; cliente: string; descripcion: string; material: string; peso: string },
): Promise<void> {
  await page.getByRole('link', { name: 'Productos', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Productos', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Crear producto' }).click();
  const dialogo = page.getByRole('dialog', { name: 'Crear producto' });
  await expect(dialogo).toBeVisible();
  await dialogo.getByLabel('Código').fill(datos.codigo);
  await dialogo.getByLabel('Cliente').fill(datos.cliente);
  await dialogo.getByLabel('Descripción').fill(datos.descripcion);
  // Desde la v2.2 también existe "Familia de material": se apunta al campo de texto del material.
  await dialogo.getByRole('textbox', { name: /^Material/ }).fill(datos.material);
  await dialogo.getByLabel('Peso (kg)').fill(datos.peso);
  await dialogo.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialogo).toBeHidden();
  await expect(page.getByRole('listitem', { name: new RegExp(datos.codigo) })).toBeVisible();
}

/**
 * Crea una orden de producción desde «Órdenes de producción → Nueva orden» y devuelve su id (de la
 * URL del detalle al que lleva la pantalla).
 */
export async function crearOrdenPorUI(
  page: Page,
  datos: {
    productoCodigo: string;
    codigo: string;
    cantidad: string;
    fecha: string;
    /** Etiqueta de la ruta: «Fundición → Mecanizado → Alistamiento». */
    ruta: string;
  },
): Promise<string> {
  await page.getByRole('link', { name: 'Órdenes de producción', exact: true }).first().click();
  await page.getByRole('link', { name: 'Nueva orden' }).click();
  await expect(
    page.getByRole('heading', { name: 'Nueva orden de producción', level: 1 }),
  ).toBeVisible();
  const producto = page.getByRole('combobox', { name: /Producto/ });
  await producto.fill(datos.productoCodigo);
  await page.getByRole('option', { name: new RegExp(datos.productoCodigo) }).click();
  await page.getByLabel('Código / lote de la orden').fill(datos.codigo);
  await page.getByLabel('Cantidad (piezas)').fill(datos.cantidad);
  await page.getByLabel('Fecha de entrega').fill(datos.fecha);
  await page.getByRole('combobox', { name: /^Ruta/ }).selectOption({ label: datos.ruta });
  await page.getByRole('button', { name: 'Crear orden' }).click();
  await expect(page).toHaveURL(/\/coordinador\/produccion\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole('heading', { name: `Orden ${datos.codigo}`, level: 1 }),
  ).toBeVisible();
  return /\/coordinador\/produccion\/([0-9a-f-]{36})$/.exec(new URL(page.url()).pathname)![1]!;
}

/**
 * Abre el detalle de una orden desde la lista de órdenes del coordinador (busca por código, incluye
 * las cerradas y las subórdenes), navegando dentro de la app como lo haría el usuario.
 */
export async function abrirDetalleDeOrden(page: Page, codigo: string): Promise<void> {
  await page.getByRole('link', { name: 'Órdenes de producción', exact: true }).first().click();
  await expect(
    page.getByRole('heading', { name: 'Órdenes de producción', level: 1 }),
  ).toBeVisible();
  await page.getByLabel('Estado', { exact: true }).selectOption({ label: 'Todas' });
  await page.getByLabel('Buscar').fill(codigo);
  await page.getByRole('link', { name: `Ver detalle de la orden ${codigo}`, exact: true }).click();
  await expect(page.getByRole('heading', { name: `Orden ${codigo}`, level: 1 })).toBeVisible();
}

/** Diálogo «Registrar recepción» abierto desde el detalle de la orden. */
export async function abrirDialogoRecepcion(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Registrar recepción' }).click();
  const dialogo = page.getByRole('dialog', { name: 'Registrar recepción' });
  await expect(dialogo).toBeVisible();
  return dialogo;
}

// ---------------------------------------------------------------------------------------------
// Administrador
// ---------------------------------------------------------------------------------------------

/** Abre «Aprobaciones» desde la navegación del área del administrador. */
export async function abrirColaDeAprobacion(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Aprobaciones', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/novedades$/);
  await expect(
    page.getByRole('heading', { name: 'Novedades por aprobar', exact: true }),
  ).toBeVisible();
}

/** Fila de la cola de aprobación de una novedad (`<orden> · <tipo>`). */
export function filaDeNovedad(page: Page, codigoOrden: string, tipo: string): Locator {
  return page
    .getByRole('list', { name: 'Novedades', exact: true })
    .getByRole('listitem', { name: `${codigoOrden} · ${tipo}`, exact: true });
}

/**
 * Espera a que el service worker esté activo y controle la página: solo entonces el shell y los
 * chunks (p. ej. el compresor de fotos) están precacheados y la app funciona sin red.
 */
export async function esperarServiceWorkerActivo(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}
