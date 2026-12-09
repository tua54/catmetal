// v2.2.1 · K1: E2E propios de la v2.2 (Chromium, por la interfaz): colada sin conexión, etapa de
// Ingeniería, informes solo del administrador (eficiencia, rechazos, CSV) y accesibilidad (axe) de
// las pantallas nuevas. La API prepara el escenario y comprueba el resultado en la base.

import { readFileSync } from 'node:fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import type { OrdenProduccion, Producto } from '../packages/shared/src/esquemas-produccion';
import { analizar } from './apoyo/axe';
import { esperarTodoSincronizado, pildora } from './apoyo/consumos';
import { cortarRed, restablecerRed } from './apoyo/red';
import { iniciarSesionPorUI } from './apoyo/ui';
import type { UsuarioSeed } from './apoyo/usuarios';
import {
  cifras,
  codigoUnico,
  crearActores,
  crearOrdenCompraApi,
  crearTipoNovedadApi,
  decidirApi,
  detalleOrdenApi,
  llamarApi,
  llamarApiOk,
  novedadesDeOrdenApi,
  paginaNueva,
  reportarApi,
  uuidV7,
} from './apoyo/v2';
import {
  abrirRegistroDeEtapa,
  buscarOrdenEnTablero,
  esperarServiceWorkerActivo,
} from './apoyo/v2-ui';
import { requiereEtapasCompletas } from './apoyo/modulo';

// Usa el tablero de planta y otras pantallas ocultas del supervisor (v3.3, H4).
requiereEtapasCompletas();

const SIN_ACCESO = { name: 'No tiene acceso a esta pantalla', level: 1 } as const;

interface ColadaApi {
  id: string;
  familia: string;
  bruto_kg: number;
  neto_kg: number;
  eficiencia_pct: number | null;
  ordenes: { order_id: string; codigo: string; piezas: number }[];
}

/** Producto de la familia Acero (1,5 kg por pieza) y orden de producción con la ruta dada. */
async function productoYOrden(
  request: APIRequestContext,
  coordinador: UsuarioSeed,
  cantidad: number,
  ruta: string,
  extra: Record<string, unknown> = {},
): Promise<{ producto: Producto; orden: OrdenProduccion }> {
  const producto = await llamarApiOk<Producto>(request, coordinador, 'POST', '/products', {
    codigo: codigoUnico('E2E-ACE'),
    cliente: 'CLI-E2E',
    descripcion: 'Camisa de acero E2E',
    material: 'Acero al carbono',
    familia: 'acero',
    peso_kg: 1.5,
  });
  const orden = await llamarApiOk<OrdenProduccion>(request, coordinador, 'POST', '/mfg-orders', {
    codigo: codigoUnico('E2E-OP'),
    product_id: producto.id,
    cantidad,
    fecha_entrega: '2027-12-31',
    ruta,
    ...extra,
  });
  return { producto, orden };
}

async function coladasDe(
  request: APIRequestContext,
  admin: UsuarioSeed,
  ordenId: string,
): Promise<ColadaApi[]> {
  const lista = await llamarApiOk<{ coladas: ColadaApi[] }>(
    request,
    admin,
    'GET',
    '/heats?limite=100',
  );
  return lista.coladas.filter((c) => c.ordenes.some((o) => o.order_id === ordenId));
}

/** Navega dentro de la app (sin recargar) a una ruta. */
async function irA(page: Page, ruta: string): Promise<void> {
  await page.evaluate((destino) => {
    window.history.pushState(null, '', destino);
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
  }, ruta);
  await expect(page).toHaveURL(new RegExp(`${ruta.replace(/[/.]/g, '\\$&')}$`));
}

