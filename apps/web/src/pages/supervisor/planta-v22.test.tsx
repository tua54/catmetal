// v2.2: pantallas de planta del supervisor para Ingeniería (ADR 0048) y coladas (ADR 0045), montadas
// con el router real, la sesión real (offline) y Dexie sobre fake-indexeddb. Todo funciona sin
// conexión: lo que se guarda es la mutación del outbox.

import { uuidv7, type Perfil } from '@catmetal/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../datos/db';
import { ordenTablero, tableroServidor } from '../../datos/pruebas/fabricas';
import { guardarTablero } from '../../datos/tablero-planta';
import type { MutacionOutbox } from '../../datos/tipos';
import { jpegConExif } from '../../features/consumos/pruebas/jpeg';
import { entrarSinConexion, reiniciarApp, renderizarApp } from '../../test/app';

vi.mock('browser-image-compression', () => ({
  default: vi.fn(() =>
    Promise.resolve(new Blob([jpegConExif() as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })),
  ),
}));

let perfil: Perfil;

const TIPO = uuidv7();
const tipo = {
  id: TIPO,
  nombre: 'Molde dañado',
  exige_foto: false,
  activo: true,
  sistema: false,
  version: 1,
  creado_por: null,
  created_at: '2026-11-01T10:00:00.000Z',
  updated_at: '2026-11-01T10:00:00.000Z',
};

const ORDEN_ING = ordenTablero({
  id: uuidv7(),
  codigo: 'OP-ING',
  cantidad: 80,
  ruta: 'ingenieria,fundicion,mecanizado',
});
const ACERO_A = ordenTablero({
  id: uuidv7(),
  codigo: 'OP-A1',
  cantidad: 100,
  ruta: 'fundicion,mecanizado',
  producto_codigo: 'ACE-1',
  producto_peso_kg: 3,
  producto_familia: 'acero',
});
const ACERO_B = ordenTablero({
  id: uuidv7(),
  codigo: 'OP-A2',
  cantidad: 100,
  ruta: 'fundicion',
  producto_codigo: 'ACE-2',
  producto_peso_kg: 3,
  producto_familia: 'acero',
});
const HIERRO = ordenTablero({
  id: uuidv7(),
  codigo: 'OP-H1',
  cantidad: 100,
  ruta: 'fundicion',
  producto_codigo: 'HIE-1',
  producto_peso_kg: 2,
  producto_familia: 'hierro_gris',
});
const SIN_PESO = ordenTablero({
  id: uuidv7(),
  codigo: 'OP-SP',
  cantidad: 100,
  ruta: 'fundicion',
  producto_codigo: 'ACE-3',
  producto_peso_kg: null,
  producto_familia: 'acero',
});
const SIN_FUNDICION = ordenTablero({
  id: uuidv7(),
  codigo: 'OP-MEC',
  cantidad: 100,
  ruta: 'mecanizado',
  producto_codigo: 'ACE-4',
  producto_peso_kg: 3,
  producto_familia: 'acero',
});

async function sembrar(ordenes = [ORDEN_ING, ACERO_A, ACERO_B, HIERRO, SIN_PESO, SIN_FUNDICION]) {
  await guardarTablero(
    perfil.id,
    tableroServidor({ ordenes, tipos_novedad: [tipo] }),
    new Date(Date.now() - 1000),
  );
}

beforeEach(async () => {
  await reiniciarApp();
  perfil = await entrarSinConexion('supervisor', 'Juan Suárez');
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => 'blob:x'),
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
});
afterEach(reiniciarApp);

async function mutaciones(): Promise<MutacionOutbox[]> {
  return (await db.outbox.toArray()).sort((a, b) => a.seq_local - b.seq_local);
}

