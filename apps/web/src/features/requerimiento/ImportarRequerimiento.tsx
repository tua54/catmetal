import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Boton, Tarjeta, useAvisos } from '../../components/ui';
import { mensajeDeError } from '../admin/errores';
import { leerTablaXlsx } from '../importacion/xlsx';
import { apiV3, type ResultadoImportacion } from '../v3/api';
import { filasDePlanilla } from './planilla';

const ETIQUETA = { nueva: 'Nueva', duplicada: 'Ya existe', error: 'Con error' } as const;

/** Importación del requerimiento desde Excel: vista previa con errores por fila y confirmación. */
export function ImportarRequerimiento() {
  const avisos = useAvisos();
  const cliente = useQueryClient();
  const [filas, setFilas] = useState<unknown[] | null>(null);
  const [vista, setVista] = useState<ResultadoImportacion | null>(null);
  const [error, setError] = useState<string | null>(null);

  const previa = useMutation({
    mutationFn: (f: unknown[]) => apiV3.importarRequerimiento(f, false),
    onSuccess: setVista,
    onError: (e) => {
      setError(mensajeDeError(e));
    },
  });
  const confirmar = useMutation({
    mutationFn: () => apiV3.importarRequerimiento(filas ?? [], true),
    onSuccess: (r) => {
      setVista(r);
      setFilas(null);
      void cliente.invalidateQueries({ queryKey: ['v3'] });
      avisos.mostrar({
        tono: 'exito',
        titulo: `Se importaron ${String(r.creadas)} líneas`,
        mensaje: 'Cada una recibió su código de orden de producción.',
      });
    },
    onError: (e) => {
      avisos.mostrar({ tono: 'error', titulo: 'No se importó', mensaje: mensajeDeError(e) });
    },
  });

  const elegir = async (archivo: File | undefined) => {
    setError(null);
    setVista(null);
    setFilas(null);
    if (archivo === undefined) {
      return;
    }
    if (!archivo.name.toLowerCase().endsWith('.xlsx')) {
      setError('Elija un archivo .xlsx.');
      return;
    }
    try {
      const leidas = filasDePlanilla(await leerTablaXlsx(archivo));
      setFilas(leidas);
      previa.mutate(leidas);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo leer el archivo.');
    }
  };

  return (
    <Tarjeta titulo="Importar desde Excel">
      <p className="text-base text-ink-700">
        Columnas: N° interno, Prioridad, Cliente, Código, Unidades, Fecha máxima de entrega y
        Observación. Reimportar el mismo archivo no duplica las líneas.
      </p>
      <label className="mt-3 block text-base font-medium text-ink-950">
        Archivo de Excel (.xlsx)
        <input
          type="file"
          accept=".xlsx"
          className="mt-1 block"
          onChange={(e) => void elegir(e.target.files?.[0])}
        />
      </label>
      {error !== null && (
        <p role="alert" className="mt-3 text-base text-danger-700">
          {error}
        </p>
      )}
      {vista !== null && (
        <div className="mt-4">
          <p className="text-base text-ink-950" role="status">
            {vista.resumen.nuevas} nuevas · {vista.resumen.duplicadas} ya existentes ·{' '}
            {vista.resumen.errores} con error
          </p>
          <table className="mt-2 w-full text-left text-base">
            <caption className="sr-only">Vista previa de la importación</caption>
            <thead>
              <tr>
                <th scope="col">Fila</th>
                <th scope="col">Código</th>
                <th scope="col">Cliente</th>
                <th scope="col">Estado</th>
                <th scope="col">Detalle</th>
              </tr>
            </thead>
            <tbody>
              {vista.filas.map((f) => (
                <tr key={f.numero_fila}>
                  <td className="cifras">{f.numero_fila}</td>
                  <td className="cifras">{f.codigo_producto ?? '—'}</td>
                  <td>{f.cliente ?? '—'}</td>
                  <td>{ETIQUETA[f.estado]}</td>
                  <td>{f.errores.join(' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!vista.confirmada && filas !== null && vista.resumen.nuevas > 0 && (
            <div className="mt-4">
              <Boton
                onClick={() => {
                  confirmar.mutate();
                }}
                cargando={confirmar.isPending}
                textoCargando="Importando…"
              >
                Importar {vista.resumen.nuevas} líneas nuevas
              </Boton>
            </div>
          )}
        </div>
      )}
    </Tarjeta>
  );
}
