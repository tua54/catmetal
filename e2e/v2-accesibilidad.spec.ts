// F7.2: accesibilidad automatizada (axe-core, WCAG 2.1 AA) de las pantallas nuevas de la v2: tablero y
// registro de etapa del supervisor, tablero general, cola de aprobación y correcciones del
// administrador, órdenes de producción (lista, nueva y detalle), importación de productos, orden de
// compra con asignación e indicadores. Chromium. Mismos criterios que e2e/accesibilidad.spec.ts.

import { expect, test } from '@playwright/test';
import { analizar } from './apoyo/axe';
import { iniciarSesionPorUI } from './apoyo/ui';
import {
  codigoUnico,
  crearActores,
  crearOrdenApi,
  crearOrdenCompraApi,
  crearProductoApi,
  crearTipoNovedadApi,
  decidirApi,
  llamarApiOk,
  novedadesDeOrdenApi,
  paginaNueva,
  pdfMinimo,
  recibirApi,
  reportarApi,
  uuidV7,
} from './apoyo/v2';
import {
  abrirDetalleDeOrden,
  abrirRegistroDeEtapa,
  buscarOrdenEnTablero,
  iniciarEtapaAbierta,
} from './apoyo/v2-ui';
import { join } from 'node:path';
import { ETAPAS_COMPLETAS_ACTIVO } from './apoyo/modulo';

const CSV = join(
  import.meta.dirname,
  '..',
  'docs',
  'referencia',
  'v2',
  'muestras',
  'productos-muestra.csv',
);

