// ADR 0016 (revisión de la Fase 3, A3): crons de continuación del backup, presupuestos separados de
// D1 y R2, `seq_final` en el manifest y el error `backup_incompleto_del_dia`. D1 y R2 locales reales.
import { env } from 'cloudflare:workers';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ejecutarBackup,
  MAX_BYTES_PAGINA,
  MAX_INTENTOS_TABLA,
  MIN_FILAS_MEDICION,
  prefijoDelDia,
  TAMANO_PAGINA,
} from '../src/cron/backup';
import {
  CRON_CONTINUACION,
  CRON_INICIO,
  ejecutarCron,
  HORA_ULTIMA_CONTINUACION_UTC,
  modoDeCron,
} from '../src/cron/ejecutar';
import { TABLAS_BACKUP } from '../src/cron/tablas';
import {
  MAX_CONSULTAS_D1_POR_INVOCACION,
  MAX_OPERACIONES_R2_POR_INVOCACION,
  Presupuesto,
} from '../src/cron/presupuesto';
import {
  leerManifest,
  leerProgreso,
  sembrarAuditoria,
  sembrarTodo,
  verificarBackupCompleto,
  type Fila,
} from './fase6-cron-helpers';

// Desde la v2 el backup recorre 26 tablas (antes 14): con la máquina cargada, un backup completo
// supera el límite por defecto de 5 s. Mismo valor que las demás pruebas pesadas del worker; no
// cambia ninguna aserción.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

// Medición real (v3.1 · D5): un backup completo con 41 tablas gastó 169 operaciones de R2 (≈ 4,1 por
// tabla: página, relectura, progreso y manifiesto) y 44 consultas a D1. El tope por continuación ya no
// es un número fijo: se calcula del número de tablas, para que cada tabla nueva no obligue a tocar la
// prueba. Se reparte el total entre 3 continuaciones (hay hasta 5 horas de continuación).
const OPERACIONES_R2_POR_TABLA = 4;
const OPERACIONES_R2_FIJAS = 5;
const topeR2Continuacion = (): number =>
  Math.ceil((OPERACIONES_R2_POR_TABLA * TABLAS_BACKUP.length + OPERACIONES_R2_FIJAS) / 3);

const a = (fecha: string, hora: number) =>
  new Date(`${fecha}T${String(hora).padStart(2, '0')}:00:00.000Z`);

