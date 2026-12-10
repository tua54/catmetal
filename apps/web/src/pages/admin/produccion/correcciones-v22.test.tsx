// v2.2.1 · K2: la pantalla guiada de correcciones ofrece los campos de la v2.2: el vínculo de la
// orden de producción con la orden de compra (cliente) y los datos de una colada (kg de chatarra,
// retorno y aleaciones, y piezas por orden). Mismo contrato del Worker que el resto de pantallas.

import {
  uuidv7,
  type Colada,
  type ListaColadas,
  type ListaOrdenesProduccion,
  type OrdenCompra,
} from '@catmetal/shared';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { detalleDe, ordenProduccion, saldosDe } from '../../../features/logistica/pruebas/fabricas';
import {
  crearServidorPanel,
  entrarEnLinea,
  json,
  type ServidorPanel,
} from '../../../features/validacion/pruebas/servidor-panel';
import { reiniciarApp, renderizarApp } from '../../../test/app';

let servidor: ServidorPanel;

beforeEach(async () => {
  await reiniciarApp();
  servidor = crearServidorPanel();
});
afterEach(reiniciarApp);

const AHORA = '2026-11-20T15:00:00.000Z';

function ordenCompra(numero: string, cliente: string): OrdenCompra {
  return {
    id: uuidv7(),
    numero,
    cliente,
    fecha: '2026-11-01',
    fecha_envio: null,
    observaciones: null,
    creada_por: uuidv7(),
    pdf_tamano_bytes: 300,
    pdf_sha256: 'a'.repeat(64),
    pdf_subido: true,
    pdf_subido_at: AHORA,
    estado: 'abierta',
    cerrada_at: null,
    falta_pdf: false,
    created_at: AHORA,
    updated_at: AHORA,
  };
}

const OC_1 = ordenCompra('OC-100', 'Minera del Sur');
const OC_2 = ordenCompra('OC-200', 'Cementos Andinos');

const ORDEN_VINCULADA = ordenProduccion({
  codigo: 'LOTE-001',
  purchase_order_id: OC_1.id,
  orden_compra_numero: OC_1.numero,
  cliente: OC_1.cliente,
});

const COLADA: Colada = {
  id: uuidv7(),
  fecha_hora: AHORA,
  familia: 'acero',
  chatarra_kg: 100,
  retorno_kg: 50,
  aleaciones_kg: 20,
  bruto_kg: 170,
  neto_kg: 150,
  eficiencia_pct: 88.2,
  diferencia_kg: 20,
  fuera_de_rango: false,
  registrada_por: uuidv7(),
  version: 1,
  created_at: AHORA,
  updated_at: AHORA,
  ordenes: [
    {
      id: uuidv7(),
      order_id: ORDEN_VINCULADA.id,
      codigo: 'LOTE-001',
      product_id: ORDEN_VINCULADA.product_id,
      producto_codigo: 'PR-100',
      producto_descripcion: 'Brida de acero',
      cliente: OC_1.cliente,
      piezas: 100,
      peso_kg: 1.5,
      neto_kg: 150,
      bruto_asignado_kg: 170,
    },
  ],
};

function servirTodo(orden = ORDEN_VINCULADA) {
  servidor.en('GET', '/mfg-orders', () =>
    json({
      ordenes: [{ ...orden, saldos: saldosDe(orden.ruta) }],
      siguiente_cursor: null,
    } satisfies ListaOrdenesProduccion),
  );
  servidor.en('GET', `/mfg-orders/${orden.id}`, () => json(detalleDe(orden)));
  servidor.en('GET', '/corrections', () => json({ correcciones: [], siguiente_cursor: null }));
  servidor.en('GET', '/purchase-orders', () =>
    json({ ordenes_compra: [OC_1, OC_2], siguiente_cursor: null }),
  );
  servidor.en('GET', '/heats', () =>
    json({ coladas: [COLADA], siguiente_cursor: null } satisfies ListaColadas),
  );
  servidor.en('POST', '/corrections', () => json({ id: uuidv7() }, 201));
}

async function abrir() {
  await entrarEnLinea(servidor, 'admin');
  const usuario = userEvent.setup();
  renderizarApp('/admin/correcciones');
  await screen.findByRole('heading', { name: 'Corregir un dato' });
  return usuario;
}

