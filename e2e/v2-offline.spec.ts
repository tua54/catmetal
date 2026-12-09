// F7.2, escenario 5: el supervisor registra sin conexión el inicio de una etapa, un avance y una
// novedad con foto; la interfaz los muestra «pendientes»; al reconectar se envían solos, el servidor
// los tiene y la foto llega a R2 (se descarga con el token del administrador).

import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { esperarTodoSincronizado, pildora } from './apoyo/consumos';
import { cortarRed, restablecerRed } from './apoyo/red';
import { iniciarSesionPorUI } from './apoyo/ui';
import {
  cifras,
  crearActores,
  crearOrdenApi,
  crearProductoApi,
  crearTipoNovedadApi,
  detalleOrdenApi,
  llamarApi,
  novedadesDeOrdenApi,
  paginaNueva,
} from './apoyo/v2';
import {
  abrirRegistroDeEtapa,
  buscarOrdenEnTablero,
  esperarServiceWorkerActivo,
  guardarEntrega,
  iniciarEtapaAbierta,
  llenarNovedad,
} from './apoyo/v2-ui';
import { requiereEtapasCompletas } from './apoyo/modulo';

// Usa el tablero de planta y otras pantallas ocultas del supervisor (v3.3, H4).
requiereEtapasCompletas();

test.describe('v2: registro de planta sin conexión', () => {
  test('inicio, avance y novedad con foto sin red quedan pendientes y llegan solos al reconectar', async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const { supervisor, coordinador, admin } = await crearActores(request, 'Offline');
    const tipo = await crearTipoNovedadApi(request, supervisor, true);
    const producto = await crearProductoApi(request, coordinador);
    const orden = await crearOrdenApi(request, coordinador, producto, 200, 'fundicion');

    // 1. Con conexión: login y descarga del tablero (la orden queda en la tablet).
    const sup = await paginaNueva(browser);
    const { page, contexto } = sup;
    await iniciarSesionPorUI(page, supervisor);
    await buscarOrdenEnTablero(page, orden.codigo);
    await esperarTodoSincronizado(page);
    await esperarServiceWorkerActivo(page);

    // 2. Se corta la red: la píldora lo dice.
    await cortarRed(contexto);
    await expect(pildora(page, /Sin conexión/)).toBeVisible();

    // 3. Inicio y avance sin conexión.
    await abrirRegistroDeEtapa(page, orden.codigo, 'Fundición');
    await iniciarEtapaAbierta(page);
    await guardarEntrega(page, { buenas: '80' });
    await expect(page).toHaveURL(/\/supervisor$/);

    // 4. Novedad suelta con foto, también sin conexión.
    await buscarOrdenEnTablero(page, orden.codigo);
    await page
      .getByRole('link', {
        name: `Registrar novedad en Fundición de la orden ${orden.codigo}`,
        exact: true,
      })
      .click();
    await expect(
      page.getByRole('heading', { name: `Novedad · Fundición · ${orden.codigo}`, level: 1 }),
    ).toBeVisible();
    await llenarNovedad(page, {
      tipo: tipo.nombre,
      piezas: '20',
      descripcion: 'Veinte piezas con rebaba excesiva, registradas sin conexión (prueba E2E).',
      conFoto: true,
    });
    await page.getByRole('button', { name: 'Guardar novedad' }).click();
    await expect(page).toHaveURL(/\/supervisor$/);

    // 5. La UI muestra los registros pendientes y la píldora lo cuenta; el servidor aún no sabe nada.
    await expect(page.getByText('Pendiente de sync').first()).toBeVisible();
    await expect(page.getByText(/registros pendientes de enviar/)).toBeVisible();
    await expect(pildora(page, /Sin conexión.*por sincronizar/)).toBeVisible();
    const antes = await detalleOrdenApi(request, admin, orden.id);
    expect(antes.reportes).toHaveLength(0);
    expect(antes.novedades).toHaveLength(0);
    expect(cifras(antes, 'fundicion')).toEqual([200, 0, 0, 200]);

    // 6. Se restablece la red: se envía solo y la app vuelve a «Todo sincronizado».
    await restablecerRed(contexto);
    await esperarTodoSincronizado(page);
    await expect(page.getByText('Pendiente de sync')).toHaveCount(0);

    // 7. En el servidor: inicio, avance y novedad (con su foto ya subida) del supervisor.
    const detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(detalle.reportes.map((r) => [r.tipo, r.buenas, r.reportado_por])).toEqual(
      expect.arrayContaining([
        ['inicio', 0, supervisor.id],
        ['avance', 80, supervisor.id],
      ]),
    );
    expect(detalle.reportes).toHaveLength(2);
    expect(cifras(detalle, 'fundicion')).toEqual([200, 80, 20, 100]);
    const novedades = await novedadesDeOrdenApi(request, admin, orden.id);
    expect(novedades).toHaveLength(1);
    const novedad = novedades[0]!;
    expect(novedad.estado).toBe('pendiente');
    expect(novedad.cantidad).toBe(20);
    expect(novedad.reportado_por).toBe(supervisor.id);
    expect(novedad.falta_foto).toBe(false);
    expect(novedad.fotos).toHaveLength(1);
    const foto = novedad.fotos[0]!;
    expect(foto.subido).toBe(true);
    expect(foto.mime).toBe('image/jpeg');

    // 8. La foto está en R2: GET /incident-photos/:id la sirve (con el token del administrador).
    const respuesta = await llamarApi(request, admin, 'GET', `/incident-photos/${foto.id}`);
    expect(respuesta.status()).toBe(200);
    expect(respuesta.headers()['content-type']).toBe('image/jpeg');
    const bytes = await respuesta.body();
    expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    expect(bytes.length).toBe(foto.tamano_bytes);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(foto.sha256);
    await contexto.close();
  });
});