test.describe('v2.2: colada sin conexión', () => {
  test('el supervisor registra una colada sin red; queda pendiente y llega sola al reconectar', async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const { supervisor, coordinador, admin } = await crearActores(request, 'Colada');
    const { orden } = await productoYOrden(request, coordinador, 200, 'fundicion');

    const sup = await paginaNueva(browser);
    const { page, contexto } = sup;
    await iniciarSesionPorUI(page, supervisor);
    await buscarOrdenEnTablero(page, orden.codigo);
    await esperarTodoSincronizado(page);
    await esperarServiceWorkerActivo(page);

    await cortarRed(contexto);
    await expect(pildora(page, /Sin conexión/)).toBeVisible();

    await page
      .getByRole('navigation', { name: 'Secciones del supervisor' })
      .getByRole('link', { name: 'Registrar colada' })
      .click();
    await expect(page.getByRole('heading', { name: 'Registrar colada', level: 1 })).toBeVisible();
    await page.getByLabel(/Familia de material/).selectOption({ label: 'Acero' });
    await page.getByLabel(/^Chatarra/).fill('100');
    await page.getByLabel(/^Retorno/).fill('50');
    await page.getByLabel(/^Aleaciones/).fill('20');
    await page.getByLabel('Buscar orden').fill(orden.codigo);
    await page.getByLabel(new RegExp(`^Piezas · ${orden.codigo}`)).fill('100');

    // Bruto 170 kg; neto 100 × 1,5 = 150 kg; eficiencia 150 ÷ 170 = 88,2 %.
    const resultado = page.locator('dl');
    await expect(resultado.getByText('170 kg').first()).toBeVisible();
    await expect(resultado.getByText('150 kg').first()).toBeVisible();
    await expect(resultado.getByText('88,2 %')).toBeVisible();
    await analizar(page, 'Supervisor · Registrar colada');

    await page.getByRole('button', { name: 'Guardar colada' }).click();
    await expect(page).toHaveURL(/\/supervisor$/);
    await expect(pildora(page, /Sin conexión.*por sincronizar/)).toBeVisible();
    expect(await coladasDe(request, admin, orden.id)).toHaveLength(0);

    await restablecerRed(contexto);
    await esperarTodoSincronizado(page);

    const coladas = await coladasDe(request, admin, orden.id);
    expect(coladas).toHaveLength(1);
    const colada = coladas[0]!;
    expect(colada.familia).toBe('acero');
    expect(colada.bruto_kg).toBe(170);
    expect(colada.neto_kg).toBe(150);
    expect(colada.eficiencia_pct).toBeCloseTo(88.235, 2);
    expect(colada.ordenes).toMatchObject([{ order_id: orden.id, piezas: 100 }]);
    await contexto.close();
  });
});

