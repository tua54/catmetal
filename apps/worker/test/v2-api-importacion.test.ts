// F5.1: importación de productos (ADR 0035, AR-04, AR-13): vista previa, aplicación atómica por
// conjuntos, idempotencia, conflictos y límites. Worker real y D1 local real.
import {
  type DetalleImportacion,
  type ListaProductos,
  type Producto,
  uuidv7,
} from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  api,
  auditoriaDesde,
  esperarError,
  sesion,
  type SesionDeRol,
  ultimoSeq,
} from './fase2-helpers';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });

let coordinador: SesionDeRol;
let supervisor: SesionDeRol;
let admin: SesionDeRol;

beforeAll(async () => {
  [coordinador, supervisor, admin] = await Promise.all([
    sesion('coordinador_logistica'),
    sesion('supervisor'),
    sesion('admin'),
  ]);
});

type FilaEntrada = {
  numero_fila: number;
  codigo: string | null;
  cliente: string | null;
  descripcion: string | null;
  material: string | null;
  peso: number | string | null;
};

const sufijo = () => uuidv7().slice(-10).toUpperCase();

function fila(n: number, codigo: string | null, extra: Partial<FilaEntrada> = {}): FilaEntrada {
  return {
    numero_fila: n,
    codigo,
    cliente: 'CLI7',
    descripcion: 'Buje de bronce',
    material: 'Bronce',
    peso: '1,5',
    ...extra,
  };
}

function importar(filas: FilaEntrada[], nombre = 'productos.xlsx', token = coordinador.token) {
  return api('/product-imports', { token, body: { nombre_archivo: nombre, filas } });
}

const aplicar = (id: string, token = coordinador.token) =>
  api(`/product-imports/${id}/aplicar`, { token, body: {} });

async function productoPorCodigo(codigo: string): Promise<Producto | undefined> {
  const lista = await (
    await api(`/products?q=${encodeURIComponent(codigo)}`, { token: coordinador.token })
  ).json<ListaProductos>();
  return lista.productos.find((p) => p.codigo === codigo);
}

describe('vista previa', () => {
  it('clasifica nuevas, cambian, sin cambios y errores, y normaliza los datos', async () => {
    const s = sufijo();
    const existente = await (
      await api('/products', {
        token: coordinador.token,
        body: {
          codigo: `IMP-${s}-A`,
          cliente: 'CLI7',
          descripcion: 'Original',
          material: 'Bronce',
          peso_kg: 2,
        },
      })
    ).json<Producto>();
    await api('/products', {
      token: coordinador.token,
      body: {
        codigo: `IMP-${s}-B`,
        cliente: 'CLI7',
        descripcion: 'Igual',
        material: 'Bronce',
        peso_kg: 1.5,
      },
    });
    const filas = [
      fila(1, `imp-${s}-n1 `, { peso: '3,25' }), // nueva: código en minúsculas, coma decimal
      fila(2, `IMP-${s}-A`, { descripcion: 'Cambiada', peso: 2 }), // cambia
      fila(3, `IMP-${s}-B`, { descripcion: 'Igual', peso: 1.5 }), // sin cambios
      fila(4, `IMP-${s}-E`, { peso: '-4' }), // error de peso
      fila(5, `IMP-${s}-D`), // repetida
      fila(6, `imp-${s}-d`), // repetida (mismo código normalizado)
      fila(7, null, { cliente: null }), // error: faltan datos
      fila(8, `IMP-${s}-NA`, { material: 'NA', peso: null }), // "NA" y sin peso son válidos
    ];
    const r = await importar(filas);
    expect(r.status).toBe(201);
    const d = await r.json<DetalleImportacion>();
    expect(d.lote).toMatchObject({
      estado: 'validado',
      total_filas: 8,
      nuevas: 2,
      cambian: 1,
      sin_cambios: 1,
      errores: 4,
      creado_por: coordinador.usuario.id,
    });
    const porFila = (n: number) => d.filas.find((f) => f.numero_fila === n)!;
    expect(porFila(1)).toMatchObject({ clase: 'nueva', codigo: `IMP-${s}-N1`, peso_kg: 3.25 });
    expect(porFila(2)).toMatchObject({
      clase: 'cambia',
      product_id: existente.id,
      version_vista: 1,
      cambios: { descripcion: { antes: 'Original', despues: 'Cambiada' } },
    });
    expect(porFila(3)).toMatchObject({ clase: 'sin_cambios' });
    expect(porFila(4)).toMatchObject({ clase: 'error', errores: [{ campo: 'peso_kg' }] });
    expect(porFila(5).errores?.[0]?.mensaje).toContain('repetido');
    expect(porFila(6).clase).toBe('error');
    expect(porFila(7).clase).toBe('error');
    expect(porFila(8)).toMatchObject({ clase: 'nueva', material: 'NA', peso_kg: null });
    // No se escribió ningún producto todavía.
    expect(await productoPorCodigo(`IMP-${s}-N1`)).toBeUndefined();
  });

  it('el mismo archivo con una vista previa pendiente devuelve el mismo lote (200)', async () => {
    const filas = [fila(1, `IMP-${sufijo()}`)];
    const primera = await (await importar(filas)).json<DetalleImportacion>();
    const seq = await ultimoSeq();
    const segunda = await importar(filas, 'otro-nombre.csv');
    expect(segunda.status).toBe(200);
    expect((await segunda.json<DetalleImportacion>()).lote.id).toBe(primera.lote.id);
    expect(await auditoriaDesde(seq)).toHaveLength(0);
  });

  it('solo el coordinador importa; datos inválidos → 400; lote inexistente → 404', async () => {
    for (const s of [supervisor, admin]) {
      await esperarError(
        await importar([fila(1, 'X1')], 'a.csv', s.token),
        403,
        'PERMISO_DENEGADO',
      );
    }
    expect((await importar([])).status).toBe(400);
    expect((await importar([fila(1, 'A'), fila(1, 'B')])).status).toBe(400);
    expect(
      (await api('/product-imports', { token: coordinador.token, body: { filas: [] } })).status,
    ).toBe(400);
    await esperarError(
      await api(`/product-imports/${uuidv7()}`, { token: coordinador.token }),
      404,
      'NO_ENCONTRADO',
    );
    await esperarError(await aplicar(uuidv7()), 404, 'NO_ENCONTRADO');
  });

  it('un cuerpo de más de 2 MiB → 413 y de varios cientos de KB pasa el límite general', async () => {
    const grande = Array.from({ length: 1500 }, (_, i) =>
      fila(i + 1, `IMP-${sufijo()}-${i}`, { descripcion: 'D'.repeat(250) }),
    );
    expect((await importar(grande)).status).toBe(201);
    const enorme = [fila(1, 'X', { descripcion: 'x'.repeat(2 * 1024 * 1024) })];
    expect((await importar(enorme)).status).toBe(413);
  });
});

