// F6.1 (cliente): pantalla de indicadores, solo del admin desde la v2.2 (B4, ADR 0049). Período en
// días de Bogotá, tablas y barras accesibles, exportación CSV por sección con descarga autenticada.

import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { indicadores } from '../../../features/indicadores/pruebas/fabricas';
import type { Indicadores } from '../../../features/indicadores/tipos';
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

function servir(datos: Indicadores = indicadores()) {
  servidor.en('GET', '/indicators', () => json(datos));
}

async function abrir(rol: 'coordinador_logistica' | 'admin' = 'admin') {
  await entrarEnLinea(servidor, rol);
  const usuario = userEvent.setup();
  renderizarApp('/coordinador/indicadores');
  await screen.findByRole('heading', { level: 1, name: 'Indicadores de producción' });
  return usuario;
}

describe('indicadores', () => {
  it('pide el período por defecto (últimos 30 días) y muestra cada sección', async () => {
    servir();
    await abrir();
    await screen.findByRole('table', { name: 'Piezas buenas por etapa' });
    const consulta = servidor.peticionesA('GET', '/indicators')[0]?.query;
    expect(consulta?.get('desde')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(consulta?.get('hasta')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(String(consulta?.get('desde')) <= String(consulta?.get('hasta'))).toBe(true);

    const etapas = screen.getByRole('table', { name: 'Piezas buenas por etapa' });
    const fundicion = within(etapas).getByRole('row', { name: /Fundición/ });
    expect(fundicion).toHaveTextContent('95');
    expect(fundicion).toHaveTextContent('5');
    expect(fundicion).toHaveTextContent('95 %');
    // Sin piezas: no es 0 %, es "sin datos".
    expect(within(etapas).getByRole('row', { name: /Alistamiento/ })).toHaveTextContent('—');
    expect(screen.getByRole('table', { name: 'Piezas buenas por producto' })).toHaveTextContent(
      'PR-100',
    );
    expect(screen.getByRole('table', { name: 'Piezas buenas por supervisor' })).toHaveTextContent(
      'Ana Gómez',
    );
    expect(screen.getByRole('table', { name: 'Rechazos por tipo de novedad' })).toHaveTextContent(
      'Poro',
    );
    expect(screen.getByRole('table', { name: 'Tiempo por etapa' })).toHaveTextContent('12,5');
  });

  it('muestra el cumplimiento de entrega y el avance por orden y por orden de compra', async () => {
    servir();
    await abrir();
    const cumplimiento = await screen.findByRole('region', { name: 'Cumplimiento de entrega' });
    expect(cumplimiento).toHaveTextContent('A tiempo');
    expect(cumplimiento).toHaveTextContent('70 %');
    expect(within(cumplimiento).getByText('Vencidas abiertas').closest('div')).toHaveTextContent(
      '2',
    );

    const ordenes = screen.getByRole('table', { name: 'Avance por orden de producción' });
    const orden = within(ordenes).getByRole('row', { name: /LOTE-001/ });
    expect(within(orden).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '60');
    expect(orden).toHaveTextContent('Vencida');

    const compras = screen.getByRole('table', { name: 'Avance por orden de compra' });
    const compra = within(compras).getByRole('row', { name: /OC-1001/ });
    expect(within(compra).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
    expect(compra).toHaveTextContent('50 de 200');
  });

  it('un período personalizado vuelve a pedir los datos con esos días', async () => {
    servir();
    const usuario = await abrir();
    await screen.findByRole('table', { name: 'Piezas buenas por etapa' });
    const desde = screen.getByLabelText('Desde');
    const hasta = screen.getByLabelText('Hasta');
    await usuario.clear(desde);
    await usuario.type(desde, '2026-11-01');
    await usuario.clear(hasta);
    await usuario.type(hasta, '2026-11-15');
    await waitFor(() =>
      expect(
        servidor
          .peticionesA('GET', '/indicators')
          .some(
            (p) => p.query.get('desde') === '2026-11-01' && p.query.get('hasta') === '2026-11-15',
          ),
      ).toBe(true),
    );
  });

  it('con el rango invertido avisa y no consulta', async () => {
    servir();
    const usuario = await abrir();
    await screen.findByRole('table', { name: 'Piezas buenas por etapa' });
    const antes = servidor.peticionesA('GET', '/indicators').length;
    const desde = screen.getByLabelText('Desde');
    await usuario.clear(desde);
    await usuario.type(desde, '2999-01-01');
    expect(await screen.findByText(/no puede ser posterior/i)).toBeVisible();
    // Ninguna consulta nueva con el rango invertido.
    expect(
      servidor
        .peticionesA('GET', '/indicators')
        .slice(antes)
        .some((p) => p.query.get('desde') === '2999-01-01'),
    ).toBe(false);
  });

  it('muestra "sin datos" cuando el período está vacío', async () => {
    servir(
      indicadores({
        eficiencia: { por_etapa: [], por_producto: [], por_supervisor: [] },
        rechazos_por_tipo: [],
        tiempos_por_etapa: [],
        avance_ordenes: [],
        avance_ordenes_compra: [],
        cumplimiento: {
          cerradas: 0,
          a_tiempo: 0,
          tarde: 0,
          pct_a_tiempo: null,
          abiertas_vencidas: 0,
        },
      }),
    );
    await abrir();
    expect((await screen.findAllByText(/Sin datos en este período/)).length).toBeGreaterThanOrEqual(
      5,
    );
  });

  it('muestra el error del servidor y permite reintentar', async () => {
    servidor.en('GET', '/indicators', () => errorApi('ERROR_INTERNO'));
    await abrir();
    // Reintenta una vez (error 5xx) antes de mostrar el error.
    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeVisible();
    expect(screen.getByText(/No se pudieron cargar los indicadores/)).toBeVisible();
  });

  it('exporta cada sección a CSV con descarga autenticada y el mismo período', async () => {
    servir();
    servidor.en(
      'GET',
      '/indicators/export.csv',
      () =>
        new Response('﻿clave;buenas\r\n', {
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="indicadores-eficiencia_etapa.csv"',
          },
        }),
    );
    const usuario = await abrir();
    await screen.findByRole('table', { name: 'Piezas buenas por etapa' });
    await usuario.click(
      screen.getByRole('button', { name: 'Exportar CSV: piezas buenas por etapa' }),
    );
    await waitFor(() =>
      expect(servidor.peticionesA('GET', '/indicators/export.csv')).toHaveLength(1),
    );
    const peticion = servidor.peticionesA('GET', '/indicators/export.csv')[0];
    expect(peticion?.query.get('seccion')).toBe('eficiencia_etapa');
    expect(peticion?.query.get('desde')).toMatch(/^\d{4}-/);
    expect(peticion?.autorizacion).toMatch(/^Bearer /);
    // Las 7 secciones tienen su botón.
    expect(screen.getAllByRole('button', { name: /^Exportar CSV:/ })).toHaveLength(7);
  });

  it('el coordinador no la ve (B4: informes solo del administrador)', async () => {
    servir();
    await entrarEnLinea(servidor, 'coordinador_logistica');
    renderizarApp('/coordinador/indicadores');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'No tiene acceso a esta pantalla' }),
    ).toBeInTheDocument();
    expect(servidor.peticionesA('GET', '/indicators')).toHaveLength(0);
  });

  it('sin conexión explica que necesita conexión', async () => {
    servir();
    await entrarEnLinea(servidor, 'admin');
    servidor.caido = true;
    renderizarApp('/coordinador/indicadores');
    expect(
      await screen.findByRole('heading', { name: 'Esta pantalla necesita conexión' }),
    ).toBeVisible();
  });
});