describe('correcciones v2.2: vínculo con la orden de compra', () => {
  it('cambia la orden de compra eligiéndola de la lista (no escribiendo un id)', async () => {
    servirTodo();
    const usuario = await abrir();
    await screen.findByRole('option', { name: 'LOTE-001' });
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Orden' }), ['LOTE-001']);
    await usuario.selectOptions(await screen.findByRole('combobox', { name: 'Dato a corregir' }), [
      'Orden de compra (cliente) de la orden (OC-100)',
    ]);
    // Muestra el número, no el id; el valor nuevo es una lista de órdenes de compra.
    expect(screen.getByRole('textbox', { name: 'Valor actual' })).toHaveValue('OC-100');
    await screen.findByRole('option', { name: 'OC-200 · Cementos Andinos' });
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Valor nuevo' }), [
      'OC-200 · Cementos Andinos',
    ]);
    await usuario.type(screen.getByRole('textbox', { name: /Motivo/ }), 'Cliente equivocado');
    await usuario.click(screen.getByRole('button', { name: 'Registrar corrección' }));

    expect(await screen.findByText('Corrección registrada')).toBeInTheDocument();
    expect(servidor.peticionesA('POST', '/corrections')[0]?.cuerpo).toEqual({
      entidad: 'mfg_orders',
      entidad_id: ORDEN_VINCULADA.id,
      campo: 'purchase_order_id',
      valor_anterior: OC_1.id,
      valor_nuevo: OC_2.id,
      motivo: 'Cliente equivocado',
    });
  });

  it('quita el vínculo enviando valor vacío («sin cliente»)', async () => {
    servirTodo();
    const usuario = await abrir();
    await screen.findByRole('option', { name: 'LOTE-001' });
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Orden' }), ['LOTE-001']);
    await usuario.selectOptions(await screen.findByRole('combobox', { name: 'Dato a corregir' }), [
      'Orden de compra (cliente) de la orden (OC-100)',
    ]);
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Valor nuevo' }), [
      'Sin orden de compra (quitar el vínculo)',
    ]);
    await usuario.type(screen.getByRole('textbox', { name: /Motivo/ }), 'Era para stock');
    await usuario.click(screen.getByRole('button', { name: 'Registrar corrección' }));

    expect(await screen.findByText('Corrección registrada')).toBeInTheDocument();
    expect(servidor.peticionesA('POST', '/corrections')[0]?.cuerpo).toMatchObject({
      campo: 'purchase_order_id',
      valor_anterior: OC_1.id,
      valor_nuevo: '',
    });
  });

  it('sin elegir la orden de compra no envía nada', async () => {
    servirTodo();
    const usuario = await abrir();
    await screen.findByRole('option', { name: 'LOTE-001' });
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Orden' }), ['LOTE-001']);
    await usuario.selectOptions(await screen.findByRole('combobox', { name: 'Dato a corregir' }), [
      'Orden de compra (cliente) de la orden (OC-100)',
    ]);
    await usuario.type(screen.getByRole('textbox', { name: /Motivo/ }), 'Cliente equivocado');
    await usuario.click(screen.getByRole('button', { name: 'Registrar corrección' }));
    expect(await screen.findByText(/Elija la orden de compra o/)).toBeInTheDocument();
    expect(servidor.peticionesA('POST', '/corrections')).toHaveLength(0);
  });

  it('una orden sin vínculo muestra «Sin orden de compra» como valor actual', async () => {
    const sinVinculo = ordenProduccion({ codigo: 'LOTE-001' });
    servirTodo(sinVinculo);
    const usuario = await abrir();
    await screen.findByRole('option', { name: 'LOTE-001' });
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Orden' }), ['LOTE-001']);
    await usuario.selectOptions(await screen.findByRole('combobox', { name: 'Dato a corregir' }), [
      'Orden de compra (cliente) de la orden (sin vínculo)',
    ]);
    expect(screen.getByRole('textbox', { name: 'Valor actual' })).toHaveValue(
      'Sin orden de compra',
    );
  });
});

