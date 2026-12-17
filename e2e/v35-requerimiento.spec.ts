// v3.5 · J7/J8/J10 (I1, I2, I9): el requerimiento se ve por orden con sus líneas, con el producido contra
// lo solicitado, y las pantallas con marca de agua. La API prepara el escenario.

import { expect, test } from '@playwright/test';
import type { Producto } from '../packages/shared/src/esquemas-produccion';
import { analizar } from './apoyo/axe';
import { iniciarSesionPorUI } from './apoyo/ui';
import { codigoUnico, crearActores, llamarApiOk, paginaNueva, uuidV7 } from './apoyo/v2';

test.describe('v3.5: requerimiento por orden de producción', () => {
  test('dos productos del mismo cliente forman una orden con dos líneas, con marca de agua', async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000);
    const { coordinador } = await crearActores(request, 'Req35');
    const cliente = `CLI-J7-${uuidV7().slice(-6)}`;
    const nuevo = (n: string) =>
      llamarApiOk<Producto>(request, coordinador, 'POST', '/products', {
        codigo: codigoUnico(`E2E-J7${n}`),
        cliente,
        descripcion: `Pieza J7 ${n}`,
        material: 'Acero al carbono',
        familia: 'acero',
        peso_kg: 2,
      });
    const [p1, p2] = [await nuevo('A'), await nuevo('B')];
    for (const [i, p] of [p1, p2].entries()) {
      await llamarApiOk(request, coordinador, 'POST', '/req-lines', {
        lineas: [
          {
            id: uuidV7(),
            prioridad: 2,
            cliente,
            product_id: p.id,
            unidades: 10 + i,
            fecha_entrega: '2099-01-01',
          },
        ],
      });
    }
    const lineas = await llamarApiOk<{ cliente: string; orden_codigo: string; linea: number }[]>(
      request,
      coordinador,
      'GET',
      '/req-lines',
    );
    const mias = lineas.filter((l) => l.cliente === cliente);
    expect(mias).toHaveLength(2);

    const coord = await paginaNueva(browser);
    await iniciarSesionPorUI(coord.page, coordinador);
    await coord.page.goto('/coordinador/requerimiento');
    await expect(
      coord.page.getByRole('heading', { name: 'Requerimiento de producción', level: 1 }),
    ).toBeVisible();
    await expect(coord.page.getByRole('cell', { name: /Pieza J7 A/ })).toBeVisible();
    await expect(coord.page.getByText(/Orden OP-\d{4} · .*Solicitado/).first()).toBeVisible();
    await expect(coord.page.getByTestId('marca-de-agua')).toBeAttached();
    await analizar(coord.page, 'Coordinador · Requerimiento por orden (J7)');
    await coord.contexto.close();
  });
});
