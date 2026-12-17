// F4.2a: productos del coordinador. Lista con búsqueda y filtro, crear, editar con versión
// optimista (409 recarga) y activar o desactivar. Solo en línea; la red se simula con el contrato.

import {
  crearError,
  crearProductoSchema,
  editarProductoSchema,
  type ListaProductos,
  type Producto,
} from '@catmetal/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { producto } from '../../../features/logistica/pruebas/fabricas';
import {
  crearServidorPanel,
  entrarEnLinea,
  errorApi,
  json,
  type PeticionPanel,
  type ServidorPanel,
} from '../../../features/validacion/pruebas/servidor-panel';
import { fijarConexion, reiniciarApp, renderizarApp } from '../../../test/app';

let servidor: ServidorPanel;
let productos: Map<string, Producto>;

beforeEach(async () => {
  await reiniciarApp();
  servidor = crearServidorPanel();
  productos = new Map();
});
afterEach(reiniciarApp);

function sembrar(...lista: Producto[]) {
  for (const p of lista) {
    productos.set(p.id, p);
  }
  servidor.en('GET', '/products', ({ query }: PeticionPanel) => {
    const q = query.get('q')?.toLowerCase();
    const activo = query.get('activo');
    const filtrados = [...productos.values()].filter(
      (p) =>
        (q === undefined ||
          p.codigo.toLowerCase().includes(q) ||
          p.descripcion.toLowerCase().includes(q)) &&
        (activo === null || p.activo === (activo === 'true')),
    );
    return json({ productos: filtrados, siguiente_cursor: null } satisfies ListaProductos);
  });
}

/** `PATCH /products/:id` con versión optimista; devuelve el producto actualizado. */
function servirEdicion(id: string, { adelantar = false } = {}) {
  servidor.en('PATCH', `/products/${id}`, ({ cuerpo }) => {
    const datos = editarProductoSchema.parse(cuerpo);
    const actual = productos.get(id);
    if (actual === undefined) {
      return errorApi('NO_ENCONTRADO');
    }
    if (adelantar || datos.version !== actual.version) {
      productos.set(id, {
        ...actual,
        version: actual.version + 1,
        descripcion: 'Cambiada por otro',
      });
      return json(crearError('CONFLICTO', { version_actual: actual.version + 1 }), 409);
    }
    const cambios = Object.fromEntries(
      Object.entries(datos).filter(([campo]) => campo !== 'version'),
    );
    const editado: Producto = { ...actual, ...cambios, version: actual.version + 1 };
    productos.set(id, editado);
    return json(editado);
  });
}

async function abrir() {
  await entrarEnLinea(servidor, 'coordinador_logistica');
  const usuario = userEvent.setup();
  renderizarApp('/coordinador/productos');
  await screen.findByRole('heading', { level: 1, name: 'Productos' });
  return usuario;
}

