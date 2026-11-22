// F4.3: pantallas del administrador de la v2 (solo en línea): tablero general, cola de aprobación de
// novedades, correcciones auditadas, usuarios con los roles v2, historial y detalle de orden de solo
// lectura. La red se simula con el contrato del Worker (mismos esquemas y códigos de error).

import {
  uuidv7,
  type DetalleOrdenProduccion,
  type EntradaAuditoriaApi,
  type ListaNovedadesEtapa,
  type ListaOrdenesProduccion,
  type NovedadEtapa,
  type Usuario,
} from '@catmetal/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  detalleDe,
  novedad,
  ordenProduccion,
  reporte,
  saldosDe,
} from '../../../features/logistica/pruebas/fabricas';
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
  servidor = crearServidorPanel();
});
afterEach(reiniciarApp);

const ORDEN_1 = ordenProduccion({ codigo: 'LOTE-001' });
// Vencida: la fecha de entrega ya pasó.
const ORDEN_2 = ordenProduccion({
  codigo: 'LOTE-002',
  ruta: 'mecanizado,alistamiento',
  fecha_entrega: '2020-01-01',
});
const SUBORDEN = ordenProduccion({
  codigo: 'LOTE-001-S1',
  parent_id: ORDEN_1.id,
  raiz_id: ORDEN_1.id,
  cantidad: 5,
});

type NovedadCola = NovedadEtapa & { orden_codigo: string; tipo_nombre: string };

function nov(extra: Partial<NovedadEtapa>, orden_codigo = 'LOTE-001', tipo_nombre = 'Poro') {
  return { ...novedad(extra), orden_codigo, tipo_nombre } satisfies NovedadCola;
}

function servirOrdenes() {
  servidor.en('GET', '/mfg-orders', () =>
    json({
      ordenes: [
        {
          ...ORDEN_1,
          saldos: saldosDe(ORDEN_1.ruta, {
            fundicion: {
              entradas: 100,
              buenas: 60,
              detenidas: 10,
              en_proceso: 30,
              estado: 'en_proceso',
            },
          }),
        },
        {
          ...ORDEN_2,
          saldos: saldosDe(ORDEN_2.ruta, {
            mecanizado: {
              entradas: 50,
              buenas: 20,
              detenidas: 5,
              en_proceso: 25,
              estado: 'en_proceso',
            },
          }),
        },
        { ...SUBORDEN, saldos: saldosDe(SUBORDEN.ruta) },
      ],
      siguiente_cursor: null,
    } satisfies ListaOrdenesProduccion),
  );
}

function servirNovedades(lista: NovedadCola[]) {
  servidor.en('GET', '/stage-incidents', ({ query }) => {
    const estado = query.get('estado');
    const visibles = lista.filter((n) => estado === null || n.estado === estado);
    return json({ novedades: visibles, siguiente_cursor: null } satisfies ListaNovedadesEtapa);
  });
}

