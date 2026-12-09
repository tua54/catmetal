// v2.1: E2E de los ajustes tras las pruebas del usuario.
//  - A1: cerrar una etapa sin piezas en proceso (novedad en la ÚLTIMA y en la PRIMERA etapa), con
//    "En suborden" en la orden original.
//  - A3: supervisor responsable, solo informativo (cualquier supervisor sigue reportando).
//  - A4: el módulo de consumo de la v1 está oculto (el servidor E2E lo deja apagado).
//  - A5: cierre automático de la orden de compra (Abierta → Parcial → Cerrada).
//  - A6: el PDF de la orden de compra es obligatorio.
// La UI hace lo esencial de cada rol; la API (tokens reales) verifica el estado en la base.

import { expect, test } from '@playwright/test';
import { esperarTodoSincronizado } from './apoyo/consumos';
import { MODULO_CONSUMO_ACTIVO, requiereEtapasCompletas } from './apoyo/modulo';
import { iniciarSesionPorUI } from './apoyo/ui';
import {
  cifras,
  codigoDeError,
  crearActores,
  crearOrdenApi,
  crearOrdenCompraApi,
  crearProductoApi,
  crearTipoNovedadApi,
  decidirApi,
  detalleOrdenApi,
  detalleOrdenCompraApi,
  llamarApi,
  llamarApiOk,
  novedadesDeOrdenApi,
  paginaNueva,
  pdfMinimo,
  producirApi,
  recibirApi,
  reportarApi,
  saldoDe,
} from './apoyo/v2';
import {
  abrirRegistroDeEtapa,
  actualizarTablero,
  buscarOrdenEnTablero,
  guardarEntrega,
  iniciarEtapaAbierta,
} from './apoyo/v2-ui';

// Usa el tablero de planta y otras pantallas ocultas del supervisor (v3.3, H4).
requiereEtapasCompletas();

