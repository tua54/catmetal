// v3.1 · D4: formato colombiano de las cifras del informe y accesibilidad de gráficos y tablas.
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { formatear } from './formato';
import type { Columna } from './SeccionTabla';
import { GraficoBarras } from './GraficoBarras';
import { SeccionTabla } from './SeccionTabla';

describe('formatear', () => {
  it('miles con punto, decimales con coma, kg o t según la magnitud y porcentajes con un decimal', () => {
    expect(formatear(1234567, 'entero')).toBe('1.234.567');
    expect(formatear(950.5, 'kg')).toBe('950,5 kg');
    expect(formatear(21345, 'kg')).toBe('21,35 t');
    expect(formatear(76, 'pct')).toBe('76,0 %');
    expect(formatear(null, 'pct')).toBe('—');
    expect(formatear(true, 'si_no')).toBe('Sí');
    expect(formatear({}, 'texto')).toBe('—');
  });
});

describe('SeccionTabla', () => {
  const filas = [
    { clase: 'cl20', kg: 21000, ef: 76 },
    { clase: 'cl30', kg: 500, ef: 60.04 },
  ];
  const columnas: Columna<(typeof filas)[number]>[] = [
    { clave: 'clase', etiqueta: 'Clase' },
    { clave: 'kg', etiqueta: 'Kg', formato: 'kg' },
    { clave: 'ef', etiqueta: 'Ef.', formato: 'pct' },
  ];
  it('es una tabla con título, encabezados, totales y botón de Excel', () => {
    render(
      <SeccionTabla
        titulo="Por clase"
        archivo="x"
        filas={filas}
        columnas={columnas}
        totales={{ kg: 21500, ef: 75.1 }}
      />,
    );
    const t = screen.getByRole('table', { name: 'Por clase' });
    expect(within(t).getAllByRole('columnheader')).toHaveLength(3);
    expect(within(t).getByText('21 t')).toBeInTheDocument();
    expect(within(t).getByText('500 kg')).toBeInTheDocument();
    expect(within(t).getByText('60,0 %')).toBeInTheDocument();
    expect(within(t).getByText('Total')).toBeInTheDocument();
    expect(within(t).getByText('21,5 t')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Descargar Excel · Por clase/ })).toBeInTheDocument();
  });
  it('sin filas muestra el texto vacío y no ofrece Excel', () => {
    render(<SeccionTabla titulo="Vacía" archivo="x" filas={[]} columnas={columnas} />);
    expect(screen.getByText('Sin datos en el período.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('GraficoBarras', () => {
  it('tiene alternativa en texto (role img con resumen) y no se pinta sin datos', () => {
    const { rerender } = render(
      <GraficoBarras
        titulo="Kg por clase"
        formato="kg"
        datos={[
          { etiqueta: 'cl20', valor: 21000 },
          { etiqueta: 'cl30', valor: 500 },
        ]}
      />,
    );
    expect(
      screen.getByRole('img', { name: /Kg por clase: cl20 21 t; cl30 500 kg/ }),
    ).toBeInTheDocument();
    rerender(<GraficoBarras titulo="Kg por clase" formato="kg" datos={[]} />);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
});
