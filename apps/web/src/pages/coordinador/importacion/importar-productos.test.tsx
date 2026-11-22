// F5.1 (cliente): importación de productos del coordinador. Elegir archivo, lectura en el cliente,
// vista previa con filtro por clase, aplicar (idempotente) y resultado con conflictos. Solo en
// línea; la red se simula con el contrato.

import { crearImportacionSchema, type DetalleImportacion } from '@catmetal/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { detalle, CSV_VALIDO, fila } from '../../../features/importacion/pruebas/fabricas';
import {
  crearServidorPanel,
  entrarEnLinea,
  errorApi,
  json,
  type ServidorPanel,
} from '../../../features/validacion/pruebas/servidor-panel';
import { reiniciarApp, renderizarApp } from '../../../test/app';

let servidor: ServidorPanel;

/** Espera una alerta con ese texto (hay además un anunciador global vacío con role=alert). */
async function esperarAlerta(texto: RegExp) {
  await waitFor(() =>
    expect(
      screen
        .getAllByRole('alert')
        .map((e) => e.textContent)
        .join(' '),
    ).toMatch(texto),
  );
}

beforeEach(async () => {
  await reiniciarApp();
  servidor = crearServidorPanel();
});
afterEach(reiniciarApp);

function csv(texto: string, nombre = 'productos.csv') {
  return new File([texto], nombre, { type: 'text/csv' });
}

async function abrir() {
  await entrarEnLinea(servidor, 'coordinador_logistica');
  const usuario = userEvent.setup();
  renderizarApp('/coordinador/productos/importar');
  await screen.findByRole('heading', { level: 1, name: 'Importar productos' });
  return usuario;
}

const VISTA = detalle(
  [
    fila({ numero_fila: 2, codigo: 'A-1', clase: 'nueva' }),
    fila({
      numero_fila: 3,
      codigo: 'A-2',
      clase: 'cambia',
      product_id: 'p2',
      version_vista: 3,
      cambios: {
        descripcion: { antes: 'Tapa vieja', despues: 'Tapa nueva' },
        peso_kg: { antes: 2, despues: 2.5 },
      },
    }),
    fila({ numero_fila: 4, codigo: 'A-3', clase: 'sin_cambios', product_id: 'p3' }),
    fila({
      numero_fila: 5,
      codigo: null,
      clase: 'error',
      errores: [
        { campo: 'codigo', mensaje: 'El código es obligatorio.' },
        { campo: 'peso_kg', mensaje: 'El peso debe ser un número mayor que cero.' },
      ],
    }),
  ],
  { id: 'lote-1' },
);

function servirVista(vista: DetalleImportacion = VISTA) {
  servidor.en('POST', '/product-imports', ({ cuerpo }) => {
    crearImportacionSchema.parse(cuerpo);
    return json(vista, 201);
  });
}

