// v2.1 · A3: supervisor responsable de la orden (solo informativo). Crear, ver y cambiar desde el
// coordinador y el admin; "Mis órdenes" / "Todas" en el tablero del supervisor. Router, sesión y
// cliente HTTP reales; solo la red se simula con el contrato del Worker.

import { type ListaProductos, type OrdenProduccion, type Producto } from '@catmetal/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { guardarTablero } from '../../../datos/tablero-planta';
import { ordenTablero, tableroServidor } from '../../../datos/pruebas/fabricas';
import { filtrarOrdenes } from '../../../features/produccion/filtros';
import { detalleDe, ordenProduccion, producto } from '../../../features/logistica/pruebas/fabricas';
import {
  crearServidorPanel,
  entrarEnLinea,
  json,
  type ServidorPanel,
} from '../../../features/validacion/pruebas/servidor-panel';
import { entrarSinConexion, reiniciarApp, renderizarApp } from '../../../test/app';

let servidor: ServidorPanel;

beforeEach(async () => {
  await reiniciarApp();
  servidor = crearServidorPanel();
});
afterEach(reiniciarApp);

const SUP_A = { id: '019a0000-0000-7000-8000-0000000000b1', nombre: 'Juan Suárez' };
const SUP_B = { id: '019a0000-0000-7000-8000-0000000000b2', nombre: 'Marta Gómez' };

describe('filtro "Mis órdenes"', () => {
  const mia = ordenTablero({
    id: '019a0000-0000-7000-8000-0000000000c1',
    codigo: 'OP-1',
    responsable_id: SUP_A.id,
  });
  const otra = ordenTablero({
    id: '019a0000-0000-7000-8000-0000000000c2',
    codigo: 'OP-2',
    responsable_id: SUP_B.id,
  });
  const libre = ordenTablero({ id: '019a0000-0000-7000-8000-0000000000c3', codigo: 'OP-3' });

  it('"mias" deja solo donde soy el responsable; "todas" no filtra', () => {
    const todas = [mia, otra, libre];
    expect(
      filtrarOrdenes(todas, { texto: '', etapa: '', responsable: 'mias', usuarioId: SUP_A.id }).map(
        (o) => o.codigo,
      ),
    ).toEqual(['OP-1']);
    expect(
      filtrarOrdenes(todas, { texto: '', etapa: '', responsable: 'todas', usuarioId: SUP_A.id }),
    ).toHaveLength(3);
    // Sin usuario no hay "mías".
    expect(
      filtrarOrdenes(todas, { texto: '', etapa: '', responsable: 'mias', usuarioId: null }),
    ).toHaveLength(0);
  });
});

describe('tablero del supervisor', () => {
  it('muestra el responsable en la tarjeta y filtra "Mis órdenes" sin impedir reportar en las demás', async () => {
    const perfil = await entrarSinConexion('supervisor', SUP_A.nombre);
    const mia = ordenTablero({
      id: '019a0000-0000-7000-8000-0000000000d1',
      codigo: 'OP-MIA',
      responsable_id: perfil.id,
    });
    const ajena = ordenTablero({
      id: '019a0000-0000-7000-8000-0000000000d2',
      codigo: 'OP-AJENA',
      responsable_id: SUP_B.id,
    });
    await guardarTablero(
      perfil.id,
      tableroServidor({
        ordenes: [mia, ajena],
        responsables: [{ id: perfil.id, nombre: SUP_A.nombre }, SUP_B],
      }),
      new Date(),
    );
    const usuario = userEvent.setup();
    renderizarApp('/supervisor');
    const lista = await screen.findByRole('list', { name: 'Órdenes abiertas' });
    const ajenaTarjeta = within(lista).getByRole('region', { name: /OP-AJENA$/ });
    expect(ajenaTarjeta).toHaveTextContent('Responsable: Marta Gómez');
    // Cualquier supervisor puede registrar cualquier etapa (R3): el botón está en la orden ajena.
    expect(
      within(ajenaTarjeta).getAllByRole('link', { name: /Registrar etapa Fundición/ }).length,
    ).toBeGreaterThan(0);

    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Órdenes' }), 'mias');
    await waitFor(() =>
      expect(within(lista).queryByRole('region', { name: /OP-AJENA$/ })).not.toBeInTheDocument(),
    );
    expect(within(lista).getByRole('region', { name: /OP-MIA$/ })).toHaveTextContent(
      `Responsable: ${SUP_A.nombre}`,
    );
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Órdenes' }), '');
    expect(await within(lista).findByRole('region', { name: /OP-AJENA$/ })).toBeInTheDocument();
  });
});

