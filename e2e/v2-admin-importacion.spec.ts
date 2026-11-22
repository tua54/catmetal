// F7.2, escenarios 8 y 9: correcciones auditadas del administrador (con valor anterior desactualizado)
// e importación de productos con las muestras anonimizadas (CSV y XLSX), sin duplicar.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { ListaAuditoria } from '../packages/shared/src/reportes';
import type { ListaProductos } from '../packages/shared/src/esquemas-produccion';
import { iniciarSesionPorUI } from './apoyo/ui';
import {
  codigoDeError,
  codigoUnico,
  crearActores,
  crearOrdenApi,
  crearProductoApi,
  detalleOrdenApi,
  llamarApi,
  llamarApiOk,
  paginaNueva,
  reportarApi,
} from './apoyo/v2';

const DIR_MUESTRAS = join(import.meta.dirname, '..', 'docs', 'referencia', 'v2', 'muestras');
const CSV = join(DIR_MUESTRAS, 'productos-muestra.csv');
const XLSX = join(DIR_MUESTRAS, 'productos-muestra.xlsx');

test.describe('v2: correcciones del administrador e importación de productos', () => {
  test('correcciones: cantidad de la orden y piezas de un reporte, con un valor anterior desactualizado', async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const { supervisor, coordinador, admin } = await crearActores(request, 'Correccion');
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
      buenas: 60,
    });
    expect(avance.status()).toBe(201);

    const adm = await paginaNueva(browser);
    const { page } = adm;
    await iniciarSesionPorUI(page, admin);
    await page.getByRole('link', { name: 'Correcciones', exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/correcciones$/);
    await expect(page.getByRole('heading', { name: 'Corregir un dato' })).toBeVisible();

    async function elegirOrdenYDato(dato: string): Promise<void> {
      const ordenes = page.getByRole('combobox', { name: 'Orden', exact: true });
      await ordenes.selectOption({ label: orden.codigo });
      await page.getByRole('combobox', { name: 'Dato a corregir' }).selectOption({ label: dato });
    }
    async function llenarYEnviar(nuevo: string, motivo: string): Promise<void> {
      await page.getByLabel('Valor nuevo').fill(nuevo);
      await page.getByLabel('Motivo de la corrección').fill(motivo);
      await page.getByRole('button', { name: 'Registrar corrección' }).click();
    }

    // 1. Cantidad de la orden: 100 → 120 (el valor actual lo lee la pantalla del servidor).
    await elegirOrdenYDato('Cantidad de la orden');
    await expect(page.getByLabel('Valor actual')).toHaveValue('100');
    await llenarYEnviar('120', 'El cliente amplió el pedido a 120 piezas (prueba E2E).');
    await expect(
      page.getByText('El dato quedó actualizado y la corrección aparece en la lista.'),
    ).toBeVisible();
    let detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(detalle.orden.cantidad).toBe(120);
    expect(detalle.saldos.find((s) => s.etapa === 'fundicion')?.entradas).toBe(120);

    // 2. Piezas buenas de un reporte: 60 → 50.
    await elegirOrdenYDato('Piezas buenas del reporte de Fundición (60)');
    await expect(page.getByLabel('Valor actual')).toHaveValue('60');
    await llenarYEnviar('50', 'Se contaron mal las piezas del avance (prueba E2E).');
    await expect(
      page.getByText('El dato quedó actualizado y la corrección aparece en la lista.'),
    ).toBeVisible();
    detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(detalle.reportes.find((r) => r.tipo === 'avance')?.buenas).toBe(50);

    // 3. Valor anterior desactualizado: la pantalla leyó 120; otra corrección lo cambia a 130 y la
    //    nuestra (con valor_anterior = 120) se rechaza con un error visible, sin tocar nada.
    await elegirOrdenYDato('Cantidad de la orden');
    await expect(page.getByLabel('Valor actual')).toHaveValue('120');
    await llamarApiOk(request, admin, 'POST', '/corrections', {
      entidad: 'mfg_orders',
      entidad_id: orden.id,
      campo: 'cantidad',
      valor_anterior: '120',
      valor_nuevo: '130',
      motivo: 'Otra corrección anterior (prueba E2E).',
    });
    await llenarYEnviar('140', 'Intento con el valor viejo (prueba E2E).');
    await expect(
      page.getByRole('alert').filter({ hasText: 'No se guardó la corrección' }),
    ).toContainText('El dato cambió mientras usted lo corregía');
    detalle = await detalleOrdenApi(request, admin, orden.id);
    expect(detalle.orden.cantidad).toBe(130);
    // Lo mismo por API: el servidor responde CORRECCION_DESACTUALIZADA.
    const viejo = await llamarApi(request, admin, 'POST', '/corrections', {
      entidad: 'mfg_orders',
      entidad_id: orden.id,
      campo: 'cantidad',
      valor_anterior: '120',
      valor_nuevo: '140',
      motivo: 'Intento con el valor viejo (prueba E2E).',
    });
    expect(viejo.status()).toBe(409);
    expect(await codigoDeError(viejo)).toBe('CORRECCION_DESACTUALIZADA');

    // 4. La lista de correcciones de la orden (la pantalla y el servidor) y la auditoría.
    // Se recarga la app: la lista de la orden estaba en la caché de consultas (vigente 30 s) y la
    // tercera corrección se hizo por API.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Corregir un dato' })).toBeVisible();
    await page
      .getByRole('combobox', { name: 'Orden', exact: true })
      .selectOption({ label: orden.codigo });
    const lista = page.getByRole('list', { name: 'Correcciones registradas' });
    await expect(lista.getByRole('listitem')).toHaveCount(3);
    await expect(lista).toContainText('100 → 120');
    await expect(lista).toContainText('60 → 50');
    await expect(lista).toContainText('120 → 130');
    await expect(lista).toContainText('Se contaron mal las piezas del avance (prueba E2E).');

    expect(
      detalle.correcciones.map((c) => [c.campo, c.valor_anterior, c.valor_nuevo, c.corregido_por]),
    ).toEqual(
      expect.arrayContaining([
        ['cantidad', '100', '120', admin.id],
        ['buenas', '60', '50', admin.id],
        ['cantidad', '120', '130', admin.id],
      ]),
    );
    expect(detalle.correcciones).toHaveLength(3);

    const auditoria = await llamarApiOk<ListaAuditoria>(request, admin, 'GET', '/audit?limite=200');
    const deLaOrden = auditoria.entradas.filter(
      (e) => e.order_id === orden.id && e.accion === 'correccion.crear',
    );
    expect(deLaOrden).toHaveLength(3);
    expect(deLaOrden.every((e) => e.actor?.id === admin.id)).toBe(true);

    // El historial del administrador muestra las acciones en texto legible.
    await page.getByRole('link', { name: 'Historial', exact: true }).click();
    await expect(page.getByRole('list', { name: 'Historial de acciones' })).toContainText(
      'Corrección registrada',
    );
    await adm.contexto.close();
  });

  test('importación de productos: muestras CSV y XLSX, vista previa de un archivo derivado, aplicar y repetir sin duplicar', async ({
    browser,
    request,
  }, testInfo) => {
    test.setTimeout(240_000);
    const { coordinador } = await crearActores(request, 'Importa');
    // Líneas de datos de la muestra (separador `;`, con BOM). El seed local ya trae este catálogo.
    const lineas = readFileSync(CSV, 'utf8')
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .filter((linea) => linea.trim() !== '');
    const encabezado = lineas[0]!;
    const filas = lineas.slice(1).map((linea) => linea.split(';'));
    const codigosMuestra = filas.map((f) => f[0]!);
    expect(filas.length).toBeGreaterThan(20);

    async function productos(): Promise<{ codigo: string; descripcion: string }[]> {
      const todos: { codigo: string; descripcion: string }[] = [];
      let cursor = '';
      do {
        const pagina = await llamarApiOk<ListaProductos>(
          request,
          coordinador,
          'GET',
          `/products?limite=100${cursor === '' ? '' : `&cursor=${cursor}`}`,
        );
        todos.push(...pagina.productos);
        cursor = pagina.siguiente_cursor ?? '';
      } while (cursor !== '');
      return todos;
    }
    const antes = await productos();
    const codigosAntes = new Set(antes.map((p) => p.codigo));
    expect(codigosMuestra.every((c) => codigosAntes.has(c))).toBe(true);

    // Archivo derivado de la muestra: 2 productos con otra descripción (cambian), 3 nuevos, un peso
    // inválido y un código repetido dentro del archivo (errores).
    const sufijo = codigoUnico('IMP');
    const nuevos = [1, 2, 3].map((n) => `${sufijo}-${String(n)}`);
    const editadas = filas
      .slice(0, 2)
      .map((f) => [f[0]!, f[1]!, `${f[2]!} revisado`, f[3]!, f[4]!]);
    const derivado = [
      encabezado,
      ...editadas.map((f) => f.join(';')),
      ...nuevos.map((c) => `${c};CLI-E2E;Pieza ${c};Bronce;1,25`),
      `${sufijo}-PESO;CLI-E2E;Pieza con peso inválido;Bronce;abc`,
      ...filas.slice(2, 4).map((f) => f.join(';')),
      filas[3]!.join(';'),
    ].join('\n');
    const rutaDerivado = testInfo.outputPath('productos-derivado.csv');
    mkdirSync(dirname(rutaDerivado), { recursive: true });
    writeFileSync(rutaDerivado, `\uFEFF${derivado}\n`, 'utf8');

    const coord = await paginaNueva(browser);
    const { page } = coord;
    await iniciarSesionPorUI(page, coordinador);
    await page.getByRole('link', { name: 'Productos', exact: true }).click();
    await page.getByRole('link', { name: 'Importar desde Excel o CSV' }).click();
    await expect(page.getByRole('heading', { name: 'Importar productos', level: 1 })).toBeVisible();

    const resumen = (etiqueta: string) =>
      page
        .getByRole('list', { name: 'Resumen de la vista previa' })
        .getByRole('listitem')
        .filter({ hasText: etiqueta });
    const cargar = async (ruta: string): Promise<void> => {
      await page.getByLabel('Archivo de productos (.xlsx o .csv)').setInputFiles(ruta);
    };
    const aplicar = page.getByRole('button', { name: 'Aplicar importación' });

    // 1. Las dos muestras (CSV y XLSX) traen el catálogo del seed: todo «sin cambios», nada que aplicar.
    for (const muestra of [CSV, XLSX]) {
      await cargar(muestra);
      await expect(page.getByRole('heading', { name: 'Vista previa' })).toBeVisible();
      await expect(resumen('Sin cambios')).toContainText(String(codigosMuestra.length));
      await expect(resumen('Nuevas')).toContainText('0');
      await expect(resumen('Cambian')).toContainText('0');
      await expect(resumen('Con error')).toContainText('0');
      await expect(aplicar).toBeDisabled();
      await page.getByRole('button', { name: 'Elegir otro archivo' }).click();
    }
    expect(await productos()).toHaveLength(antes.length);

    // 2. El archivo derivado: vista previa con nuevas, cambian y errores; se aplica lo aplicable.
    await cargar(rutaDerivado);
    await expect(page.getByRole('heading', { name: 'Vista previa' })).toBeVisible();
    await expect(resumen('Nuevas')).toContainText('3');
    await expect(resumen('Cambian')).toContainText('2');
    await expect(page.getByText('Hay filas con error')).toBeVisible();
    await expect(resumen('Con error')).not.toContainText(/^Con error\s*0$/);
    await aplicar.click();
    await expect(page.getByRole('heading', { name: 'Importación aplicada' })).toBeVisible();
    await expect(page.getByText('3 productos nuevos creados.')).toBeVisible();
    await expect(page.getByText('2 productos actualizados.')).toBeVisible();

    // En el servidor: 3 productos más, 2 con la descripción nueva y ningún código duplicado.
    const despues = await productos();
    expect(despues).toHaveLength(antes.length + 3);
    expect(new Set(despues.map((p) => p.codigo)).size).toBe(despues.length);
    for (const c of nuevos) {
      expect(despues.some((p) => p.codigo === c)).toBe(true);
    }
    for (const f of editadas) {
      expect(despues.find((p) => p.codigo === f[0])?.descripcion).toBe(f[2]);
    }

    // Los productos importados aparecen en la lista de la pantalla.
    await page.getByRole('link', { name: 'Ver productos' }).click();
    await expect(page.getByRole('heading', { name: 'Productos', level: 1 })).toBeVisible();
    await page.getByLabel('Buscar').fill(nuevos[0]!);
    await expect(page.getByRole('list', { name: 'Productos' }).getByRole('listitem')).toHaveCount(
      1,
    );
    await expect(page.getByRole('list', { name: 'Productos' })).toContainText(nuevos[0]!);

    // 3. El mismo archivo otra vez: se reclasifica contra lo ya aplicado (nada nuevo, nada que cambie,
    //    los errores siguen siendo errores) y no hay nada que aplicar: no duplica.
    await page.getByRole('link', { name: 'Importar desde Excel o CSV' }).click();
    await cargar(rutaDerivado);
    await expect(page.getByRole('heading', { name: 'Vista previa' })).toBeVisible();
    await expect(resumen('Nuevas')).toContainText('0');
    await expect(resumen('Cambian')).toContainText('0');
    await expect(resumen('Sin cambios')).toContainText('6');
    await expect(aplicar).toBeDisabled();
    expect(await productos()).toHaveLength(antes.length + 3);
    await coord.contexto.close();
  });
});