test.describe('v2.1 · A1: cerrar una etapa sin piezas en proceso', () => {
  test('novedad en la ÚLTIMA etapa: "Terminar etapa", "En suborden" y recepción', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const { supervisor, coordinador, admin } = await crearActores(request, 'A1Ult');
    const tipo = await crearTipoNovedadApi(request, supervisor, false);
    const producto = await crearProductoApi(request, coordinador);
    const orden = await crearOrdenApi(
      request,
      coordinador,
      producto,
      1000,
      'fundicion,mecanizado,alistamiento',
    );
    await producirApi(request, supervisor, orden.id, 'fundicion', 1000);
    await producirApi(request, supervisor, orden.id, 'mecanizado', 1000);

    // Alistamiento por la UI: 900 buenas + 100 con novedad, SIN marcar el fin (como en la prueba real).
    const sup = await paginaNueva(browser);
    await iniciarSesionPorUI(sup.page, supervisor);
    await abrirRegistroDeEtapa(sup.page, orden.codigo, 'Alistamiento');
    await iniciarEtapaAbierta(sup.page);
    await guardarEntrega(sup.page, {
      buenas: '900',
      novedad: { tipo: tipo.nombre, piezas: '100', descripcion: 'Cien piezas con rebaba (E2E).' },
    });
    await expect(sup.page).toHaveURL(/\/supervisor$/);
    await esperarTodoSincronizado(sup.page);

    // El administrador aprueba: nace la suborden y las 100 pasan a "en suborden".
    const [novedad] = await novedadesDeOrdenApi(request, admin, orden.id);
    await decidirApi(request, admin, novedad!.id, novedad!.version, { aprobar: true });
    let detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(cifras(detalle, 'alistamiento')).toEqual([1000, 900, 100, 0]);
    expect(saldoDe(detalle, 'alistamiento')).toMatchObject({
      en_suborden: 100,
      estado: 'en_proceso',
    });
    expect(detalle.subordenes).toHaveLength(1);
    const suborden = detalle.subordenes[0]!;

    // Tablero del supervisor: "En suborden" con enlace, y la etapa ofrece "Terminar etapa".
    await actualizarTablero(sup.page);
    await buscarOrdenEnTablero(sup.page, orden.codigo);
    const tarjeta = sup.page.getByRole('region', { name: `Orden ${orden.codigo}`, exact: true });
    await expect(tarjeta).toContainText('Espera a su suborden:');
    await expect(tarjeta.getByRole('link', { name: suborden.codigo })).toBeVisible();
    await expect(tarjeta).toContainText('+ 100 en suborden');
    await tarjeta
      .getByRole('link', {
        name: `Registrar etapa Alistamiento de la orden ${orden.codigo}`,
        exact: true,
      })
      .click();
    // El mensaje es claro y no hay formulario de entrega: no quedan piezas en proceso.
    await expect(sup.page.getByText(/Las 900 buenas ya pasaron a Recepción/)).toBeVisible();
    await expect(sup.page.getByRole('button', { name: 'Guardar reporte' })).toHaveCount(0);
    await sup.page.getByRole('button', { name: 'Terminar etapa' }).click();
    await expect(sup.page).toHaveURL(/\/supervisor$/);
    await esperarTodoSincronizado(sup.page);

    detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(saldoDe(detalle, 'alistamiento')).toMatchObject({
      estado: 'terminada',
      en_suborden: 100,
    });

    // El coordinador recibe las 900 y la recepción termina: nada queda "En proceso" detrás.
    const recepcion = await recibirApi(request, coordinador, orden.id, 900, { fin: true });
    expect(recepcion.status()).toBe(201);
    detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(detalle.saldos.map((s) => [s.etapa, s.estado])).toEqual([
      ['fundicion', 'terminada'],
      ['mecanizado', 'terminada'],
      ['alistamiento', 'terminada'],
      ['recepcion', 'terminada'],
    ]);
    await sup.contexto.close();
  });

  test('novedad en la PRIMERA etapa: las buenas siguen y la primera se termina con 0', async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const { supervisor, coordinador, admin } = await crearActores(request, 'A1Pri');
    const tipo = await crearTipoNovedadApi(request, supervisor, false);
    const producto = await crearProductoApi(request, coordinador);
    const orden = await crearOrdenApi(request, coordinador, producto, 1000, 'fundicion,mecanizado');

    const sup = await paginaNueva(browser);
    await iniciarSesionPorUI(sup.page, supervisor);
    await abrirRegistroDeEtapa(sup.page, orden.codigo, 'Fundición');
    await iniciarEtapaAbierta(sup.page);
    await guardarEntrega(sup.page, {
      buenas: '900',
      novedad: { tipo: tipo.nombre, piezas: '100', descripcion: 'Poros en la colada (E2E).' },
    });
    await expect(sup.page).toHaveURL(/\/supervisor$/);
    await esperarTodoSincronizado(sup.page);

    const [novedad] = await novedadesDeOrdenApi(request, admin, orden.id);
    await decidirApi(request, admin, novedad!.id, novedad!.version, {
      aprobar: true,
      reponerDesdeInicio: true,
    });
    let detalle = await detalleOrdenApi(request, admin, orden.id);
    // Las buenas siguen a mecanizado aunque haya piezas con novedad (regla reafirmada).
    expect(cifras(detalle, 'mecanizado')).toEqual([900, 0, 0, 900]);
    expect(saldoDe(detalle, 'fundicion')).toMatchObject({ en_proceso: 0, en_suborden: 100 });

    await actualizarTablero(sup.page);
    await abrirRegistroDeEtapa(sup.page, orden.codigo, 'Fundición');
    await sup.page.getByRole('button', { name: 'Terminar etapa' }).click();
    await expect(sup.page).toHaveURL(/\/supervisor$/);
    await esperarTodoSincronizado(sup.page);
    detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(saldoDe(detalle, 'fundicion').estado).toBe('terminada');
    // Mecanizado puede iniciar con las 900 que ya le llegaron.
    const inicio = await reportarApi(request, supervisor, orden.id, {
      etapa: 'mecanizado',
      tipo: 'inicio',
    });
    expect(inicio.status()).toBe(201);
    await sup.contexto.close();
  });
});

