// F4.1: pantallas de planta del supervisor (tablero, registrar etapa, novedad suelta y corrección)
// montadas con el router real, la sesión real (offline) y Dexie sobre fake-indexeddb. La
// compresión de fotos se simula (jsdom no tiene canvas).

import {
  MENSAJES_ERROR,
  uuidv7,
  type EventoNovedad,
  type EventoReporte,
  type Perfil,
  type Rol,
} from '@catmetal/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../datos/db';
import { registrarEtapaLocal } from '../../datos/outbox-planta';
import { novedadEtapaServidor, ordenTablero, tableroServidor } from '../../datos/pruebas/fabricas';
import { EDAD_TABLERO_VIEJO_MS, guardarTablero } from '../../datos/tablero-planta';
import type { MutacionOutbox } from '../../datos/tipos';
import { jpegConExif } from '../../features/consumos/pruebas/jpeg';
import { entrarSinConexion, reiniciarApp, renderizarApp } from '../../test/app';

vi.mock('browser-image-compression', () => ({
  default: vi.fn(() =>
    Promise.resolve(new Blob([jpegConExif() as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })),
  ),
}));

const TIPO_PORO = uuidv7();
const TIPO_FOTO = uuidv7();
const TIPO_SISTEMA = uuidv7();

function tipoNovedad(id: string, nombre: string, exige_foto: boolean) {
  return {
    id,
    nombre,
    exige_foto,
    activo: true,
    sistema: false,
    version: 1,
    creado_por: null,
    created_at: '2026-11-01T10:00:00.000Z',
    updated_at: '2026-11-01T10:00:00.000Z',
  };
}

const tipos = () => [
  tipoNovedad(TIPO_PORO, 'Poro en pieza', false),
  tipoNovedad(TIPO_FOTO, 'Daño visible', true),
  { ...tipoNovedad(TIPO_SISTEMA, 'Diferencia en recepción', false), sistema: true },
  { ...tipoNovedad(uuidv7(), 'Tipo apagado', false), activo: false },
];

const REPORTES: EventoReporte[] = [
  { etapa: 'fundicion', tipo: 'inicio', buenas: 0, fin: false },
  { etapa: 'fundicion', tipo: 'avance', buenas: 40, fin: false },
];
const NOVEDADES: EventoNovedad[] = [];

let perfil: Perfil;
const ORDEN_A = ordenTablero(
  { id: uuidv7(), codigo: 'OP-100', cantidad: 100 },
  REPORTES,
  NOVEDADES,
);
const ORDEN_B = ordenTablero({
  id: uuidv7(),
  codigo: 'OP-200',
  cantidad: 30,
  ruta: 'mecanizado,alistamiento',
  fecha_entrega: '2020-01-01',
  producto_descripcion: 'Brida',
});
const SUBORDEN = ordenTablero({
  id: uuidv7(),
  codigo: 'OP-100-S1',
  cantidad: 5,
  parent_id: ORDEN_A.id,
  raiz_id: ORDEN_A.id,
});

async function sembrarTablero(extra: Parameters<typeof tableroServidor>[0] = {}, edadMs = 1000) {
  await guardarTablero(
    perfil.id,
    tableroServidor({
      ordenes: [ORDEN_A, ORDEN_B, SUBORDEN],
      tipos_novedad: tipos(),
      ...extra,
    }),
    new Date(Date.now() - edadMs),
  );
}

async function entrar(rol: Rol = 'supervisor') {
  perfil = await entrarSinConexion(rol, 'Juan Suárez');
}