describe('tablero general', () => {
  it('resume órdenes abiertas, vencidas, subórdenes, piezas por etapa y novedades por aprobar', async () => {
    servirOrdenes();
    servirNovedades([nov({}), nov({}), nov({ estado: 'aprobada' })]);
    await entrarEnLinea(servidor, 'admin');
    renderizarApp('/admin');

    expect(await screen.findByRole('heading', { name: 'Tablero general' })).toBeInTheDocument();
    const dato = (nombre: string) => screen.findByRole('listitem', { name: nombre });
    expect(await dato('Órdenes abiertas')).toHaveTextContent('3');
    expect(await dato('Vencidas')).toHaveTextContent('1');
    expect(await dato('Subórdenes abiertas')).toHaveTextContent('1');
    expect(await dato('Novedades por aprobar')).toHaveTextContent('2');
    const cola = screen.getByRole('link', { name: /Revisar novedades por aprobar/ });
    expect(cola).toHaveAttribute('href', '/admin/novedades');

    const tabla = await screen.findByRole('table', { name: 'Piezas por etapa' });
    const celdas = (etapa: string) =>
      within(within(tabla).getByRole('row', { name: new RegExp(etapa) }))
        .getAllByRole('cell')
        .map((c) => c.textContent);
    expect(celdas('Fundición')).toEqual(['1', '30', '10']);
    expect(celdas('Mecanizado')).toEqual(['1', '25', '5']);
    expect(servidor.peticionesA('GET', '/stage-incidents')[0]?.query.get('estado')).toBe(
      'pendiente',
    );
  });

  it('lista las órdenes abiertas con enlace al detalle de solo lectura del admin', async () => {
    servirOrdenes();
    servirNovedades([]);
    await entrarEnLinea(servidor, 'admin');
    renderizarApp('/admin');
    const enlace = await screen.findByRole('link', { name: 'LOTE-002' });
    expect(enlace).toHaveAttribute('href', `/admin/ordenes/${ORDEN_2.id}`);
  });
});