beforeAll(async () => {
  await sembrarTodo();
  await sembrarAuditoria(1203);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function espiarLogs() {
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  return () => log.mock.calls.map((c) => JSON.parse(String(c[0])) as Fila);
}

/** Inicio pausado a propósito (pocas operaciones y páginas de 100 filas). */
async function inicioPausado(fecha: string) {
  const r = await ejecutarBackup(env, a(fecha, 8), {
    tamanoPagina: 100,
    presupuesto: new Presupuesto({ maxOperaciones: 40 }),
  });
  expect(r.estado).toBe('pausado');
}

async function maxSeq(): Promise<number> {
  const fila = await env.DB.prepare('SELECT MAX(seq) AS seq FROM audit_log').first<{
    seq: number;
  }>();
  return fila?.seq ?? 0;
}

describe('configuración', () => {
  it('constantes de las ADR 0016 y 0020: crons, página de 2000 filas y 4 MiB, intentos y presupuestos', () => {
    expect(CRON_INICIO).toBe('0 8 * * *');
    expect(CRON_CONTINUACION).toBe('0 9-13 * * *');
    expect(HORA_ULTIMA_CONTINUACION_UTC).toBe(13);
    expect(TAMANO_PAGINA).toBe(2000);
    expect(MAX_BYTES_PAGINA).toBe(4 * 1024 * 1024);
    expect(MIN_FILAS_MEDICION).toBe(64);
    expect(MAX_INTENTOS_TABLA).toBe(3);
    expect(MAX_CONSULTAS_D1_POR_INVOCACION).toBe(950);
    expect(MAX_OPERACIONES_R2_POR_INVOCACION).toBeLessThan(10_000);
    expect(modoDeCron('0 8 * * *')).toBe('inicio');
    expect(modoDeCron('0 9-13 * * *')).toBe('continuacion');
    // Un disparo manual (`wrangler dev --test-scheduled`) se trata como inicio.
    expect(modoDeCron('* * * * *')).toBe('inicio');
  });
});

describe('modo continuación', () => {
  it('sin progreso.json no hace nada (no inicia un backup nuevo)', async () => {
    const fecha = '2027-01-01';
    const r = await ejecutarBackup(env, a(fecha, 9), { modo: 'continuacion' });
    expect(r).toEqual({ estado: 'sin_iniciar', fecha });
    const objetos = await env.BACKUPS.list({ prefix: prefijoDelDia(fecha) });
    expect(objetos.objects).toEqual([]);
  });

  it('con el manifest del día ya escrito no hace nada', async () => {
    const fecha = '2027-01-02';
    expect((await ejecutarBackup(env, a(fecha, 8))).estado).toBe('completo');
    const presupuesto = new Presupuesto();
    const r = await ejecutarBackup(env, a(fecha, 10), { modo: 'continuacion', presupuesto });
    expect(r).toEqual({ estado: 'ya_existia', fecha });
    expect(presupuesto.usadas).toBe(1);
  });

  // ADR 0021: `seq_final` es MAX(seq) al EMPEZAR audit_log (la última tabla), no al terminar: el
  // archivo de audit_log tiene exactamente los seq 1..seq_final aunque se escriba durante el backup.
  it('continúa un backup en pausa hasta completarlo; seq_final es MAX(seq) al empezar audit_log', async () => {
    const fecha = '2027-01-03';
    await inicioPausado(fecha);
    const progreso = (await leerProgreso(fecha)) as { seq_inicial: number; seq_final: null };
    expect(progreso.seq_final).toBeNull();
    // Escrituras entre el inicio y la continuación (el backup no es una foto de un instante).
    await sembrarAuditoria(5);
    const r = await ejecutarBackup(env, a(fecha, 9), { modo: 'continuacion', tamanoPagina: 100 });
    expect(r.estado).toBe('completo');
    const manifest = await verificarBackupCompleto(fecha);
    expect(manifest.seq_inicial).toBe(progreso.seq_inicial);
    expect(manifest.corte.seq).toBe(progreso.seq_inicial);
    expect(manifest.seq_final).toBe(await maxSeq());
    expect(manifest.seq_final).toBeGreaterThanOrEqual(manifest.seq_inicial + 5);
  });

  it('lo escrito después de empezar audit_log queda fuera de su archivo', async () => {
    const fecha = '2027-01-12';
    // Pausa ya dentro de audit_log (seq_final fijado), escritura nueva y continuación.
    interface Progreso {
      en_curso: { tabla: string } | null;
      seq_final: number | null;
    }
    let seqFinal: number | null = null;
    for (let i = 0; i < 100 && seqFinal === null; i++) {
      await ejecutarBackup(env, a(fecha, 8), {
        tamanoPagina: 100,
        presupuesto: new Presupuesto({ maxOperaciones: 40 }),
      });
      const progreso = (await leerProgreso(fecha)) as Progreso | null;
      if (progreso?.en_curso?.tabla === 'audit_log') {
        seqFinal = progreso.seq_final;
      }
    }
    expect(seqFinal).toBe(await maxSeq());
    await sembrarAuditoria(3);
    expect((await ejecutarBackup(env, a(fecha, 9), { modo: 'continuacion' })).estado).toBe(
      'completo',
    );
    const manifest = await leerManifest(fecha);
    expect(manifest?.seq_final).toBe(seqFinal);
    const auditoria = manifest?.tablas.find((t) => t.tabla === 'audit_log');
    expect(auditoria).toMatchObject({ estado: 'completa', filas: seqFinal });
    expect(await maxSeq()).toBe((seqFinal ?? 0) + 3);
  });

  it('seq_final también va en un backup completo en una sola invocación', async () => {
    const fecha = '2027-01-04';
    await ejecutarBackup(env, a(fecha, 8));
    const manifest = await leerManifest(fecha);
    expect(manifest?.seq_final).toBe(await maxSeq());
    expect(manifest?.seq_final).toBeGreaterThanOrEqual(manifest?.seq_inicial ?? Infinity);
  });
});

describe('presupuestos separados de D1 y R2', () => {
  it('cuenta por separado las consultas a D1 y las operaciones de R2', async () => {
    const presupuesto = new Presupuesto();
    expect((await ejecutarBackup(env, a('2027-01-05', 8), { presupuesto })).estado).toBe(
      'completo',
    );
    expect(presupuesto.usadasD1).toBeGreaterThan(14); // ≥ una página por tabla
    expect(presupuesto.usadasR2).toBeGreaterThan(14); // ≥ un put + una relectura por tabla
    expect(presupuesto.usadas).toBe(presupuesto.usadasD1 + presupuesto.usadasR2);
    expect(presupuesto.usadasD1).toBeLessThan(MAX_CONSULTAS_D1_POR_INVOCACION);
  });

  it('el gasto real de R2 de un backup completo cabe en la fórmula por tabla (guarda del tope calculado)', async () => {
    const presupuesto = new Presupuesto();
    await ejecutarBackup(env, a('2027-01-14', 8), { presupuesto });
    expect(presupuesto.usadasR2).toBeLessThanOrEqual(
      OPERACIONES_R2_POR_TABLA * TABLAS_BACKUP.length + OPERACIONES_R2_FIJAS,
    );
  });

  it('el tope de D1 pausa aunque R2 tenga margen', async () => {
    const fecha = '2027-01-06';
    const presupuesto = new Presupuesto({ maxConsultasD1: 25 });
    const r = await ejecutarBackup(env, a(fecha, 8), { tamanoPagina: 100, presupuesto });
    expect(r.estado).toBe('pausado');
    expect(presupuesto.usadasD1).toBeLessThanOrEqual(25);
    expect(presupuesto.usadasR2).toBeLessThan(presupuesto.maxOperacionesR2);
  });

  it('el tope de R2 también pausa', async () => {
    const fecha = '2027-01-07';
    const presupuesto = new Presupuesto({ maxOperacionesR2: 12 });
    const r = await ejecutarBackup(env, a(fecha, 8), { presupuesto });
    expect(r.estado).toBe('pausado');
    expect(presupuesto.usadasR2).toBeLessThanOrEqual(12);
    // Se completa en continuaciones.
    // v3: el backup exporta 13 tablas más; las continuaciones necesitan más operaciones de R2.
    for (let hora = 9; hora <= 13; hora += 1) {
      const c = await ejecutarBackup(env, a(fecha, hora), {
        modo: 'continuacion',
        presupuesto: new Presupuesto({ maxOperacionesR2: topeR2Continuacion() }),
      });
      if (c.estado === 'completo') {
        break;
      }
    }
    await verificarBackupCompleto(fecha);
  });
});

describe('ejecutarCron con continuaciones', () => {
  it('la continuación de las 13:00 UTC que termina en pausa registra backup_incompleto_del_dia', async () => {
    const fecha = '2027-01-08';
    await inicioPausado(fecha);
    const eventos = espiarLogs();
    const r = await ejecutarCron(
      env,
      { cron: CRON_CONTINUACION, scheduledTime: a(fecha, 13).getTime() },
      { ahora: a(fecha, 13), presupuesto: new Presupuesto({ maxOperaciones: 30 }) },
    );
    expect(r).toEqual({ backup: 'pausado', mantenimiento: 'omitido' });
    expect(eventos()).toContainEqual(
      expect.objectContaining({
        nivel: 'error',
        evento: 'backup_incompleto_del_dia',
        fecha,
        estado: 'pausado',
      }),
    );
  });

  it('una continuación anterior a las 13:00 en pausa solo avisa; no es un error del día', async () => {
    const fecha = '2027-01-09';
    await inicioPausado(fecha);
    const eventos = espiarLogs();
    const r = await ejecutarCron(
      env,
      { cron: CRON_CONTINUACION, scheduledTime: a(fecha, 12).getTime() },
      { ahora: a(fecha, 12), presupuesto: new Presupuesto({ maxOperaciones: 30 }) },
    );
    expect(r.backup).toBe('pausado');
    expect(eventos().map((e) => e.evento)).not.toContain('backup_incompleto_del_dia');
    expect(eventos()).toContainEqual(
      expect.objectContaining({ nivel: 'aviso', evento: 'backup_resumen', estado: 'pausado' }),
    );
  });

  it('a las 13:00 sin ningún backup iniciado hoy también es backup_incompleto_del_dia', async () => {
    const fecha = '2027-01-10';
    const eventos = espiarLogs();
    const r = await ejecutarCron(
      env,
      { cron: CRON_CONTINUACION, scheduledTime: a(fecha, 13).getTime() },
      { ahora: a(fecha, 13) },
    );
    expect(r).toEqual({ backup: 'sin_iniciar', mantenimiento: 'omitido' });
    expect(eventos()).toContainEqual(
      expect.objectContaining({ evento: 'backup_incompleto_del_dia', estado: 'sin_iniciar' }),
    );
  });

  it('la continuación completa el backup sin repetir el mantenimiento ni registrar error', async () => {
    const fecha = '2027-01-11';
    await inicioPausado(fecha);
    const eventos = espiarLogs();
    const r = await ejecutarCron(
      env,
      { cron: CRON_CONTINUACION, scheduledTime: a(fecha, 13).getTime() },
      { ahora: a(fecha, 13) },
    );
    expect(r).toEqual({ backup: 'completo', mantenimiento: 'omitido' });
    const nombres = eventos().map((e) => e.evento);
    expect(nombres).toEqual(['cron_ejecutado', 'backup_resumen', 'cron_fin']);
    expect(eventos().at(-1)).toMatchObject({
      nivel: 'info',
      consultas_d1: expect.any(Number) as number,
      operaciones_r2: expect.any(Number) as number,
    });
    await verificarBackupCompleto(fecha);
  });
});