describe('Ingeniería (ADR 0048)', () => {
  it('el tablero ofrece registrar la etapa y la pantalla pide iniciarla primero', async () => {
    await sembrar();
    renderizarApp('/supervisor');
    const lista = await screen.findByRole('list', { name: 'Órdenes abiertas' });
    const orden = within(lista).getByRole('region', { name: /Orden OP-ING$/ });
    expect(within(orden).getByRole('row', { name: /Ingeniería/ })).toHaveTextContent('Pendiente');
    await userEvent.click(
      within(orden).getByRole('link', { name: 'Registrar etapa Ingeniería de la orden OP-ING' }),
    );
    await screen.findByRole('heading', { level: 1, name: 'Registrar etapa · Ingeniería · OP-ING' });
    expect(screen.getByText(/las 80 piezas de la orden pasan a la siguiente etapa/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Iniciar etapa' }));
    await waitFor(async () => expect(await mutaciones()).toHaveLength(1));
    const [m] = await mutaciones();
    expect(m).toMatchObject({
      tipo: 'etapa.reportar',
      estado: 'pendiente',
      payload: { order_id: ORDEN_ING.id, etapa: 'ingenieria', tipo: 'inicio' },
    });
  });

  it('un avance guarda los elementos marcados; terminar exige plano, modelo y molde', async () => {
    const enProceso = ordenTablero(
      { ...ORDEN_ING },
      [{ etapa: 'ingenieria', tipo: 'inicio', buenas: 0, fin: false }],
      [],
    );
    await sembrar([enProceso]);
    renderizarApp(`/supervisor/planta/${ORDEN_ING.id}/ingenieria`);
    await screen.findByRole('heading', { level: 1, name: 'Registrar etapa · Ingeniería · OP-ING' });
    const terminar = screen.getByRole('button', { name: 'Terminar Ingeniería' });
    expect(terminar).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(screen.getByRole('switch', { name: 'Plano listo' }));
    await userEvent.click(screen.getByRole('switch', { name: 'Modelo listo' }));
    expect(terminar).toHaveAttribute('aria-disabled', 'true');
    // Un avance parcial se guarda con los elementos marcados.
    await userEvent.click(screen.getByRole('button', { name: 'Guardar avance' }));
    await waitFor(async () => expect(await mutaciones()).toHaveLength(1));
    expect((await mutaciones())[0]).toMatchObject({
      payload: {
        etapa: 'ingenieria',
        tipo: 'avance',
        fin: false,
        plano: true,
        modelo: true,
        molde: false,
      },
    });
  });

  it('con los tres marcados se puede terminar: la mutación lleva fin y los tres elementos', async () => {
    const enProceso = ordenTablero(
      { ...ORDEN_ING },
      [{ etapa: 'ingenieria', tipo: 'inicio', buenas: 0, fin: false }],
      [],
    );
    await sembrar([enProceso]);
    renderizarApp(`/supervisor/planta/${ORDEN_ING.id}/ingenieria`);
    await screen.findByRole('heading', { level: 1, name: 'Registrar etapa · Ingeniería · OP-ING' });
    for (const nombre of ['Plano listo', 'Modelo listo', 'Molde listo']) {
      await userEvent.click(screen.getByRole('switch', { name: nombre }));
    }
    const terminar = screen.getByRole('button', { name: 'Terminar Ingeniería' });
    expect(terminar).not.toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(terminar);
    await waitFor(async () => expect(await mutaciones()).toHaveLength(1));
    expect((await mutaciones())[0]).toMatchObject({
      payload: {
        etapa: 'ingenieria',
        tipo: 'avance',
        fin: true,
        plano: true,
        modelo: true,
        molde: true,
      },
    });
  });

  it('terminada, la etapa lo dice y la orden entrega la cantidad completa a la siguiente', async () => {
    const terminada = ordenTablero(
      { ...ORDEN_ING },
      [
        { etapa: 'ingenieria', tipo: 'inicio', buenas: 0, fin: false },
        { etapa: 'ingenieria', tipo: 'avance', buenas: 0, fin: true },
      ],
      [],
    );
    await sembrar([terminada]);
    renderizarApp(`/supervisor/planta/${ORDEN_ING.id}/ingenieria`);
    await screen.findByText('Ingeniería ya terminó');
    expect(screen.queryByRole('button', { name: 'Terminar Ingeniería' })).toBeNull();
  });

  it('lo que está en cola se suma a la vista: al terminar Ingeniería la fundición ya tiene las 80 piezas', async () => {
    const enProceso = ordenTablero(
      { ...ORDEN_ING },
      [{ etapa: 'ingenieria', tipo: 'inicio', buenas: 0, fin: false }],
      [],
    );
    await sembrar([enProceso]);
    renderizarApp(`/supervisor/planta/${ORDEN_ING.id}/ingenieria`);
    await screen.findByRole('heading', { level: 1, name: 'Registrar etapa · Ingeniería · OP-ING' });
    for (const nombre of ['Plano listo', 'Modelo listo', 'Molde listo']) {
      await userEvent.click(screen.getByRole('switch', { name: nombre }));
    }
    await userEvent.click(screen.getByRole('button', { name: 'Terminar Ingeniería' }));
    // Vuelve al tablero y la orden muestra la fundición con sus entradas completas.
    const lista = await screen.findByRole('list', { name: 'Órdenes abiertas' });
    const orden = within(lista).getByRole('region', { name: /Orden OP-ING$/ });
    await waitFor(() =>
      expect(within(orden).getByRole('row', { name: /Fundición/ })).toHaveTextContent('80'),
    );
    expect(within(orden).getByRole('row', { name: /Ingeniería/ })).toHaveTextContent('Terminada');
  });

  it('una novedad de Ingeniería no pregunta por piezas y se guarda con 0', async () => {
    await sembrar();
    renderizarApp(`/supervisor/planta/${ORDEN_ING.id}/ingenieria/novedad`);
    await screen.findByRole('heading', { level: 1, name: 'Novedad · Ingeniería · OP-ING' });
    expect(screen.queryByRole('textbox', { name: /Piezas detenidas/ })).toBeNull();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /Tipo de novedad/ }), TIPO);
    await userEvent.type(
      screen.getByRole('textbox', { name: /Descripción/ }),
      'El molde llegó dañado',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Guardar novedad' }));
    await waitFor(async () => expect(await mutaciones()).toHaveLength(1));
    expect((await mutaciones())[0]).toMatchObject({
      tipo: 'novedad_etapa.crear',
      payload: { etapa: 'ingenieria', cantidad: 0, order_id: ORDEN_ING.id },
    });
  });
});