beforeEach(async () => {
  await reiniciarApp();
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

describe('Tablero de planta', () => {
  it('muestra cada orden con su ruta, saldos y estado de cada etapa', async () => {
    await entrar();
    await sembrarTablero();
    renderizarApp('/supervisor');

    await screen.findByRole('heading', { level: 1, name: 'Tablero de planta' });
    const lista = await screen.findByRole('list', { name: 'Órdenes abiertas' });
    const orden = within(lista).getByRole('region', { name: /Orden OP-100$/ });
    expect(orden).toHaveTextContent('100 piezas');
    const fundicion = within(orden).getByRole('row', { name: /Fundición/ });
    expect(fundicion).toHaveTextContent('100'); // entradas
    expect(fundicion).toHaveTextContent('40'); // buenas
    expect(fundicion).toHaveTextContent('60'); // en proceso
    expect(fundicion).toHaveTextContent('En proceso');
    expect(within(orden).getByRole('row', { name: /Mecanizado/ })).toHaveTextContent('Pendiente');
    expect(within(orden).getByRole('row', { name: /Recepción/ })).toBeInTheDocument();
    expect(
      within(orden).getByRole('link', { name: 'Registrar etapa Fundición de la orden OP-100' }),
    ).toHaveAttribute('href', `/supervisor/planta/${ORDEN_A.id}/fundicion`);
    // La recepción es del coordinador: sin acción para el supervisor.
    expect(within(orden).queryByRole('link', { name: /Recepción/ })).toBeNull();
  });

  it('marca la orden vencida y la suborden, y las distingue por texto', async () => {
    await entrar();
    await sembrarTablero();
    renderizarApp('/supervisor');
    const lista = await screen.findByRole('list', { name: 'Órdenes abiertas' });
    expect(within(lista).getByRole('region', { name: /OP-200/ })).toHaveTextContent('Vencida');
    expect(within(lista).getByRole('region', { name: /OP-100$/ })).not.toHaveTextContent('Vencida');
    expect(within(lista).getByRole('region', { name: /OP-100-S1/ })).toHaveTextContent(
      'Suborden de OP-100',
    );
  });

  it('busca por texto y filtra por etapa', async () => {
    await entrar();
    await sembrarTablero();
    const usuario = userEvent.setup();
    renderizarApp('/supervisor');
    const lista = await screen.findByRole('list', { name: 'Órdenes abiertas' });

    await usuario.type(screen.getByRole('searchbox', { name: 'Buscar orden' }), 'brida');
    expect(within(lista).getAllByRole('listitem')).toHaveLength(1);
    expect(lista).toHaveTextContent('OP-200');

    await usuario.clear(screen.getByRole('searchbox', { name: 'Buscar orden' }));
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Etapa' }), 'fundicion');
    expect(lista).not.toHaveTextContent('OP-200');
    expect(lista).toHaveTextContent('OP-100');
  });

  it('pide la foto nueva al entrar y con el botón Actualizar', async () => {
    await entrar();
    await sembrarTablero();
    const usuario = userEvent.setup();
    const { sincronizacion } = renderizarApp('/supervisor');
    await screen.findByRole('heading', { level: 1, name: 'Tablero de planta' });
    await waitFor(() => expect(sincronizacion.refrescarTablero).toHaveBeenCalledTimes(1));
    await usuario.click(screen.getByRole('button', { name: 'Actualizar tablero' }));
    expect(sincronizacion.refrescarTablero).toHaveBeenCalledTimes(2);
  });

  it('avisa de foto vieja, de tablero truncado y de registros pendientes', async () => {
    await entrar();
    await sembrarTablero({ truncado: true }, EDAD_TABLERO_VIEJO_MS + 60_000);
    await registrarEtapaLocal(perfil.id, {
      order_id: ORDEN_A.id,
      etapa: 'fundicion',
      tipo: 'avance',
      buenas: 10,
    });
    renderizarApp('/supervisor');
    await screen.findByRole('heading', { level: 1, name: 'Tablero de planta' });
    expect(await screen.findByText('El tablero puede estar desactualizado')).toBeInTheDocument();
    expect(screen.getByText('El tablero está incompleto')).toBeInTheDocument();
    expect(await screen.findByText('1 registro pendiente de enviar')).toBeInTheDocument();
  });

  it('sin tablero descargado lo explica y ofrece actualizar', async () => {
    await entrar();
    renderizarApp('/supervisor');
    expect(
      await screen.findByRole('heading', { name: 'Aún no se ha descargado el tablero' }),
    ).toBeInTheDocument();
  });

  it('lista las novedades rechazadas con el motivo del administrador', async () => {
    await entrar();
    const rechazada = novedadEtapaServidor({
      order_id: ORDEN_A.id,
      tipo_id: TIPO_PORO,
      motivo_decision: 'Falta detalle del defecto',
    });
    await sembrarTablero({ novedades_por_corregir: [rechazada] });
    renderizarApp('/supervisor');
    const seccion = await screen.findByRole('region', {
      name: 'Novedades rechazadas por corregir',
    });
    expect(seccion).toHaveTextContent('Poro en pieza');
    expect(seccion).toHaveTextContent('Falta detalle del defecto');
    expect(within(seccion).getByRole('link', { name: /Corregir novedad/ })).toHaveAttribute(
      'href',
      `/supervisor/novedades/${rechazada.id}/corregir`,
    );
  });

  it('muestra el estado de cada registro del outbox y el motivo de un rechazo', async () => {
    await entrar();
    await sembrarTablero();
    const rechazado = await registrarEtapaLocal(perfil.id, {
      order_id: ORDEN_A.id,
      etapa: 'fundicion',
      tipo: 'avance',
      buenas: 500,
    });
    await db.outbox.update(rechazado.mutation_id, {
      estado: 'rechazada',
      error: { code: 'CONSERVACION_ETAPA', message: MENSAJES_ERROR.CONSERVACION_ETAPA },
    });
    await registrarEtapaLocal(perfil.id, {
      order_id: ORDEN_A.id,
      etapa: 'fundicion',
      tipo: 'avance',
      buenas: 5,
    });
    renderizarApp('/supervisor');
    const seccion = await screen.findByRole('region', {
      name: 'Registros de planta en esta tablet',
    });
    await waitFor(() => expect(within(seccion).getAllByRole('listitem')).toHaveLength(2));
    expect(seccion).toHaveTextContent('Rechazado');
    expect(seccion).toHaveTextContent(MENSAJES_ERROR.CONSERVACION_ETAPA);
    expect(seccion).toHaveTextContent('Pendiente de sync');
    expect(within(seccion).getByRole('link', { name: 'Ver sincronización' })).toHaveAttribute(
      'href',
      '/sincronizacion',
    );
  });

  it('la navegación del supervisor lleva a tipos de novedad y al módulo de consumo', async () => {
    await entrar();
    await sembrarTablero();
    renderizarApp('/supervisor');
    const nav = await screen.findByRole('navigation', { name: 'Secciones del supervisor' });
    expect(within(nav).getByRole('link', { name: 'Tablero de planta' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('link', { name: 'Tipos de novedad' })).toHaveAttribute(
      'href',
      '/supervisor/tipos-novedad',
    );
    expect(within(nav).getByRole('link', { name: 'Consumo de materia prima' })).toHaveAttribute(
      'href',
      '/supervisor/consumo',
    );
  });

  it.each<Rol>(['coordinador_logistica', 'admin'])(
    '%s no ve las pantallas de planta del supervisor',
    async (rol) => {
      await entrar(rol);
      await sembrarTablero();
      for (const ruta of [
        '/supervisor',
        `/supervisor/planta/${ORDEN_A.id}/fundicion`,
        '/supervisor/tipos-novedad',
      ]) {
        const { unmount } = renderizarApp(ruta);
        expect(
          await screen.findByRole('heading', { level: 1, name: 'No tiene acceso a esta pantalla' }),
        ).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'Tablero de planta' })).toBeNull();
        unmount();
      }
    },
  );
});

describe('Registrar etapa', () => {
  const ruta = (orden = ORDEN_A, etapa = 'fundicion') => `/supervisor/planta/${orden.id}/${etapa}`;

  async function abrir(orden = ORDEN_A, etapa = 'fundicion') {
    const resultado = renderizarApp(ruta(orden, etapa));
    await screen.findByRole('heading', { level: 1, name: /Registrar etapa/ });
    // El título sale mientras carga el tablero: se espera al saldo para usar el formulario.
    await screen.findByRole('region', { name: 'Saldo de la etapa' });
    return resultado;
  }

  it('muestra el saldo disponible de la etapa', async () => {
    await entrar();
    await sembrarTablero();
    await abrir();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Fundición · OP-100');
    const saldo = screen.getByRole('region', { name: 'Saldo de la etapa' });
    expect(saldo).toHaveTextContent('Entradas 100');
    expect(saldo).toHaveTextContent('Buenas 40');
    expect(saldo).toHaveTextContent('En proceso 60');
    expect(screen.getByText(/Funciona sin conexión/)).toBeInTheDocument();
  });

  it('registra un avance sin conexión: encola, vuelve al tablero y lo ve aplicado encima', async () => {
    await entrar();
    await sembrarTablero();
    const usuario = userEvent.setup();
    const { sincronizacion, router } = await abrir();

    await usuario.type(screen.getByRole('textbox', { name: /Piezas buenas entregadas/ }), '20');
    await usuario.click(screen.getByRole('button', { name: 'Guardar reporte' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/supervisor'));
    const ms = await mutaciones();
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({
      tipo: 'etapa.reportar',
      estado: 'pendiente',
      payload: { order_id: ORDEN_A.id, etapa: 'fundicion', tipo: 'avance', buenas: 20, fin: false },
    });
    expect(sincronizacion.cambioLocal).toHaveBeenCalled();
    const lista = await screen.findByRole('list', { name: 'Órdenes abiertas' });
    const fundicion = within(within(lista).getByRole('region', { name: /OP-100$/ })).getByRole(
      'row',
      { name: /Fundición/ },
    );
    await waitFor(() => expect(fundicion).toHaveTextContent('60')); // buenas 40 + 20
    expect(fundicion).toHaveTextContent('40'); // en proceso 100 - 60
  });

  it('inicia una etapa pendiente con entradas', async () => {
    await entrar();
    await sembrarTablero();
    const usuario = userEvent.setup();
    await abrir(ORDEN_A, 'mecanizado');
    await usuario.click(screen.getByRole('button', { name: 'Iniciar etapa' }));
    await waitFor(async () => expect(await mutaciones()).toHaveLength(1));
    expect((await mutaciones())[0]).toMatchObject({
      tipo: 'etapa.reportar',
      payload: { etapa: 'mecanizado', tipo: 'inicio' },
    });
  });

  it('no deja iniciar una etapa sin entradas y explica por qué', async () => {
    await entrar();
    await sembrarTablero();
    await abrir(ORDEN_A, 'alistamiento');
    const boton = screen.getByRole('button', { name: 'Iniciar etapa' });
    expect(boton).toHaveAttribute('aria-disabled', 'true');
    expect(boton).toHaveAccessibleDescription(MENSAJES_ERROR.ETAPA_SIN_ENTRADAS);
  });

  it('valida en el cliente con los esquemas de shared (piezas enteras, algo que reportar)', async () => {
    await entrar();
    await sembrarTablero();
    const usuario = userEvent.setup();
    await abrir();
    const buenas = screen.getByRole('textbox', { name: /Piezas buenas entregadas/ });

    await usuario.click(screen.getByRole('button', { name: 'Guardar reporte' }));
    expect(
      await screen.findByText('Indique las piezas buenas, una novedad o marque la última entrega.'),
    ).toBeInTheDocument();

    await usuario.type(buenas, '2,5');
    await usuario.click(screen.getByRole('button', { name: 'Guardar reporte' }));
    expect(await screen.findByText('Escriba un número entero de piezas.')).toBeInTheDocument();
    expect(await mutaciones()).toHaveLength(0);
  });

  it('avisa con el mensaje de conservación si lo reportado supera lo que hay en proceso', async () => {
    await entrar();
    await sembrarTablero();
    const usuario = userEvent.setup();
    await abrir();
    await usuario.type(screen.getByRole('textbox', { name: /Piezas buenas entregadas/ }), '61');
    await usuario.click(screen.getByRole('button', { name: 'Guardar reporte' }));
    // El aviso se anuncia como alerta (hay otras regiones de alerta vacías en la app: los toasts).
    const alerta = (await screen.findByText(/Disponible: 60/)).closest('[role="alert"]');
    expect(alerta).not.toBeNull();
    // v2.1 (A1): el mensaje dice en lenguaje claro dónde están las piezas.
    expect(alerta).toHaveTextContent('Las 40 buenas ya pasaron a Mecanizado');
    expect(await mutaciones()).toHaveLength(0);
  });

  it('registra el avance con su novedad; un tipo que exige foto avisa pero deja enviar', async () => {
    await entrar();
    await sembrarTablero();
    const usuario = userEvent.setup();
    await abrir();
    await usuario.type(screen.getByRole('textbox', { name: /Piezas buenas entregadas/ }), '10');
    await usuario.click(screen.getByRole('switch', { name: '¿Hay una novedad en esta entrega?' }));
    // Solo tipos activos y que no son de sistema.
    const select = screen.getByRole('combobox', { name: /Tipo de novedad/ });
    expect(within(select).queryByRole('option', { name: 'Tipo apagado' })).toBeNull();
    expect(within(select).queryByRole('option', { name: 'Diferencia en recepción' })).toBeNull();
    await usuario.selectOptions(select, TIPO_FOTO);
    expect(screen.getByText(/exige foto/)).toBeInTheDocument();
    await usuario.type(screen.getByRole('textbox', { name: /Piezas detenidas/ }), '3');
    await usuario.type(screen.getByRole('textbox', { name: /Descripción/ }), 'Grieta visible');
    await usuario.click(screen.getByRole('button', { name: 'Guardar reporte' }));

    await waitFor(async () => expect(await mutaciones()).toHaveLength(1));
    expect((await mutaciones())[0]).toMatchObject({
      tipo: 'etapa.reportar',
      payload: {
        buenas: 10,
        novedad: { tipo_id: TIPO_FOTO, cantidad: 3, descripcion: 'Grieta visible' },
      },
    });
  });

  it('adjunta fotos a la novedad (se guardan recomprimidas)', async () => {
    await entrar();
    await sembrarTablero();
    const usuario = userEvent.setup();
    await abrir();
    await usuario.click(screen.getByRole('switch', { name: '¿Hay una novedad en esta entrega?' }));
    await usuario.selectOptions(
      screen.getByRole('combobox', { name: /Tipo de novedad/ }),
      TIPO_PORO,
    );
    await usuario.type(screen.getByRole('textbox', { name: /Piezas detenidas/ }), '1');
    await usuario.type(screen.getByRole('textbox', { name: /Descripción/ }), 'Poro');
    const archivo = new File([new Uint8Array([1, 2, 3])], 'foto.jpg', { type: 'image/jpeg' });
    await usuario.upload(screen.getByLabelText(/Adjuntar evidencia/), archivo);
    expect(await screen.findByText('1 foto adjunta')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Guardar reporte' }));
    await waitFor(async () => expect(await db.evidencias.count()).toBe(1));
  });

  it('una etapa fuera de la ruta de la orden no existe', async () => {
    await entrar();
    await sembrarTablero();
    renderizarApp(ruta(ORDEN_B, 'fundicion'));
    expect(
      await screen.findByRole('heading', { name: 'No encontramos esa etapa' }),
    ).toBeInTheDocument();
  });
});

describe('Terminar etapa sin piezas en proceso (v2.1, A1)', () => {
  const FIN = (etapa: 'fundicion' | 'mecanizado'): EventoReporte[] => [
    { etapa, tipo: 'inicio', buenas: 0, fin: false },
    { etapa, tipo: 'avance', buenas: 1000, fin: true },
  ];
  const ORDEN_UNO = ordenTablero(
    { id: uuidv7(), codigo: 'PRUEBA-1', cantidad: 1000 },
    [
      ...FIN('fundicion'),
      ...FIN('mecanizado'),
      { etapa: 'alistamiento', tipo: 'inicio', buenas: 0, fin: false },
      { etapa: 'alistamiento', tipo: 'avance', buenas: 900, fin: false },
    ],
    [
      {
        id: uuidv7(),
        etapa: 'alistamiento',
        cantidad: 100,
        estado: 'aprobada',
        corrige_a: null,
      },
    ],
  );
  const SUB_UNO = ordenTablero({
    id: uuidv7(),
    codigo: 'PRUEBA-1-S1',
    cantidad: 100,
    parent_id: ORDEN_UNO.id,
    raiz_id: ORDEN_UNO.id,
  });

  it('muestra las piezas "en suborden" con enlace y ofrece Terminar etapa', async () => {
    await entrar();
    await guardarTablero(
      perfil.id,
      tableroServidor({ ordenes: [ORDEN_UNO, SUB_UNO], tipos_novedad: tipos() }),
      new Date(),
    );
    renderizarApp('/supervisor');
    const lista = await screen.findByRole('list', { name: 'Órdenes abiertas' });
    const tarjeta = within(lista).getByRole('region', { name: /PRUEBA-1$/ });
    expect(tarjeta).toHaveTextContent('Espera a su suborden:');
    expect(within(tarjeta).getByRole('link', { name: 'PRUEBA-1-S1' })).toBeInTheDocument();
    const fila = within(tarjeta).getByRole('row', { name: /Alistamiento/ });
    expect(fila).toHaveTextContent('+ 100 en suborden');
    expect(
      within(fila).getByRole('link', { name: /Registrar etapa Alistamiento/ }),
    ).toHaveTextContent('Terminar etapa');
  });

  it('Terminar etapa encola una entrega de 0 piezas con fin y explica dónde están las piezas', async () => {
    await entrar();
    await guardarTablero(
      perfil.id,
      tableroServidor({ ordenes: [ORDEN_UNO, SUB_UNO], tipos_novedad: tipos() }),
      new Date(),
    );
    const usuario = userEvent.setup();
    const { router } = renderizarApp(`/supervisor/planta/${ORDEN_UNO.id}/alistamiento`);
    await screen.findByRole('region', { name: 'Saldo de la etapa' });
    expect(screen.getByText(/Las 900 buenas ya pasaron a Recepción/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar reporte' })).not.toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Terminar etapa' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/supervisor'));
    const ms = await mutaciones();
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({
      tipo: 'etapa.reportar',
      payload: {
        order_id: ORDEN_UNO.id,
        etapa: 'alistamiento',
        tipo: 'avance',
        buenas: 0,
        fin: true,
      },
    });
  });

  it('un reporte que deja 0 en proceso ofrece marcar la última entrega', async () => {
    await entrar();
    await sembrarTablero();
    const usuario = userEvent.setup();
    renderizarApp(`/supervisor/planta/${ORDEN_A.id}/fundicion`);
    await screen.findByRole('region', { name: 'Saldo de la etapa' });
    await usuario.type(screen.getByRole('textbox', { name: /Piezas buenas entregadas/ }), '60');
    await usuario.click(screen.getByRole('button', { name: 'Marcar como última entrega' }));
    expect(screen.getByRole('switch', { name: /Última entrega/ })).toBeChecked();
  });
});

describe('Novedad suelta y corrección', () => {
  it('registra una novedad suelta (informativa: 0 piezas) con su etapa', async () => {
    await entrar();
    await sembrarTablero();
    const usuario = userEvent.setup();
    const { router } = renderizarApp(`/supervisor/planta/${ORDEN_A.id}/fundicion/novedad`);
    await screen.findByRole('combobox', { name: /Tipo de novedad/ });
    await usuario.selectOptions(
      screen.getByRole('combobox', { name: /Tipo de novedad/ }),
      TIPO_PORO,
    );
    await usuario.type(screen.getByRole('textbox', { name: /Piezas detenidas/ }), '0');
    await usuario.type(screen.getByRole('textbox', { name: /Descripción/ }), 'Molde sucio');
    await usuario.click(screen.getByRole('button', { name: 'Guardar novedad' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/supervisor'));
    expect((await mutaciones())[0]).toMatchObject({
      tipo: 'novedad_etapa.crear',
      payload: { order_id: ORDEN_A.id, etapa: 'fundicion', cantidad: 0, tipo_id: TIPO_PORO },
    });
  });

  it('exige tipo y descripción', async () => {
    await entrar();
    await sembrarTablero();
    const usuario = userEvent.setup();
    renderizarApp(`/supervisor/planta/${ORDEN_A.id}/fundicion/novedad`);
    await screen.findByRole('combobox', { name: /Tipo de novedad/ });
    await usuario.click(screen.getByRole('button', { name: 'Guardar novedad' }));
    expect(await screen.findByText('Elija el tipo de novedad.')).toBeInTheDocument();
    expect(await mutaciones()).toHaveLength(0);
  });

  it('corrige una novedad rechazada: muestra el motivo y encola la corrección', async () => {
    await entrar();
    const rechazada = novedadEtapaServidor({
      order_id: ORDEN_A.id,
      tipo_id: TIPO_PORO,
      cantidad: 2,
      descripcion: 'Poro',
      motivo_decision: 'Falta detalle del defecto',
    });
    await sembrarTablero({ novedades_por_corregir: [rechazada] });
    const usuario = userEvent.setup();
    const { router } = renderizarApp(`/supervisor/novedades/${rechazada.id}/corregir`);
    expect(await screen.findByText(/Falta detalle del defecto/)).toBeInTheDocument();
    const descripcion = screen.getByRole('textbox', { name: /Descripción/ });
    expect(descripcion).toHaveValue('Poro');
    await usuario.clear(descripcion);
    await usuario.type(descripcion, 'Poro de 3 mm en la base');
    await usuario.click(screen.getByRole('button', { name: 'Enviar corrección' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/supervisor'));
    expect((await mutaciones())[0]).toMatchObject({
      tipo: 'novedad_etapa.corregir',
      payload: { corrige_a: rechazada.id, cantidad: 2, descripcion: 'Poro de 3 mm en la base' },
    });
  });

  it('una novedad que ya no está por corregir lo explica', async () => {
    await entrar();
    await sembrarTablero();
    renderizarApp(`/supervisor/novedades/${uuidv7()}/corregir`);
    expect(
      await screen.findByRole('heading', { name: 'Esta novedad ya no está por corregir' }),
    ).toBeInTheDocument();
  });
});
