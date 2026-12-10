// v3.4: menús de los tres perfiles y la corrección de toda la colada (Chromium, --workers=1, con axe).
// H6 administrador · G7 coordinador · H7 la corrección la pide el supervisor (carga, piezas y
// observación) y el administrador solo aprueba. La API prepara los escenarios.

import { expect, test, type APIRequestContext, type Browser } from '@playwright/test';
import type { Producto } from '../packages/shared/src/esquemas-produccion';
import { analizar } from './apoyo/axe';
import { ETAPAS_COMPLETAS_ACTIVO } from './apoyo/modulo';
import { iniciarSesionPorUI } from './apoyo/ui';
import {
  codigoUnico,
  crearActores,
  llamarApi,
  llamarApiOk,
  paginaNueva,
  uuidV7,
  type ActoresV2,
} from './apoyo/v2';

async function productoClase(request: APIRequestContext, a: ActoresV2) {
  const p = await llamarApiOk<Producto>(request, a.coordinador, 'POST', '/products', {
    codigo: codigoUnico('E2E-V34'),
    cliente: 'CLI-E2E',
    descripcion: 'Pieza v3.4',
    material: 'Hierro gris',
    familia: 'hierro_gris',
    peso_kg: 2,
  });
  await llamarApiOk(request, a.coordinador, 'PUT', `/product-classes/${p.id}`, {
    familia: 'gris',
    clase: 'cl20',
  });
  return p;
}

async function coladaCerrada(request: APIRequestContext, a: ActoresV2, p: Producto) {
  const id = uuidV7();
  const item = uuidV7();
  await llamarApiOk(request, a.supervisor, 'POST', '/pours', {
    id,
    client_created_at: new Date().toISOString(),
    cuba: 'hierro_300',
    familia: 'gris',
    clase: 'cl20',
    cargas: [{ tipo: 'material', clave: 'chatarra_hr', cantidad: 300, unidad: 'kg' }],
    renglones: [{ id: item, product_id: p.id, buenas: 5, malas: 1 }],
  });
  await llamarApiOk(request, a.supervisor, 'POST', `/pours/${id}/close`, {});
  return { id, item };
}

async function pagina(browser: Browser, usuario: ActoresV2['admin']) {
  const p = await paginaNueva(browser);
  await iniciarSesionPorUI(p.page, usuario);
  return p;
}