describe('correcciones v2.2: datos de una colada', () => {
  async function abrirColada() {
    servirTodo();
    const usuario = await abrir();
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Tipo de orden' }), [
      'Colada (carga al horno)',
    ]);
    const colada = await screen.findByRole('combobox', { name: 'Colada' });
    await screen.findByRole('option', { name: /Acero · 170 kg/ });
    await usuario.selectOptions(colada, [COLADA.id]);
    return usuario;
  }

  it('ofrece chatarra, retorno, aleaciones y las piezas de cada orden', async () => {
    await abrirColada();
    const dato = await screen.findByRole('combobox', { name: 'Dato a corregir' });
    for (const nombre of [
      'Chatarra de la colada (100 kg)',
      'Retorno de la colada (50 kg)',
      'Aleaciones de la colada (20 kg)',
      'Piezas de la orden LOTE-001 en la colada (100)',
    ]) {
      expect(await screen.findByRole('option', { name: nombre })).toBeInTheDocument();
    }
    expect(dato).toBeInTheDocument();
  });

  it('corrige los kg de chatarra aceptando la coma decimal', async () => {
    const usuario = await abrirColada();
    await usuario.selectOptions(await screen.findByRole('combobox', { name: 'Dato a corregir' }), [
      'Chatarra de la colada (100 kg)',
    ]);
    expect(screen.getByRole('textbox', { name: 'Valor actual' })).toHaveValue('100');
    await usuario.type(screen.getByRole('textbox', { name: 'Valor nuevo' }), '102,5');
    await usuario.type(screen.getByRole('textbox', { name: /Motivo/ }), 'Error de báscula');
    await usuario.click(screen.getByRole('button', { name: 'Registrar corrección' }));

    expect(await screen.findByText('Corrección registrada')).toBeInTheDocument();
    expect(servidor.peticionesA('POST', '/corrections')[0]?.cuerpo).toEqual({
      entidad: 'heats',
      entidad_id: COLADA.id,
      campo: 'chatarra_kg',
      valor_anterior: '100',
      valor_nuevo: '102.5',
      motivo: 'Error de báscula',
    });
  });

  it('corrige las piezas de una orden en la colada (entero, fila de la colada)', async () => {
    const usuario = await abrirColada();
    await usuario.selectOptions(await screen.findByRole('combobox', { name: 'Dato a corregir' }), [
      'Piezas de la orden LOTE-001 en la colada (100)',
    ]);
    await usuario.type(screen.getByRole('textbox', { name: 'Valor nuevo' }), '95');
    await usuario.type(screen.getByRole('textbox', { name: /Motivo/ }), 'Se contaron mal');
    await usuario.click(screen.getByRole('button', { name: 'Registrar corrección' }));

    expect(await screen.findByText('Corrección registrada')).toBeInTheDocument();
    expect(servidor.peticionesA('POST', '/corrections')[0]?.cuerpo).toEqual({
      entidad: 'heat_orders',
      entidad_id: COLADA.ordenes[0]!.id,
      campo: 'piezas',
      valor_anterior: '100',
      valor_nuevo: '95',
      motivo: 'Se contaron mal',
    });
  });

  it('rechaza kg con más de 3 decimales antes de enviar', async () => {
    const usuario = await abrirColada();
    await usuario.selectOptions(await screen.findByRole('combobox', { name: 'Dato a corregir' }), [
      'Retorno de la colada (50 kg)',
    ]);
    await usuario.type(screen.getByRole('textbox', { name: 'Valor nuevo' }), '50,12345');
    await usuario.type(screen.getByRole('textbox', { name: /Motivo/ }), 'Error de báscula');
    await usuario.click(screen.getByRole('button', { name: 'Registrar corrección' }));
    expect(await screen.findByText(/valor nuevo no es válido/i)).toBeInTheDocument();
    expect(servidor.peticionesA('POST', '/corrections')).toHaveLength(0);
  });
});

// v3.4 · G1 (H10): Correcciones y Órdenes de compra compartían la clave de caché
// `CLAVES_COMPRAS.lista('')` (una con useQuery y la otra con useInfiniteQuery). Al pasar de una a
// otra en la misma sesión, Órdenes de compra mostraba «Algo salió mal» hasta refrescar.
describe('claves de caché (H10)', () => {
  it('visitar Correcciones y luego Órdenes de compra muestra la lista sin error', async () => {
    servirTodo();
    await entrarEnLinea(servidor, 'admin');
    const { router } = renderizarApp('/admin/correcciones');
    await screen.findByRole('heading', { name: 'Corregir un dato' });
    // Espera a que la consulta de órdenes de compra de Correcciones llene la caché.
    await screen.findByRole('option', { name: 'LOTE-001' });
    await waitFor(() => expect(servidor.peticionesA('GET', '/purchase-orders').length).toBe(1));
    await act(() => router.navigate('/coordinador/ordenes-compra'));
    expect(await screen.findByText('OC-100')).toBeInTheDocument();
    expect(screen.queryByText('Algo salió mal')).not.toBeInTheDocument();
  });
});
