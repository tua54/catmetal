// v3.4 · G2 (H8): ninguna pantalla de la v3 muestra claves internas («hierro_300», «inox_304»,
// «aprobada»): se ven los nombres del catálogo («Hierro 300 kg», «Inoxidable 304», «Aprobada»).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProveedorAvisos } from '../../components/ui';
import { hojaConsolidadoDiario, hojaOrdenes } from '../../features/requerimiento/exportar';
import { etiqueta, humanizar, indiceDeNombres } from '../../lib/etiquetas';

vi.mock('../../auth', () => ({
  useSesion: (sel: (e: { permisos: string[]; usuario: { id: string } }) => unknown) =>
    sel({
      permisos: ['produccion.reportar', 'ordenes_compra.ver', 'ordenes_compra.gestionar'],
      usuario: { id: 'u1' },
    }),
  clienteApi: {},
}));
vi.mock('../../app/contexto-sincronizacion', () => ({
  useSincronizacion: () => ({ cambioLocal: vi.fn() }),
}));
vi.mock('../../features/compras/api', () => ({
  crearApiCompras: () => ({ listar: () => Promise.resolve({ ordenes_compra: [] }) }),
}));

const CATALOGO = (
  [
    ['cuba', 'hierro_300', 'Hierro 300 kg', null],
    ['cuba', 'acero_300', 'Acero 300 kg', null],
    ['familia', 'aceros', 'Aceros', null],
    ['familia', 'nodular', 'Nodular', null],
    ['clase', 'inox_304', 'Inoxidable 304', 'aceros'],
    ['clase', 'ferritico', 'Ferrítico', 'nodular'],
    ['clase', 'cl30', 'CL30', 'gris'],
    ['motivo_devolucion', 'falla_dimensional', 'Falla dimensional', null],
  ] as const
).map(([tipo, clave, nombre, familia], i) => ({
  id: `c${String(i)}`,
  tipo,
  clave,
  nombre,
  familia,
  unidad: null,
  activo: 1,
}));

const colada = (id: string, estado: string) => ({
  id,
  fecha: '2026-12-09',
  numero: 1,
  identificador: `09-12 · C${id}`,
  cuba: 'hierro_300',
  familia: 'aceros',
  clase: 'inox_304',
  estado,
  aprobacion: 'aprobada',
  correccion_pendiente: 0,
  renglones: [{ id: 'r1', product_id: 'p1', producto_codigo: 'P-1', buenas: 3, malas: 0 }],
});

const INFORME = {
  desde: '2026-12-01',
  hasta: '2026-12-31',
  por_mes: [],
  por_colada: [
    {
      id: 'x',
      fecha: '2026-12-09',
      numero: 1,
      cuba: 'acero_300',
      familia: 'nodular',
      clase: 'ferritico',
      sinterizacion: true,
      campana: 1,
      cambios_pendientes: false,
      bruto_kg: 100,
      neto_bueno_kg: 70,
      neto_malo_kg: 5,
      eficiencia_buenas_pct: 70,
      eficiencia_total_pct: 75,
    },
  ],
  por_clase: [
    {
      familia: 'nodular',
      clase: 'ferritico',
      coladas: 1,
      buenas: 1,
      malas: 0,
      rechazadas: 0,
      kg_buenos: 70,
      kg_malos: 5,
      kg_bruto: 100,
      eficiencia_buenas_pct: 70,
    },
  ],
  total: {
    coladas: 1,
    buenas: 1,
    malas: 0,
    rechazadas: 0,
    kg_buenos: 70,
    kg_malos: 5,
    kg_bruto: 100,
    eficiencia_buenas_pct: 70,
  },
  consumo: [
    {
      clave: 'chatarra_acero',
      nombre: null,
      unidad: 'kg',
      cantidad: 1,
      coladas: 1,
      piezas: 1,
      kg_netos: 1,
    },
  ],
  por_cuba: [{ cuba: 'acero_300', coladas: 1, bruto_kg: 100 }],
  por_producto: [],
  coladas_de_sinterizacion: 1,
  campanas: [{ cuba: 'acero_300', campana: 1, coladas: 1 }],
  reproceso: {
    piezas_en_reproceso: 0,
    kg_en_reproceso: 0,
    piezas_recuperadas: 0,
    kg_recuperados: 0,
    piezas_a_rechazo: 0,
    kg_a_rechazo: 0,
    costo_total: 0,
  },
  rechazos: [],
};

