import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import type { ItemCatalogo } from '../v3/api';
import { cargasDeValores, materialesDeFamilia, pesoBruto, type ValoresCarga } from './carga';
import { SeccionCarga } from './SeccionCarga';

const it_ = (
  id: string,
  tipo: string,
  clave: string,
  nombre: string,
  familia: string | null,
  orden: number,
  unidad = 'kg',
  activo = 1,
): ItemCatalogo => ({ id, tipo, clave, nombre, familia, unidad, activo, orden });

const CAT: ItemCatalogo[] = [
  it_('1', 'material', 'retorno', 'retorno', 'gris', 1),
  it_('2', 'material', 'chatarra_hr', 'chatarra HR', 'gris', 0),
  it_('3', 'material', 'chatarra_hr', 'chatarra HR', 'nodular', 0),
  it_('4', 'material', 'grafito', 'grafito', 'nodular', 1),
  it_('5', 'material', 'cobre', 'cobre', 'gris', 2, 'kg', 0),
  it_('6', 'consumible', 'termocuplas', 'Termocuplas', 'gris', 0, 'und'),
  it_('7', 'consumible', 'capsulas', 'Cápsulas de análisis', 'gris', 1, 'und'),
  it_('8', 'consumible', 'termocuplas', 'Termocuplas', 'nodular', 0, 'und'),
  it_('9', 'material', 'chatarra_hr', 'chatarra HR', 'gris', 0),
];

describe('materialesDeFamilia', () => {
  it('trae solo la familia, activos, en orden y sin repetidos', () => {
    expect(materialesDeFamilia(CAT, 'material', 'gris').map((i) => i.nombre)).toEqual([
      'chatarra HR',
      'retorno',
    ]);
    expect(materialesDeFamilia(CAT, 'consumible', 'nodular').map((i) => i.clave)).toEqual([
      'termocuplas',
    ]);
    expect(materialesDeFamilia(CAT, 'material', '')).toEqual([]);
  });
});

describe('cargasDeValores y pesoBruto', () => {
  it('vacío y 0 no se guardan; los consumibles van en und y no suman al bruto', () => {
    const v: ValoresCarga = {
      material: { chatarra_hr: '200,5', retorno: '0', grafito: '' },
      consumible: { termocuplas: '2' },
      adicional: { nombre: 'Escoriante', cantidad: '3', unidad: 'kg' },
    };
    const cargas = cargasDeValores(v, CAT, 'gris');
    expect(cargas).toEqual([
      { tipo: 'material', clave: 'chatarra_hr', cantidad: 200.5, unidad: 'kg' },
      { tipo: 'consumible', clave: 'termocuplas', cantidad: 2, unidad: 'und' },
      { tipo: 'adicional', clave: 'adicional', nombre: 'Escoriante', cantidad: 3, unidad: 'kg' },
    ]);
    expect(pesoBruto(v)).toBeCloseTo(200.5, 3);
  });
});

function Caja({ familia }: { familia: string }) {
  const [v, setV] = useState<ValoresCarga>({ material: {}, consumible: {}, adicional: null });
  return <SeccionCarga catalogo={CAT} familia={familia} valores={v} onCambio={setV} />;
}

describe('SeccionCarga', () => {
  it('sin familia pide elegirla', () => {
    render(<Caja familia="" />);
    expect(screen.getByText(/elija la familia/i)).toBeInTheDocument();
  });
  it('muestra una fila fija por material de la familia, sin listas desplegables ni botones de agregar', async () => {
    const u = userEvent.setup();
    render(<Caja familia="gris" />);
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('button', { name: /agregar/i })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'chatarra HR' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'retorno' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'grafito' })).toBeNull();
    expect(screen.getAllByRole('textbox', { name: 'chatarra HR' })).toHaveLength(1);
    expect(screen.getByRole('textbox', { name: 'Termocuplas' })).toBeInTheDocument();
    const peso = screen.getByTestId('peso-bruto');
    expect(peso).toHaveTextContent('0 kg');
    await u.type(screen.getByRole('textbox', { name: 'chatarra HR' }), '100,5');
    await u.type(screen.getByRole('textbox', { name: 'retorno' }), '50');
    await u.type(screen.getByRole('textbox', { name: 'Termocuplas' }), '4');
    expect(peso).toHaveTextContent(/150,5 kg/);
  });
  it('los campos de kg rechazan letras', async () => {
    const u = userEvent.setup();
    render(<Caja familia="gris" />);
    const c = screen.getByRole('textbox', { name: 'chatarra HR' });
    await u.type(c, 'ed');
    expect(c).toHaveValue('');
  });
});