describe('vista previa', () => {
  it('lee el CSV en el cliente, lo envía y muestra contadores y tabla', async () => {
    servirVista();
    const usuario = await abrir();
    await usuario.upload(screen.getByLabelText(/Archivo de productos/), csv(CSV_VALIDO));

    expect(await screen.findByRole('heading', { level: 2, name: 'Vista previa' })).toBeVisible();
    const enviadas = servidor.peticionesA('POST', '/product-imports');
    expect(enviadas).toHaveLength(1);
    expect(enviadas[0]?.cuerpo).toMatchObject({
      nombre_archivo: 'productos.csv',
      filas: [
        { numero_fila: 2, codigo: 'A-1', peso: '0,5' },
        { numero_fila: 3, codigo: 'A-2', peso: null },
      ],
    });

    const contadores = screen.getByRole('list', { name: 'Resumen de la vista previa' });
    expect(within(contadores).getByText('Nuevas').closest('li')).toHaveTextContent('1');
    expect(within(contadores).getByText('Cambian').closest('li')).toHaveTextContent('1');
    expect(within(contadores).getByText('Sin cambios').closest('li')).toHaveTextContent('1');
    expect(within(contadores).getByText('Con error').closest('li')).toHaveTextContent('1');

    const tabla = screen.getByRole('table', { name: 'Filas de la importación' });
    expect(within(tabla).getAllByRole('row')).toHaveLength(5); // encabezado + 4
    // Cambia: antes y después.
    const filaCambia = within(tabla).getByRole('row', { name: /A-2/ });
    expect(filaCambia).toHaveTextContent('Tapa vieja');
    expect(filaCambia).toHaveTextContent('Tapa nueva');
    // Error: mensajes por campo.
    expect(within(tabla).getByText('El código es obligatorio.')).toBeVisible();
    expect(within(tabla).getByText('El peso debe ser un número mayor que cero.')).toBeVisible();
  });

  it('filtra la tabla por clase', async () => {
    servirVista();
    const usuario = await abrir();
    await usuario.upload(screen.getByLabelText(/Archivo de productos/), csv(CSV_VALIDO));
    await screen.findByRole('table', { name: 'Filas de la importación' });
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Mostrar' }), ['Con error']);
    const tabla = screen.getByRole('table', { name: 'Filas de la importación' });
    expect(within(tabla).getAllByRole('row')).toHaveLength(2);
    expect(within(tabla).getByText('El código es obligatorio.')).toBeVisible();
  });

  it('muestra el error de lectura sin llamar al servidor', async () => {
    servirVista();
    const usuario = await abrir();
    await usuario.upload(screen.getByLabelText(/Archivo de productos/), csv('a;b\n1;2'));
    await esperarAlerta(/encabezados/i);
    expect(servidor.peticionesA('POST', '/product-imports')).toHaveLength(0);
  });

  it('rechaza una extensión que no es .xlsx ni .csv', async () => {
    servirVista();
    const usuario = await abrir();
    const entrada = screen.getByLabelText(/Archivo de productos/);
    // `userEvent.upload` respeta `accept`; se usa `applyAccept: false` para probar la defensa.
    const sinFiltro = userEvent.setup({ applyAccept: false });
    await sinFiltro.upload(entrada, new File(['x'], 'productos.pdf'));
    await esperarAlerta(/\.xlsx o \.csv/);
    expect(servidor.peticionesA('POST', '/product-imports')).toHaveLength(0);
    void usuario;
  });

  it('muestra el error del servidor al enviar', async () => {
    servidor.en('POST', '/product-imports', () => errorApi('PERMISO_DENEGADO'));
    const usuario = await abrir();
    await usuario.upload(screen.getByLabelText(/Archivo de productos/), csv(CSV_VALIDO));
    await esperarAlerta(/permiso/i);
  });
});