describe('detalle de orden para el admin', () => {
  it('abre el detalle en solo lectura (sin recepción) con enlaces dentro de /admin', async () => {
    const detalle: DetalleOrdenProduccion = detalleDe(ORDEN_1, { subordenes: [SUBORDEN] });
    servidor.en('GET', `/mfg-orders/${ORDEN_1.id}`, () => json(detalle));
    servidor.en('GET', '/incident-types', () => json([]));
    await entrarEnLinea(servidor, 'admin');
    renderizarApp(`/admin/ordenes/${ORDEN_1.id}`);
    expect(await screen.findByRole('heading', { name: 'Orden LOTE-001' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar recepción' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'LOTE-001-S1' })).toHaveAttribute(
      'href',
      `/admin/ordenes/${SUBORDEN.id}`,
    );
    expect(screen.getByRole('link', { name: '← Tablero general' })).toHaveAttribute(
      'href',
      '/admin',
    );
  });
});

describe('cola de aprobación', () => {
  const PENDIENTE = nov({
    id: uuidv7(),
    order_id: ORDEN_1.id,
    cantidad: 4,
    falta_foto: true,
    version: 3,
    descripcion: 'Poros en la brida',
  });

  async function abrirCola(lista: NovedadCola[] = [PENDIENTE]) {
    servirNovedades(lista);
    await entrarEnLinea(servidor, 'admin');
    const usuario = userEvent.setup();
    renderizarApp('/admin/novedades');
    const item = await screen.findByRole('listitem', { name: /LOTE-001 · Poro/ });
    return { usuario, item: within(item) };
  }

  it('muestra la novedad pendiente con tipo, piezas, falta de foto y quién la reportó', async () => {
    const { item } = await abrirCola();
    expect(item.getByText(/4 piezas detenidas/)).toBeInTheDocument();
    expect(item.getByText('Falta foto')).toBeInTheDocument();
    expect(item.getByText(/Usuario …/)).toBeInTheDocument();
    expect(item.getByText('Poros en la brida')).toBeInTheDocument();
    expect(servidor.peticionesA('GET', '/stage-incidents')[0]?.query.get('estado')).toBe(
      'pendiente',
    );
  });

  it('aprueba con piezas: explica la suborden, envía la versión y ofrece su enlace', async () => {
    const suborden = uuidv7();
    servidor.en('POST', `/stage-incidents/${PENDIENTE.id}/approve`, () =>
      json({ novedad_id: PENDIENTE.id, estado: 'aprobada', version: 4, suborden_id: suborden }),
    );
    const { usuario, item } = await abrirCola();
    await usuario.click(item.getByRole('button', { name: 'Aprobar' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Aprobar novedad' }));
    expect(dialogo.getByText(/creará una suborden/i)).toBeInTheDocument();
    await usuario.click(dialogo.getByRole('button', { name: 'Confirmar aprobación' }));

    const enlace = await screen.findByRole('link', { name: /Ver la suborden creada/ });
    expect(enlace).toHaveAttribute('href', `/admin/ordenes/${suborden}`);
    const cuerpo = servidor.peticionesA('POST', `/stage-incidents/${PENDIENTE.id}/approve`)[0]
      ?.cuerpo;
    expect(cuerpo).toEqual({ version: 3, reponer_desde_inicio: false });
  });

  it('aprueba reponiendo desde el inicio de la ruta completa', async () => {
    servidor.en('POST', `/stage-incidents/${PENDIENTE.id}/approve`, () =>
      json({
        novedad_id: PENDIENTE.id,
        estado: 'aprobada',
        version: 4,
        suborden_id: uuidv7(),
      }),
    );
    const { usuario, item } = await abrirCola();
    await usuario.click(item.getByRole('button', { name: 'Aprobar' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Aprobar novedad' }));
    await usuario.click(dialogo.getByRole('switch', { name: /Reponer desde el inicio/ }));
    await usuario.type(
      dialogo.getByRole('textbox', { name: /Comentario/ }),
      'Reponer todo el lote',
    );
    await usuario.click(dialogo.getByRole('button', { name: 'Confirmar aprobación' }));
    await screen.findByRole('link', { name: /Ver la suborden creada/ });
    expect(
      servidor.peticionesA('POST', `/stage-incidents/${PENDIENTE.id}/approve`)[0]?.cuerpo,
    ).toEqual({ version: 3, reponer_desde_inicio: true, motivo: 'Reponer todo el lote' });
  });

  it('una novedad informativa se aprueba sin suborden ni opción de reponer', async () => {
    const informativa = nov({ id: uuidv7(), order_id: ORDEN_1.id, cantidad: 0 });
    const { usuario, item } = await abrirCola([informativa]);
    await usuario.click(item.getByRole('button', { name: 'Aprobar' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Aprobar novedad' }));
    expect(dialogo.queryByRole('switch')).not.toBeInTheDocument();
    expect(dialogo.getByText(/no crea suborden/i)).toBeInTheDocument();
  });

  it('rechazar exige un motivo: sin él no se envía nada', async () => {
    servidor.en('POST', `/stage-incidents/${PENDIENTE.id}/reject`, () =>
      json({ novedad_id: PENDIENTE.id, estado: 'rechazada', version: 4, suborden_id: null }),
    );
    const { usuario, item } = await abrirCola();
    await usuario.click(item.getByRole('button', { name: 'Rechazar' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Rechazar novedad' }));
    expect(dialogo.getByText(/siguen detenidas/i)).toBeInTheDocument();
    await usuario.click(dialogo.getByRole('button', { name: 'Confirmar rechazo' }));
    expect(await dialogo.findByText(/Escriba el motivo del rechazo/)).toBeInTheDocument();
    expect(servidor.peticionesA('POST', `/stage-incidents/${PENDIENTE.id}/reject`)).toHaveLength(0);

    await usuario.type(
      dialogo.getByRole('textbox', { name: /Motivo/ }),
      'Falta la foto del defecto',
    );
    await usuario.click(dialogo.getByRole('button', { name: 'Confirmar rechazo' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Rechazar novedad' })).not.toBeInTheDocument(),
    );
    expect(
      servidor.peticionesA('POST', `/stage-incidents/${PENDIENTE.id}/reject`)[0]?.cuerpo,
    ).toEqual({ version: 3, motivo: 'Falta la foto del defecto' });
  });

  it.each([
    ['NOVEDAD_NO_PENDIENTE' as const, /ya fue aprobada o rechazada/],
    ['CONFLICTO' as const, /Otra persona cambió/],
    ['AUTOAPROBACION' as const, /propias/i],
    ['PROFUNDIDAD_MAXIMA' as const, /subórdenes encadenadas/i],
    ['ORDEN_CERRADA' as const, /cerrada/i],
  ])('muestra el error %s en el diálogo y recarga la cola', async (codigo, texto) => {
    servidor.en('POST', `/stage-incidents/${PENDIENTE.id}/approve`, () => errorApi(codigo));
    const { usuario, item } = await abrirCola();
    const antes = servidor.peticionesA('GET', '/stage-incidents').length;
    await usuario.click(item.getByRole('button', { name: 'Aprobar' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Aprobar novedad' }));
    await usuario.click(dialogo.getByRole('button', { name: 'Confirmar aprobación' }));
    expect(await dialogo.findByRole('alert')).toHaveTextContent(texto);
    if (codigo === 'NOVEDAD_NO_PENDIENTE' || codigo === 'CONFLICTO') {
      await waitFor(() =>
        expect(servidor.peticionesA('GET', '/stage-incidents').length).toBeGreaterThan(antes),
      );
    }
  });

  it('abre las fotos con descarga autenticada', async () => {
    const fotoId = uuidv7();
    let autorizacion: string | null = null;
    servidor.en('GET', `/incident-photos/${fotoId}`, (p) => {
      autorizacion = p.autorizacion;
      return new Response(new Blob([new Uint8Array([1, 2, 3])]), {
        headers: { 'Content-Type': 'image/jpeg' },
      });
    });
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: () => 'blob:foto' });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => undefined });
    const conFoto = nov({
      id: uuidv7(),
      order_id: ORDEN_1.id,
      fotos: [
        {
          id: fotoId,
          incident_id: 'n',
          mime: 'image/jpeg',
          tamano_bytes: 3,
          sha256: 'a'.repeat(64),
          subido: true,
          subido_at: null,
          created_at: '',
          updated_at: '',
        },
      ],
    });
    const { usuario, item } = await abrirCola([conFoto]);
    await usuario.click(item.getByRole('button', { name: 'Ver foto 1 de la novedad' }));
    await waitFor(() => expect(autorizacion).toMatch(/^Bearer /));
  });

  it('sin novedades pendientes lo dice', async () => {
    servirNovedades([]);
    await entrarEnLinea(servidor, 'admin');
    renderizarApp('/admin/novedades');
    expect(await screen.findByText('No hay novedades por aprobar')).toBeInTheDocument();
  });
});

describe('correcciones', () => {
  const REPORTE = reporte({ order_id: ORDEN_1.id, etapa: 'fundicion', buenas: 20 });
  const RECHAZADA = nov({ order_id: ORDEN_1.id, estado: 'rechazada', cantidad: 3 });

  function servirCorrecciones(detalle: DetalleOrdenProduccion = detalleDe(ORDEN_1)) {
    servidor.en('GET', '/mfg-orders', () =>
      json({
        ordenes: [{ ...ORDEN_1, saldos: saldosDe(ORDEN_1.ruta) }],
        siguiente_cursor: null,
      } satisfies ListaOrdenesProduccion),
    );
    servidor.en('GET', `/mfg-orders/${ORDEN_1.id}`, () => json(detalle));
    servidor.en('GET', '/corrections', () => json({ correcciones: [], siguiente_cursor: null }));
    servidor.en('GET', '/purchase-orders', () =>
      json({ ordenes_compra: [], siguiente_cursor: null }),
    );
  }

  async function abrir(detalle?: DetalleOrdenProduccion) {
    servirCorrecciones(detalle);
    await entrarEnLinea(servidor, 'admin');
    const usuario = userEvent.setup();
    renderizarApp('/admin/correcciones');
    await screen.findByRole('heading', { name: 'Corregir un dato' });
    // Las opciones llegan con la consulta de órdenes: se espera a que aparezca la orden.
    await screen.findByRole('option', { name: 'LOTE-001' });
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Orden' }), ['LOTE-001']);
    return usuario;
  }

  it('precarga el valor actual leído de la orden y registra la corrección con su motivo', async () => {
    servidor.en('POST', '/corrections', () => json({ id: uuidv7() }, 201));
    const usuario = await abrir();
    await usuario.selectOptions(await screen.findByRole('combobox', { name: 'Dato a corregir' }), [
      'Cantidad de la orden',
    ]);
    expect(screen.getByRole('textbox', { name: 'Valor actual' })).toHaveValue('100');
    expect(screen.getByRole('textbox', { name: 'Valor actual' })).toHaveAttribute('readonly');
    await usuario.type(screen.getByRole('textbox', { name: 'Valor nuevo' }), '90');
    await usuario.type(screen.getByRole('textbox', { name: /Motivo/ }), 'Error de digitación');
    await usuario.click(screen.getByRole('button', { name: 'Registrar corrección' }));

    expect(await screen.findByText('Corrección registrada')).toBeInTheDocument();
    expect(servidor.peticionesA('POST', '/corrections')[0]?.cuerpo).toEqual({
      entidad: 'mfg_orders',
      entidad_id: ORDEN_1.id,
      campo: 'cantidad',
      valor_anterior: '100',
      valor_nuevo: '90',
      motivo: 'Error de digitación',
    });
  });

  it('valida el valor y el motivo antes de enviar', async () => {
    const usuario = await abrir();
    await usuario.selectOptions(await screen.findByRole('combobox', { name: 'Dato a corregir' }), [
      'Cantidad de la orden',
    ]);
    await usuario.type(screen.getByRole('textbox', { name: 'Valor nuevo' }), '9,5');
    await usuario.type(screen.getByRole('textbox', { name: /Motivo/ }), 'ok');
    await usuario.click(screen.getByRole('button', { name: 'Registrar corrección' }));
    expect(await screen.findByText(/valor nuevo no es válido/i)).toBeInTheDocument();
    expect(servidor.peticionesA('POST', '/corrections')).toHaveLength(0);
  });

  it('ofrece las piezas de un reporte y el estado de una novedad rechazada', async () => {
    const usuario = await abrir(
      detalleDe(ORDEN_1, { reportes: [REPORTE], novedades: [RECHAZADA] }),
    );
    const dato = await screen.findByRole('combobox', { name: 'Dato a corregir' });
    expect(
      within(dato).getByRole('option', { name: 'Piezas buenas del reporte de Fundición (20)' }),
    ).toBeInTheDocument();
    await usuario.selectOptions(dato, ['Estado de la novedad de Fundición: rechazada → corregida']);
    expect(screen.getByRole('textbox', { name: 'Valor actual' })).toHaveValue('rechazada');
    expect(screen.getByRole('textbox', { name: 'Valor nuevo' })).toHaveValue('corregida');
  });

  it('CORRECCION_DESACTUALIZADA pide recargar y vuelve a leer la orden', async () => {
    servidor.en('POST', '/corrections', () => errorApi('CORRECCION_DESACTUALIZADA'));
    const usuario = await abrir();
    await usuario.selectOptions(await screen.findByRole('combobox', { name: 'Dato a corregir' }), [
      'Cantidad de la orden',
    ]);
    await usuario.type(screen.getByRole('textbox', { name: 'Valor nuevo' }), '90');
    await usuario.type(screen.getByRole('textbox', { name: /Motivo/ }), 'Error de digitación');
    const antes = servidor.peticionesA('GET', `/mfg-orders/${ORDEN_1.id}`).length;
    await usuario.click(screen.getByRole('button', { name: 'Registrar corrección' }));
    expect(await screen.findByText(/El dato cambió mientras/)).toBeInTheDocument();
    await waitFor(() =>
      expect(servidor.peticionesA('GET', `/mfg-orders/${ORDEN_1.id}`).length).toBeGreaterThan(
        antes,
      ),
    );
  });

  it.each([
    ['CONSERVACION_ETAPA' as const, /no cuadran con el saldo/],
    ['CORRECCION_INVALIDA' as const, /no es válida para el dato/],
    ['ORDEN_CERRADA' as const, /ya no admite registros ni cambios/],
  ])('muestra el error %s', async (codigo, texto) => {
    servidor.en('POST', '/corrections', () => errorApi(codigo));
    const usuario = await abrir();
    await usuario.selectOptions(await screen.findByRole('combobox', { name: 'Dato a corregir' }), [
      'Cantidad de la orden',
    ]);
    await usuario.type(screen.getByRole('textbox', { name: 'Valor nuevo' }), '90');
    await usuario.type(screen.getByRole('textbox', { name: /Motivo/ }), 'Error de digitación');
    await usuario.click(screen.getByRole('button', { name: 'Registrar corrección' }));
    expect(await screen.findByText(texto)).toBeInTheDocument();
  });

  it('en una orden cerrada solo se corrigen compras y asignaciones', async () => {
    const cerrada = ordenProduccion({ id: ORDEN_1.id, codigo: 'LOTE-001', estado: 'cerrada' });
    const usuario = await abrir(detalleDe(cerrada));
    expect(await screen.findByText('Orden cerrada')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Dato a corregir' })).not.toBeInTheDocument();
    expect(usuario).toBeDefined();
  });

  it('lista las correcciones registradas con valor anterior, nuevo, motivo y quién', async () => {
    servirCorrecciones();
    servidor.en('GET', '/corrections', () =>
      json({
        correcciones: [
          {
            id: uuidv7(),
            entidad: 'mfg_orders',
            entidad_id: ORDEN_1.id,
            campo: 'cantidad',
            valor_anterior: '100',
            valor_nuevo: '90',
            motivo: 'Error de digitación',
            corregido_por: uuidv7(),
            order_id: ORDEN_1.id,
            created_at: '2026-11-10T15:00:00.000Z',
            updated_at: '2026-11-10T15:00:00.000Z',
          },
        ],
        siguiente_cursor: null,
      }),
    );
    await entrarEnLinea(servidor, 'admin');
    renderizarApp('/admin/correcciones');
    const lista = await screen.findByRole('list', { name: 'Correcciones registradas' });
    const fila = within(lista).getAllByRole('listitem')[0];
    expect(fila).toHaveTextContent('Cantidad de la orden');
    expect(fila).toHaveTextContent('100');
    expect(fila).toHaveTextContent('90');
    expect(fila).toHaveTextContent('Error de digitación');
    expect(fila).toHaveTextContent(/Usuario …/);
  });
});

describe('usuarios con los roles v2', () => {
  it('muestra los roles con etiquetas en español y ofrece solo los roles v2 al crear', async () => {
    const hoy = '2026-11-10T15:00:00.000Z';
    const usuarioBase = (nombre: string, rol: Usuario['rol']): Usuario => ({
      id: uuidv7(),
      nombre,
      email: `${nombre.split(' ')[0]?.toLowerCase()}@catmetal.co`,
      rol,
      activo: true,
      intentos_fallidos: 0,
      bloqueado_hasta: null,
      created_at: hoy,
      updated_at: hoy,
    });
    servidor.en('GET', '/users', () =>
      json({
        usuarios: [
          usuarioBase('Sara Supervisora', 'supervisor'),
          usuarioBase('Cora Coordina', 'coordinador_logistica'),
          usuarioBase('Adán Admin', 'admin'),
        ],
        siguiente_cursor: null,
      }),
    );
    await entrarEnLinea(servidor, 'admin');
    const usuario = userEvent.setup();
    renderizarApp('/admin/usuarios');
    expect(await screen.findByText('Sara Supervisora')).toBeInTheDocument();
    expect(screen.getAllByText('Supervisor').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Coordinador de logística').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Administrador').length).toBeGreaterThan(0);
    expect(screen.queryByText(/jefe/i)).not.toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: 'Crear usuario' }));
    const rol = await screen.findByRole('combobox', { name: /Rol/ });
    expect(
      within(rol)
        .getAllByRole('option')
        .map((o) => o.textContent)
        .filter((t) => t !== '' && t !== 'Seleccione…'),
    ).toEqual(['Supervisor', 'Coordinador de logística', 'Administrador']);
  });
});

describe('historial de auditoría', () => {
  function entrada(accion: string, seq: number): EntradaAuditoriaApi {
    return {
      seq,
      id: uuidv7(),
      entidad: 'stage_incidents',
      entidad_id: uuidv7(),
      order_id: null,
      accion,
      actor: { id: uuidv7(), nombre: 'Adán Admin', rol: 'admin' },
      device_id: null,
      datos_antes: null,
      datos_despues: null,
      client_at: null,
      server_at: '2026-11-10T15:00:00.000Z',
      alerta_reloj: false,
    };
  }

  it('traduce las acciones de la v2 a etiquetas legibles', async () => {
    servidor.en('GET', '/audit', () =>
      json({
        entradas: [
          entrada('novedad_etapa.aprobar', 5),
          entrada('correccion.aplicada', 4),
          entrada('orden_produccion.crear_suborden', 3),
          entrada('importacion.aplicar', 2),
          entrada('accion.desconocida', 1),
        ],
        siguiente_cursor: null,
      }),
    );
    await entrarEnLinea(servidor, 'admin');
    renderizarApp('/admin/historial');
    const lista = await screen.findByRole('list', { name: 'Historial de acciones' });
    const texto = lista.textContent ?? '';
    expect(texto).toContain('Novedad aprobada');
    expect(texto).toContain('Corrección aplicada');
    expect(texto).toContain('Suborden creada');
    expect(texto).toContain('Importación aplicada');
    // Una acción sin etiqueta se muestra tal cual, sin romper la pantalla.
    expect(texto).toContain('accion.desconocida');
    expect(texto).not.toContain('novedad_etapa.aprobar');
  });
});

describe('permisos', () => {
  it.each(['supervisor', 'coordinador_logistica'] as const)(
    '%s no ve la cola de aprobación ni las correcciones',
    async (rol) => {
      await entrarEnLinea(servidor, rol);
      renderizarApp('/admin/novedades');
      expect(
        await screen.findByRole('heading', { name: 'No tiene acceso a esta pantalla' }),
      ).toBeInTheDocument();
      expect(servidor.peticionesA('GET', '/stage-incidents')).toHaveLength(0);
    },
  );

  it.each(['supervisor', 'coordinador_logistica'] as const)(
    '%s no abre las correcciones',
    async (rol) => {
      await entrarEnLinea(servidor, rol);
      renderizarApp('/admin/correcciones');
      expect(
        await screen.findByRole('heading', { name: 'No tiene acceso a esta pantalla' }),
      ).toBeInTheDocument();
    },
  );

  it('la navegación del admin ofrece las pantallas nuevas y los enlaces a compras e indicadores', async () => {
    servirOrdenes();
    servirNovedades([]);
    await entrarEnLinea(servidor, 'admin');
    renderizarApp('/admin');
    const nav = await screen.findByRole('navigation', { name: 'Secciones de administración' });
    for (const [nombre, ruta] of [
      ['Tablero general', '/admin'],
      ['Aprobaciones', '/admin/novedades'],
      ['Correcciones', '/admin/correcciones'],
      ['Historial', '/admin/historial'],
      ['Usuarios', '/admin/usuarios'],
      ['Órdenes de compra', '/coordinador/ordenes-compra'],
      ['Indicadores', '/coordinador/indicadores'],
      ['Validación de consumos', '/admin/validacion'],
    ] as const) {
      expect(within(nav).getByRole('link', { name: nombre })).toHaveAttribute('href', ruta);
    }
  });
});
