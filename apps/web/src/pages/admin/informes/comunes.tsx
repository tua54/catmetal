// Piezas comunes de los informes del administrador (v2.2): tablas accesibles, formato de kg y %, y el
// contexto del período que comparte el diseño con sus tres pantallas.

import {
  etiquetaDeFamilia,
  formatearCantidad,
  redondear,
  type FamiliaMaterial,
} from '@catmetal/shared';
import { useState, type ReactNode } from 'react';
import { Aviso, Boton, Tarjeta } from '../../../components/ui';
import { mensajeDeError } from '../../../features/admin/errores';
import type { PeriodoInforme } from '../../../features/informes/api';
import { guardarArchivo } from '../../../features/validacion/descarga';
import { useOutletContext } from 'react-router';

export interface ContextoInformes {
  periodo: PeriodoInforme;
  enLinea: boolean;
}

export function useContextoInformes(): ContextoInformes {
  return useOutletContext<ContextoInformes>();
}

/** Kilogramos con coma decimal y miles; `—` si no hay valor. */
export const kg = (valor: number | null) =>
  valor === null ? '—' : `${formatearCantidad(redondear(valor, 1))} kg`;
/** Toneladas (kg ÷ 1000) con dos decimales. */
export const toneladas = (valor: number) => `${formatearCantidad(redondear(valor / 1000, 2))} t`;
/** Porcentaje con una decimal; `—` si no hay datos ("sin datos", no 0 %). */
export const pct = (valor: number | null) =>
  valor === null ? '—' : `${formatearCantidad(redondear(valor, 1))} %`;
export const familia = (valor: FamiliaMaterial | null) => etiquetaDeFamilia(valor);
export const cliente = (valor: string | null) => valor ?? 'Sin cliente';

export const SIN_DATOS = <p className="text-base text-ink-700">Sin datos en este período.</p>;

export function Tabla({
  nombre,
  columnas,
  children,
}: {
  nombre: string;
  columnas: readonly string[];
  children: ReactNode;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line-200">
      <table
        aria-label={nombre}
        className="w-full min-w-[36rem] border-collapse text-left text-[0.9375rem]"
      >
        <thead className="bg-navy-800 text-white">
          <tr>
            {columnas.map((c) => (
              <th key={c} scope="col" className="px-3 py-2 font-semibold">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line-200 bg-white">{children}</tbody>
      </table>
    </div>
  );
}

export function Celda({ children, texto = false }: { children: ReactNode; texto?: boolean }) {
  return <td className={texto ? 'px-3 py-2' : 'cifras px-3 py-2'}>{children}</td>;
}

/** Una cifra grande con su etiqueta (el valor siempre va también en texto). */
export function Cifra({
  etiqueta,
  valor,
  ayuda,
}: {
  etiqueta: string;
  valor: string;
  ayuda?: string;
}) {
  return (
    <div className="rounded-lg border border-line-200 bg-white p-4">
      <p className="text-[0.9375rem] text-ink-500">{etiqueta}</p>
      <p className="cifras mt-1 text-2xl font-bold text-ink-950">{valor}</p>
      {ayuda !== undefined && <p className="mt-1 text-[0.875rem] text-ink-500">{ayuda}</p>}
    </div>
  );
}

/** Tarjeta de una tabla con su botón "Exportar CSV" (descarga autenticada, CSV seguro del servidor). */
export function SeccionExportable({
  titulo,
  exportar,
  children,
}: {
  titulo: string;
  exportar: () => Promise<{ blob: Blob; nombre: string | null }>;
  children: ReactNode;
}) {
  const [exportando, setExportando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function descargar() {
    setError(null);
    setExportando(true);
    try {
      const { blob, nombre } = await exportar();
      guardarArchivo(blob, nombre ?? 'informe.csv');
    } catch (e) {
      setError(`No se pudo exportar «${titulo}». ${mensajeDeError(e)}`);
    } finally {
      setExportando(false);
    }
  }
  return (
    <Tarjeta
      titulo={titulo}
      acciones={
        <Boton
          variante="secundario"
          aria-label={`Exportar CSV: ${titulo.toLowerCase()}`}
          cargando={exportando}
          textoCargando="Exportando…"
          onClick={() => void descargar()}
        >
          Exportar CSV
        </Boton>
      }
    >
      {error !== null && (
        <div className="mb-3">
          <Aviso tono="error" anunciar titulo="No se exportó" alCerrar={() => setError(null)}>
            {error}
          </Aviso>
        </div>
      )}
      {children}
    </Tarjeta>
  );
}