describe('lista de productos', () => {
  it('muestra los productos con peso y ruta habitual y avisa que los cambios no alteran órdenes', async () => {
    sembrar(
      producto({ codigo: 'PR-100' }),
      producto({ codigo: 'PR-200', activo: false, peso_kg: null, ruta_habitual: null }),
    );
    await abrir();
    const lista = await screen.findByRole('list', { name: 'Productos' });
    const uno = within(lista).getByRole('listitem', { name: /PR-100/ });
    expect(uno).toHaveTextContent('Brida de acero 4 pulgadas');
    expect(uno).toHaveTextContent('Acerías del Norte');
    expect(uno).toHaveTextContent('2,5 kg');
    expect(uno).toHaveTextContent('Fundición → Mecanizado → Alistamiento');
    expect(uno).toHaveTextContent('Activo');
    const dos = within(lista).getByRole('listitem', { name: /PR-200/ });
    expect(dos).toHaveTextContent('Inactivo');
    expect(dos).toHaveTextContent('Sin peso');
    expect(dos).toHaveTextContent('Sin ruta habitual');
    expect(screen.getByText(/no alteran las órdenes ya creadas/i)).toBeInTheDocument();
  });

  it('busca por texto y filtra por activos', async () => {
    sembrar(
      producto({ codigo: 'PR-100' }),
      producto({ codigo: 'PR-200', activo: false, descripcion: 'Tapa' }),
    );
    const usuario = await abrir();
    await screen.findByRole('listitem', { name: /PR-200/ });
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Estado' }), ['Solo activos']);
    await waitFor(() =>
      expect(screen.queryByRole('listitem', { name: /PR-200/ })).not.toBeInTheDocument(),
    );
    expect(
      servidor.peticionesA('GET', '/products').some((p) => p.query.get('activo') === 'true'),
    ).toBe(true);
    await usuario.type(screen.getByRole('searchbox', { name: 'Buscar' }), 'pr-1');
    await waitFor(() =>
      expect(
        servidor.peticionesA('GET', '/products').some((p) => p.query.get('q') === 'pr-1'),
      ).toBe(true),
    );
  });

  it('sin conexión explica que necesita conexión', async () => {
    sembrar(producto());
    await entrarEnLinea(servidor, 'coordinador_logistica');
    fijarConexion(false);
    renderizarApp('/coordinador/productos');
    expect(
      await screen.findByRole('heading', { name: 'Esta pantalla necesita conexión' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Crear producto' })).toBeDisabled();
  });
});

describe('crear producto', () => {
  it('crea con el cuerpo del contrato (peso con coma, ruta habitual) y lo lista', async () => {
    sembrar();
    let cuerpo: unknown = null;
    servidor.en('POST', '/products', (p) => {
      cuerpo = p.cuerpo;
      const datos = crearProductoSchema.parse(p.cuerpo);
      const nuevo = producto({ ...datos });
      productos.set(nuevo.id, nuevo);
      return json(nuevo, 201);
    });
    const usuario = await abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Crear producto' }));
    const dialogo = screen.getByRole('dialog', { name: 'Crear producto' });
    await usuario.type(within(dialogo).getByRole('textbox', { name: /Código/ }), ' pr-300 ');
    await usuario.type(within(dialogo).getByRole('textbox', { name: /Cliente/ }), 'Metales SA');
    await usuario.type(within(dialogo).getByRole('textbox', { name: /Descripción/ }), 'Eje largo');
    await usuario.type(within(dialogo).getByRole('textbox', { name: /Material/ }), 'Acero 4140');
    await usuario.type(within(dialogo).getByRole('textbox', { name: /Peso/ }), '12,75');
    await usuario.selectOptions(within(dialogo).getByRole('combobox', { name: /Ruta habitual/ }), [
      'Mecanizado → Alistamiento',
    ]);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('listitem', { name: /PR-300/ })).toBeInTheDocument();
    expect(cuerpo).toEqual({
      codigo: 'PR-300', // el código se normaliza a mayúsculas
      cliente: 'Metales SA',
      descripcion: 'Eje largo',
      material: 'Acero 4140',
      peso_kg: 12.75,
      ruta_habitual: 'mecanizado,alistamiento',
    });
  });

  it('valida los campos y el peso en el cliente sin llamar al servidor', async () => {
    sembrar();
    const usuario = await abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Crear producto' }));
    const dialogo = screen.getByRole('dialog', { name: 'Crear producto' });
    await usuario.type(within(dialogo).getByRole('textbox', { name: /Peso/ }), 'abc');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar' }));
    expect(await within(dialogo).findByText('El código es obligatorio.')).toBeInTheDocument();
    expect(within(dialogo).getByText('El peso debe ser un número.')).toBeInTheDocument();
    expect(servidor.peticionesA('POST', '/products')).toHaveLength(0);
  });

  it('un código repetido se marca en el campo del código', async () => {
    sembrar();
    servidor.en('POST', '/products', () => errorApi('CONFLICTO', { campo: 'codigo' }));
    const usuario = await abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Crear producto' }));
    const dialogo = screen.getByRole('dialog', { name: 'Crear producto' });
    await usuario.type(within(dialogo).getByRole('textbox', { name: /Código/ }), 'PR-100');
    await usuario.type(within(dialogo).getByRole('textbox', { name: /Cliente/ }), 'C');
    await usuario.type(within(dialogo).getByRole('textbox', { name: /Descripción/ }), 'D');
    await usuario.type(within(dialogo).getByRole('textbox', { name: /Material/ }), 'M');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar' }));
    expect(
      await within(dialogo).findByText('Ya existe un producto con ese código.'),
    ).toBeInTheDocument();
  });
});

describe('editar y desactivar productos', () => {
  it('edita enviando la versión conocida y solo los campos cambiados', async () => {
    const p = producto({ codigo: 'PR-100' });
    sembrar(p);
    servirEdicion(p.id);
    const usuario = await abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Editar el producto PR-100' }));
    const dialogo = screen.getByRole('dialog', { name: 'Editar producto' });
    const peso = within(dialogo).getByRole('textbox', { name: /Peso/ });
    expect(peso).toHaveValue('2,5');
    await usuario.clear(peso);
    await usuario.type(peso, '3');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(productos.get(p.id)?.peso_kg).toBe(3));
    const peticion = servidor.peticionesA('PATCH', `/products/${p.id}`)[0];
    expect(peticion?.cuerpo).toEqual({ version: 1, peso_kg: 3 });
    expect(await screen.findByText('Producto actualizado')).toBeInTheDocument();
  });

  it('el código es de solo lectura al editar y no se envía (I8)', async () => {
    const p = producto({ codigo: 'PR-100' });
    sembrar(p);
    servirEdicion(p.id);
    const usuario = await abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Editar el producto PR-100' }));
    const dialogo = screen.getByRole('dialog', { name: 'Editar producto' });
    const codigo = within(dialogo).getByRole('textbox', { name: /Código/ });
    expect(codigo).toHaveAttribute('readonly');
    await usuario.type(codigo, 'XYZ');
    expect(codigo).toHaveValue('PR-100');
    const peso = within(dialogo).getByRole('textbox', { name: /Peso/ });
    await usuario.clear(peso);
    await usuario.type(peso, '4');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(productos.get(p.id)?.peso_kg).toBe(4));
    expect(servidor.peticionesA('PATCH', `/products/${p.id}`)[0]?.cuerpo).not.toHaveProperty(
      'codigo',
    );
  });

  it('ante un conflicto de versión avisa, recarga y no pisa lo del otro usuario', async () => {
    const p = producto({ codigo: 'PR-100' });
    sembrar(p);
    servirEdicion(p.id, { adelantar: true });
    const usuario = await abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Editar el producto PR-100' }));
    const dialogo = screen.getByRole('dialog', { name: 'Editar producto' });
    const peso = within(dialogo).getByRole('textbox', { name: /Peso/ });
    await usuario.clear(peso);
    await usuario.type(peso, '9');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('El producto cambió')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText(/Cambiada por otro/)).toBeInTheDocument();
    expect(productos.get(p.id)?.peso_kg).toBe(2.5);
  });

  it('desactiva con confirmación y reactiva', async () => {
    const p = producto({ codigo: 'PR-100' });
    sembrar(p);
    servirEdicion(p.id);
    const usuario = await abrir();
    await usuario.click(
      await screen.findByRole('button', { name: 'Desactivar el producto PR-100' }),
    );
    expect(screen.getByRole('alertdialog')).toHaveTextContent(/no alteran las órdenes ya creadas/i);
    await usuario.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Desactivar' }),
    );
    expect(
      await screen.findByRole('button', { name: 'Reactivar el producto PR-100' }),
    ).toBeVisible();
    expect(productos.get(p.id)?.activo).toBe(false);
    expect(servidor.peticionesA('PATCH', `/products/${p.id}`)[0]?.cuerpo).toEqual({
      version: 1,
      activo: false,
    });
    await usuario.click(screen.getByRole('button', { name: 'Reactivar el producto PR-100' }));
    await waitFor(() => expect(productos.get(p.id)?.activo).toBe(true));
  });
});