vi.mock('../../features/v3/api', () => ({
  apiV3: {
    catalogos: () => Promise.resolve(CATALOGO),
    poursCerradas: () => Promise.resolve([colada('1', 'cerrada')]),
    poursAbiertas: () => Promise.resolve([colada('2', 'abierta')]),
    pours: () => Promise.resolve([{ ...colada('3', 'cerrada'), aprobacion: 'pendiente' }]),
    consolidado: () =>
      Promise.resolve([
        {
          product_id: 'p1',
          codigo: 'P-1',
          descripcion: 'Rodillo',
          familia: 'nodular',
          clase: 'ferritico',
          peso_kg: 2,
          pendientes: 5,
          pendientes_devolucion: 0,
          kg_pendientes: 10,
          por_aprobar: 0,
          fecha_mas_cercana: '2026-12-20',
          semaforo: 'verde',
        },
      ]),
    lineas: () =>
      Promise.resolve([
        {
          id: 'l1',
          codigo: 'OP-1',
          prioridad: 1,
          cliente: 'ACME',
          producto_codigo: 'P-1',
          unidades: 5,
          cumplidas: 0,
          fecha_entrega: '2026-12-20',
          estado: 'nueva',
          tipo: 'normal',
          semaforo: 'verde',
        },
      ]),
    devoluciones: () =>
      Promise.resolve([
        {
          id: 'd1',
          purchase_order_id: 'oc1',
          numero_oc: 'OC-1',
          cliente: 'ACME',
          product_id: 'p1',
          codigo: 'P-1',
          cantidad: 1,
          motivo: 'falla_dimensional',
          fecha: '2026-12-01',
          estado: 'registrada',
          anulada_motivo: null,
          req_line_id: null,
          req_codigo: null,
          repuestas: 0,
          reposicion: 'pendiente',
          tiene_evidencia: 0,
        },
      ]),
    indicadorDevoluciones: () =>
      Promise.resolve({
        piezas_devueltas: 1,
        kg_devueltos: 2,
        pct_sobre_entregado: 1,
        reposiciones_pendientes: 1,
        reposiciones_cumplidas: 0,
        costo_reposicion_no_cobrable: 0,
      }),
    informe: () => Promise.resolve(INFORME),
    interruptores: () =>
      Promise.resolve([
        { etapa: 'fundicion', activa: 1 },
        { etapa: 'mecanizado', activa: 0 },
      ]),
    consolidadoDiario: () => Promise.resolve([]),
    correccionesPendientes: () => Promise.resolve([]),
  },
}));

import { AprobacionColadasPage } from './AprobacionColadasPage';
import { ColadasPage } from './ColadasPage';
import { ConsolidadoPage } from './ConsolidadoPage';
import { DevolucionesPage } from './DevolucionesPage';
import { InformeV3Page } from './InformeV3Page';
import { MisColadasPage } from './MisColadasPage';
import { RequerimientoPage } from './RequerimientoPage';

/** Una palabra con guion bajo entre letras o números: una clave interna a la vista. */
const CLAVE_CRUDA = /\b[a-z0-9]+_[a-z0-9_]+\b/;

function montar(ui: React.ReactElement) {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={cliente}>
      <MemoryRouter>
        <ProveedorAvisos>{ui}</ProveedorAvisos>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('H8: nombres en vez de claves en las pantallas v3', () => {
  const casos: [string, React.ReactElement, string][] = [
    ['Coladas', <ColadasPage key="c" />, 'Hierro 300 kg'],
    ['Mis coladas', <MisColadasPage key="m" />, 'Inoxidable 304'],
    ['Aprobar coladas', <AprobacionColadasPage key="a" />, 'Inoxidable 304'],
    ['Qué producir', <ConsolidadoPage key="q" />, 'Ferrítico'],
    ['Requerimiento', <RequerimientoPage key="r" />, 'Nueva'],
    ['Devoluciones', <DevolucionesPage key="d" />, 'Falla dimensional'],
    ['Informes', <InformeV3Page key="i" />, 'Acero 300 kg'],
  ];
  it.each(casos)('%s no muestra claves con guion bajo', async (_n, ui, nombre) => {
    montar(ui);
    expect((await screen.findAllByText(new RegExp(nombre))).length).toBeGreaterThan(0);
    await waitFor(() => {
      expect(document.body.textContent).not.toMatch(CLAVE_CRUDA);
    });
  });

  it('Coladas muestra la aprobación con mayúscula («Aprobada»)', async () => {
    montar(<ColadasPage />);
    expect(await screen.findByText('Aprobada')).toBeInTheDocument();
  });
});

describe('función de etiquetas', () => {
  const nombres = indiceDeNombres(CATALOGO);
  it('usa el nombre del catálogo, luego los estados fijos y por último humaniza', () => {
    expect(etiqueta('hierro_300', nombres)).toBe('Hierro 300 kg');
    expect(etiqueta('cl30', nombres)).toBe('CL30');
    expect(etiqueta('aprobada')).toBe('Aprobada');
    expect(etiqueta('fundicion')).toBe('Fundición');
    expect(etiqueta('clave_desconocida')).toBe('Clave desconocida');
    expect(etiqueta(null)).toBe('—');
    expect(humanizar('inox_304')).toBe('Inox 304');
  });

  it('los Excel del requerimiento llevan nombres', () => {
    const et = (c: string | null | undefined) => etiqueta(c, nombres);
    const ordenes = hojaOrdenes(
      [
        {
          codigo: 'OP-1',
          prioridad: 1,
          cliente: 'A',
          producto_codigo: 'P',
          familia: 'aceros',
          clase: 'inox_304',
          unidades: 1,
          cumplidas: 0,
          fecha_entrega: '2026-12-20',
          estado: 'nueva',
        },
      ],
      undefined,
      et,
    );
    expect(ordenes.filas[1]).toEqual(expect.arrayContaining(['Aceros', 'Inoxidable 304', 'Nueva']));
    const diario = hojaConsolidadoDiario(
      [
        {
          codigo: 'OP-1',
          interno: null,
          prioridad: 1,
          cliente: 'A',
          codigo_producto: 'P',
          descripcion: 'd',
          material: null,
          familia: 'nodular',
          clase: 'ferritico',
          peso_kg: 1,
          unidades: 1,
          peso_total_kg: 1,
          fecha_entrega: '2026-12-20',
          observacion: null,
          buenas_dia: 1,
          kg_dia: 1,
          malas_dia: 0,
          coladas_dia: 1,
        },
      ],
      '2026-12-09',
      et,
    );
    expect(diario.filas[1]).toEqual(expect.arrayContaining(['Nodular', 'Ferrítico']));
  });
});