test.describe('Accesibilidad v2 (axe, WCAG 2.1 AA)', () => {
  test('supervisor: tablero de planta, registrar etapa y novedad', async ({ browser, request }) => {
    test.skip(!ETAPAS_COMPLETAS_ACTIVO, 'Tablero de planta oculto por defecto (v3.3, H4)');
    test.setTimeout(150_000);
    const { supervisor, coordinador } = await crearActores(request, 'AxeSup');
    await crearTipoNovedadApi(request, supervisor, true);
    const producto = await crearProductoApi(request, coordinador);
    const orden = await crearOrdenApi(request, coordinador, producto, 200, 'fundicion,mecanizado');
    const sup = await paginaNueva(browser);
    const { page } = sup;
    await iniciarSesionPorUI(page, supervisor);
    await buscarOrdenEnTablero(page, orden.codigo);
    await analizar(page, 'Supervisor · Tablero de planta');

    await abrirRegistroDeEtapa(page, orden.codigo, 'Fundición');
    await analizar(page, 'Supervisor · Registrar etapa (sin iniciar)');
    await iniciarEtapaAbierta(page);
    await analizar(page, 'Supervisor · Registrar etapa (en proceso)');
    await page.getByRole('switch', { name: /¿Hay una novedad en esta entrega\?/ }).click();
    await expect(page.getByLabel('Tipo de novedad')).toBeVisible();
    await analizar(page, 'Supervisor · Registrar etapa (con novedad abierta)');
    await page.getByRole('link', { name: 'Registrar solo una novedad' }).click();
    await expect(page.getByRole('heading', { name: /^Novedad · / })).toBeVisible();
    await analizar(page, 'Supervisor · Novedad de etapa');
    await sup.contexto.close();
  });

  test('administrador: tablero general, cola de aprobación, correcciones e historial', async ({
    browser,
    request,
  }) => {
    // v3.4 (H6): Tablero general, Aprobaciones y Correcciones de órdenes quedan tras el interruptor; el
    // menú nuevo del administrador se analiza en v34-menus.spec.ts.
    test.skip(
      !ETAPAS_COMPLETAS_ACTIVO,
      'Pantallas de la v2 del administrador ocultas por defecto (v3.4, H6)',
    );
    test.setTimeout(150_000);
    const { supervisor, coordinador, admin } = await crearActores(request, 'AxeAdm');
    const tipo = await crearTipoNovedadApi(request, supervisor, false);
    const producto = await crearProductoApi(request, coordinador);
    const orden = await crearOrdenApi(request, coordinador, producto, 100, 'fundicion');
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
        descripcion: 'Diez piezas con porosidad (prueba E2E de accesibilidad).',
        fotos: [],
      },
    });
    expect(avance.status()).toBe(201);

    const adm = await paginaNueva(browser);
    const { page } = adm;
    await iniciarSesionPorUI(page, admin);
    await expect(page.getByRole('heading', { name: 'Tablero general', level: 2 })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Órdenes abiertas en planta' })).toBeVisible();
    await analizar(page, 'Admin · Tablero general');

    await page.getByRole('link', { name: 'Aprobaciones', exact: true }).click();
    await expect(page.getByRole('list', { name: 'Novedades', exact: true })).toBeVisible();
    await analizar(page, 'Admin · Cola de aprobación');
    await page
      .getByRole('list', { name: 'Novedades', exact: true })
      .getByRole('listitem', { name: `${orden.codigo} · ${tipo.nombre}`, exact: true })
      .getByRole('button', { name: 'Rechazar' })
      .click();
    await expect(page.getByRole('dialog', { name: 'Rechazar novedad' })).toBeVisible();
    await analizar(page, 'Admin · Diálogo Rechazar novedad');
    await page
      .getByRole('dialog', { name: 'Rechazar novedad' })
      .getByRole('button', { name: 'Cancelar' })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page
      .getByRole('list', { name: 'Novedades', exact: true })
      .getByRole('listitem', { name: `${orden.codigo} · ${tipo.nombre}`, exact: true })
      .getByRole('button', { name: 'Aprobar' })
      .click();
    await expect(page.getByRole('dialog', { name: 'Aprobar novedad' })).toBeVisible();
    await analizar(page, 'Admin · Diálogo Aprobar novedad');
    await page
      .getByRole('dialog', { name: 'Aprobar novedad' })
      .getByRole('button', { name: 'Cancelar' })
      .click();

    await page.getByRole('link', { name: 'Correcciones', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Corregir un dato' })).toBeVisible();
    await page
      .getByRole('combobox', { name: 'Orden', exact: true })
      .selectOption({ label: orden.codigo });
    await page
      .getByRole('combobox', { name: 'Dato a corregir' })
      .selectOption({ label: 'Cantidad de la orden' });
    await expect(page.getByLabel('Valor actual')).toHaveValue('100');
    await analizar(page, 'Admin · Correcciones');

    await page.getByRole('link', { name: 'Historial', exact: true }).click();
    await expect(page.getByRole('list', { name: 'Historial de acciones' })).toBeVisible();
    await analizar(page, 'Admin · Historial');

    await adm.contexto.close();
  });

  test('coordinador: órdenes de producción, nueva orden, detalle, importación y compras (sin indicadores)', async ({
    browser,
    request,
  }) => {
    // v3.4 (G7): las órdenes de producción y el tablero de etapas de la v2 quedan tras el interruptor; el
    // menú nuevo del coordinador se analiza en v34-menus.spec.ts.
    test.skip(
      !ETAPAS_COMPLETAS_ACTIVO,
      'Pantallas de la v2 del coordinador ocultas por defecto (v3.4, G7)',
    );
    test.setTimeout(240_000);
    const { supervisor, coordinador, admin } = await crearActores(request, 'AxeCoord');
    const tipo = await crearTipoNovedadApi(request, supervisor, false);
    const producto = await crearProductoApi(request, coordinador);
    const orden = await crearOrdenApi(request, coordinador, producto, 100, 'fundicion');
    // Orden con reportes, una novedad aprobada (suborden), recepción y asignación para que las
    // pantallas se analicen con datos.
    expect(
      (
        await reportarApi(request, supervisor, orden.id, { etapa: 'fundicion', tipo: 'inicio' })
      ).ok(),
    ).toBe(true);
    const avance = await reportarApi(request, supervisor, orden.id, {
      etapa: 'fundicion',
      tipo: 'avance',
      buenas: 90,
      fin: true,
      novedad: {
        id: uuidV7(),
        tipo_id: tipo.id,
        cantidad: 10,
        descripcion: 'Diez piezas con porosidad (prueba E2E de accesibilidad).',
        fotos: [],
      },
    });
    expect(avance.status()).toBe(201);
    const [novedad] = await novedadesDeOrdenApi(request, admin, orden.id);
    await decidirApi(request, admin, novedad!.id, novedad!.version, { aprobar: true });
    expect((await recibirApi(request, coordinador, orden.id, 90, { fin: true })).status()).toBe(
      201,
    );
    const numero = codigoUnico('OC-AXE');
    const oc = await crearOrdenCompraApi(request, coordinador, {
      numero,
      producto,
      descripcion: 'Buje de bronce E2E (línea)',
      cantidad: 100,
      pdf: pdfMinimo(numero),
    });
    await llamarApiOk(request, coordinador, 'POST', '/allocations', {
      line_id: oc.lineas[0]!.id,
      order_id: orden.id,
      cantidad: 30,
    });

    const coord = await paginaNueva(browser);
    const { page } = coord;
    await iniciarSesionPorUI(page, coordinador);
    await expect(
      page.getByRole('heading', { name: 'Órdenes de producción', level: 1 }),
    ).toBeVisible();
    await page.getByLabel('Buscar').fill(orden.codigo);
    await expect(page.getByRole('list', { name: 'Órdenes de producción' })).toBeVisible();
    await expect(
      page.getByRole('link', { name: `Ver detalle de la orden ${orden.codigo}`, exact: true }),
    ).toBeVisible();
    await analizar(page, 'Coordinador · Órdenes de producción');

    await page.getByRole('link', { name: 'Nueva orden' }).click();
    await expect(
      page.getByRole('heading', { name: 'Nueva orden de producción', level: 1 }),
    ).toBeVisible();
    await analizar(page, 'Coordinador · Nueva orden de producción');

    await abrirDetalleDeOrden(page, orden.codigo);
    await expect(page.getByRole('list', { name: 'Subórdenes' })).toBeVisible();
    await analizar(page, 'Coordinador · Detalle de la orden');
    await page.getByRole('button', { name: 'Registrar recepción' }).click();
    await expect(page.getByRole('dialog', { name: 'Registrar recepción' })).toBeVisible();
    await analizar(page, 'Coordinador · Diálogo Registrar recepción');
    await page
      .getByRole('dialog', { name: 'Registrar recepción' })
      .getByRole('button', { name: 'Cancelar' })
      .click();

    await page.getByRole('link', { name: 'Tablero de etapas y rechazos', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Tablero de etapas y rechazos', level: 1 }),
    ).toBeVisible();
    await analizar(page, 'Coordinador · Tablero de etapas y rechazos');

    await page.getByRole('link', { name: 'Productos', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Productos', level: 1 })).toBeVisible();
    await analizar(page, 'Coordinador · Productos');
    await page.getByRole('link', { name: 'Importar desde Excel o CSV' }).click();
    await expect(page.getByRole('heading', { name: 'Importar productos', level: 1 })).toBeVisible();
    await analizar(page, 'Coordinador · Importar productos (elegir archivo)');
    await page.getByLabel('Archivo de productos (.xlsx o .csv)').setInputFiles(CSV);
    await expect(page.getByRole('heading', { name: 'Vista previa' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Filas de la importación' })).toBeVisible();
    await analizar(page, 'Coordinador · Importar productos (vista previa)');

    await page.getByRole('link', { name: 'Órdenes de compra', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Órdenes de compra', level: 1 })).toBeVisible();
    await page.getByLabel('Buscar').fill(numero);
    await expect(
      page.getByRole('link', { name: `Ver detalle de la orden de compra ${numero}` }),
    ).toBeVisible();
    await analizar(page, 'Coordinador · Órdenes de compra');
    await page.getByRole('link', { name: `Ver detalle de la orden de compra ${numero}` }).click();
    await expect(
      page.getByRole('heading', { name: `Orden de compra ${numero}`, level: 1 }),
    ).toBeVisible();
    await expect(page.getByText('30 de 100 und asignadas')).toBeVisible();
    await analizar(page, 'Coordinador · Orden de compra con asignaciones');
    await page
      .getByRole('button', { name: 'Asignar piezas de la línea: Buje de bronce E2E (línea)' })
      .click();
    const dialogo = page.getByRole('dialog', { name: /Asignar piezas/ });
    await dialogo.getByLabel('Orden de producción').selectOption({ label: orden.codigo });
    await expect(dialogo.getByText('Recibidas:')).toContainText('90');
    await analizar(page, 'Coordinador · Diálogo Asignar piezas');
    await dialogo.getByRole('button', { name: 'Cancelar' }).click();

    // v2.2 · B4 (ADR 0049): los informes e indicadores son solo del administrador; el coordinador
    // ya no tiene el enlace.
    await expect(page.getByRole('link', { name: 'Indicadores', exact: true })).toHaveCount(0);
    await coord.contexto.close();
  });
});