describe('coordinador y administrador', () => {
  const PRODUCTO: Producto = producto({ codigo: 'PR-100', ruta_habitual: 'fundicion,mecanizado' });

  function servirSupervisores() {
    servidor.en('GET', '/mfg-orders/supervisors', () => json({ supervisores: [SUP_A, SUP_B] }));
  }

  it('al crear la orden se puede elegir un responsable (opcional) y viaja en el cuerpo', async () => {
    servirSupervisores();
    servidor.en('GET', '/products', () =>
      json({ productos: [PRODUCTO], siguiente_cursor: null } satisfies ListaProductos),
    );
    const creada = ordenProduccion({ codigo: 'LOTE-RESP', responsable_id: SUP_B.id });
    let cuerpo: Record<string, unknown> | null = null;
    servidor.en('POST', '/mfg-orders', (p) => {
      cuerpo = p.cuerpo as Record<string, unknown>;
      return json(creada, 201);
    });
    servidor.en('GET', `/mfg-orders/${creada.id}`, () =>
      json(detalleDe(creada, { responsable: SUP_B })),
    );
    await entrarEnLinea(servidor, 'coordinador_logistica');
    const usuario = userEvent.setup();
    renderizarApp('/coordinador/produccion/nueva');
    await screen.findByRole('heading', { level: 1, name: 'Nueva orden de producción' });
    await usuario.click(await screen.findByRole('combobox', { name: /Producto/ }));
    await usuario.click(await screen.findByRole('option', { name: /PR-100/ }));
    await usuario.type(screen.getByRole('textbox', { name: /Código/ }), 'LOTE-RESP');
    await usuario.type(screen.getByRole('textbox', { name: /Cantidad/ }), '10');
    await usuario.type(screen.getByLabelText(/Fecha de entrega/), '2099-06-30');
    await waitFor(() =>
      expect(screen.getByRole('option', { name: SUP_B.nombre })).toBeInTheDocument(),
    );
    await usuario.selectOptions(
      screen.getByRole('combobox', { name: /Supervisor responsable/ }),
      SUP_B.id,
    );
    await usuario.click(screen.getByRole('button', { name: 'Crear orden' }));
    await waitFor(() => expect(cuerpo).not.toBeNull());
    expect(cuerpo).toMatchObject({ responsable_id: SUP_B.id });
  });

  it.each(['coordinador_logistica', 'admin'] as const)(
    'el detalle muestra el responsable y %s lo cambia con su versión',
    async (rol) => {
      servirSupervisores();
      const orden: OrdenProduccion = ordenProduccion({
        codigo: 'LOTE-9',
        responsable_id: SUP_A.id,
        version: 3,
      });
      servidor.en('GET', `/mfg-orders/${orden.id}`, () =>
        json(detalleDe(orden, { responsable: SUP_A })),
      );
      let cuerpo: unknown = null;
      servidor.en('POST', `/mfg-orders/${orden.id}/responsible`, (p) => {
        cuerpo = p.cuerpo;
        return json({ ...orden, responsable_id: SUP_B.id, version: 4 });
      });
      await entrarEnLinea(servidor, rol);
      const usuario = userEvent.setup();
      renderizarApp(
        rol === 'admin' ? `/admin/ordenes/${orden.id}` : `/coordinador/produccion/${orden.id}`,
      );
      await screen.findByRole('heading', { level: 1, name: 'Orden LOTE-9' });
      expect(await screen.findByText(SUP_A.nombre)).toBeVisible();
      expect(
        screen.getByText(/cualquier supervisor puede reportar cualquier etapa/i),
      ).toBeVisible();
      await usuario.click(screen.getByRole('button', { name: 'Cambiar responsable' }));
      await waitFor(() =>
        expect(screen.getByRole('option', { name: SUP_B.nombre })).toBeInTheDocument(),
      );
      await usuario.selectOptions(
        screen.getByRole('combobox', { name: 'Nuevo responsable' }),
        SUP_B.id,
      );
      await usuario.click(screen.getByRole('button', { name: 'Guardar responsable' }));
      await waitFor(() => expect(cuerpo).toEqual({ responsable_id: SUP_B.id, version: 3 }));
    },
  );

  it('una orden sin responsable lo dice', async () => {
    servirSupervisores();
    const orden = ordenProduccion({ codigo: 'LOTE-10' });
    servidor.en('GET', `/mfg-orders/${orden.id}`, () => json(detalleDe(orden)));
    await entrarEnLinea(servidor, 'coordinador_logistica');
    renderizarApp(`/coordinador/produccion/${orden.id}`);
    await screen.findByRole('heading', { level: 1, name: 'Orden LOTE-10' });
    expect(await screen.findByText('Sin responsable')).toBeVisible();
  });
});
