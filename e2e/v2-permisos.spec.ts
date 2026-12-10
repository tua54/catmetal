// F7.2, escenario 10: permisos por rol en la interfaz (y, de paso, en la API). El cliente solo oculta
// pantallas; el Worker autoriza cada llamada: aquí se comprueban las dos cosas.

import { expect, test, type Page } from '@playwright/test';
import { ETAPAS_COMPLETAS_ACTIVO, MODULO_CONSUMO_ACTIVO } from './apoyo/modulo';
import { iniciarSesionPorUI } from './apoyo/ui';
import {
  codigoDeError,
  crearActores,
  crearOrdenApi,
  crearProductoApi,
  llamarApi,
  paginaNueva,
} from './apoyo/v2';

/** Navega dentro de la app (sin recargar: la sesión y la copia local siguen vivas) a una ruta. */
async function irA(page: Page, ruta: string): Promise<void> {
  await page.evaluate((destino) => {
    window.history.pushState(null, '', destino);
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
  }, ruta);
  await expect(page).toHaveURL(new RegExp(`${ruta.replace(/[/.]/g, '\\$&')}$`));
}

const SIN_ACCESO = { name: 'No tiene acceso a esta pantalla', level: 1 } as const;

test.describe('v2: permisos por rol en la UI', () => {
  test('supervisor: no ve órdenes de compra, correcciones ni importación', async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000);
    const { supervisor, coordinador, admin } = await crearActores(request, 'PermSup');
    const producto = await crearProductoApi(request, coordinador);
    const orden = await crearOrdenApi(request, coordinador, producto, 10, 'fundicion');
    const sup = await paginaNueva(browser);
    const { page } = sup;
    await iniciarSesionPorUI(page, supervisor);

    // La navegación del supervisor es el menú simple (v3.3, H4) o el completo con el interruptor; el módulo de
    // consumo de la v1 está oculto (ADR 0044) y solo aparece si se reactiva.
    const nav = page.getByRole('navigation', { name: 'Secciones del supervisor' });
    await expect(nav.getByRole('link')).toHaveText(
      ETAPAS_COMPLETAS_ACTIVO
        ? [
            'Tablero de planta',
            'Registrar colada',
            'Nueva colada',
            'Mis coladas',
            'Pendientes',
            'Tipos de novedad',
            ...(MODULO_CONSUMO_ACTIVO ? ['Consumo de materia prima'] : []),
          ]
        : ['Qué producir', 'Nueva colada', 'Mis coladas'],
    );
    for (const nombre of [
      /Órdenes de compra/,
      /Correcciones/,
      /Importar/,
      /Aprobaciones/,
      /Indicadores/,
    ]) {
      await expect(page.getByRole('link', { name: nombre })).toHaveCount(0);
    }

    // Las pantallas ajenas, abiertas a mano, explican que no hay acceso.
    for (const ruta of [
      '/coordinador/ordenes-compra',
      '/coordinador/productos/importar',
      '/coordinador/indicadores',
      '/coordinador/produccion/nueva',
      '/admin/correcciones',
      '/admin/novedades',
    ]) {
      await irA(page, ruta);
      await expect(page.getByRole('heading', SIN_ACCESO), ruta).toBeVisible();
    }
    await page.getByRole('link', { name: 'Ir a mi inicio' }).click();
    await expect(page).toHaveURL(/\/supervisor$/);

    // El Worker lo confirma: 403 en lo que la UI oculta.
    const compras = await llamarApi(request, supervisor, 'GET', '/purchase-orders');
    expect(compras.status()).toBe(403);
    expect(await codigoDeError(compras)).toBe('PERMISO_DENEGADO');
    const correccion = await llamarApi(request, supervisor, 'POST', '/corrections', {
      entidad: 'mfg_orders',
      entidad_id: orden.id,
      campo: 'cantidad',
      valor_anterior: '10',
      valor_nuevo: '11',
      motivo: 'Intento del supervisor (prueba E2E).',
    });
    expect(correccion.status()).toBe(403);
    const importacion = await llamarApi(request, supervisor, 'POST', '/product-imports', {
      nombre_archivo: 'x.csv',
      filas: [
        { numero_fila: 1, codigo: 'X', cliente: 'C', descripcion: 'D', material: 'M', peso: 1 },
      ],
    });
    expect(importacion.status()).toBe(403);
    expect((await llamarApi(request, admin, 'GET', '/purchase-orders')).ok()).toBe(true);
    await sup.contexto.close();
  });

  test('coordinador: no ve la cola de aprobación ni las correcciones; no puede decidir novedades', async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000);
    const { supervisor, coordinador } = await crearActores(request, 'PermCoord');
    const coord = await paginaNueva(browser);
    const { page } = coord;
    await iniciarSesionPorUI(page, coordinador);

    // Ve su propia navegación completa...
    const nav = page
      .getByRole('navigation')
      .filter({ has: page.getByRole('link', { name: 'Productos', exact: true }) });
    await expect(nav.getByRole('link', { name: 'Órdenes de compra' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Productos', exact: true })).toBeVisible();
    // v2.2 (B4): los indicadores e informes son solo del administrador.
    await expect(nav.getByRole('link', { name: 'Indicadores' })).toHaveCount(0);
    // ...pero nada de la administración.
    for (const nombre of ['Aprobaciones', 'Correcciones', 'Historial', 'Usuarios']) {
      await expect(page.getByRole('link', { name: nombre, exact: true })).toHaveCount(0);
    }
    for (const ruta of [
      '/admin/novedades',
      '/admin/correcciones',
      '/admin/usuarios',
      '/supervisor',
    ]) {
      await irA(page, ruta);
      await expect(page.getByRole('heading', SIN_ACCESO), ruta).toBeVisible();
    }

    // El Worker: ni decide novedades ni corrige datos ni reporta etapas.
    const novedades = await llamarApi(request, coordinador, 'GET', '/stage-incidents');
    expect(novedades.ok()).toBe(true);
    const decidir = await llamarApi(
      request,
      coordinador,
      'POST',
      '/stage-incidents/01a2039d-ed5c-7405-96eb-60143bd8439d/approve',
      { version: 1 },
    );
    expect(decidir.status()).toBe(403);
    const reporte = await llamarApi(
      request,
      coordinador,
      'POST',
      '/mfg-orders/01a2039d-ed5c-7405-96eb-60143bd8439d/reports',
      {
        id: '01a2039d-ed5c-7405-96eb-60143bd8439e',
        etapa: 'fundicion',
        tipo: 'inicio',
        client_created_at: new Date().toISOString(),
      },
    );
    expect(reporte.status()).toBe(403);
    expect((await llamarApi(request, supervisor, 'GET', '/incident-types')).ok()).toBe(true);
    await coord.contexto.close();
  });

  test('administrador: no ve el tablero de registrar etapa ni crea órdenes ni importa productos', async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000);
    const { coordinador, admin } = await crearActores(request, 'PermAdmin');
    const producto = await crearProductoApi(request, coordinador);
    const orden = await crearOrdenApi(request, coordinador, producto, 10, 'fundicion');
    const adm = await paginaNueva(browser);
    const { page } = adm;
    await iniciarSesionPorUI(page, admin);

    // Ve la administración: aprobaciones, correcciones e historial.
    const nav = page.getByRole('navigation', { name: 'Secciones de administración' });
    // v3.4 (H6): sin el interruptor de etapas, el menú nuevo (sin las pantallas de la v2).
    for (const nombre of ETAPAS_COMPLETAS_ACTIVO
      ? ['Tablero general', 'Aprobaciones', 'Correcciones', 'Historial', 'Usuarios']
      : [
          'Informes',
          'Correcciones de coladas',
          'Coladas',
          'Devoluciones',
          'Órdenes de compra',
          'Historial',
          'Usuarios',
          'Configuración',
        ]) {
      await expect(nav.getByRole('link', { name: nombre, exact: true })).toBeVisible();
    }
    // No tiene el tablero de planta del supervisor ni las pantallas de gestión del coordinador.
    for (const ruta of [
      '/supervisor',
      '/supervisor/planta/' + orden.id + '/fundicion',
      '/coordinador/produccion/nueva',
      '/coordinador/productos/importar',
      '/coordinador/ordenes-compra/nueva',
    ]) {
      await irA(page, ruta);
      await expect(page.getByRole('heading', SIN_ACCESO), ruta).toBeVisible();
    }
    await expect(page.getByRole('link', { name: /Registrar etapa/ })).toHaveCount(0);

    // El Worker: el administrador ve todo pero no reporta etapas ni crea órdenes.
    const reporte = await llamarApi(request, admin, 'POST', `/mfg-orders/${orden.id}/reports`, {
      id: '01a2039d-ed5c-7405-96eb-60143bd8439f',
      etapa: 'fundicion',
      tipo: 'inicio',
      client_created_at: new Date().toISOString(),
    });
    expect(reporte.status()).toBe(403);
    const nueva = await llamarApi(request, admin, 'POST', '/mfg-orders', {
      codigo: 'E2E-ADMIN-NO',
      product_id: producto.id,
      cantidad: 5,
      fecha_entrega: '2027-12-31',
      ruta: 'fundicion',
    });
    expect(nueva.status()).toBe(403);
    expect((await llamarApi(request, admin, 'GET', `/mfg-orders/${orden.id}`)).ok()).toBe(true);
    await adm.contexto.close();
  });
});
