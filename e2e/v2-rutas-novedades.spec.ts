// F7.2, escenarios 2, 3 y 4: ruta corta, novedad rechazada y corregida, y entregas parciales con
// recepciones parciales. La UI hace lo esencial de cada rol; la API verifica el estado en el servidor.

import { expect, test } from '@playwright/test';
import { esperarTodoSincronizado } from './apoyo/consumos';
import { iniciarSesionPorUI } from './apoyo/ui';
import {
  cifras,
  codigoDeError,
  crearActores,
  crearOrdenApi,
  crearProductoApi,
  crearTipoNovedadApi,
  detalleOrdenApi,
  novedadesDeOrdenApi,
  paginaNueva,
  reportarApi,
  uuidV7,
} from './apoyo/v2';
import {
  abrirColaDeAprobacion,
  abrirDetalleDeOrden,
  abrirDialogoRecepcion,
  abrirRegistroDeEtapa,
  actualizarTablero,
  buscarOrdenEnTablero,
  filaDeNovedad,
  guardarEntrega,
  iniciarEtapaAbierta,
} from './apoyo/v2-ui';
import { requiereEtapasCompletas } from './apoyo/modulo';

// Usa el tablero de planta y otras pantallas ocultas del supervisor (v3.3, H4).
requiereEtapasCompletas();

