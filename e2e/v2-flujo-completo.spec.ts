// F7.2, escenario 1: flujo completo de una orden de 1000 bujes (R1-R11). El coordinador crea el producto y
// la orden con la ruta completa; el supervisor reporta las tres etapas con una novedad de 100 piezas
// con foto; el administrador la aprueba y nace la suborden `<orden>-S1`; el coordinador recibe 900 en
// la raíz y 100 en la suborden. Cada etapa conserva sus piezas y las dos órdenes se cierran solas,
// la raíz solo cuando termina también la suborden.
//
// La UI hace lo esencial de cada rol; la API (tokens reales) verifica el estado en la base.

import { expect, test } from '@playwright/test';
import { esperarTodoSincronizado } from './apoyo/consumos';
import { iniciarSesionPorUI } from './apoyo/ui';
import {
  cifras,
  codigoUnico,
  crearActores,
  crearTipoNovedadApi,
  detalleOrdenApi,
  novedadesDeOrdenApi,
  paginaNueva,
  producirApi,
} from './apoyo/v2';
import {
  abrirColaDeAprobacion,
  abrirDetalleDeOrden,
  abrirDialogoRecepcion,
  abrirRegistroDeEtapa,
  actualizarTablero,
  crearOrdenPorUI,
  crearProductoPorUI,
  filaDeNovedad,
  guardarEntrega,
  iniciarEtapaAbierta,
} from './apoyo/v2-ui';
import { requiereEtapasCompletas } from './apoyo/modulo';

// Usa el tablero de planta y otras pantallas ocultas del supervisor (v3.3, H4).
requiereEtapasCompletas();

const RUTA_COMPLETA = 'Fundición → Mecanizado → Alistamiento';

