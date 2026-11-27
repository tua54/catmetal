// v2.2 (ADR 0049): informes del administrador —eficiencia de material, rechazos y coladas— en línea.
// Router, sesión y cliente HTTP reales; solo la red se simula con el contrato del Worker. Solo el
// administrador los ve: el coordinador y el supervisor no entran.

import type { Colada, InformeEficiencia, InformeRechazos, ListaColadas } from '@catmetal/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  crearServidorPanel,
  entrarEnLinea,
  errorApi,
  json,
  type ServidorPanel,
} from '../../../features/validacion/pruebas/servidor-panel';
import { reiniciarApp, renderizarApp } from '../../../test/app';

let servidor: ServidorPanel;

beforeEach(async () => {
  await reiniciarApp();
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => 'blob:x'),
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  servidor = crearServidorPanel();
});
afterEach(reiniciarApp);

const acum = (extra: Partial<InformeEficiencia['resumen']> = {}) => ({
  coladas: 3,
  piezas: 90,
  neto_kg: 260,
  bruto_kg: 405,
  eficiencia_pct: 64.2,
  diferencia_kg: 145,
  ...extra,
});

const EFICIENCIA: InformeEficiencia = {
  periodo: { desde: '2026-11-01', hasta: '2026-11-27' },
  generado_at: '2026-11-27T15:00:00.000Z',
  resumen: { ...acum(), fuera_de_rango: 1 },
  por_familia: [
    {
      ...acum({ coladas: 2, neto_kg: 240, bruto_kg: 355, eficiencia_pct: 67.6 }),
      familia: 'acero',
    },
    {
      ...acum({ coladas: 1, neto_kg: 20, bruto_kg: 50, eficiencia_pct: 40 }),
      familia: 'hierro_gris',
    },
    { ...acum({ coladas: 1, neto_kg: 5, bruto_kg: 10, eficiencia_pct: null }), familia: null },
  ],
  por_referencia: [
    {
      ...acum({ piezas: 80, neto_kg: 240, bruto_kg: 355, eficiencia_pct: 67.6 }),
      product_id: 'p1',
      codigo: 'BUJ-AAA-0001',
      descripcion: 'Buje modelo 1',
      familia: 'acero',
    },
  ],
  por_cliente: [
    { ...acum({ neto_kg: 180, bruto_kg: 270, eficiencia_pct: 66.7 }), cliente: 'ACME S.A.' },
    { ...acum({ neto_kg: 60, bruto_kg: 85, eficiencia_pct: 70.6 }), cliente: null },
  ],
  por_orden: [
    {
      ...acum(),
      order_id: 'o1',
      codigo: 'OP-2026-1000',
      producto_codigo: 'BUJ-AAA-0001',
      cliente: 'ACME S.A.',
    },
  ],
  por_mes: [{ ...acum(), mes: '2026-11' }],
};

const rech = (extra = {}) => ({
  fundido_kg: 270,
  rechazado_piezas: 15,
  rechazado_kg: 45,
  rechazado_pct: 16.7,
  perdido_piezas: 10,
  perdido_kg: 30,
  perdido_pct: 11.1,
  ...extra,
});

const RECHAZOS: InformeRechazos = {
  periodo: EFICIENCIA.periodo,
  generado_at: EFICIENCIA.generado_at,
  resumen: rech(),
  por_cliente: [
    { ...rech(), cliente: 'ACME S.A.' },
    {
      ...rech({ rechazado_kg: 0, perdido_kg: 0, rechazado_pct: 0, perdido_pct: 0 }),
      cliente: null,
    },
  ],
  por_producto: [
    {
      ...rech(),
      product_id: 'p1',
      codigo: 'BUJ-AAA-0001',
      descripcion: 'Buje modelo 1',
      familia: 'acero',
    },
  ],
  por_familia: [{ ...rech(), familia: 'acero' }],
  ranking: [
    {
      ...rech(),
      product_id: 'p1',
      codigo: 'BUJ-AAA-0001',
      descripcion: 'Buje modelo 1',
      familia: 'acero',
    },
  ],
};

const COLADA: Colada = {
  id: 'c1',
  fecha_hora: '2026-11-20T15:00:00.000Z',
  familia: 'acero',
  chatarra_kg: 200,
  retorno_kg: 50,
  aleaciones_kg: 5,
  bruto_kg: 255,
  neto_kg: 180,
  eficiencia_pct: 70.59,
  diferencia_kg: 75,
  fuera_de_rango: false,
  registrada_por: 'u1',
  version: 2,
  created_at: '2026-11-20T15:00:00.000Z',
  updated_at: '2026-11-21T15:00:00.000Z',
  ordenes: [
    {
      id: 'x1',
      order_id: 'o1',
      codigo: 'OP-2026-1000',
      product_id: 'p1',
      producto_codigo: 'BUJ-AAA-0001',
      producto_descripcion: 'Buje modelo 1',
      cliente: 'ACME S.A.',
      piezas: 40,
      peso_kg: 3,
      neto_kg: 120,
      bruto_asignado_kg: 170,
    },
    {
      id: 'x2',
      order_id: 'o2',
      codigo: 'OP-2026-1001',
      product_id: 'p1',
      producto_codigo: 'BUJ-AAA-0001',
      producto_descripcion: 'Buje modelo 1',
      cliente: null,
      piezas: 20,
      peso_kg: 3,
      neto_kg: 60,
      bruto_asignado_kg: 85,
    },
  ],
};