test.describe('v2.1 · A3: supervisor responsable (solo informativo)', () => {
  test('se ve en el tablero, se filtra "Mis órdenes" y otro supervisor igual puede reportar', async ({
    browser,
    request,
  }) => {
    test.setTimeout(150_000);
    const { supervisor, coordinador, admin } = await crearActores(request, 'A3Resp');
    const otro = (await crearActores(request, 'A3Otro')).supervisor;
    const producto = await crearProductoApi(request, coordinador);
    const orden = await crearOrdenApi(request, coordinador, producto, 50, 'fundicion');
    const ajena = await crearOrdenApi(request, coordinador, producto, 20, 'fundicion');

    // El coordinador asigna al supervisor; el admin reasigna a otro y vuelve (auditado).
    const asignada = await llamarApiOk<{ version: number; responsable_id: string }>(
      request,
      coordinador,
      'POST',
      `/mfg-orders/${orden.id}/responsible`,
      { responsable_id: supervisor.id, version: orden.version },
    );
    expect(asignada.responsable_id).toBe(supervisor.id);
    await llamarApiOk(request, admin, 'POST', `/mfg-orders/${ajena.id}/responsible`, {
      responsable_id: otro.id,
      version: ajena.version,
    });

    const sup = await paginaNueva(browser);
    await iniciarSesionPorUI(sup.page, supervisor);
    await actualizarTablero(sup.page);
    await buscarOrdenEnTablero(sup.page, ajena.codigo);
    await expect(
      sup.page.getByRole('region', { name: `Orden ${ajena.codigo}`, exact: true }),
    ).toContainText(`Responsable: ${otro.nombre}`);
    // Cualquier supervisor puede registrar cualquier etapa: el botón sigue ahí.
    await expect(
      sup.page.getByRole('link', {
        name: `Registrar etapa Fundición de la orden ${ajena.codigo}`,
        exact: true,
      }),
    ).toBeVisible();

    await sup.page.getByLabel('Buscar orden').fill('');
    await sup.page
      .getByLabel('Órdenes', { exact: true })
      .selectOption({ label: 'Mis órdenes (soy responsable)' });
    await expect(
      sup.page.getByRole('region', { name: `Orden ${orden.codigo}`, exact: true }),
    ).toContainText(`Responsable: ${supervisor.nombre}`);
    await expect(
      sup.page.getByRole('region', { name: `Orden ${ajena.codigo}`, exact: true }),
    ).toHaveCount(0);

    // R3 no cambia: el supervisor que NO es el responsable reporta la orden ajena.
    const inicio = await reportarApi(request, supervisor, ajena.id, {
      etapa: 'fundicion',
      tipo: 'inicio',
    });
    expect(inicio.status()).toBe(201);
    await sup.contexto.close();
  });
});

test.describe('v2.1 · A4: módulo de consumo oculto', () => {
  test('ningún rol ve el módulo en los menús, las rutas no existen y la API no está disponible', async ({
    browser,
    request,
  }) => {
    test.skip(MODULO_CONSUMO_ACTIVO, 'Esta prueba verifica el módulo APAGADO (valor por defecto).');
    test.setTimeout(150_000);
    const { supervisor, coordinador, admin } = await crearActores(request, 'A4Oculto');
    for (const [usuario, rutaProhibida] of [
      [supervisor, '/supervisor/consumo'],
      [coordinador, '/coordinador/ordenes'],
      [admin, '/admin/materiales'],
    ] as const) {
      const p = await paginaNueva(browser);
      await iniciarSesionPorUI(p.page, usuario);
      await expect(p.page.getByRole('link', { name: /Consumo de materia prima/ })).toHaveCount(0);
      await expect(
        p.page.getByRole('link', { name: /Validación de consumos|Materiales|Tolerancia/ }),
      ).toHaveCount(0);
      await p.page.goto(rutaProhibida);
      await expect(
        p.page.getByRole('heading', { name: 'Página no encontrada', level: 1 }),
      ).toBeVisible();
      await p.contexto.close();
    }
    const materiales = await llamarApi(request, admin, 'GET', '/materials');
    expect(materiales.status()).toBe(404);
    expect(await codigoDeError(materiales)).toBe('MODULO_NO_DISPONIBLE');
  });
});

