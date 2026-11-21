// F4.1: pantalla "Tipos de novedad" del supervisor. Trabaja solo en línea contra `/incident-types`
// (GET/POST/PATCH con `version` optimista); la red se simula con el contrato del Worker.

import {
  crearError,
  crearTipoNovedadSchema,
  editarTipoNovedadSchema,
  uuidv7,
  type TipoNovedadEtapa,
} from '@catmetal/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sesion } from '../../auth';
import { crearServidorFalso, urlDe } from '../../auth/pruebas/servidor-falso';
import { CLAVE, fijarConexion, reiniciarApp, renderizarApp } from '../../test/app';

beforeEach(reiniciarApp);
afterEach(reiniciarApp);

const AHORA = '2026-11-01T10:00:00.000Z';

function tipo(nombre: string, extra: Partial<TipoNovedadEtapa> = {}): TipoNovedadEtapa {
  return {
    id: uuidv7(),
    nombre,
    exige_foto: false,
    activo: true,
    sistema: false,
    version: 1,
    creado_por: null,
    created_at: AHORA,
    updated_at: AHORA,
    ...extra,
  };
}

interface Servidor {
  tipos: Map<string, TipoNovedadEtapa>;
  peticiones: { metodo: string; ruta: string; cuerpo: unknown }[];
  /** Cambia la versión en el servidor antes de la próxima edición (otro usuario editó). */
  adelantarVersion: (id: string) => void;
}

async function entrarEnLinea(iniciales: TipoNovedadEtapa[]): Promise<Servidor> {
  const auth = crearServidorFalso();
  auth.agregarUsuario('Ana Gómez', 'ana@catmetal.co', CLAVE, 'supervisor');
  const servidor: Servidor = {
    tipos: new Map(iniciales.map((t) => [t.id, t])),
    peticiones: [],
    adelantarVersion: (id) => {
      const t = servidor.tipos.get(id);
      if (t) {
        servidor.tipos.set(id, { ...t, version: t.version + 1, nombre: `${t.nombre} (otro)` });
      }
    },
  };
  const json = (cuerpo: unknown, estado = 200) =>
    new Response(JSON.stringify(cuerpo), {
      status: estado,
      headers: { 'content-type': 'application/json' },
    });
  vi.stubGlobal('fetch', async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(urlDe(entrada), 'http://localhost');
    if (!url.pathname.startsWith('/api/v1/incident-types')) {
      return auth.fetch(entrada, init);
    }
    const metodo = init?.method ?? 'GET';
    const cuerpo = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
    servidor.peticiones.push({ metodo, ruta: url.pathname, cuerpo });
    const id = url.pathname.split('/')[4];
    if (metodo === 'GET') {
      return json({ tipos: [...servidor.tipos.values()] });
    }
    if (metodo === 'POST') {
      const datos = crearTipoNovedadSchema.parse(cuerpo);
      const nuevo = tipo(datos.nombre, { exige_foto: datos.exige_foto });
      servidor.tipos.set(nuevo.id, nuevo);
      return json(nuevo, 201);
    }
    const actual = id === undefined ? undefined : servidor.tipos.get(id);
    const datos = editarTipoNovedadSchema.parse(cuerpo);
    if (actual === undefined) {
      return json(crearError('NO_ENCONTRADO'), 404);
    }
    if (datos.version !== actual.version) {
      return json(crearError('CONFLICTO'), 409);
    }
    const editado = {
      ...actual,
      ...(datos.nombre === undefined ? {} : { nombre: datos.nombre }),
      ...(datos.exige_foto === undefined ? {} : { exige_foto: datos.exige_foto }),
      ...(datos.activo === undefined ? {} : { activo: datos.activo }),
      version: actual.version + 1,
    };
    servidor.tipos.set(editado.id, editado);
    return json(editado);
  });
  fijarConexion(true);
  await sesion.iniciarSesion('ana@catmetal.co', CLAVE);
  return servidor;
}

async function abrir() {
  const resultado = renderizarApp('/supervisor/tipos-novedad');
  await screen.findByRole('heading', { level: 1, name: 'Tipos de novedad' });
  return resultado;
}

