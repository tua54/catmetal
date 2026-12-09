import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { CampoNumerico } from './CampoNumerico';

function Controlado({ tipo }: { tipo: 'kg' | 'entero' }) {
  const [v, setV] = useState('');
  return <CampoNumerico etiqueta="Kilogramos" tipo={tipo} value={v} onValor={setV} sufijo="kg" />;
}

describe('CampoNumerico', () => {
  it('no deja escribir letras y avisa con un mensaje claro', async () => {
    const u = userEvent.setup();
    render(<Controlado tipo="kg" />);
    const campo = screen.getByRole('textbox', { name: 'Kilogramos' });
    await u.type(campo, 'ed');
    expect(campo).toHaveValue('');
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(campo).toHaveAccessibleDescription(/solo se admiten números/i);
    await u.type(campo, '12,5');
    expect(campo).toHaveValue('12,5');
    expect(campo).not.toHaveAttribute('aria-invalid');
  });
  it('kg usa teclado decimal; unidades y piezas, numérico entero', async () => {
    const u = userEvent.setup();
    const { unmount } = render(<Controlado tipo="kg" />);
    expect(screen.getByRole('textbox')).toHaveAttribute('inputmode', 'decimal');
    unmount();
    render(<Controlado tipo="entero" />);
    const campo = screen.getByRole('textbox');
    expect(campo).toHaveAttribute('inputmode', 'numeric');
    await u.type(campo, '3,7');
    expect(campo).toHaveValue('37');
  });
});
