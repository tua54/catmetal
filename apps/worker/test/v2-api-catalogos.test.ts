// F2.1: API de productos y tipos de novedad (permisos, auditoría, versión, duplicados).
import {
  type ListaProductos,
  type ListaTiposNovedad,
  type Producto,
  type TipoNovedadEtapa,
  uuidv7,
} from '@catmetal/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  api,
  auditoriaDesde,
  esperarError,
  json,
  sesion,
  type SesionDeRol,
  ultimoSeq,
} from './fase2-helpers';

let admin: SesionDeRol;
let coordinador: SesionDeRol;
let supervisor: SesionDeRol;

beforeAll(async () => {
  [admin, coordinador, supervisor] = await Promise.all([
    sesion('admin'),
    sesion('coordinador_logistica'),
    sesion('supervisor'),
  ]);
});

function producto(extra: Record<string, unknown> = {}) {
  return {
    codigo: `  p-${uuidv7().slice(-12)} `,
    cliente: 'CLI1',
    descripcion: 'Buje',
    material: 'Bronce',
    peso_kg: 1.5,
    ruta_habitual: 'fundicion,mecanizado,alistamiento',
    ...extra,
  };
}

async function crearProductoApi(token: string): Promise<Producto> {
  const r = await api('/products', { token, body: producto() });
  expect(r.status).toBe(201);
  return r.json<Producto>();
}

describe('productos', () => {
  it('el coordinador crea (código normalizado) y deja auditoría; supervisor y admin no', async () => {
    const seq = await ultimoSeq();
    const r = await api('/products', { token: coordinador.token, body: producto() });
    expect(r.status).toBe(201);
    const p = await r.json<Producto>();
    expect(p.codigo).toBe(p.codigo.trim().toUpperCase());
    expect(p).toMatchObject({ version: 1, activo: true, creado_por: coordinador.usuario.id });
    const filas = await auditoriaDesde(seq);
    expect(filas.map((f) => f.accion)).toEqual(['producto.crear']);
    expect(json(filas[0]!.datos_despues)?.codigo).toBe(p.codigo);
    await esperarError(
      await api('/products', { token: supervisor.token, body: producto() }),
      403,
      'PERMISO_DENEGADO',
    );
    await esperarError(
      await api('/products', { token: admin.token, body: producto() }),
      403,
      'PERMISO_DENEGADO',
    );
  });

  it('código repetido → 409', async () => {
    const datos = producto();
    expect((await api('/products', { token: coordinador.token, body: datos })).status).toBe(201);
    await esperarError(
      await api('/products', { token: coordinador.token, body: datos }),
      409,
      'CONFLICTO',
    );
  });

  it('editar exige la versión vigente; con la vieja → 409 sin escribir', async () => {
    const p = await crearProductoApi(coordinador.token);
    const seq = await ultimoSeq();
    const ok = await api(`/products/${p.id}`, {
      method: 'PATCH',
      token: coordinador.token,
      body: { version: 1, descripcion: 'Buje largo', activo: false },
    });
    expect(ok.status).toBe(200);
    expect(await ok.json<Producto>()).toMatchObject({ version: 2, activo: false });
    const viejo = await api(`/products/${p.id}`, {
      method: 'PATCH',
      token: coordinador.token,
      body: { version: 1, cliente: 'OTRO' },
    });
    await esperarError(viejo, 409, 'CONFLICTO');
    const filas = await auditoriaDesde(seq);
    expect(filas.map((f) => f.accion)).toEqual(['producto.editar']);
    expect(json(filas[0]!.datos_antes)?.version).toBe(1);
  });

  it('el código del producto no se puede cambiar (I8): 400 y nada se escribe', async () => {
    const p = await crearProductoApi(coordinador.token);
    const seq = await ultimoSeq();
    const r = await api(`/products/${p.id}`, {
      method: 'PATCH',
      token: coordinador.token,
      body: { version: 1, codigo: 'OTRO-CODIGO' },
    });
    await esperarError(r, 400, 'VALIDACION');
    expect(await auditoriaDesde(seq)).toEqual([]);
    const sigue = await api(`/products/${p.id}`, {
      method: 'PATCH',
      token: coordinador.token,
      body: { version: 1, cliente: 'X' },
    });
    expect((await sigue.json<Producto>()).codigo).toBe(p.codigo);
  });

  it('dos ediciones con la misma versión: una aplica y la otra falla', async () => {
    const p = await crearProductoApi(coordinador.token);
    const editar = (cliente: string) =>
      api(`/products/${p.id}`, {
        method: 'PATCH',
        token: coordinador.token,
        body: { version: 1, cliente },
      });
    const estados = (await Promise.all([editar('A'), editar('B')])).map((r) => r.status).sort();
    expect(estados).toEqual([200, 409]);
  });

  it('listar: requiere permiso, filtra por q y activo, y es paginado', async () => {
    const marca = uuidv7().slice(-10);
    await api('/products', {
      token: coordinador.token,
      body: producto({ codigo: `L-${marca}-1` }),
    });
    await api('/products', {
      token: coordinador.token,
      body: producto({ codigo: `L-${marca}-2` }),
    });
    const r = await api(`/products?q=l-${marca}&limite=1`, { token: supervisor.token });
    const pagina = await r.json<ListaProductos>();
    expect(pagina.productos).toHaveLength(1);
    expect(pagina.siguiente_cursor).not.toBeNull();
    const todo = await (
      await api(`/products?q=l-${marca}&activo=true`, { token: coordinador.token })
    ).json<ListaProductos>();
    expect(todo.productos).toHaveLength(2);
    // `%` no es comodín.
    const nada = await (
      await api('/products?q=%25', { token: coordinador.token })
    ).json<ListaProductos>();
    expect(nada.productos).toHaveLength(0);
    expect((await api('/products')).status).toBe(401);
  });

  it('peso inválido → 400', async () => {
    const r = await api('/products', { token: coordinador.token, body: producto({ peso_kg: -1 }) });
    expect(r.status).toBe(400);
  });
});