test.describe('v2.1 · A5 y A6: orden de compra', () => {
  test('PDF obligatorio por la UI; Abierta → Parcial → Cerrada sola, con filtro y aviso', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const { supervisor, coordinador } = await crearActores(request, 'A5Compra');
    const producto = await crearProductoApi(request, coordinador);
    const orden = await crearOrdenApi(request, coordinador, producto, 100, 'fundicion');
    await producirApi(request, supervisor, orden.id, 'fundicion', 100);
    expect((await recibirApi(request, coordinador, orden.id, 100, { fin: true })).status()).toBe(
      201,
    );

    // A6: por la UI, sin PDF no se puede crear.
    const coord = await paginaNueva(browser);
    await iniciarSesionPorUI(coord.page, coordinador);
    await coord.page.getByRole('link', { name: 'Órdenes de compra', exact: true }).click();
    await coord.page.getByRole('link', { name: 'Nueva orden de compra' }).click();
    await expect(
      coord.page.getByRole('heading', { name: 'Nueva orden de compra', level: 1 }),
    ).toBeVisible();
    const numero = `OC-A5-${Date.now().toString(36).toUpperCase()}`;
    await coord.page.getByLabel(/^Número/).fill(numero);
    await coord.page.getByLabel(/^Cliente/).fill('CLI-E2E');
    await coord.page.getByLabel(/^Fecha de la orden/).fill('2027-06-01');
    await coord.page
      .getByRole('combobox', { name: /Producto/ })
      .first()
      .fill(producto.codigo);
    await coord.page.getByRole('option', { name: new RegExp(producto.codigo) }).click();
    await coord.page
      .getByLabel(/^Cantidad/)
      .first()
      .fill('100');
    await coord.page.getByRole('button', { name: 'Crear orden de compra' }).click();
    await expect(coord.page.getByText('Adjunte el PDF de la orden de compra.')).toBeVisible();
    await expect(coord.page).toHaveURL(/\/ordenes-compra\/nueva$/);
    await coord.contexto.close();

    // Con PDF (por API, igual que el cliente): nace Abierta y sin "Falta PDF".
    const oc = await crearOrdenCompraApi(request, coordinador, {
      numero,
      producto,
      descripcion: 'Buje de bronce',
      cantidad: 100,
      pdf: pdfMinimo(numero),
    });
    // v2.2 (B5): la respuesta de crear aún no tiene el PDF subido (el helper lo sube después).
    expect(oc.orden_compra).toMatchObject({ estado: 'abierta' });
    const linea = oc.lineas[0]!;

    // Asignación parcial → Parcial; la que completa → Cerrada sola.
    await llamarApiOk(request, coordinador, 'POST', '/allocations', {
      line_id: linea.id,
      order_id: orden.id,
      cantidad: 60,
    });
    expect(
      (await detalleOrdenCompraApi(request, coordinador, oc.orden_compra.id)).orden_compra.estado,
    ).toBe('parcial');
    await llamarApiOk(request, coordinador, 'POST', '/allocations', {
      line_id: linea.id,
      order_id: orden.id,
      cantidad: 40,
    });
    const cerrada = await detalleOrdenCompraApi(request, coordinador, oc.orden_compra.id);
    expect(cerrada.orden_compra.estado).toBe('cerrada');

    // Una cerrada no acepta más asignaciones.
    const extra = await llamarApi(request, coordinador, 'POST', '/allocations', {
      line_id: linea.id,
      order_id: orden.id,
      cantidad: 1,
    });
    expect(extra.status()).toBe(409);

    // UI: lista con filtro por estado y detalle con el aviso.
    const ui = await paginaNueva(browser);
    await iniciarSesionPorUI(ui.page, coordinador);
    await ui.page.getByRole('link', { name: 'Órdenes de compra', exact: true }).click();
    await ui.page.getByLabel('Estado', { exact: true }).selectOption({ label: 'Cerrada' });
    await ui.page.getByLabel('Buscar').fill(numero);
    const fila = ui.page.getByRole('listitem', { name: new RegExp(numero) });
    await expect(fila).toContainText('Cerrada');
    await fila.getByRole('link', { name: /Ver detalle/ }).click();
    await expect(ui.page.getByText('Orden de compra cerrada')).toBeVisible();
    await expect(ui.page.getByRole('button', { name: /Asignar piezas/ })).toBeDisabled();
    await ui.contexto.close();
  });
});
