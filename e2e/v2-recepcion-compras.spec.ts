// F7.2, escenarios 6 y 7: recepción con diferencia declarada como novedad (con foto) y asignación de
// piezas recibidas a órdenes de compra con PDF.

import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { iniciarSesionPorUI } from './apoyo/ui';
import {
  cifras,
  codigoDeError,
  codigoUnico,
  crearActores,
  crearOrdenApi,
  crearOrdenCompraApi,
  crearProductoApi,
  detalleOrdenApi,
  detalleOrdenCompraApi,
  llamarApi,
  llamarApiOk,
  novedadesDeOrdenApi,
  paginaNueva,
  pdfMinimo,
  producirApi,
  recibirApi,
} from './apoyo/v2';
import {
  abrirColaDeAprobacion,
  abrirDetalleDeOrden,
  abrirDialogoRecepcion,
  adjuntarFoto,
  filaDeNovedad,
} from './apoyo/v2-ui';
import { ETAPAS_COMPLETAS_ACTIVO } from './apoyo/modulo';

const NOMBRE_TIPO_DIFERENCIA = 'Diferencia en recepción';
const DESCRIPCION_LINEA = 'Buje de bronce E2E (línea)';

test.describe('v2: recepción con diferencia y órdenes de compra', () => {
  test('recepción con diferencia: novedad del sistema con foto; al aprobarla nace la suborden con la ruta completa de la raíz', async ({
    browser,
    request,
  }) => {
    // v3.4 (G7, H6): el detalle de la orden de producción y Aprobaciones de la v2 quedan tras el interruptor.
    test.skip(!ETAPAS_COMPLETAS_ACTIVO, 'Pantallas de la v2 ocultas por defecto (v3.4)');
    test.setTimeout(180_000);
    const { supervisor, coordinador, admin } = await crearActores(request, 'Diferencia');
    const producto = await crearProductoApi(request, coordinador);
    const orden = await crearOrdenApi(
      request,
      coordinador,
      producto,
      100,
      'mecanizado,alistamiento',
    );
    await producirApi(request, supervisor, orden.id, 'mecanizado', 100);
    await producirApi(request, supervisor, orden.id, 'alistamiento', 100);
    let detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(cifras(detalle, 'recepcion')).toEqual([100, 0, 0, 100]);

    // El coordinador recibe 90 y declara 10 faltantes como «Diferencia en recepción», con foto.
    const coord = await paginaNueva(browser);
    await iniciarSesionPorUI(coord.page, coordinador);
    await abrirDetalleDeOrden(coord.page, orden.codigo);
    const dialogo = await abrirDialogoRecepcion(coord.page);
    await dialogo.getByLabel('Piezas recibidas').fill('90');
    await dialogo.getByRole('switch', { name: /Declarar una diferencia como novedad/ }).click();
    await expect(dialogo.getByText(NOMBRE_TIPO_DIFERENCIA)).toBeVisible();
    await dialogo.getByLabel('Piezas faltantes').fill('10');
    await dialogo
      .getByLabel('Descripción')
      .fill('Llegaron 90 de 100: faltan 10 piezas en la caja 3 (prueba E2E).');
    await adjuntarFoto(coord.page);
    await dialogo.getByRole('button', { name: 'Guardar recepción' }).click();
    await expect(coord.page.getByText('Recepción registrada')).toBeVisible();

    // En el servidor: 90 recibidas, 10 detenidas y la novedad del sistema pendiente con su foto.
    detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(cifras(detalle, 'recepcion')).toEqual([100, 90, 10, 0]);
    const [novedad] = await novedadesDeOrdenApi(request, admin, orden.id);
    expect(novedad?.etapa).toBe('recepcion');
    expect(novedad?.estado).toBe('pendiente');
    expect(novedad?.cantidad).toBe(10);
    expect(novedad?.fotos).toHaveLength(1);
    expect(novedad?.fotos[0]?.subido).toBe(true);
    expect(novedad?.falta_foto).toBe(false);
    expect(novedad?.reportado_por).toBe(coordinador.id);
    expect(detalle.orden.estado).toBe('abierta');

    // El administrador la aprueba: nace la suborden con la ruta completa de la raíz.
    const adm = await paginaNueva(browser);
    await iniciarSesionPorUI(adm.page, admin);
    await abrirColaDeAprobacion(adm.page);
    const fila = filaDeNovedad(adm.page, orden.codigo, NOMBRE_TIPO_DIFERENCIA);
    await expect(fila).toBeVisible();
    await expect(fila.getByText(/^Recepción · 10 piezas/)).toBeVisible();
    await fila.getByRole('button', { name: 'Aprobar' }).click();
    await adm.page
      .getByRole('dialog', { name: 'Aprobar novedad' })
      .getByRole('button', { name: 'Confirmar aprobación' })
      .click();
    await expect(adm.page.getByRole('link', { name: 'Ver la suborden creada' })).toBeVisible();

    detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(detalle.subordenes).toHaveLength(1);
    const suborden = detalle.subordenes[0]!;
    expect(suborden.codigo).toBe(`${orden.codigo}-S1`);
    expect(suborden.cantidad).toBe(10);
    expect(suborden.origen_novedad_id).toBe(novedad?.id);
    expect(suborden.ruta).toBe('mecanizado,alistamiento');
    expect(detalle.orden.estado).toBe('abierta');
    await Promise.all([coord.contexto.close(), adm.contexto.close()]);
  });

  test('crear una orden de compra con PDF por la UI: queda adjunto y se puede descargar', async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000);
    const { coordinador, admin } = await crearActores(request, 'Pdf');
    const producto = await crearProductoApi(request, coordinador);
    const numero = codigoUnico('OC');

    const coord = await paginaNueva(browser);
    const { page } = coord;
    await iniciarSesionPorUI(page, coordinador);
    await page.getByRole('link', { name: 'Órdenes de compra', exact: true }).click();
    await page.getByRole('link', { name: 'Nueva orden de compra' }).click();
    await expect(
      page.getByRole('heading', { name: 'Nueva orden de compra', level: 1 }),
    ).toBeVisible();
    await page.getByLabel('Número').fill(numero);
    await page.getByLabel('Cliente').fill('CLI-E2E');
    await page.getByLabel('Fecha de la orden').fill('2027-06-01');
    await page.getByRole('combobox', { name: /Producto \(línea 1\)/ }).fill(producto.codigo);
    await page.getByRole('option', { name: new RegExp(producto.codigo) }).click();
    await page.getByLabel('Descripción (línea 1)').fill(DESCRIPCION_LINEA);
    await page.getByLabel('Cantidad (línea 1)').fill('100');
    const pdf = pdfMinimo(numero);
    await page
      .getByLabel('PDF de la orden de compra (obligatorio)')
      .setInputFiles({ name: 'orden-compra-e2e.pdf', mimeType: 'application/pdf', buffer: pdf });
    await page.getByRole('button', { name: 'Crear orden de compra' }).click();

    // Tras crearla y subir el PDF, la pantalla lleva al detalle de la orden recién creada.
    await expect(page).toHaveURL(/\/coordinador\/ordenes-compra\/[0-9a-f-]{36}$/);
    await expect(
      page.getByRole('heading', { name: `Orden de compra ${numero}`, level: 1 }),
    ).toBeVisible();
    await expect(page.getByText('PDF adjunto')).toBeVisible();

    const listado = await llamarApiOk<{ ordenes_compra: { id: string; numero: string }[] }>(
      request,
      admin,
      'GET',
      `/purchase-orders?q=${numero}`,
    );
    const ocId = listado.ordenes_compra.find((o) => o.numero === numero)?.id ?? '';
    const detalle = await detalleOrdenCompraApi(request, admin, ocId);
    expect(detalle.orden_compra.pdf_subido).toBe(true);
    expect(detalle.lineas.map((l) => [l.descripcion, l.cantidad])).toEqual([
      [DESCRIPCION_LINEA, 100],
    ]);

    const descarga = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Descargar PDF' }).click();
    const archivo = await descarga;
    expect(archivo.suggestedFilename()).toMatch(/\.pdf$/);
    const bajado = readFileSync(await archivo.path());
    expect(bajado.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(bajado.equals(pdf)).toBe(true);
    await coord.contexto.close();
  });

  test('asignaciones: lo recibido se reparte entre dos órdenes de compra sin pasar de lo recibido', async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const { supervisor, coordinador, admin } = await crearActores(request, 'Compras');
    const producto = await crearProductoApi(request, coordinador);
    const orden = await crearOrdenApi(request, coordinador, producto, 100, 'fundicion');
    await producirApi(request, supervisor, orden.id, 'fundicion', 100);
    expect((await recibirApi(request, coordinador, orden.id, 100, { fin: true })).status()).toBe(
      201,
    );

    const numero1 = codigoUnico('OC');
    const numero2 = codigoUnico('OC');
    const pdf = pdfMinimo(numero1);
    const oc1 = await crearOrdenCompraApi(request, coordinador, {
      numero: numero1,
      producto,
      descripcion: DESCRIPCION_LINEA,
      cantidad: 100,
      pdf,
    });
    const oc2 = await crearOrdenCompraApi(request, coordinador, {
      numero: numero2,
      producto,
      descripcion: DESCRIPCION_LINEA,
      cantidad: 100,
    });

    const coord = await paginaNueva(browser);
    const { page } = coord;
    await iniciarSesionPorUI(page, coordinador);

    async function abrirOrdenDeCompra(numero: string) {
      await page.getByRole('link', { name: 'Órdenes de compra', exact: true }).first().click();
      await page.getByLabel('Buscar').fill(numero);
      await page.getByRole('link', { name: `Ver detalle de la orden de compra ${numero}` }).click();
      await expect(
        page.getByRole('heading', { name: `Orden de compra ${numero}`, level: 1 }),
      ).toBeVisible();
    }
    async function asignar(cantidad: string) {
      await page
        .getByRole('button', { name: `Asignar piezas de la línea: ${DESCRIPCION_LINEA}` })
        .click();
      const dialogo = page.getByRole('dialog', { name: /Asignar piezas/ });
      await dialogo.getByLabel('Orden de producción').selectOption({ label: orden.codigo });
      await expect(dialogo.getByText('Recibidas:')).toContainText('100');
      await dialogo.getByLabel('Cantidad a asignar').fill(cantidad);
      await dialogo.getByRole('button', { name: 'Asignar', exact: true }).click();
      return dialogo;
    }

    // 60 a la primera orden de compra.
    await abrirOrdenDeCompra(numero1);
    await asignar('60');
    await expect(page.getByText('60 de 100 und asignadas')).toBeVisible();

    // 40 a la segunda: con esto se reparten las 100 recibidas.
    await abrirOrdenDeCompra(numero2);
    await asignar('40');
    await expect(page.getByText('40 de 100 und asignadas')).toBeVisible();

    // Una pieza más de lo recibido es un error visible y no se guarda.
    await abrirOrdenDeCompra(numero1);
    const dialogoExceso = await asignar('1');
    await expect(dialogoExceso.getByRole('alert')).toContainText(
      'No se pueden asignar más piezas de las recibidas de esta orden.',
    );
    await dialogoExceso.getByRole('button', { name: 'Cancelar' }).click();

    // El servidor tiene exactamente 60 y 40; nada pasó de lo recibido.
    const ocUno = await detalleOrdenCompraApi(request, admin, oc1.orden_compra.id);
    const ocDos = await detalleOrdenCompraApi(request, admin, oc2.orden_compra.id);
    expect(ocUno.lineas.map((l) => [l.cantidad, l.asignado])).toEqual([[100, 60]]);
    expect(ocDos.lineas.map((l) => [l.cantidad, l.asignado])).toEqual([[100, 40]]);
    expect(ocUno.asignaciones.map((a) => [a.order_id, a.cantidad])).toEqual([[orden.id, 60]]);
    expect(ocDos.asignaciones.map((a) => [a.order_id, a.cantidad])).toEqual([[orden.id, 40]]);
    const sobrante = await llamarApi(request, coordinador, 'POST', '/allocations', {
      line_id: ocUno.lineas[0]!.id,
      order_id: orden.id,
      cantidad: 1,
    });
    expect(sobrante.status()).toBe(409);
    expect(await codigoDeError(sobrante)).toBe('ASIGNACION_EXCEDE_RECIBIDO');

    // El PDF de la primera orden de compra se descarga desde el detalle (mismos bytes).
    await abrirOrdenDeCompra(numero1);
    const descarga = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Descargar PDF' }).click();
    const archivo = await descarga;
    expect(readFileSync(await archivo.path()).equals(pdf)).toBe(true);
    await coord.contexto.close();
  });
});