describe('aplicar', () => {
  it('aplica una sola vez y muestra el resultado con los conflictos', async () => {
    servirVista();
    const aplicada = detalle(
      [
        fila({ numero_fila: 2, codigo: 'A-1', clase: 'nueva' }),
        fila({
          numero_fila: 3,
          codigo: 'A-2',
          clase: 'conflicto',
          cambios: { descripcion: { antes: 'a', despues: 'b' } },
        }),
        fila({ numero_fila: 4, codigo: 'A-3', clase: 'sin_cambios' }),
      ],
      { id: 'lote-1', estado: 'aplicado', aplicado_at: '2026-11-10T16:00:00.000Z' },
    );
    servidor.en('POST', '/product-imports/lote-1/aplicar', () => json(aplicada));
    const usuario = await abrir();
    await usuario.upload(screen.getByLabelText(/Archivo de productos/), csv(CSV_VALIDO));
    await usuario.click(await screen.findByRole('button', { name: 'Aplicar importación' }));

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Importación aplicada' }),
    ).toBeVisible();
    expect(screen.getByText(/1 producto nuevo/)).toBeVisible();
    const conflictos = screen.getByRole('table', { name: 'Filas con conflicto' });
    expect(within(conflictos).getByText('A-2')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Aplicar importación' })).not.toBeInTheDocument();
    expect(servidor.peticionesA('POST', '/product-imports/lote-1/aplicar')).toHaveLength(1);
  });

  it('con la respuesta perdida se puede reintentar y el resultado sale una sola vez', async () => {
    servirVista();
    const aplicada = detalle([fila({ numero_fila: 2, codigo: 'A-1', clase: 'nueva' })], {
      id: 'lote-1',
      estado: 'aplicado',
    });
    servidor.en('POST', '/product-imports/lote-1/aplicar', () => json(aplicada));
    const usuario = await abrir();
    await usuario.upload(screen.getByLabelText(/Archivo de productos/), csv(CSV_VALIDO));
    const boton = await screen.findByRole('button', { name: 'Aplicar importación' });
    servidor.caido = true;
    await usuario.click(boton);
    await esperarAlerta(/conexión/i);
    // Sigue en la vista previa y el botón sigue disponible.
    servidor.caido = false;
    await usuario.click(screen.getByRole('button', { name: 'Aplicar importación' }));
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Importación aplicada' }),
    ).toBeVisible();
    expect(screen.getAllByRole('heading', { name: 'Importación aplicada' })).toHaveLength(1);
  });

  it('si ya estaba aplicada (IMPORTACION_YA_APLICADA) carga y muestra el resultado', async () => {
    servirVista();
    const aplicada = detalle([fila({ numero_fila: 2, codigo: 'A-1', clase: 'nueva' })], {
      id: 'lote-1',
      estado: 'aplicado',
    });
    servidor.en('POST', '/product-imports/lote-1/aplicar', () =>
      errorApi('IMPORTACION_YA_APLICADA'),
    );
    servidor.en('GET', '/product-imports/lote-1', () => json(aplicada));
    const usuario = await abrir();
    await usuario.upload(screen.getByLabelText(/Archivo de productos/), csv(CSV_VALIDO));
    await usuario.click(await screen.findByRole('button', { name: 'Aplicar importación' }));
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Importación aplicada' }),
    ).toBeVisible();
  });

  it('deshabilita Aplicar si no hay nada que aplicar', async () => {
    servirVista(
      detalle([
        fila({ numero_fila: 2, clase: 'sin_cambios' }),
        fila({ numero_fila: 3, clase: 'error', errores: [{ campo: 'codigo', mensaje: 'Mal.' }] }),
      ]),
    );
    const usuario = await abrir();
    await usuario.upload(screen.getByLabelText(/Archivo de productos/), csv(CSV_VALIDO));
    const boton = await screen.findByRole('button', { name: 'Aplicar importación' });
    expect(boton).toBeDisabled();
  });

  it('un archivo ya aplicado antes (mismo lote) muestra el resultado, sin botón Aplicar', async () => {
    servirVista(
      detalle([fila({ numero_fila: 2, clase: 'nueva' })], { id: 'lote-9', estado: 'aplicado' }),
    );
    const usuario = await abrir();
    await usuario.upload(screen.getByLabelText(/Archivo de productos/), csv(CSV_VALIDO));
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Importación aplicada' }),
    ).toBeVisible();
    expect(screen.getByText(/ya había sido aplicado/i)).toBeVisible();
  });

  it('permite empezar con otro archivo', async () => {
    servirVista();
    const usuario = await abrir();
    await usuario.upload(screen.getByLabelText(/Archivo de productos/), csv(CSV_VALIDO));
    await screen.findByRole('heading', { level: 2, name: 'Vista previa' });
    await usuario.click(screen.getByRole('button', { name: 'Elegir otro archivo' }));
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Vista previa' })).not.toBeInTheDocument(),
    );
    expect(screen.getByLabelText(/Archivo de productos/)).toBeVisible();
  });
});