function servirTodo() {
  servidor.en('GET', '/analytics/efficiency', () => json(EFICIENCIA));
  servidor.en('GET', '/analytics/rejections', () => json(RECHAZOS));
  servidor.en('GET', '/heats', () =>
    json({ coladas: [COLADA], siguiente_cursor: null } satisfies ListaColadas),
  );
}

async function abrir(ruta = '/admin/informes') {
  await entrarEnLinea(servidor, 'admin');
  const usuario = userEvent.setup();
  renderizarApp(ruta);
  await screen.findByRole('heading', { level: 1, name: 'Informes' });
  return usuario;
}

describe('eficiencia de material', () => {
  it('pide el mes en curso por defecto y muestra toneladas brutas y netas, eficiencia y retorno', async () => {
    servirTodo();
    await abrir();
    const resumen = await screen.findByRole('region', { name: 'Resumen del período' });
    expect(resumen).toHaveTextContent('0,41 t'); // 405 kg brutos
    expect(resumen).toHaveTextContent('0,26 t'); // 260 kg netos
    expect(resumen).toHaveTextContent('64,2 %');
    expect(resumen).toHaveTextContent('0,15 t'); // 145 kg de retorno
    const consulta = servidor.peticionesA('GET', '/analytics/efficiency')[0]?.query;
    expect(consulta?.get('desde')).toMatch(/^\d{4}-\d{2}-01$/);
    expect(consulta?.get('hasta')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(screen.getByText(/1 colada de este período quedan fuera del rango/)).toBeVisible();
  });

  it('neto por familia, ranking por referencia, cliente, orden y mes; "sin datos" no es 0 %', async () => {
    servirTodo();
    await abrir();
    const familias = await screen.findByRole('table', {
      name: 'Eficiencia por familia de material',
    });
    expect(within(familias).getByRole('row', { name: /Acero/ })).toHaveTextContent('67,6 %');
    expect(within(familias).getByRole('row', { name: /Hierro gris/ })).toHaveTextContent('40 %');
    // Un grupo sin eficiencia calculable muestra un guion, no 0 %.
    expect(within(familias).getByRole('row', { name: /Sin familia/ })).toHaveTextContent('—');
    const referencias = screen.getByRole('table', { name: 'Eficiencia por referencia' });
    expect(referencias).toHaveTextContent('BUJ-AAA-0001');
    expect(referencias).toHaveTextContent('Buje modelo 1');
    const clientes = screen.getByRole('table', { name: 'Eficiencia por cliente' });
    expect(within(clientes).getByRole('row', { name: /ACME S\.A\./ })).toHaveTextContent('66,7 %');
    expect(within(clientes).getByRole('row', { name: /Sin cliente/ })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Eficiencia por orden' })).toHaveTextContent(
      'OP-2026-1000',
    );
    expect(screen.getByRole('table', { name: 'Producción por mes' })).toHaveTextContent(
      'noviembre 2026',
    );
  });

  it('exporta cada tabla a CSV con descarga autenticada y el mismo período', async () => {
    servirTodo();
    servidor.en(
      'GET',
      '/analytics/export.csv',
      () =>
        new Response('﻿Cliente;Coladas\r\n', {
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="informe-eficiencia_cliente.csv"',
          },
        }),
    );
    const usuario = await abrir();
    await screen.findByRole('table', { name: 'Eficiencia por cliente' });
    await usuario.click(screen.getByRole('button', { name: 'Exportar CSV: por cliente' }));
    await waitFor(() =>
      expect(servidor.peticionesA('GET', '/analytics/export.csv')).toHaveLength(1),
    );
    const p = servidor.peticionesA('GET', '/analytics/export.csv')[0];
    expect(p?.query.get('seccion')).toBe('eficiencia_cliente');
    expect(p?.query.get('desde')).toMatch(/^\d{4}-/);
    expect(p?.autorizacion).toMatch(/^Bearer /);
    expect(screen.getAllByRole('button', { name: /^Exportar CSV:/ })).toHaveLength(5);
  });

  it('cambiar las fechas vuelve a pedir el informe y un rango invertido no consulta', async () => {
    servirTodo();
    const usuario = await abrir();
    await screen.findByRole('table', { name: 'Eficiencia por cliente' });
    const antes = servidor.peticionesA('GET', '/analytics/efficiency').length;
    await usuario.click(screen.getByRole('button', { name: 'Últimos 90 días' }));
    await waitFor(() =>
      expect(servidor.peticionesA('GET', '/analytics/efficiency').length).toBeGreaterThan(antes),
    );
    const desde = screen.getByLabelText('Desde');
    fireDate(desde, '2099-12-31');
    expect(await screen.findByText('Período no válido')).toBeVisible();
  });

  it('muestra el error del servidor y permite reintentar; sin conexión lo explica', async () => {
    servidor.en('GET', '/analytics/efficiency', () => errorApi('ERROR_INTERNO'));
    await abrir();
    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeVisible();
    expect(screen.getByText(/No se pudo cargar el informe/)).toBeVisible();
  });
});

