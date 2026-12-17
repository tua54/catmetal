// v3: la colada como centro (Chromium, por la interfaz). El supervisor registra una colada sin red;
// al reconectar llega sola; el coordinador aprueba las buenas y la línea del requerimiento se cumple
// sola (cascada). La API prepara el escenario y comprueba el resultado.

import { expect, test } from '@playwright/test';
import type { Producto } from '../packages/shared/src/esquemas-produccion';
import { analizar } from './apoyo/axe';
import { esperarTodoSincronizado, pildora } from './apoyo/consumos';
import { cortarRed, restablecerRed } from './apoyo/red';
import { iniciarSesionPorUI } from './apoyo/ui';
import { codigoUnico, crearActores, llamarApiOk, paginaNueva, uuidV7 } from './apoyo/v2';
import { esperarServiceWorkerActivo } from './apoyo/v2-ui';

interface Linea {
  id: string;
  cumplidas: number;
  unidades: number;
}

test.describe('v3: la colada y el requerimiento', () => {
  test('colada sin red, aprobación del coordinador y cumplimiento automático de la línea', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const { supervisor, coordinador } = await crearActores(request, 'Colada3');
    const producto = await llamarApiOk<Producto>(request, coordinador, 'POST', '/products', {
      codigo: codigoUnico('E2E-V3'),
      cliente: 'CLI-E2E',
      descripcion: 'Camisa de acero v3',
      material: 'Acero al carbono',
      familia: 'acero',
      peso_kg: 2,
    });
    await llamarApiOk(request, coordinador, 'PUT', `/product-classes/${producto.id}`, {
      familia: 'aceros',
      clase: 'inox_304',
    });
    const lineaId = uuidV7();
    await llamarApiOk(request, coordinador, 'POST', '/req-lines', {
      lineas: [
        {
          id: lineaId,
          prioridad: 1,
          cliente: 'CLI-E2E',
          product_id: producto.id,
          unidades: 10,
          fecha_entrega: '2099-01-01',
        },
      ],
    });

    const sup = await paginaNueva(browser);
    await iniciarSesionPorUI(sup.page, supervisor);
    await sup.page.goto('/supervisor/coladas/v3');
    await expect(sup.page.getByRole('heading', { name: 'Nueva colada', level: 1 })).toBeVisible();
    await esperarTodoSincronizado(sup.page);
    await esperarServiceWorkerActivo(sup.page);
    await cortarRed(sup.contexto);
    await expect(pildora(sup.page, /Sin conexión/)).toBeVisible();

    await sup.page.getByLabel('Cuba').selectOption('acero_300');
    await sup.page.getByLabel('Familia').selectOption('aceros');
    await sup.page.getByLabel('Clase').selectOption('inox_304');
    // v3.2: una fila fija por material de la familia (sin repetidos ni lista desplegable).
    await expect(sup.page.getByRole('textbox', { name: 'chatarra HR' })).toHaveCount(1);
    await expect(sup.page.getByRole('textbox', { name: 'grafito', exact: true })).toHaveCount(1);
    await expect(sup.page.getByRole('textbox', { name: 'chatarra CR' })).toHaveCount(0);
    await sup.page.getByRole('textbox', { name: 'chatarra HR' }).fill('100');
    await expect(sup.page.getByTestId('peso-bruto')).toContainText('100 kg');
    await sup.page.getByRole('textbox', { name: 'Termocuplas' }).fill('2');
    // v3.4 (H5-bis): la tabla «Qué se produjo» nombra los campos «Buenas de CÓDIGO» / «Malas de CÓDIGO».
    await sup.page.getByLabel(`Buenas de ${producto.codigo}`).fill('10');
    await sup.page.getByLabel(`Malas de ${producto.codigo}`).fill('1');
    await analizar(sup.page, 'Supervisor · Nueva colada');
    await sup.page.getByRole('button', { name: 'Guardar colada' }).click();
    await expect(sup.page).toHaveURL(/\/supervisor$/);
    await expect(pildora(sup.page, /Sin conexión.*por sincronizar/)).toBeVisible();

    await restablecerRed(sup.contexto);
    await esperarTodoSincronizado(sup.page);
    const pendientes = await llamarApiOk<{ renglones: { product_id: string }[] }[]>(
      request,
      coordinador,
      'GET',
      '/pours?aprobacion=pendiente',
    );
    expect(pendientes.some((p) => p.renglones.some((r) => r.product_id === producto.id))).toBe(
      true,
    );

    // El supervisor cierra la colada (ya en línea) y el coordinador decide por la interfaz.
    const pour = pendientes.find((p) =>
      p.renglones.some((r) => r.product_id === producto.id),
    ) as unknown as {
      id: string;
    };
    await llamarApiOk(request, supervisor, 'POST', `/pours/${pour.id}/close`, {});

    const coord = await paginaNueva(browser);
    await iniciarSesionPorUI(coord.page, coordinador);
    await coord.page.goto('/coordinador/coladas-por-aprobar');
    await expect(
      coord.page.getByRole('heading', { name: 'Coladas por aprobar', level: 1 }),
    ).toBeVisible();
    await analizar(coord.page, 'Coordinador · Coladas por aprobar');
    // v3.5 (J2): cada decisión se confirma en un formulario (piezas, y motivo si aplica).
    await coord.page.getByRole('button', { name: 'Aprobar buenas' }).first().click();
    await coord.page.getByRole('button', { name: 'Confirmar' }).click();
    await expect(coord.page.getByText('Piezas aprobadas').first()).toBeVisible();

    const lineas = await llamarApiOk<Linea[]>(request, coordinador, 'GET', '/req-lines');
    const linea = lineas.find((l) => l.id === lineaId)!;
    expect(linea.cumplidas).toBe(10);
    await sup.contexto.close();
    await coord.contexto.close();
  });
});