test.describe('v2.2: etapa de Ingeniería', () => {
  test('no termina sin plano, modelo y molde; al terminar pasa la cantidad completa a fundición', async ({
    browser,
    request,
  }) => {
    test.setTimeout(150_000);
    const { supervisor, coordinador, admin } = await crearActores(request, 'Ingenieria');
    const { orden } = await productoYOrden(request, coordinador, 60, 'ingenieria,fundicion');

    const sup = await paginaNueva(browser);
    const { page, contexto } = sup;
    await iniciarSesionPorUI(page, supervisor);
    await abrirRegistroDeEtapa(page, orden.codigo, 'Ingeniería');
    await page.getByRole('button', { name: 'Iniciar etapa' }).click();
    await expect(page.getByRole('switch', { name: /Plano listo/ })).toBeVisible();
    await analizar(page, 'Supervisor · Registrar Ingeniería');

    // Con solo el plano y el modelo marcados, terminar no está permitido.
    await page.getByRole('switch', { name: /Plano listo/ }).click();
    await page.getByRole('switch', { name: /Modelo listo/ }).click();
    const terminar = page.getByRole('button', { name: 'Terminar Ingeniería' });
    await expect(terminar).toHaveAttribute('aria-disabled', 'true');
    await expect(
      page.getByText('Para terminar marque el plano, el modelo y el molde.'),
    ).toBeAttached();
    // Queda enfocable pero inactivo (aria-disabled): el clic no hace nada.
    await terminar.click({ force: true });
    await expect(page).toHaveURL(/\/supervisor\/planta\//);
    await esperarTodoSincronizado(page);
    const antes = await detalleOrdenApi(request, admin, orden.id);
    expect(cifras(antes, 'fundicion')).toEqual([0, 0, 0, 0]);

    // Con los tres, termina y pasan las 60 piezas a fundición.
    await page.getByRole('switch', { name: /Molde listo/ }).click();
    await expect(terminar).not.toHaveAttribute('aria-disabled', 'true');
    await terminar.click();
    await expect(page).toHaveURL(/\/supervisor$/);
    await esperarTodoSincronizado(page);

    const despues = await detalleOrdenApi(request, admin, orden.id);
    expect(cifras(despues, 'fundicion')).toEqual([60, 0, 0, 60]);
    expect(despues.saldos.find((s) => s.etapa === 'ingenieria')!.estado).toBe('terminada');
    await contexto.close();
  });
});

test.describe('v2.2: informes solo del administrador', () => {
  test('el administrador ve eficiencia y rechazos y exporta CSV; coordinador y supervisor no entran', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const { supervisor, coordinador, admin } = await crearActores(request, 'Informes');
    const tipo = await crearTipoNovedadApi(request, supervisor, false);
    const { producto } = await productoYOrden(request, coordinador, 1, 'fundicion');
    const compra = await crearOrdenCompraApi(request, coordinador, {
      numero: codigoUnico('E2E-OC'),
      producto,
      descripcion: 'Camisas de acero',
      cantidad: 100,
    });
    const orden = await llamarApiOk<OrdenProduccion>(request, coordinador, 'POST', '/mfg-orders', {
      codigo: codigoUnico('E2E-OP'),
      product_id: producto.id,
      cantidad: 100,
      fecha_entrega: '2027-12-31',
      ruta: 'fundicion',
      purchase_order_id: compra.orden_compra.id,
    });
    // Colada de 170 kg con 100 piezas, y 10 piezas rechazadas aprobadas (15 kg).
    const colada = await llamarApi(request, supervisor, 'POST', '/heats', {
      id: uuidV7(),
      fecha_hora: new Date().toISOString(),
      familia: 'acero',
      chatarra_kg: 100,
      retorno_kg: 50,
      aleaciones_kg: 20,
      ordenes: [{ id: uuidV7(), order_id: orden.id, piezas: 100 }],
      client_created_at: new Date().toISOString(),
    });
    expect(colada.status()).toBe(201);
    expect(
      (
        await reportarApi(request, supervisor, orden.id, { etapa: 'fundicion', tipo: 'inicio' })
      ).ok(),
    ).toBe(true);
    const avance = await reportarApi(request, supervisor, orden.id, {
      etapa: 'fundicion',
      tipo: 'avance',
      buenas: 90,
      novedad: {
        id: uuidV7(),
        tipo_id: tipo.id,
        cantidad: 10,
        descripcion: 'Diez piezas con poros (E2E de informes).',
        fotos: [],
      },
    });
    expect(avance.status()).toBe(201);
    const novedad = (await novedadesDeOrdenApi(request, admin, orden.id))[0]!;
    await decidirApi(request, admin, novedad.id, novedad.version, { aprobar: true });

    // Administrador: eficiencia, rechazos por cliente, referencia y familia, CSV y coladas.
    const adm = await paginaNueva(browser);
    const { page } = adm;
    await iniciarSesionPorUI(page, admin);
    await page.getByRole('link', { name: 'Informes', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Informes', level: 1 })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Resumen del período' })).toBeVisible();
    await expect(page.getByText('Neto por familia de material')).toBeVisible();
    await analizar(page, 'Admin · Informes · Eficiencia de material');

    await page
      .getByRole('navigation', { name: 'Informes' })
      .getByRole('link', { name: 'Rechazos' })
      .click();
    await expect(page).toHaveURL(/\/admin\/informes\/rechazos$/);
    for (const titulo of ['Por cliente', 'Por referencia', 'Por familia de material']) {
      await expect(page.getByText(titulo, { exact: true }).first()).toBeVisible();
    }
    await expect(page.getByRole('table', { name: 'Rechazos por cliente' })).toContainText(
      'CLI-E2E',
    );
    await expect(page.getByRole('table', { name: 'Rechazos por referencia' })).toContainText(
      producto.codigo,
    );
    await analizar(page, 'Admin · Informes · Rechazos');

    const descarga = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Exportar CSV: por cliente' }).click();
    const archivo = await descarga;
    expect(archivo.suggestedFilename()).toMatch(/\.csv$/);
    expect(readFileSync(await archivo.path(), 'utf8')).toContain('CLI-E2E');

    await page
      .getByRole('navigation', { name: 'Informes' })
      .getByRole('link', { name: 'Coladas' })
      .click();
    await expect(page).toHaveURL(/\/admin\/informes\/coladas$/);
    await expect(page.getByText('Coladas del período', { exact: true }).first()).toBeVisible();
    await expect(page.getByText(orden.codigo).first()).toBeVisible();
    await analizar(page, 'Admin · Informes · Coladas');
    await adm.contexto.close();

    // Coordinador y supervisor: sin enlace, sin pantalla (UI) y 403 en el servidor (API).
    const coord = await paginaNueva(browser);
    await iniciarSesionPorUI(coord.page, coordinador);
    await expect(coord.page.getByRole('link', { name: 'Informes', exact: true })).toHaveCount(0);
    await irA(coord.page, '/admin/informes');
    await expect(coord.page.getByRole('heading', SIN_ACCESO)).toBeVisible();
    await coord.contexto.close();

    const sup = await paginaNueva(browser);
    await iniciarSesionPorUI(sup.page, supervisor);
    await expect(sup.page.getByRole('link', { name: 'Informes', exact: true })).toHaveCount(0);
    await irA(sup.page, '/admin/informes');
    await expect(sup.page.getByRole('heading', SIN_ACCESO)).toBeVisible();
    await sup.contexto.close();

    for (const usuario of [coordinador, supervisor]) {
      for (const ruta of [
        '/analytics/efficiency',
        '/analytics/rejections',
        '/analytics/export.csv?seccion=coladas',
        '/heats',
      ]) {
        const r = await llamarApi(request, usuario, 'GET', ruta);
        expect(r.status(), `${usuario.email} ${ruta}`).toBe(403);
      }
    }
  });
});