test.describe('v2: flujo completo de 1000 bujes', () => {
  test('producción por etapas con rechazo aprobado, suborden y cierre automático', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const { supervisor, coordinador, admin } = await crearActores(request, 'Flujo');
    const tipo = await crearTipoNovedadApi(request, supervisor, true);
    const producto = codigoUnico('BUJ-E2E');

    // 1. Coordinador: producto y orden de 1000 con la ruta completa (por la UI).
    const coord = await paginaNueva(browser);
    await iniciarSesionPorUI(coord.page, coordinador);
    await crearProductoPorUI(coord.page, {
      codigo: producto,
      cliente: 'CLI-E2E',
      descripcion: 'Buje de bronce 1000',
      material: 'Bronce',
      peso: '1,5',
    });
    const codigo = codigoUnico('OP-1000');
    const ordenId = await crearOrdenPorUI(coord.page, {
      productoCodigo: producto,
      codigo,
      cantidad: '1000',
      fecha: '2027-12-31',
      ruta: RUTA_COMPLETA,
    });
    let detalle = await detalleOrdenApi(request, admin, ordenId);
    expect(detalle.orden.ruta).toBe('fundicion,mecanizado,alistamiento');
    expect(detalle.orden.cantidad).toBe(1000);
    expect(detalle.saldos.map((s) => s.etapa)).toEqual([
      'fundicion',
      'mecanizado',
      'alistamiento',
      'recepcion',
    ]);

    // 2. Supervisor: inicia fundición y reporta 900 buenas + 100 rechazadas con foto.
    const sup = await paginaNueva(browser);
    await iniciarSesionPorUI(sup.page, supervisor);
    await abrirRegistroDeEtapa(sup.page, codigo, 'Fundición');
    await iniciarEtapaAbierta(sup.page);
    await guardarEntrega(sup.page, {
      buenas: '900',
      fin: true,
      novedad: {
        tipo: tipo.nombre,
        piezas: '100',
        descripcion: 'Cien piezas con poros en la colada (prueba E2E).',
        conFoto: true,
      },
    });
    await expect(sup.page).toHaveURL(/\/supervisor$/);
    await esperarTodoSincronizado(sup.page);

    detalle = await detalleOrdenApi(request, admin, ordenId);
    expect(cifras(detalle, 'fundicion')).toEqual([1000, 900, 100, 0]);
    expect(cifras(detalle, 'mecanizado')).toEqual([900, 0, 0, 900]);
    const [novedad] = await novedadesDeOrdenApi(request, admin, ordenId);
    expect(novedad?.estado).toBe('pendiente');
    expect(novedad?.cantidad).toBe(100);
    expect(novedad?.fotos).toHaveLength(1);
    expect(novedad?.fotos[0]?.subido).toBe(true);

    // 3. Administrador: aprueba la novedad en la cola y nace la suborden -S1 de 100 piezas.
    const adm = await paginaNueva(browser);
    await iniciarSesionPorUI(adm.page, admin);
    await abrirColaDeAprobacion(adm.page);
    const fila = filaDeNovedad(adm.page, codigo, tipo.nombre);
    await expect(fila).toBeVisible();
    await fila.getByRole('button', { name: 'Aprobar' }).click();
    const dialogoAprobar = adm.page.getByRole('dialog', { name: 'Aprobar novedad' });
    await dialogoAprobar.getByRole('button', { name: 'Confirmar aprobación' }).click();
    await expect(adm.page.getByText(`Novedad aprobada: ${codigo} · ${tipo.nombre}.`)).toBeVisible();
    await expect(adm.page.getByRole('link', { name: 'Ver la suborden creada' })).toBeVisible();

    detalle = await detalleOrdenApi(request, admin, ordenId);
    expect(detalle.subordenes).toHaveLength(1);
    const suborden = detalle.subordenes[0]!;
    expect(suborden.codigo).toBe(`${codigo}-S1`);
    expect(suborden.cantidad).toBe(100);
    expect(suborden.parent_id).toBe(ordenId);
    expect(suborden.origen_novedad_id).toBe(novedad?.id);
    // La novedad fue en fundición (primera etapa): la suborden repite desde esa etapa.
    expect(suborden.ruta).toBe('fundicion,mecanizado,alistamiento');
    expect(detalle.orden.estado).toBe('abierta');

    // 4. Supervisor: mecanizado y alistamiento de la raíz con lo entregado (900).
    await actualizarTablero(sup.page);
    await abrirRegistroDeEtapa(sup.page, codigo, 'Mecanizado');
    await iniciarEtapaAbierta(sup.page);
    await guardarEntrega(sup.page, { buenas: '900', fin: true });
    await expect(sup.page).toHaveURL(/\/supervisor$/);
    await esperarTodoSincronizado(sup.page);
    await actualizarTablero(sup.page);
    await abrirRegistroDeEtapa(sup.page, codigo, 'Alistamiento');
    await iniciarEtapaAbierta(sup.page);
    await guardarEntrega(sup.page, { buenas: '900', fin: true });
    await expect(sup.page).toHaveURL(/\/supervisor$/);
    await esperarTodoSincronizado(sup.page);

    // 5. Conservación por etapa en el servidor: lo que entra a una etapa es lo que entregó la anterior.
    detalle = await detalleOrdenApi(request, admin, ordenId);
    expect(cifras(detalle, 'fundicion')).toEqual([1000, 900, 100, 0]);
    expect(cifras(detalle, 'mecanizado')).toEqual([900, 900, 0, 0]);
    expect(cifras(detalle, 'alistamiento')).toEqual([900, 900, 0, 0]);
    expect(cifras(detalle, 'recepcion')).toEqual([900, 0, 0, 900]);
    for (const s of detalle.saldos) {
      expect(s.entradas, `conservación en ${s.etapa}`).toBe(s.buenas + s.detenidas + s.en_proceso);
    }

    // 6. Coordinador: recibe las 900 de la raíz (por la UI).
    await abrirDetalleDeOrden(coord.page, codigo);
    let dialogo = await abrirDialogoRecepcion(coord.page);
    await dialogo.getByLabel('Piezas recibidas').fill('900');
    await dialogo.getByRole('switch', { name: /Última entrega/ }).click();
    await dialogo.getByRole('button', { name: 'Guardar recepción' }).click();
    await expect(coord.page.getByText('Recepción registrada')).toBeVisible();

    // La raíz recibió todo, pero NO se cierra: su suborden sigue abierta.
    detalle = await detalleOrdenApi(request, admin, ordenId);
    expect(cifras(detalle, 'recepcion')).toEqual([900, 900, 0, 0]);
    expect(detalle.orden.estado).toBe('abierta');
    expect(detalle.orden.cerrada_at).toBeNull();

    // 7. La suborden: el supervisor la produce (100 en cada etapa) y el coordinador recibe 100.
    for (const etapa of ['fundicion', 'mecanizado', 'alistamiento']) {
      await producirApi(request, supervisor, suborden.id, etapa, 100);
    }
    let detalleSuborden = await detalleOrdenApi(request, admin, suborden.id);
    expect(cifras(detalleSuborden, 'recepcion')).toEqual([100, 0, 0, 100]);
    expect(detalleSuborden.orden.estado).toBe('abierta');

    await abrirDetalleDeOrden(coord.page, suborden.codigo);
    dialogo = await abrirDialogoRecepcion(coord.page);
    await dialogo.getByLabel('Piezas recibidas').fill('100');
    await dialogo.getByRole('switch', { name: /Última entrega/ }).click();
    await dialogo.getByRole('button', { name: 'Guardar recepción' }).click();
    await expect(coord.page.getByText('Recepción registrada')).toBeVisible();

    // 8. Las dos órdenes se cierran solas.
    detalleSuborden = await detalleOrdenApi(request, admin, suborden.id);
    expect(detalleSuborden.orden.estado).toBe('cerrada');
    expect(detalleSuborden.orden.cerrada_at).not.toBeNull();
    detalle = await detalleOrdenApi(request, admin, ordenId);
    expect(detalle.orden.estado).toBe('cerrada');
    expect(detalle.orden.cerrada_at).not.toBeNull();
    // Una orden cerrada ya no admite recepciones (el botón desaparece del detalle). Se recarga la app:
    // el detalle de la raíz estaba en la caché de consultas (vigente 30 s, query-client.ts).
    await coord.page.reload();
    await abrirDetalleDeOrden(coord.page, codigo);
    await expect(
      coord.page.getByText('La orden está cerrada: ya no admite recepciones.'),
    ).toBeVisible();

    await Promise.all([coord.contexto.close(), sup.contexto.close(), adm.contexto.close()]);
  });
});