describe('Tipos de novedad', () => {
  it('lista los tipos con su estado y bloquea el tipo de sistema', async () => {
    await entrarEnLinea([
      tipo('Poro en pieza', { exige_foto: true }),
      tipo('Diferencia en recepción', { sistema: true }),
      tipo('Antiguo', { activo: false }),
    ]);
    await abrir();
    const lista = await screen.findByRole('list', { name: 'Tipos de novedad' });
    const poro = within(lista).getByRole('listitem', { name: /Poro en pieza/ });
    expect(poro).toHaveTextContent('Exige foto');
    expect(poro).toHaveTextContent('Activo');
    expect(within(lista).getByRole('listitem', { name: /Antiguo/ })).toHaveTextContent('Inactivo');
    const sistema = within(lista).getByRole('listitem', { name: /Diferencia en recepción/ });
    expect(sistema).toHaveTextContent('Tipo de sistema');
    expect(within(sistema).queryByRole('button')).toBeNull();
  });

  it('crea un tipo y lo muestra', async () => {
    const servidor = await entrarEnLinea([]);
    const usuario = userEvent.setup();
    await abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Crear tipo de novedad' }));
    const dialogo = screen.getByRole('dialog', { name: 'Crear tipo de novedad' });
    await usuario.type(within(dialogo).getByRole('textbox', { name: /Nombre/ }), 'Rebaba excesiva');
    await usuario.click(within(dialogo).getByRole('switch', { name: 'Exige foto' }));
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar' }));
    const lista = await screen.findByRole('list', { name: 'Tipos de novedad' });
    expect(within(lista).getByRole('listitem', { name: /Rebaba excesiva/ })).toHaveTextContent(
      'Exige foto',
    );
    expect(servidor.peticiones.find((p) => p.metodo === 'POST')?.cuerpo).toEqual({
      nombre: 'Rebaba excesiva',
      exige_foto: true,
    });
  });

  it('valida el nombre en el cliente antes de llamar al servidor', async () => {
    const servidor = await entrarEnLinea([]);
    const usuario = userEvent.setup();
    await abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Crear tipo de novedad' }));
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('El nombre es obligatorio.')).toBeInTheDocument();
    expect(servidor.peticiones.filter((p) => p.metodo === 'POST')).toHaveLength(0);
  });

  it('edita el nombre y "exige foto" enviando la versión conocida', async () => {
    const t = tipo('Poro');
    const servidor = await entrarEnLinea([t]);
    const usuario = userEvent.setup();
    await abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Editar el tipo Poro' }));
    const dialogo = screen.getByRole('dialog', { name: 'Editar tipo de novedad' });
    const nombre = within(dialogo).getByRole('textbox', { name: /Nombre/ });
    await usuario.clear(nombre);
    await usuario.type(nombre, 'Poro grande');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Poro grande')).toBeInTheDocument();
    expect(servidor.peticiones.find((p) => p.metodo === 'PATCH')?.cuerpo).toMatchObject({
      version: 1,
      nombre: 'Poro grande',
    });
  });

  it('ante un conflicto de versión avisa, recarga y no pisa lo del otro usuario', async () => {
    const t = tipo('Poro');
    const servidor = await entrarEnLinea([t]);
    const usuario = userEvent.setup();
    await abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Editar el tipo Poro' }));
    servidor.adelantarVersion(t.id);
    const dialogo = screen.getByRole('dialog', { name: 'Editar tipo de novedad' });
    const nombre = within(dialogo).getByRole('textbox', { name: /Nombre/ });
    await usuario.clear(nombre);
    await usuario.type(nombre, 'Poro mío');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('El tipo de novedad cambió')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('Poro (otro)')).toBeInTheDocument();
    expect(servidor.tipos.get(t.id)?.nombre).toBe('Poro (otro)');
  });

  it('desactiva y reactiva un tipo', async () => {
    const t = tipo('Poro');
    const servidor = await entrarEnLinea([t]);
    const usuario = userEvent.setup();
    await abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Desactivar el tipo Poro' }));
    await usuario.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Desactivar' }),
    );
    expect(await screen.findByRole('button', { name: 'Reactivar el tipo Poro' })).toBeVisible();
    expect(servidor.tipos.get(t.id)?.activo).toBe(false);
    await usuario.click(screen.getByRole('button', { name: 'Reactivar el tipo Poro' }));
    await waitFor(() => expect(servidor.tipos.get(t.id)?.activo).toBe(true));
  });

  it('sin conexión explica que necesita conexión y no llama al servidor', async () => {
    const servidor = await entrarEnLinea([tipo('Poro')]);
    fijarConexion(false);
    renderizarApp('/supervisor/tipos-novedad');
    expect(
      await screen.findByRole('heading', { name: 'Esta pantalla necesita conexión' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Crear tipo de novedad' })).toBeDisabled();
    expect(servidor.peticiones).toHaveLength(0);
  });
});