describe('Registrar colada (ADR 0045)', () => {
  async function abrir() {
    await sembrar();
    renderizarApp('/supervisor/coladas/nueva');
    await screen.findByRole('combobox', { name: /Familia de material/ });
  }

  async function elegirFamilia(nombre: string) {
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: /Familia de material/ }),
      nombre,
    );
  }

  const escribir = async (etiqueta: string | RegExp, valor: string) => {
    const campo = screen.getByRole(etiqueta === 'Buscar orden' ? 'searchbox' : 'textbox', {
      name: etiqueta,
    });
    await userEvent.clear(campo);
    if (valor !== '') {
      await userEvent.type(campo, valor);
    }
  };

  it('sin elegir familia no ofrece órdenes; con ella, solo las abiertas de esa familia con fundición y peso', async () => {
    await abrir();
    expect(screen.getByText(/Elija la familia para ver las órdenes/)).toBeVisible();
    await elegirFamilia('acero');
    const lista = await screen.findByRole('list', { name: 'Órdenes' });
    expect(within(lista).getAllByRole('listitem')).toHaveLength(2);
    expect(within(lista).getByText('OP-A1')).toBeVisible();
    expect(within(lista).getByText('OP-A2')).toBeVisible();
    // No son elegibles: otra familia, sin fundición en la ruta ni sin peso (este último se avisa).
    expect(screen.queryByText('OP-H1')).toBeNull();
    expect(screen.queryByText('OP-MEC')).toBeNull();
    expect(screen.queryByText('OP-SP')).toBeNull();
    expect(screen.getByText(/1 orden de esta familia no se puede vaciar/)).toBeVisible();
  });

  it('el ejemplo del cliente: 200 + 50 + 5 = 255 kg de bruto; neto, eficiencia y retorno al instante', async () => {
    await abrir();
    await elegirFamilia('acero');
    await escribir('Chatarra', '200');
    await escribir('Retorno', '50');
    await escribir('Aleaciones', '5');
    await escribir('Piezas · OP-A1', '40');
    await escribir('Piezas · OP-A2', '20');
    const resultado = screen.getByRole('region', { name: 'Resultado' });
    // 60 piezas × 3 kg = 180 kg de neto sobre 255 kg: 70,6 %; diferencia de 75 kg.
    expect(resultado).toHaveTextContent('255 kg');
    expect(resultado).toHaveTextContent('180 kg');
    expect(resultado).toHaveTextContent('70,6 %');
    expect(resultado).toHaveTextContent('75 kg');
    expect(screen.queryByText('Eficiencia poco común')).toBeNull();
  });

  it('guarda la colada en el outbox con los kg, la familia y las órdenes con sus piezas', async () => {
    await abrir();
    await elegirFamilia('acero');
    await escribir('Chatarra', '200,5');
    await escribir('Retorno', '50');
    await escribir('Aleaciones', '5');
    await escribir('Piezas · OP-A1', '40');
    await escribir('Piezas · OP-A2', '20');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar colada' }));
    await waitFor(async () => expect(await mutaciones()).toHaveLength(1));
    const [m] = await mutaciones();
    expect(m).toMatchObject({ tipo: 'colada.registrar', estado: 'pendiente', tabla: 'coladas' });
    expect(m?.payload).toMatchObject({
      familia: 'acero',
      chatarra_kg: 200.5,
      retorno_kg: 50,
      aleaciones_kg: 5,
    });
    const ordenes = (m?.payload as { ordenes: { order_id: string; piezas: number }[] }).ordenes;
    expect(ordenes.map((o) => [o.order_id, o.piezas])).toEqual([
      [ACERO_A.id, 40],
      [ACERO_B.id, 20],
    ]);
    // Vuelve al tablero y queda la huella en la trazabilidad del dispositivo.
    await screen.findByRole('heading', { level: 1, name: 'Tablero de planta' });
    expect((await db.trazabilidad.toArray()).some((e) => e.accion === 'colada.registrada')).toBe(
      true,
    );
  });

  it('avisa cuando la eficiencia sale del rango plausible, sin impedir guardar', async () => {
    await abrir();
    await elegirFamilia('acero');
    await escribir('Chatarra', '255');
    await escribir('Piezas · OP-A1', '2');
    expect(await screen.findByText('Eficiencia poco común')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Guardar colada' }));
    await waitFor(async () => expect(await mutaciones()).toHaveLength(1));
  });

  it('no deja guardar con el neto mayor que el bruto ni sin familia, kg válidos o piezas', async () => {
    await abrir();
    await userEvent.click(screen.getByRole('button', { name: 'Guardar colada' }));
    expect(await screen.findByText('Elija la familia de material de la colada.')).toBeVisible();
    await elegirFamilia('acero');
    await escribir('Chatarra', 'abc');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar colada' }));
    expect(await screen.findByText(/Los kilogramos deben ser números/)).toBeVisible();
    await escribir('Chatarra', '100');
    await escribir('Piezas · OP-A1', '50');
    // 50 piezas × 3 kg = 150 kg de neto sobre 100 kg de bruto.
    expect(screen.getAllByText('El neto supera al bruto').length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'Guardar colada' }));
    expect(await screen.findByText(/supera el bruto/)).toBeVisible();
    // Sin órdenes con piezas tampoco.
    await escribir('Piezas · OP-A1', '');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar colada' }));
    expect(await screen.findByText('Indique al menos una orden vaciada.')).toBeVisible();
    expect(await mutaciones()).toHaveLength(0);
  });

  it('sin tablero descargado lo explica', async () => {
    renderizarApp('/supervisor/coladas/nueva');
    await screen.findByText('Aún no se ha descargado el tablero');
  });

  it('buscar una orden filtra la lista sin perder las piezas ya escritas', async () => {
    await abrir();
    await elegirFamilia('acero');
    await escribir('Piezas · OP-A1', '10');
    await escribir('Buscar orden', 'OP-A2');
    const lista = await screen.findByRole('list', { name: 'Órdenes' });
    // OP-A1 sigue visible porque ya tiene piezas escritas; la búsqueda no las borra.
    expect(within(lista).getByText('OP-A1')).toBeVisible();
    expect(within(lista).getByText('OP-A2')).toBeVisible();
  });
});
