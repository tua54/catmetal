/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call -- las respuestas JSON de la API se leen sin tipar en esta prueba de contrato */
// v3 · V1b/V3c/V5 (ADR 0056, 0058, 0060): indicador del día, informes del administrador (reparto por
// clase del producto, eficiencias, reproceso con costo, rechazos) e indicador de devoluciones.
import { uuidv7 } from '@catmetal/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { api, esperarError } from './fase2-helpers';
import { type Actores, crearActores, nuevoProducto } from './v2-helpers';

let a: Actores;
const hoy = new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);

async function producto(peso: number, clase: string) {
  const p = await nuevoProducto(a, { peso_kg: peso });
  await env.DB.prepare(
    'UPDATE products SET familia3 = ?, clase = ?, version = version + 1 WHERE id = ?',
  )
    .bind('gris', clase, p.id)
    .run();
  return p;
}

beforeAll(async () => {
  a = await crearActores();
  await env.DB.prepare(
    "INSERT INTO cost_catalog (id, familia, clase, costo_kg, vigente_desde, creado_por, created_at) VALUES (?, 'gris', 'cl30', 10, '2020-01-01', ?, ?)",
  )
    .bind(uuidv7(), a.admin.usuario.id, new Date().toISOString())
    .run();
});

describe('informes v3', () => {
  it('cambio de clase: el bruto se reparte por la clase del producto; reproceso con costo; permisos', async () => {
    const p20 = await producto(2, 'cl20');
    const p30 = await producto(2, 'cl30');
    const id = uuidv7();
    const i20 = uuidv7();
    const i30 = uuidv7();
    const r = await api('/pours', {
      token: a.supervisor.token,
      body: {
        id,
        client_created_at: new Date().toISOString(),
        cuba: 'acero_300',
        familia: 'gris',
        clase: 'cl20',
        sinterizacion: true,
        cargas: [{ tipo: 'material', clave: 'chatarra_hr', cantidad: 1000, unidad: 'kg' }],
        renglones: [
          { id: i20, product_id: p20.id, buenas: 30, malas: 0 },
          { id: i30, product_id: p30.id, buenas: 10, malas: 0 },
        ],
      },
    });
    expect(r.status).toBe(201);
    await api(`/pours/${id}/close`, { token: a.supervisor.token, body: {} });
    // Antes de aprobar: el informe no la cuenta (solo datos aprobados).
    const antes = await (
      await api(`/reports/v3?desde=${hoy}&hasta=${hoy}`, { token: a.admin.token })
    ).json<any>();
    expect(antes.por_colada.some((c: any) => c.id === id)).toBe(false);
    await api(`/pours/${id}/decisions`, {
      token: a.coordinador.token,
      body: {
        decisiones: [
          { id: uuidv7(), item_id: i20, tipo: 'aprobar', piezas: 30 },
          { id: uuidv7(), item_id: i30, tipo: 'reproceso', piezas: 4, motivo: 'rebaba' },
          { id: uuidv7(), item_id: i30, tipo: 'rechazo', piezas: 2, motivo: 'poros' },
          { id: uuidv7(), item_id: i30, tipo: 'aprobar', piezas: 4 },
        ],
      },
    });
    const inf = await (
      await api(`/reports/v3?desde=${hoy}&hasta=${hoy}`, { token: a.admin.token })
    ).json<any>();
    const col = inf.por_colada.find((c: any) => c.id === id);
    expect(col).toMatchObject({ bruto_kg: 1000, neto_bueno_kg: 76, sinterizacion: true });
    expect(col.eficiencia_buenas_pct).toBeCloseTo(7.6, 1);
    const c20 = inf.por_clase.find((c: any) => c.clase === 'cl20' && c.kg_bruto > 0);
    const c30 = inf.por_clase.find((c: any) => c.clase === 'cl30' && c.kg_bruto > 0);
    // neto 60 kg (cl20) y 20 kg (cl30): el bruto 1000 se reparte 750 / 250.
    expect(c20.kg_bruto).toBeGreaterThanOrEqual(750);
    expect(c30.kg_bruto).toBeGreaterThanOrEqual(250);
    expect(inf.reproceso.costo_total).toBeGreaterThanOrEqual(80); // 4 pzas × 2 kg × 10
    expect(inf.consumo.find((m: any) => m.clave === 'chatarra_hr').coladas).toBeGreaterThanOrEqual(
      1,
    );
    expect(inf.coladas_de_sinterizacion).toBeGreaterThanOrEqual(1);
    expect(inf.rechazos.some((x: any) => x.piezas >= 2)).toBe(true);
    for (const t of [a.coordinador.token, a.supervisor.token]) {
      await esperarError(await api('/reports/v3', { token: t }), 403, 'PERMISO_DENEGADO');
    }
  });
});

describe('indicador del día', () => {
  it('coordinador y administrador lo ven con producido y pendiente; el supervisor no', async () => {
    const p = await producto(1, 'cl20');
    await api('/req-lines', {
      token: a.coordinador.token,
      body: {
        lineas: [
          {
            id: uuidv7(),
            prioridad: 1,
            cliente: 'X',
            product_id: p.id,
            unidades: 7,
            fecha_entrega: '2000-01-01',
          },
        ],
      },
    });
    for (const t of [a.coordinador.token, a.admin.token]) {
      const r = await api('/day-indicator', { token: t });
      expect(r.status).toBe(200);
      const d = await r.json<any>();
      expect(d.pendiente.lineas_en_rojo).toBeGreaterThanOrEqual(1);
      expect(d.pendiente.piezas).toBeGreaterThanOrEqual(7);
      expect(d.producido.total).toHaveProperty('eficiencia_buenas_pct');
    }
    await esperarError(
      await api('/day-indicator', { token: a.supervisor.token }),
      403,
      'PERMISO_DENEGADO',
    );
    expect((await api(`/day-indicator?fecha=${hoy}`, { token: a.admin.token })).status).toBe(200);
  });
});

describe('indicador del día: coladas sin piezas (v3.4, H9)', () => {
  it('lista las coladas abiertas de días anteriores sin piezas, no las de hoy ni las con piezas', async () => {
    const t = new Date().toISOString();
    const vieja = uuidv7();
    await env.DB.prepare(
      `INSERT INTO pours (id, fecha, numero, cuba, familia, clase, sinterizacion, campana, estado, aprobacion, registrada_por,
         client_created_at, server_received_at, version, created_at, updated_at)
       VALUES (?, '2021-05-04', 1, 'hierro_300', 'gris', 'cl20', 0, 1, 'abierta', 'pendiente', ?, ?, ?, 1, ?, ?)`,
    )
      .bind(vieja, a.supervisor.usuario.id, t, t, t, t)
      .run();
    const d = await (
      await api('/day-indicator', { token: a.coordinador.token })
    ).json<{
      coladas_sin_piezas: { id: string; fecha: string }[];
    }>();
    expect(d.coladas_sin_piezas.map((c) => c.id)).toContain(vieja);
    expect(d.coladas_sin_piezas.every((c) => c.fecha < t.slice(0, 10))).toBe(true);
  });
});

describe('indicador de devoluciones', () => {
  it('lo ven coordinador y administrador; el supervisor no', async () => {
    for (const t of [a.coordinador.token, a.admin.token]) {
      const d = await (await api('/reports/returns', { token: t })).json<any>();
      expect(d).toHaveProperty('piezas_devueltas');
    }
    await esperarError(
      await api('/reports/returns', { token: a.supervisor.token }),
      403,
      'PERMISO_DENEGADO',
    );
  });
});