describe('aplicación', () => {
  it('crea y actualiza los productos en un batch, con auditoría y lote aplicado', async () => {
    const s = sufijo();
    const existente = await (
      await api('/products', {
        token: coordinador.token,
        body: {
          codigo: `IMP-${s}-A`,
          cliente: 'CLI7',
          descripcion: 'Original',
          material: 'Bronce',
          peso_kg: 2,
        },
      })
    ).json<Producto>();
    const preview = await (
      await importar([
        fila(1, `IMP-${s}-N1`, { peso: '3,25' }),
        fila(2, `IMP-${s}-N2`),
        fila(3, `IMP-${s}-A`, { descripcion: 'Cambiada', material: 'Acero', peso: 2.5 }),
        fila(4, `IMP-${s}-E`, { peso: 'x' }),
      ])
    ).json<DetalleImportacion>();
    const seq = await ultimoSeq();
    const r = await aplicar(preview.lote.id);
    expect(r.status).toBe(200);
    const d = await r.json<DetalleImportacion>();
    expect(d.lote).toMatchObject({ estado: 'aplicado', aplicado_por: coordinador.usuario.id });
    expect(d.lote.aplicado_at).not.toBeNull();

    const n1 = await productoPorCodigo(`IMP-${s}-N1`);
    expect(n1).toMatchObject({
      cliente: 'CLI7',
      peso_kg: 3.25,
      version: 1,
      activo: true,
      creado_por: coordinador.usuario.id,
    });
    expect(n1!.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
    // El id es válido para las rutas de producto (UUID v7).
    const edit = await api(`/products/${n1!.id}`, {
      method: 'PATCH',
      token: coordinador.token,
      body: { version: 1, descripcion: 'Ajustada después' },
    });
    expect(edit.status).toBe(200);
    expect(await productoPorCodigo(`IMP-${s}-N2`)).toBeDefined();
    expect(await productoPorCodigo(`IMP-${s}-E`)).toBeUndefined();
    const a = await productoPorCodigo(`IMP-${s}-A`);
    expect(a).toMatchObject({
      id: existente.id,
      descripcion: 'Cambiada',
      material: 'Acero',
      peso_kg: 2.5,
      version: 2,
    });

    const filas = await auditoriaDesde(seq);
    const cuenta = (accion: string) => filas.filter((f) => f.accion === accion).length;
    expect(cuenta('importacion.aplicar')).toBe(1);
    expect(cuenta('producto.importar_crear')).toBe(2);
    expect(cuenta('producto.importar_editar')).toBe(1);
    const editada = filas.find((f) => f.accion === 'producto.importar_editar')!;
    expect(JSON.parse(editada.datos_antes!)).toMatchObject({ version: 1, descripcion: 'Original' });
    expect(JSON.parse(editada.datos_despues!)).toMatchObject({
      version: 2,
      descripcion: 'Cambiada',
    });
    expect(editada.actor_id).toBe(coordinador.usuario.id);
  });

  it('aplicar otra vez, o dos veces a la vez, es idempotente: nada se duplica', async () => {
    const s = sufijo();
    const preview = await (
      await importar([fila(1, `IMP-${s}-1`), fila(2, `IMP-${s}-2`)])
    ).json<DetalleImportacion>();
    const rs = await Promise.all([aplicar(preview.lote.id), aplicar(preview.lote.id)]);
    expect(rs.map((r) => r.status)).toEqual([200, 200]);
    const seq = await ultimoSeq();
    expect((await aplicar(preview.lote.id)).status).toBe(200);
    expect(await auditoriaDesde(seq)).toHaveLength(0);
    const n = await env.DB.prepare('SELECT count(*) AS n FROM products WHERE codigo LIKE ?')
      .bind(`IMP-${s}-%`)
      .first<{ n: number }>();
    expect(n?.n).toBe(2);
    const auditoria = await env.DB.prepare(
      "SELECT count(*) AS n FROM audit_log WHERE accion = 'producto.importar_crear' AND datos_despues LIKE ?",
    )
      .bind(`%IMP-${s}-%`)
      .first<{ n: number }>();
    expect(auditoria?.n).toBe(2);
  });

  it('un producto que cambió o apareció entre la vista previa y la aplicación queda en conflicto', async () => {
    const s = sufijo();
    const existente = await (
      await api('/products', {
        token: coordinador.token,
        body: {
          codigo: `IMP-${s}-A`,
          cliente: 'CLI7',
          descripcion: 'Original',
          material: 'Bronce',
          peso_kg: 2,
        },
      })
    ).json<Producto>();
    const preview = await (
      await importar([
        fila(1, `IMP-${s}-A`, { descripcion: 'Desde el archivo', peso: 2 }),
        fila(2, `IMP-${s}-N`),
        fila(3, `IMP-${s}-OK`),
      ])
    ).json<DetalleImportacion>();
    // Entretanto: alguien edita el producto y alguien crea el código "nuevo".
    await api(`/products/${existente.id}`, {
      method: 'PATCH',
      token: coordinador.token,
      body: { version: 1, descripcion: 'Editado a mano' },
    });
    await api('/products', {
      token: coordinador.token,
      body: {
        codigo: `IMP-${s}-N`,
        cliente: 'X',
        descripcion: 'Creado a mano',
        material: 'M',
        peso_kg: 1,
      },
    });
    const d = await (await aplicar(preview.lote.id)).json<DetalleImportacion>();
    const clase = (n: number) => d.filas.find((f) => f.numero_fila === n)?.clase;
    expect([clase(1), clase(2), clase(3)]).toEqual(['conflicto', 'conflicto', 'nueva']);
    expect(await productoPorCodigo(`IMP-${s}-A`)).toMatchObject({
      descripcion: 'Editado a mano',
      version: 2,
    });
    expect(await productoPorCodigo(`IMP-${s}-N`)).toMatchObject({ descripcion: 'Creado a mano' });
    expect(await productoPorCodigo(`IMP-${s}-OK`)).toBeDefined();
  });

  it('un lote ya aplicado no impide importar de nuevo el mismo archivo (AR-13): queda sin cambios', async () => {
    const filas = [fila(1, `IMP-${sufijo()}`)];
    const primero = await (await importar(filas)).json<DetalleImportacion>();
    await aplicar(primero.lote.id);
    const segundo = await importar(filas);
    expect(segundo.status).toBe(201);
    const d = await segundo.json<DetalleImportacion>();
    expect(d.lote.id).not.toBe(primero.lote.id);
    expect(d.lote).toMatchObject({ sin_cambios: 1, nuevas: 0, estado: 'validado' });
  });

  it('nunca desactiva ni borra productos que no están en el archivo', async () => {
    const s = sufijo();
    const otro = await (
      await api('/products', {
        token: coordinador.token,
        body: {
          codigo: `IMP-${s}-FUERA`,
          cliente: 'C',
          descripcion: 'D',
          material: 'M',
          peso_kg: 1,
        },
      })
    ).json<Producto>();
    const preview = await (await importar([fila(1, `IMP-${s}-X`)])).json<DetalleImportacion>();
    await aplicar(preview.lote.id);
    expect(await productoPorCodigo(`IMP-${s}-FUERA`)).toMatchObject({
      id: otro.id,
      activo: true,
      version: 1,
    });
  });

  it('un archivo de 3000 filas se valida y se aplica completo', async () => {
    const s = sufijo();
    const filas = Array.from({ length: 3000 }, (_, i) => fila(i + 1, `BIG-${s}-${String(i)}`));
    const r = await importar(filas, 'productos-grande.xlsx');
    expect(r.status).toBe(201);
    const preview = await r.json<DetalleImportacion>();
    expect(preview.lote).toMatchObject({ total_filas: 3000, nuevas: 3000, errores: 0 });
    expect((await aplicar(preview.lote.id)).status).toBe(200);
    const n = await env.DB.prepare('SELECT count(*) AS n FROM products WHERE codigo LIKE ?')
      .bind(`BIG-${s}-%`)
      .first<{ n: number }>();
    expect(n?.n).toBe(3000);
  });
});
