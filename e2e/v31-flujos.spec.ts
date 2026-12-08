// v3.1 · D5: flujos de la v3 por la interfaz (Chromium, --workers=1, con axe). La API prepara los
// escenarios; las pantallas se recorren y se comprueba el resultado visible y en la API.

import { crearXlsx } from '../apps/web/src/features/requerimiento/xlsx-escribir';
import { expect, test, type APIRequestContext, type Browser } from '@playwright/test';
import type { Producto } from '../packages/shared/src/esquemas-produccion';
import { analizar } from './apoyo/axe';
import { iniciarSesionPorUI } from './apoyo/ui';
import {
  codigoUnico,
  crearActores,
  crearOrdenCompraApi,
  llamarApi,
  llamarApiOk,
  paginaNueva,
  uuidV7,
  type ActoresV2,
} from './apoyo/v2';

interface Linea {
  id: string;
  codigo: string;
  producto_codigo: string;
  cumplidas: number;
  unidades: number;
  estado: string;
  tipo: string;
  purchase_order_line_id: string | null;
}

async function productoClase(request: APIRequestContext, a: ActoresV2, prefijo: string) {
  const p = await llamarApiOk<Producto>(request, a.coordinador, 'POST', '/products', {
    codigo: codigoUnico(prefijo),
    cliente: 'CLI-E2E',
    descripcion: 'Pieza v3.1',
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

async function coladaCerrada(
  request: APIRequestContext,
  a: ActoresV2,
  p: Producto,
  buenas: number,
  malas = 0,
) {
  const id = uuidV7();
  const item = uuidV7();
  await llamarApiOk(request, a.supervisor, 'POST', '/pours', {
    id,
    client_created_at: new Date().toISOString(),
    cuba: 'hierro_300',
    familia: 'gris',
    clase: 'cl20',
    cargas: [{ tipo: 'material', clave: 'chatarra_hr', cantidad: 300, unidad: 'kg' }],
    renglones: [{ id: item, product_id: p.id, buenas, malas }],
  });
  await llamarApiOk(request, a.supervisor, 'POST', `/pours/${id}/close`, {});
  return { id, item };
}

const aprobar = (
  request: APIRequestContext,
  a: ActoresV2,
  pour: { id: string; item: string },
  piezas: number,
) =>
  llamarApiOk(request, a.coordinador, 'POST', `/pours/${pour.id}/decisions`, {
    decisiones: [{ id: uuidV7(), item_id: pour.item, tipo: 'aprobar', piezas }],
  });

async function pagina(browser: Browser, usuario: ActoresV2['admin'], ruta: string) {
  const p = await paginaNueva(browser);
  await iniciarSesionPorUI(p.page, usuario);
  await p.page.goto(ruta);
  return p;
}

test.describe('v3.1: flujos por la interfaz', () => {
  test('orden automática desde la OC, impresión sin duplicados y reimpresión COPIA', async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const a = await crearActores(request, 'Imp31');
    const p = await productoClase(request, a, 'E2E-IMP');
    await crearOrdenCompraApi(request, a.coordinador, {
      numero: codigoUnico('OC31'),
      producto: p,
      descripcion: 'x',
      cantidad: 6,
    });
    const lineas = await llamarApiOk<Linea[]>(request, a.coordinador, 'GET', '/req-lines');
    const auto = lineas.find((l) => l.producto_codigo === p.codigo)!;
    expect(auto).toMatchObject({ unidades: 6, tipo: 'normal', estado: 'nueva' });
    expect(auto.purchase_order_line_id).not.toBeNull();

    const c = await pagina(browser, a.coordinador, '/coordinador/requerimiento');
    await expect(
      c.page.getByRole('heading', { name: 'Requerimiento de producción', level: 1 }),
    ).toBeVisible();
    await expect(c.page.getByText(auto.codigo)).toBeVisible();
    await analizar(c.page, 'Coordinador · Requerimiento');

    const lote1 = await llamarApiOk<{ lote: { numero: number }; lineas: Linea[] }>(
      request,
      a.coordinador,
      'POST',
      '/req-lines/print',
      { formato: 'pdf' },
    );
    expect(lote1.lineas.some((l) => l.id === auto.id)).toBe(true);
    const lote2 = await llamarApiOk<{ lineas: Linea[] }>(
      request,
      a.coordinador,
      'POST',
      '/req-lines/print',
      { formato: 'pdf' },
    );
    expect(lote2.lineas.some((l) => l.id === auto.id)).toBe(false);
    const copia = await llamarApiOk<{ copia: boolean; lineas: Linea[] }>(
      request,
      a.coordinador,
      'POST',
      '/req-lines/print',
      { formato: 'pdf', copia_de_lote: lote1.lote.numero },
    );
    expect(copia.copia).toBe(true);
    expect(copia.lineas.map((l) => l.id).sort()).toEqual(lote1.lineas.map((l) => l.id).sort());
    await c.contexto.close();
  });

  test('consolidado: supervisor ve urgente en rojo sin clientes; coordinador ve el desglose', async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const a = await crearActores(request, 'Cons31');
    const p = await productoClase(request, a, 'E2E-CON');
    const pronto = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    await llamarApiOk(request, a.coordinador, 'POST', '/req-lines', {
      lineas: [
        {
          id: uuidV7(),
          prioridad: 1,
          cliente: 'CLI-SECRETO',
          product_id: p.id,
          unidades: 7,
          fecha_entrega: pronto,
        },
      ],
    });
    const s = await pagina(browser, a.supervisor, '/supervisor/pendientes');
    await expect(s.page.getByRole('heading', { name: 'Pendientes por producir' })).toBeVisible();
    const fila = s.page.getByRole('row').filter({ hasText: p.codigo });
    await expect(fila.getByText('Urgente')).toBeVisible();
    await expect(s.page.getByText('CLI-SECRETO')).toHaveCount(0);
    await analizar(s.page, 'Supervisor · Pendientes');
    await s.contexto.close();

    const c = await pagina(browser, a.coordinador, '/coordinador/pendientes');
    const filaC = c.page.getByRole('row').filter({ hasText: p.codigo });
    await expect(filaC.getByText('Urgente')).toBeVisible();
    await filaC.getByText(/Órdenes \(1\)/).click();
    await expect(filaC.getByText(/CLI-SECRETO/)).toBeVisible();
    await analizar(c.page, 'Coordinador · Pendientes');
    await c.contexto.close();
  });

  test('aprobación con reproceso y rechazo, y pantalla de coladas por aprobar', async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const a = await crearActores(request, 'Apr31');
    const p = await productoClase(request, a, 'E2E-APR');
    const pour = await coladaCerrada(request, a, p, 10, 2);
    const c = await pagina(browser, a.coordinador, '/coordinador/coladas-por-aprobar');
    await expect(
      c.page.getByRole('heading', { name: 'Coladas por aprobar', level: 1 }),
    ).toBeVisible();
    await expect(c.page.getByText(p.codigo).first()).toBeVisible();
    await analizar(c.page, 'Coordinador · Coladas por aprobar');
    await c.contexto.close();
    await llamarApiOk(request, a.coordinador, 'POST', `/pours/${pour.id}/decisions`, {
      decisiones: [
        { id: uuidV7(), item_id: pour.item, tipo: 'aprobar', piezas: 5 },
        { id: uuidV7(), item_id: pour.item, tipo: 'reproceso', piezas: 3, motivo: 'rebaba' },
        { id: uuidV7(), item_id: pour.item, tipo: 'rechazo', piezas: 2, motivo: 'grieta' },
      ],
    });
    const detalle = await llamarApiOk<{ aprobacion: string }>(
      request,
      a.coordinador,
      'GET',
      `/pours/${pour.id}`,
    );
    expect(detalle.aprobacion).toBeTruthy();
    const informe = await llamarApiOk<{
      reproceso: { piezas_en_reproceso: number };
      rechazos: { piezas: number }[];
    }>(request, a.admin, 'GET', '/reports/v3?desde=2020-01-01&hasta=2099-12-31');
    expect(informe.reproceso.piezas_en_reproceso).toBeGreaterThanOrEqual(3);
    expect(informe.rechazos.reduce((s, r) => s + r.piezas, 0)).toBeGreaterThanOrEqual(2);
  });

  test('devolución con reposición marcada y pantalla accesible', async ({ browser, request }) => {
    test.setTimeout(180_000);
    const a = await crearActores(request, 'Dev31');
    const p = await productoClase(request, a, 'E2E-DEV');
    const oc = await crearOrdenCompraApi(request, a.coordinador, {
      numero: codigoUnico('OCD'),
      producto: p,
      descripcion: 'x',
      cantidad: 5,
    });
    const pour = await coladaCerrada(request, a, p, 5);
    await aprobar(request, a, pour, 5);
    const lineaOc = oc.lineas[0]!.id;
    await llamarApiOk(request, a.coordinador, 'POST', '/po-assignments', {
      id: uuidV7(),
      purchase_order_line_id: lineaOc,
      cantidad: 5,
    });
    const excede = await llamarApi(request, a.coordinador, 'POST', '/returns', {
      id: uuidV7(),
      purchase_order_id: oc.orden_compra.id,
      product_id: p.id,
      cantidad: 6,
      motivo: 'dimension',
      fecha: '2099-01-02',
      fecha_entrega: '2099-02-01',
      req_line_id: uuidV7(),
    });
    expect(excede.status()).toBe(422);
    const reposicion = uuidV7();
    await llamarApiOk(request, a.coordinador, 'POST', '/returns', {
      id: uuidV7(),
      purchase_order_id: oc.orden_compra.id,
      product_id: p.id,
      cantidad: 2,
      motivo: 'dimension',
      fecha: '2099-01-02',
      fecha_entrega: '2099-02-01',
      req_line_id: reposicion,
    });
    const lineas = await llamarApiOk<Linea[]>(request, a.coordinador, 'GET', '/req-lines');
    expect(lineas.find((l) => l.id === reposicion)).toMatchObject({
      tipo: 'devolucion',
      unidades: 2,
    });
    const c = await pagina(browser, a.coordinador, '/coordinador/devoluciones');
    await expect(c.page.getByRole('heading', { name: 'Devoluciones', level: 1 })).toBeVisible();
    await analizar(c.page, 'Coordinador · Devoluciones');
    await c.contexto.close();
  });

  test('corrección solicitada por el supervisor y aprobada por el admin en pantalla', async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const a = await crearActores(request, 'Cor31');
    const p = await productoClase(request, a, 'E2E-COR');
    const pour = await coladaCerrada(request, a, p, 4, 1);
    await llamarApiOk(request, a.supervisor, 'POST', `/pours/${pour.id}/corrections`, {
      id: uuidV7(),
      motivo: 'conteo mal digitado',
      renglones: [{ id: pour.item, product_id: p.id, buenas: 6, malas: 1 }],
    });
    const ad = await pagina(browser, a.admin, '/coordinador/correcciones-coladas');
    await expect(
      ad.page.getByRole('heading', { name: 'Correcciones de coladas', level: 1 }),
    ).toBeVisible();
    await expect(ad.page.getByText(/conteo mal digitado/)).toBeVisible();
    await analizar(ad.page, 'Admin · Correcciones de coladas');
    await ad.page.getByRole('button', { name: 'Aprobar' }).first().click();
    await expect(ad.page.getByText(/No hay correcciones pendientes/)).toBeVisible();
    const detalle = await llamarApiOk<{ renglones: { buenas: number }[] }>(
      request,
      a.admin,
      'GET',
      `/pours/${pour.id}`,
    );
    expect(detalle.renglones[0]!.buenas).toBe(6);
    await ad.contexto.close();
  });

  test('informes con filtros y exportación a Excel por sección', async ({ browser, request }) => {
    test.setTimeout(180_000);
    const a = await crearActores(request, 'Inf31');
    const p = await productoClase(request, a, 'E2E-INF');
    const pour = await coladaCerrada(request, a, p, 8, 1);
    await aprobar(request, a, pour, 8);
    const ad = await pagina(browser, a.admin, '/coordinador/informes-v3');
    await expect(
      ad.page.getByRole('heading', { name: 'Informes de coladas', level: 1 }),
    ).toBeVisible();
    const tabla = ad.page.getByRole('table', { name: 'Por colada' });
    await expect(tabla).toBeVisible();
    await ad.page.getByLabel('Familia').selectOption('gris');
    await expect(tabla).toBeVisible();
    await analizar(ad.page, 'Admin · Informes de coladas');
    const descarga = ad.page.waitForEvent('download');
    await ad.page.getByRole('button', { name: /Descargar Excel · Por colada/ }).click();
    expect((await descarga).suggestedFilename()).toMatch(/\.xlsx$/);
    await ad.contexto.close();
  });

  test('importación de Excel con errores: vista previa y reimportación sin duplicar', async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const a = await crearActores(request, 'Imx31');
    const p = await productoClase(request, a, 'E2E-IMX');
    const interno = codigoUnico('INT');
    const libro = Buffer.from(
      crearXlsx([
        {
          nombre: 'Requerimiento',
          filas: [
            [
              'N° interno',
              'Prioridad',
              'Cliente',
              'Código',
              'Unidades',
              'Fecha máxima de entrega',
              'Observación',
            ],
            [interno, 1, 'CLI-IMX', p.codigo, 9, '2099-03-01', ''],
            [`${interno}-B`, 1, 'CLI-IMX', 'NO-EXISTE-XYZ', 4, '2099-03-01', ''],
          ],
        },
      ]),
    );
    const c = await pagina(browser, a.coordinador, '/coordinador/requerimiento');
    await c.page.locator('input[type=file]').setInputFiles({
      name: 'planilla.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: libro,
    });
    await expect(
      c.page.getByRole('status').filter({ hasText: /1 nuevas · 0 ya existentes · 1 con error/ }),
    ).toBeVisible();
    await analizar(c.page, 'Coordinador · Importar requerimiento');
    await c.page.getByRole('button', { name: /Importar 1 líneas nuevas/ }).click();
    await expect(c.page.getByRole('status').filter({ hasText: /ya existentes/ })).toBeVisible();
    await c.page.locator('input[type=file]').setInputFiles({
      name: 'planilla.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: libro,
    });
    await expect(
      c.page.getByRole('status').filter({ hasText: /0 nuevas · 1 ya existentes/ }),
    ).toBeVisible();
    const lineas = await llamarApiOk<Linea[]>(request, a.coordinador, 'GET', '/req-lines');
    expect(lineas.filter((l) => l.producto_codigo === p.codigo)).toHaveLength(1);
    await c.contexto.close();
  });
});
