// v3.3 (H4): menú simple del supervisor — Qué producir (inicio), Nueva colada y Mis coladas; las direcciones
// viejas redirigen; el botón Nueva colada lleva la familia del filtro (Chromium, con axe).

import { expect, test } from '@playwright/test';
import type { Producto } from '../packages/shared/src/esquemas-produccion';
import { analizar } from './apoyo/axe';
import { ETAPAS_COMPLETAS_ACTIVO } from './apoyo/modulo';
import { iniciarSesionPorUI } from './apoyo/ui';
import { codigoUnico, crearActores, llamarApiOk, paginaNueva, uuidV7 } from './apoyo/v2';

test.describe('v3.3: menú simple del supervisor', () => {
  test.skip(ETAPAS_COMPLETAS_ACTIVO, 'Con el menú completo el menú simple no aplica');

  test('inicio en Qué producir, tres enlaces, redirecciones y familia del filtro', async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000);
    const { supervisor, coordinador } = await crearActores(request, 'Menu33');
    const producto = await llamarApiOk<Producto>(request, coordinador, 'POST', '/products', {
      codigo: codigoUnico('E2E-V33'),
      cliente: 'CLI-E2E',
      descripcion: 'Camisa v3.3',
      material: 'Acero',
      familia: 'acero',
      peso_kg: 2,
    });
    await llamarApiOk(request, coordinador, 'PUT', `/product-classes/${producto.id}`, {
      familia: 'aceros',
      clase: 'inox_304',
    });
    await llamarApiOk(request, coordinador, 'POST', '/req-lines', {
      lineas: [
        {
          id: uuidV7(),
          prioridad: 1,
          cliente: 'CLI-E2E',
          product_id: producto.id,
          unidades: 10,
          fecha_entrega: '2099-01-01',
        },
      ],
    });

    const sup = await paginaNueva(browser);
    const { page } = sup;
    await iniciarSesionPorUI(page, supervisor);
    await expect(page).toHaveURL(/\/supervisor$/);
    await expect(page.getByRole('heading', { name: 'Qué producir', level: 1 })).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Secciones del supervisor' });
    await expect(nav.getByRole('link')).toHaveText(['Qué producir', 'Nueva colada', 'Mis coladas']);
    await analizar(page, 'Supervisor · Qué producir');

    await page.getByLabel('Familia').selectOption('aceros');
    await page.locator('a[href$="coladas/v3?familia=aceros"]').click();
    await expect(page.getByRole('heading', { name: 'Nueva colada', level: 1 })).toBeVisible();
    await expect(page.getByLabel('Familia')).toHaveValue('aceros');

    await nav.getByRole('link', { name: 'Mis coladas' }).click();
    await expect(page.getByRole('heading', { name: 'Mis coladas', level: 1 })).toBeVisible();
    await analizar(page, 'Supervisor · Mis coladas');

    for (const vieja of ['/supervisor/tipos-novedad', '/supervisor/coladas/nueva']) {
      await page.goto(vieja);
      await expect(
        page.getByRole('heading', { name: 'Qué producir', level: 1 }),
        vieja,
      ).toBeVisible();
    }
    await page.goto('/supervisor/coladas/cerradas');
    await expect(page.getByRole('heading', { name: 'Mis coladas', level: 1 })).toBeVisible();
    await sup.contexto.close();
  });
});