describe('tipos de novedad', () => {
  const nombre = () => `Rebaba ${uuidv7().slice(-8)}`;

  it('el supervisor crea y edita; el coordinador no; auditoría por escritura', async () => {
    const seq = await ultimoSeq();
    const r = await api('/incident-types', {
      token: supervisor.token,
      body: { nombre: nombre(), exige_foto: true },
    });
    expect(r.status).toBe(201);
    const t = await r.json<TipoNovedadEtapa>();
    expect(t).toMatchObject({ exige_foto: true, sistema: false, version: 1 });
    const e = await api(`/incident-types/${t.id}`, {
      method: 'PATCH',
      token: supervisor.token,
      body: { version: 1, exige_foto: false, activo: false },
    });
    expect(await e.json<TipoNovedadEtapa>()).toMatchObject({ version: 2, activo: false });
    expect((await auditoriaDesde(seq)).map((f) => f.accion)).toEqual([
      'tipo_novedad.crear',
      'tipo_novedad.editar',
    ]);
    await esperarError(
      await api('/incident-types', { token: coordinador.token, body: { nombre: nombre() } }),
      403,
      'PERMISO_DENEGADO',
    );
  });

  it('el nombre se compara sin tildes ni mayúsculas', async () => {
    const base = nombre();
    const r = await api('/incident-types', { token: supervisor.token, body: { nombre: base } });
    expect(r.status).toBe(201);
    await esperarError(
      await api('/incident-types', {
        token: supervisor.token,
        body: { nombre: base.toUpperCase().replace('REBABA', 'REBABÁ') },
      }),
      409,
      'CONFLICTO',
    );
  });

  it('el tipo de sistema no se modifica y aparece en el listado', async () => {
    const lista = await (
      await api('/incident-types', { token: coordinador.token })
    ).json<ListaTiposNovedad>();
    const sistema = lista.tipos.find((t) => t.sistema);
    expect(sistema?.nombre).toBe('Diferencia en recepción');
    const r = await api(`/incident-types/${sistema!.id}`, {
      method: 'PATCH',
      token: supervisor.token,
      body: { version: sistema!.version, activo: false },
    });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.status).toBeLessThan(500);
  });

  it('versión vieja → 409', async () => {
    const t = await (
      await api('/incident-types', { token: supervisor.token, body: { nombre: nombre() } })
    ).json<TipoNovedadEtapa>();
    await esperarError(
      await api(`/incident-types/${t.id}`, {
        method: 'PATCH',
        token: supervisor.token,
        body: { version: 7, activo: false },
      }),
      409,
      'CONFLICTO',
    );
  });
});
