// v3.5 · J2 (I4): el coordinador reparte una colada entre aprobar, reproceso y rechazo con el
// formulario (piezas y motivo) y recupera lo que quedó en reproceso. La API prepara el escenario y
// comprueba el resultado; las decisiones se toman por la interfaz.

import { expect, test } from '@playwright/test';
import type { Producto } from '../packages/shared/src/esquemas-produccion';
import { analizar } from './apoyo/axe';
import { iniciarSesionPorUI } from './apoyo/ui';
import { codigoUnico, crearActores, llamarApiOk, paginaNueva, uuidV7 } from './apoyo/v2';

interface Linea {
  id: string;
  cumplidas: number;
  unidades: number;
}

test.describe('v3.5: aprobar coladas', () => {
  test('aprobar una parte, mandar otra a reproceso, rechazar otra y recuperar el reproceso', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const { supervisor, coordinador } = await crearActores(request, 'Aprob35');
    // La base de las E2E se comparte entre corridas: la descripción única evita tocar coladas de otras.
    const descripcion = `Brida J2 ${uuidV7().slice(-8)}`;
    const producto = await llamarApiOk<Producto>(request, coordinador, 'POST', '/products', {
      codigo: codigoUnico('E2E-J2'),
      cliente: 'CLI-J2',
      descripcion,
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
          cliente: 'CLI-J2',
          product_id: producto.id,
          unidades: 30,
          fecha_entrega: '2099-01-01',
        },
      ],
    });
    const colada = uuidV7();
    await llamarApiOk(request, supervisor, 'POST', '/pours', {
      id: colada,
      client_created_at: new Date().toISOString(),
      cuba: 'acero_300',
      familia: 'aceros',
      clase: 'inox_304',
      cargas: [{ tipo: 'material', clave: 'chatarra_hr', cantidad: 100, unidad: 'kg' }],
      renglones: [{ id: uuidV7(), product_id: producto.id, buenas: 20, malas: 0 }],
    });
    await llamarApiOk(request, supervisor, 'POST', `/pours/${colada}/close`, {});

    const coord = await paginaNueva(browser);
    await iniciarSesionPorUI(coord.page, coordinador);
    await coord.page.goto('/coordinador/coladas-por-aprobar');
    await expect(
      coord.page.getByRole('heading', { name: 'Coladas por aprobar', level: 1 }),
    ).toBeVisible();
    await expect(coord.page.getByText(descripcion).first()).toBeVisible();
    await analizar(coord.page, 'Coordinador · Aprobar coladas (J2)');

    const decidir = async (boton: string, piezas: string, exito: string, motivo?: string) => {
      const tarjeta = coord.page
        .locator('li')
        .filter({ hasText: descripcion })
        .filter({ has: coord.page.getByRole('button', { name: boton }) })
        .last();
      await tarjeta.getByRole('button', { name: boton }).click();
      await coord.page.getByLabel(/^Piezas/).fill(piezas);
      if (motivo !== undefined) {
        await coord.page.getByLabel(/^Motivo/).fill(motivo);
      }
      await coord.page.getByRole('button', { name: 'Confirmar' }).click();
      await expect(coord.page.getByText(exito).first()).toBeVisible();
      await expect(coord.page.getByRole('dialog')).toBeHidden();
    };
    await decidir('Aprobar buenas', '10', 'Piezas aprobadas');
    await decidir('A reproceso', '6', 'Piezas enviadas a reproceso', 'Rebabas por esmerilar');
    await decidir('Rechazar', '4', 'Piezas rechazadas', 'Porosidad en la pieza');

    // Lo del reproceso aparece aparte y se recupera por la interfaz.
    await expect(coord.page.getByRole('heading', { name: 'Piezas en reproceso' })).toBeVisible();
    await decidir('Recuperar', '6', 'Piezas recuperadas y aprobadas');

    const lineas = await llamarApiOk<Linea[]>(request, coordinador, 'GET', '/req-lines');
    // 10 aprobadas + 6 recuperadas = 16 buenas contables; las 4 rechazadas no cuentan.
    expect(lineas.find((l) => l.id === lineaId)!.cumplidas).toBe(16);
    await coord.contexto.close();
  });
});