test.describe('v2: rutas, novedades rechazadas y entregas parciales', () => {
  test('ruta corta: la orden solo ofrece mecanizado y alistamiento; fundición no se puede reportar', async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const { supervisor, coordinador, admin } = await crearActores(request, 'Corta');
    const producto = await crearProductoApi(request, coordinador);
    const orden = await crearOrdenApi(
      request,
      coordinador,
      producto,
      50,
      'mecanizado,alistamiento',
    );
    expect(orden.ruta).toBe('mecanizado,alistamiento');

    const sup = await paginaNueva(browser);
    await iniciarSesionPorUI(sup.page, supervisor);
    await buscarOrdenEnTablero(sup.page, orden.codigo);

    // La tarjeta lista solo las etapas de la ruta (más la recepción del coordinador).
    const tabla = sup.page.getByRole('table', { name: `Etapas de la orden ${orden.codigo}` });
    await expect(tabla.getByRole('rowheader')).toHaveText([
      'Mecanizado',
      'Alistamiento',
      'Recepción',
    ]);
    await expect(
      sup.page.getByRole('link', { name: `Registrar etapa Fundición de la orden ${orden.codigo}` }),
    ).toHaveCount(0);
    await expect(
      sup.page.getByRole('link', {
        name: `Registrar etapa Mecanizado de la orden ${orden.codigo}`,
      }),
    ).toBeVisible();

    // El servidor tampoco la acepta: la etapa está fuera de la ruta.
    const rechazo = await reportarApi(request, supervisor, orden.id, {
      etapa: 'fundicion',
      tipo: 'inicio',
    });
    expect(rechazo.status()).toBe(422);
    expect(await codigoDeError(rechazo)).toBe('ETAPA_FUERA_DE_RUTA');

    // Y la pantalla de una etapa que no está en la ruta no la ofrece.
    await sup.page.goto(`/supervisor/planta/${orden.id}/fundicion`);
    await expect(sup.page.getByText('No encontramos esa etapa')).toBeVisible();
    await expect(sup.page.getByRole('button', { name: 'Iniciar etapa' })).toHaveCount(0);

    // La ruta corta se produce completa: mecanizado y alistamiento con las 50 piezas.
    await sup.page.getByRole('link', { name: 'Volver al tablero' }).click();
    await abrirRegistroDeEtapa(sup.page, orden.codigo, 'Mecanizado');
    await iniciarEtapaAbierta(sup.page);
    await guardarEntrega(sup.page, { buenas: '50', fin: true });
    await expect(sup.page).toHaveURL(/\/supervisor$/);
    await esperarTodoSincronizado(sup.page);
    await actualizarTablero(sup.page);
    await abrirRegistroDeEtapa(sup.page, orden.codigo, 'Alistamiento');
    await iniciarEtapaAbierta(sup.page);
    await guardarEntrega(sup.page, { buenas: '50', fin: true });
    await expect(sup.page).toHaveURL(/\/supervisor$/);
    await esperarTodoSincronizado(sup.page);

    const detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(detalle.saldos.map((s) => s.etapa)).toEqual(['mecanizado', 'alistamiento', 'recepcion']);
    expect(cifras(detalle, 'mecanizado')).toEqual([50, 50, 0, 0]);
    expect(cifras(detalle, 'alistamiento')).toEqual([50, 50, 0, 0]);
    expect(cifras(detalle, 'recepcion')).toEqual([50, 0, 0, 50]);
    expect(detalle.reportes.every((r) => r.etapa !== 'fundicion')).toBe(true);
    await sup.contexto.close();
  });

  test('novedad rechazada: el supervisor la ve por corregir, la corrige y el administrador la aprueba sin liberar piezas', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const { supervisor, coordinador, admin } = await crearActores(request, 'Rechazo');
    const tipo = await crearTipoNovedadApi(request, supervisor, false);
    const producto = await crearProductoApi(request, coordinador);
    const orden = await crearOrdenApi(request, coordinador, producto, 500, 'fundicion,mecanizado');

    // El supervisor reporta 400 buenas y una novedad de 100 piezas (sin conexión de por medio: por API).
    expect(
      (
        await reportarApi(request, supervisor, orden.id, { etapa: 'fundicion', tipo: 'inicio' })
      ).ok(),
    ).toBe(true);
    const idNovedad = uuidV7();
    const avance = await reportarApi(request, supervisor, orden.id, {
      etapa: 'fundicion',
      tipo: 'avance',
      buenas: 400,
      fin: true,
      novedad: {
        id: idNovedad,
        tipo_id: tipo.id,
        cantidad: 100,
        descripcion: 'Cien piezas con rechupe (prueba E2E).',
        fotos: [],
      },
    });
    expect(avance.status()).toBe(201);
    let detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(cifras(detalle, 'fundicion')).toEqual([500, 400, 100, 0]);

    // El administrador rechaza con motivo desde la cola.
    const adm = await paginaNueva(browser);
    await iniciarSesionPorUI(adm.page, admin);
    await abrirColaDeAprobacion(adm.page);
    const fila = filaDeNovedad(adm.page, orden.codigo, tipo.nombre);
    await expect(fila).toBeVisible();
    await fila.getByRole('button', { name: 'Rechazar' }).click();
    const dialogoRechazo = adm.page.getByRole('dialog', { name: 'Rechazar novedad' });
    await dialogoRechazo
      .getByLabel('Motivo del rechazo')
      .fill('Falta indicar el lote de la colada.');
    await dialogoRechazo.getByRole('button', { name: 'Confirmar rechazo' }).click();
    await expect(
      adm.page.getByText(`Novedad rechazada: ${orden.codigo} · ${tipo.nombre}.`),
    ).toBeVisible();

    // Rechazada: las piezas siguen detenidas (no volvieron a la etapa ni pasaron a la siguiente).
    let novedades = await novedadesDeOrdenApi(request, admin, orden.id);
    expect(novedades).toHaveLength(1);
    expect(novedades[0]?.estado).toBe('rechazada');
    expect(novedades[0]?.motivo_decision).toBe('Falta indicar el lote de la colada.');
    detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(cifras(detalle, 'fundicion')).toEqual([500, 400, 100, 0]);
    expect(cifras(detalle, 'mecanizado')).toEqual([400, 0, 0, 400]);
    expect(detalle.subordenes).toHaveLength(0);

    // El supervisor la ve en «por corregir», con el motivo, y envía la corrección.
    const sup = await paginaNueva(browser);
    await iniciarSesionPorUI(sup.page, supervisor);
    await expect(
      sup.page.getByRole('heading', { name: 'Novedades rechazadas por corregir' }),
    ).toBeVisible();
    await expect(
      sup.page.getByText('Motivo del administrador: Falta indicar el lote de la colada.'),
    ).toBeVisible();
    await sup.page
      .getByRole('link', { name: `Corregir novedad de ${tipo.nombre} en la orden ${orden.codigo}` })
      .click();
    await expect(
      sup.page.getByRole('heading', { name: 'Corregir novedad', level: 1 }),
    ).toBeVisible();
    await sup.page
      .getByLabel('Descripción')
      .fill('Cien piezas con rechupe; colada 4471 (prueba E2E, corregida).');
    await sup.page.getByRole('button', { name: 'Enviar corrección' }).click();
    await expect(sup.page).toHaveURL(/\/supervisor$/);
    await esperarTodoSincronizado(sup.page);

    // Entretanto las piezas siguen detenidas: la original quedó corregida y la nueva espera decisión.
    novedades = await novedadesDeOrdenApi(request, admin, orden.id);
    expect(novedades).toHaveLength(2);
    const original = novedades.find((n) => n.id === idNovedad);
    const nueva = novedades.find((n) => n.corrige_a === idNovedad);
    expect(original?.estado).toBe('corregida');
    expect(nueva?.estado).toBe('pendiente');
    expect(nueva?.cantidad).toBe(100);
    expect(nueva?.descripcion).toContain('colada 4471');
    detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(cifras(detalle, 'fundicion')).toEqual([500, 400, 100, 0]);
    expect(cifras(detalle, 'mecanizado')).toEqual([400, 0, 0, 400]);
    expect(detalle.subordenes).toHaveLength(0);

    // El administrador aprueba la corrección: nace la suborden con las 100 piezas.
    // Se recarga la app: la cola estaba en la caché de consultas (vigente 30 s, query-client.ts).
    await adm.page.reload();
    await abrirColaDeAprobacion(adm.page);
    const filaNueva = filaDeNovedad(adm.page, orden.codigo, tipo.nombre);
    await expect(filaNueva).toBeVisible();
    await filaNueva.getByRole('button', { name: 'Aprobar' }).click();
    await adm.page
      .getByRole('dialog', { name: 'Aprobar novedad' })
      .getByRole('button', { name: 'Confirmar aprobación' })
      .click();
    await expect(
      adm.page.getByText(`Novedad aprobada: ${orden.codigo} · ${tipo.nombre}.`),
    ).toBeVisible();
    detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(detalle.subordenes.map((s) => [s.codigo, s.cantidad])).toEqual([
      [`${orden.codigo}-S1`, 100],
    ]);
    expect(cifras(detalle, 'fundicion')).toEqual([500, 400, 100, 0]);
    await Promise.all([adm.contexto.close(), sup.contexto.close()]);
  });

  test('entregas parciales: la siguiente etapa arranca con lo entregado y no se puede pasar de ello', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const { supervisor, coordinador, admin } = await crearActores(request, 'Parcial');
    const producto = await crearProductoApi(request, coordinador);
    const orden = await crearOrdenApi(request, coordinador, producto, 100, 'fundicion,mecanizado');

    const sup = await paginaNueva(browser);
    await iniciarSesionPorUI(sup.page, supervisor);
    const alertaNoCuadra = sup.page.getByRole('alert').filter({ hasText: 'Las piezas no cuadran' });

    // Fundición, primer avance: 40 de 100. Pasarse del saldo (100 en proceso) es un error visible.
    await abrirRegistroDeEtapa(sup.page, orden.codigo, 'Fundición');
    await iniciarEtapaAbierta(sup.page);
    await sup.page.getByLabel('Piezas buenas entregadas').fill('101');
    await sup.page.getByRole('button', { name: 'Guardar reporte' }).click();
    await expect(alertaNoCuadra).toBeVisible();
    await expect(alertaNoCuadra).toContainText('Disponible: 100');
    await guardarEntrega(sup.page, { buenas: '40' });
    await expect(sup.page).toHaveURL(/\/supervisor$/);
    await esperarTodoSincronizado(sup.page);
    let detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(cifras(detalle, 'fundicion')).toEqual([100, 40, 0, 60]);
    expect(cifras(detalle, 'mecanizado')).toEqual([40, 0, 0, 40]);

    // Mecanizado arranca con las 40 entregadas, aunque fundición no haya terminado.
    await actualizarTablero(sup.page);
    await abrirRegistroDeEtapa(sup.page, orden.codigo, 'Mecanizado');
    await iniciarEtapaAbierta(sup.page);
    await guardarEntrega(sup.page, { buenas: '40' });
    await expect(sup.page).toHaveURL(/\/supervisor$/);
    await esperarTodoSincronizado(sup.page);
    detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(cifras(detalle, 'mecanizado')).toEqual([40, 40, 0, 0]);
    expect(cifras(detalle, 'recepcion')).toEqual([40, 0, 0, 40]);

    // Mecanizado ya entregó todo lo que recibió (nada en proceso): desde la v2.1 (A1) la pantalla no
    // ofrece el formulario de entrega, explica dónde están las piezas y ofrece "Terminar etapa"...
    await actualizarTablero(sup.page);
    await abrirRegistroDeEtapa(sup.page, orden.codigo, 'Mecanizado');
    await expect(sup.page.getByText(/Las 40 buenas ya pasaron a Recepción/)).toBeVisible();
    await expect(sup.page.getByRole('button', { name: 'Terminar etapa' })).toBeVisible();
    await expect(sup.page.getByLabel('Piezas buenas entregadas')).toHaveCount(0);
    await sup.page.getByRole('link', { name: 'Tablero de planta' }).click();
    // ...y el servidor rechaza una pieza más si llega igual (tablero viejo, otra tablet).
    const exceso = await reportarApi(request, supervisor, orden.id, {
      etapa: 'mecanizado',
      tipo: 'avance',
      buenas: 1,
    });
    expect(exceso.status()).toBe(409);
    expect(await codigoDeError(exceso)).toBe('CONSERVACION_ETAPA');

    // Recepción parcial del coordinador: 25 de las 40 entregadas.
    const coord = await paginaNueva(browser);
    await iniciarSesionPorUI(coord.page, coordinador);
    await abrirDetalleDeOrden(coord.page, orden.codigo);
    let dialogo = await abrirDialogoRecepcion(coord.page);
    await dialogo.getByLabel('Piezas recibidas').fill('25');
    await dialogo.getByRole('button', { name: 'Guardar recepción' }).click();
    await expect(coord.page.getByText('Recepción registrada')).toBeVisible();
    detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(cifras(detalle, 'recepcion')).toEqual([40, 25, 0, 15]);
    expect(detalle.orden.estado).toBe('abierta');

    // Fundición, segundo avance: las 60 restantes (última entrega). Mecanizado recibe 60 más.
    await actualizarTablero(sup.page);
    await abrirRegistroDeEtapa(sup.page, orden.codigo, 'Fundición');
    await guardarEntrega(sup.page, { buenas: '60', fin: true });
    await expect(sup.page).toHaveURL(/\/supervisor$/);
    await esperarTodoSincronizado(sup.page);
    detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(cifras(detalle, 'fundicion')).toEqual([100, 100, 0, 0]);
    expect(cifras(detalle, 'mecanizado')).toEqual([100, 40, 0, 60]);

    await actualizarTablero(sup.page);
    await abrirRegistroDeEtapa(sup.page, orden.codigo, 'Mecanizado');
    // Mecanizado no puede entregar más de lo que recibió (60 en proceso): error visible.
    await sup.page.getByLabel('Piezas buenas entregadas').fill('61');
    await sup.page.getByRole('button', { name: 'Guardar reporte' }).click();
    await expect(alertaNoCuadra).toContainText('Disponible: 60');
    await guardarEntrega(sup.page, { buenas: '60', fin: true });
    await expect(sup.page).toHaveURL(/\/supervisor$/);
    await esperarTodoSincronizado(sup.page);
    detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(cifras(detalle, 'mecanizado')).toEqual([100, 100, 0, 0]);
    expect(cifras(detalle, 'recepcion')).toEqual([100, 25, 0, 75]);

    // Recibir más de lo entregado (76 de 75 por recibir) es un error visible; recibir las 75 cierra la orden.
    await abrirDetalleDeOrden(coord.page, orden.codigo);
    dialogo = await abrirDialogoRecepcion(coord.page);
    await dialogo.getByLabel('Piezas recibidas').fill('76');
    await dialogo.getByRole('button', { name: 'Guardar recepción' }).click();
    await expect(dialogo.getByRole('alert')).toContainText('Las piezas no cuadran');
    await dialogo.getByLabel('Piezas recibidas').fill('75');
    await dialogo.getByRole('switch', { name: /Última entrega/ }).click();
    await dialogo.getByRole('button', { name: 'Guardar recepción' }).click();
    await expect(coord.page.getByText('Recepción registrada')).toBeVisible();
    detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(cifras(detalle, 'recepcion')).toEqual([100, 100, 0, 0]);
    expect(detalle.orden.estado).toBe('cerrada');
    expect(
      detalle.reportes.filter((r) => r.etapa === 'fundicion' && r.tipo === 'avance'),
    ).toHaveLength(2);
    await Promise.all([coord.contexto.close(), sup.contexto.close()]);
  });
});