test.describe('v3.4: menús y corrección de toda la colada', () => {
  test.skip(ETAPAS_COMPLETAS_ACTIVO, 'Con el interruptor de etapas aplican los menús completos');

  test('administrador: ocho secciones, Informes de inicio y cada pantalla sin fallas de axe', async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const a = await crearActores(request, 'Adm34');
    const ad = await pagina(browser, a.admin);
    const { page } = ad;
    const nav = page.getByRole('navigation', { name: 'Secciones de administración' });
    await expect(nav.getByRole('link')).toHaveText([
      'Informes',
      'Correcciones de coladas',
      'Coladas',
      'Devoluciones',
      'Órdenes de compra',
      'Historial',
      'Usuarios',
      'Configuración',
    ]);
    await expect(page.getByRole('heading', { name: 'Informes', level: 2 })).toBeVisible();
    await analizar(page, 'Admin v3.4 · Informes');
    for (const [enlace, titulo] of [
      ['Correcciones de coladas', 'Correcciones de coladas'],
      ['Coladas', 'Coladas'],
      ['Devoluciones', 'Devoluciones'],
      ['Órdenes de compra', 'Órdenes de compra'],
      ['Configuración', 'Configuración'],
    ] as const) {
      await nav.getByRole('link', { name: enlace, exact: true }).click();
      // Devoluciones repite el título en su tarjeta: basta el primero.
      await expect(page.getByRole('heading', { name: titulo, level: 2 }).first()).toBeVisible();
      await analizar(page, `Admin v3.4 · ${titulo}`);
    }
    // Las direcciones de la v2 llevan a Informes.
    await page.goto('/admin/novedades');
    await expect(page.getByRole('heading', { name: 'Informes', level: 2 })).toBeVisible();
    await ad.contexto.close();
  });

  test('coordinador: Tablero de inicio con el indicador del día y seis secciones', async ({
    browser,
    request,
  }) => {
    test.setTimeout(150_000);
    const a = await crearActores(request, 'Coo34');
    const c = await pagina(browser, a.coordinador);
    const { page } = c;
    const nav = page.getByRole('navigation', { name: 'Secciones del coordinador' });
    await expect(nav.getByRole('link')).toHaveText([
      'Tablero',
      'Órdenes de compra',
      'Requerimiento',
      'Aprobar coladas',
      'Devoluciones',
      'Productos',
    ]);
    await expect(page.getByRole('heading', { name: 'Tablero', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Indicador del día' })).toBeVisible();
    await analizar(page, 'Coordinador v3.4 · Tablero');
    await nav.getByRole('link', { name: 'Aprobar coladas' }).click();
    await expect(
      page.getByRole('heading', { name: 'Coladas por aprobar', level: 1 }),
    ).toBeVisible();
    await nav.getByRole('link', { name: 'Productos' }).click();
    await page.getByRole('link', { name: 'Productos sin clase' }).click();
    await expect(nav.getByRole('link', { name: 'Productos' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await analizar(page, 'Coordinador v3.4 · Productos sin clase');
    await page.goto('/coordinador/tablero');
    await expect(page.getByRole('heading', { name: 'Tablero', level: 1 })).toBeVisible();
    await c.contexto.close();
  });

  test('el supervisor corrige carga, piezas y observación; el administrador solo aprueba', async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const a = await crearActores(request, 'Cor34');
    const p = await productoClase(request, a);
    const pour = await coladaCerrada(request, a, p);
    // El servidor rechaza la solicitud del administrador (H7).
    const delAdmin = await llamarApi(request, a.admin, 'POST', `/pours/${pour.id}/corrections`, {
      id: uuidV7(),
      motivo: 'no le corresponde',
      renglones: [{ id: pour.item, product_id: p.id, buenas: 4, malas: 1 }],
    });
    expect(delAdmin.status()).toBe(403);

    const s = await pagina(browser, a.supervisor);
    await s.page.goto('/supervisor/coladas/cerradas');
    await expect(s.page.getByRole('heading', { name: 'Mis coladas', level: 1 })).toBeVisible();
    await s.page.getByRole('button', { name: 'Solicitar corrección' }).first().click();
    const kg = s.page.getByLabel(/chatarra HR/i).first();
    await kg.fill('280');
    await s.page.getByLabel(`Buenas de ${p.codigo}`).fill('4');
    await s.page.getByLabel('Observación de la colada').fill('Báscula descalibrada');
    await s.page.getByLabel(/motivo de la corrección/i).fill('Kilos y piezas mal anotados');
    await analizar(s.page, 'Supervisor v3.4 · Corrección de toda la colada');
    await s.page.getByRole('button', { name: 'Enviar corrección' }).click();
    await expect(s.page.getByText('Corrección solicitada')).toBeVisible();
    await s.contexto.close();

    const ad = await pagina(browser, a.admin);
    await ad.page
      .getByRole('navigation', { name: 'Secciones de administración' })
      .getByRole('link', { name: 'Correcciones de coladas' })
      .click();
    await expect(ad.page.getByRole('table', { name: 'Cambios de la carga' })).toBeVisible();
    await expect(ad.page.getByText(/Báscula descalibrada/)).toBeVisible();
    await expect(ad.page.getByRole('button', { name: 'Solicitar corrección' })).toHaveCount(0);
    await analizar(ad.page, 'Admin v3.4 · Corrección con carga y observación');
    await ad.page.getByRole('button', { name: 'Aprobar' }).first().click();
    await expect(ad.page.getByText(/No hay correcciones pendientes/)).toBeVisible();
    const detalle = await llamarApiOk<{
      observacion: string;
      renglones: { buenas: number }[];
      cargas: { clave: string; cantidad: number }[];
    }>(request, a.admin, 'GET', `/pours/${pour.id}`);
    expect(detalle.renglones[0]!.buenas).toBe(4);
    expect(detalle.observacion).toBe('Báscula descalibrada');
    expect(detalle.cargas.find((x) => x.clave === 'chatarra_hr')?.cantidad).toBe(280);
    await ad.contexto.close();
  });
});