test.describe('v2.2.1: correcciones del administrador con los campos de la v2.2', () => {
  test('corrige los kg de una colada y el vínculo de la orden con la orden de compra por la pantalla guiada', async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const { supervisor, coordinador, admin } = await crearActores(request, 'Correccion');
    const { producto } = await productoYOrden(request, coordinador, 1, 'fundicion');
    const oc1 = await crearOrdenCompraApi(request, coordinador, {
      numero: codigoUnico('E2E-OCA'),
      producto,
      descripcion: 'Camisas A',
      cantidad: 100,
    });
    const oc2 = await crearOrdenCompraApi(request, coordinador, {
      numero: codigoUnico('E2E-OCB'),
      producto,
      descripcion: 'Camisas B',
      cantidad: 100,
    });
    const orden = await llamarApiOk<OrdenProduccion>(request, coordinador, 'POST', '/mfg-orders', {
      codigo: codigoUnico('E2E-OP'),
      product_id: producto.id,
      cantidad: 100,
      fecha_entrega: '2027-12-31',
      ruta: 'fundicion',
      purchase_order_id: oc1.orden_compra.id,
    });
    const registrada = await llamarApiOk<{ colada: ColadaApi }>(
      request,
      supervisor,
      'POST',
      '/heats',
      {
        id: uuidV7(),
        fecha_hora: new Date().toISOString(),
        familia: 'acero',
        chatarra_kg: 100,
        retorno_kg: 50,
        aleaciones_kg: 20,
        ordenes: [{ id: uuidV7(), order_id: orden.id, piezas: 100 }],
        client_created_at: new Date().toISOString(),
      },
    );
    const colada = registrada.colada;

    const adm = await paginaNueva(browser);
    const { page } = adm;
    await iniciarSesionPorUI(page, admin);
    await page.getByRole('link', { name: 'Correcciones', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Corregir un dato' })).toBeVisible();

    // 1. Colada: chatarra 100 → 105,5 kg (el bruto pasa de 170 a 175,5 kg).
    await page.getByRole('combobox', { name: 'Tipo de orden' }).selectOption('colada');
    const selectorColada = page.getByRole('combobox', { name: 'Colada', exact: true });
    await expect(selectorColada.locator(`option[value="${colada.id}"]`)).toBeAttached();
    await selectorColada.selectOption(colada.id);
    await page
      .getByRole('combobox', { name: 'Dato a corregir' })
      .selectOption({ label: 'Chatarra de la colada (100 kg)' });
    await expect(page.getByLabel('Valor actual')).toHaveValue('100');
    await page.getByLabel('Valor nuevo').fill('105,5');
    await page.getByLabel(/Motivo de la corrección/).fill('Error de báscula (E2E)');
    await analizar(page, 'Admin · Correcciones · Colada');
    await page.getByRole('button', { name: 'Registrar corrección' }).click();
    await expect(page.getByText('Corrección registrada')).toBeVisible();
    const corregida = (await coladasDe(request, admin, orden.id))[0]!;
    expect(corregida.bruto_kg).toBe(175.5);

    // 2. Orden de producción: cambia su orden de compra (cliente) de la A a la B.
    await page.getByRole('combobox', { name: 'Tipo de orden' }).selectOption('produccion');
    const selectorOrden = page.getByRole('combobox', { name: 'Orden', exact: true });
    await expect(selectorOrden.locator(`option[value="${orden.id}"]`)).toBeAttached();
    await selectorOrden.selectOption(orden.id);
    await page.getByRole('combobox', { name: 'Dato a corregir' }).selectOption({
      label: `Orden de compra (cliente) de la orden (${oc1.orden_compra.numero})`,
    });
    await expect(page.getByLabel('Valor actual')).toHaveValue(oc1.orden_compra.numero);
    await page
      .getByRole('combobox', { name: 'Valor nuevo' })
      .selectOption({ value: oc2.orden_compra.id });
    await page.getByLabel(/Motivo de la corrección/).fill('Cliente equivocado (E2E)');
    await page.getByRole('button', { name: 'Registrar corrección' }).click();
    await expect(page.getByText('Corrección registrada')).toBeVisible();
    const detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(detalle.orden.purchase_order_id).toBe(oc2.orden_compra.id);
    expect(detalle.correcciones.map((c) => c.campo)).toContain('purchase_order_id');
    await adm.contexto.close();
  });
});