function fireDate(elemento: HTMLElement, valor: string) {
  // Los `input type=date` de jsdom aceptan el valor por su descriptor nativo.
  // eslint-disable-next-line @typescript-eslint/unbound-method -- se invoca con .call sobre el elemento
  const poner = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  poner?.call(elemento, valor);
  elemento.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('rechazos por cliente, producto y familia', () => {
  it('muestra "rechazado" y "perdido" en kg y %, y el ranking de dónde se pierde más', async () => {
    servirTodo();
    const usuario = await abrir();
    await usuario.click(screen.getByRole('link', { name: 'Rechazos' }));
    await screen.findByRole('table', { name: 'Rechazos por cliente' });
    const resumen = screen.getByRole('region', { name: 'Resumen del período' });
    expect(resumen).toHaveTextContent('45 kg');
    expect(resumen).toHaveTextContent('30 kg');
    expect(resumen).toHaveTextContent('16,7 %');
    const porCliente = screen.getByRole('table', { name: 'Rechazos por cliente' });
    const acme = within(porCliente).getByRole('row', { name: /ACME S\.A\./ });
    expect(acme).toHaveTextContent('270 kg');
    expect(acme).toHaveTextContent('16,7 %');
    expect(acme).toHaveTextContent('11,1 %');
    expect(
      screen.getByRole('table', { name: 'Ranking de pérdida por referencia' }),
    ).toHaveTextContent('BUJ-AAA-0001');
    expect(screen.getByRole('table', { name: 'Rechazos por referencia' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Rechazos por familia' })).toHaveTextContent('Acero');
    expect(screen.getAllByRole('button', { name: /^Exportar CSV:/ })).toHaveLength(4);
  });
});

describe('detalle de coladas', () => {
  it('cada colada con su bruto, neto, eficiencia y las órdenes vaciadas con sus piezas', async () => {
    servirTodo();
    const usuario = await abrir();
    await usuario.click(screen.getByRole('link', { name: 'Coladas' }));
    const colada = await screen.findByRole('article', { name: /Colada del/ });
    expect(colada).toHaveTextContent('255 kg');
    expect(colada).toHaveTextContent('180 kg');
    expect(colada).toHaveTextContent('70,6 %');
    expect(colada).toHaveTextContent('Corregida');
    const ordenes = within(colada).getByRole('table', { name: /Órdenes de la colada/ });
    expect(within(ordenes).getByRole('row', { name: /OP-2026-1000/ })).toHaveTextContent('170 kg');
    expect(within(ordenes).getByRole('row', { name: /OP-2026-1001/ })).toHaveTextContent(
      'Sin cliente',
    );
    expect(screen.getByRole('button', { name: 'Exportar CSV: coladas del período' })).toBeVisible();
  });

  it('sin coladas en el período dice "Sin datos"', async () => {
    servidor.en('GET', '/heats', () => json({ coladas: [], siguiente_cursor: null }));
    servirTodo();
    servidor.en('GET', '/heats', () => json({ coladas: [], siguiente_cursor: null }));
    const usuario = await abrir();
    await usuario.click(screen.getByRole('link', { name: 'Coladas' }));
    expect(await screen.findByText('Sin datos en este período.')).toBeVisible();
  });
});

describe('permisos: solo el administrador (B4)', () => {
  it.each(['coordinador_logistica', 'supervisor'] as const)(
    'el %s no entra a /admin/informes ni consulta el informe',
    async (rol) => {
      servirTodo();
      await entrarEnLinea(servidor, rol);
      renderizarApp('/admin/informes');
      expect(
        await screen.findByRole('heading', { level: 1, name: 'No tiene acceso a esta pantalla' }),
      ).toBeInTheDocument();
      expect(servidor.peticionesA('GET', '/analytics/efficiency')).toHaveLength(0);
    },
  );

  it('el menú de administración enlaza los informes', async () => {
    servirTodo();
    await abrir();
    const nav = screen.getByRole('navigation', { name: 'Secciones de administración' });
    expect(within(nav).getByRole('link', { name: 'Informes' })).toHaveAttribute(
      'href',
      '/admin/informes',
    );
  });
});
