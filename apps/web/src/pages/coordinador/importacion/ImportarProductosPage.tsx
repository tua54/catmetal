import { formatearCantidad, type DetalleImportacion, type FilaImportacion } from '@catmetal/shared';
import { useMutation } from '@tanstack/react-query';
import { useState, type ChangeEvent } from 'react';
import { Link } from 'react-router';
import { Aviso, Boton, Campo, SelectCorto, Tarjeta, TextoCargando } from '../../../components/ui';
import { esCodigo, mensajeDeError } from '../../../features/admin/errores';
import { SinConexionAdmin } from '../../../features/admin/EstadosConsulta';
import { useEnLinea } from '../../../features/admin/formularios';
import { apiImportacion } from '../../../features/importacion/api';
import { ErrorLecturaArchivo, type ResultadoLectura } from '../../../features/importacion/errores';
import {
  NOMBRE_CAMPO,
  NOMBRE_CLASE,
  TONO_CLASE,
  textoDeValor,
} from '../../../features/importacion/etiquetas';
import { leerArchivoProductos } from '../../../features/importacion/leer-archivo';
import { Insignia } from '../../../features/logistica/Insignia';

/** Filas que se dibujan a la vez: con 5000 filas el DOM completo pesaría demasiado en la tablet. */
const MAX_FILAS_VISIBLES = 200;

type Filtro = 'todas' | 'nueva' | 'cambia' | 'sin_cambios' | 'error';

const OPCIONES_FILTRO = [
  { valor: 'todas', etiqueta: 'Todas' },
  { valor: 'nueva', etiqueta: 'Nuevas' },
  { valor: 'cambia', etiqueta: 'Cambian' },
  { valor: 'sin_cambios', etiqueta: 'Sin cambios' },
  { valor: 'error', etiqueta: 'Con error' },
] as const;

type Estado =
  | { fase: 'elegir' }
  | { fase: 'leyendo'; nombre: string }
  | { fase: 'vista'; detalle: DetalleImportacion }
  | { fase: 'aplicada'; detalle: DetalleImportacion; yaAplicado: boolean };

interface EnvioPendiente {
  nombre: string;
  lectura: ResultadoLectura;
}

const plural = (n: number, uno: string, varios: string) =>
  `${formatearCantidad(n)} ${n === 1 ? uno : varios}`;

/** Cambios (antes → después) o errores por campo de una fila. */
function DetalleFila({ fila }: { fila: FilaImportacion }) {
  if (fila.errores !== null && fila.errores.length > 0) {
    return (
      <ul className="flex flex-col gap-1 text-danger-700">
        {fila.errores.map((e) => (
          <li key={`${e.campo}-${e.mensaje}`}>
            <span className="font-semibold">{NOMBRE_CAMPO[e.campo] ?? e.campo}: </span>
            {e.mensaje}
          </li>
        ))}
      </ul>
    );
  }
  if (fila.cambios !== null) {
    return (
      <ul className="flex flex-col gap-1">
        {Object.entries(fila.cambios).map(([campo, cambio]) => (
          <li key={campo}>
            <span className="font-semibold">{NOMBRE_CAMPO[campo] ?? campo}: </span>
            <span className="text-ink-500">{textoDeValor(cambio.antes)}</span>
            <span aria-hidden="true"> → </span>
            <span className="sr-only"> cambia a </span>
            <span className="font-semibold text-ink-950">{textoDeValor(cambio.despues)}</span>
          </li>
        ))}
      </ul>
    );
  }
  return <span className="text-ink-500">—</span>;
}

function TablaFilas({ filas, nombre }: { filas: readonly FilaImportacion[]; nombre: string }) {
  const visibles = filas.slice(0, MAX_FILAS_VISIBLES);
  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto rounded-lg border border-line-200">
        <table
          aria-label={nombre}
          className="w-full min-w-[56rem] border-collapse text-left text-[0.9375rem]"
        >
          <thead className="bg-navy-800 text-white">
            <tr>
              {[
                'Fila',
                'Estado',
                'Código',
                'Cliente',
                'Descripción',
                'Material',
                'Peso (kg)',
                'Detalle',
              ].map((columna) => (
                <th key={columna} scope="col" className="px-3 py-2 font-semibold">
                  {columna}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line-200 bg-white align-top">
            {visibles.map((f) => (
              <tr key={f.id}>
                <td className="cifras px-3 py-2">{f.numero_fila}</td>
                <td className="px-3 py-2">
                  <Insignia tono={TONO_CLASE[f.clase]}>{NOMBRE_CLASE[f.clase]}</Insignia>
                </td>
                <td className="cifras px-3 py-2 font-semibold">{f.codigo ?? '—'}</td>
                <td className="px-3 py-2">{f.cliente ?? '—'}</td>
                <td className="px-3 py-2">{f.descripcion ?? '—'}</td>
                <td className="px-3 py-2">{f.material ?? '—'}</td>
                <td className="cifras px-3 py-2">
                  {f.peso_kg === null ? '—' : formatearCantidad(f.peso_kg)}
                </td>
                <td className="px-3 py-2">
                  <DetalleFila fila={f} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {filas.length > MAX_FILAS_VISIBLES && (
        <p className="text-[0.9375rem] text-ink-700">
          Se muestran las primeras {formatearCantidad(MAX_FILAS_VISIBLES)} de{' '}
          {formatearCantidad(filas.length)} filas. Use el filtro para revisar el resto por clase.
        </p>
      )}
    </div>
  );
}

function Contador({ etiqueta, valor }: { etiqueta: string; valor: number }) {
  return (
    <li className="rounded-lg border border-line-200 bg-surface-50 px-4 py-3">
      <span className="block text-sm text-ink-500">{etiqueta}</span>
      <span className="cifras text-2xl font-bold text-ink-950">{formatearCantidad(valor)}</span>
    </li>
  );
}

function cuenta(filas: readonly FilaImportacion[], clase: FilaImportacion['clase']): number {
  return filas.filter((f) => f.clase === clase).length;
}

/**
 * `/coordinador/productos/importar`: importación de productos desde Excel o CSV (permiso
 * `productos.gestionar`, solo en línea, ADR 0035). El archivo se lee en el navegador y solo viajan
 * las filas; el servidor valida, clasifica (vista previa) y aplica con auditoría. Aplicar es
 * idempotente: si la respuesta se pierde, se puede repetir sin duplicar nada.
 */
export function ImportarProductosPage() {
  const enLinea = useEnLinea();
  const [estado, setEstado] = useState<Estado>({ fase: 'elegir' });
  const [errorLectura, setErrorLectura] = useState<string | null>(null);
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null);
  const [errorAplicar, setErrorAplicar] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>('todas');
  // Lo leído se conserva para reintentar el envío tras un corte, sin volver a elegir el archivo.
  const [pendiente, setPendiente] = useState<EnvioPendiente | null>(null);

  const enviar = useMutation({
    mutationFn: (envio: EnvioPendiente) =>
      apiImportacion.crear({ nombre_archivo: envio.nombre, filas: envio.lectura.filas }),
  });
  const aplicar = useMutation({ mutationFn: (id: string) => apiImportacion.aplicar(id) });

  function reiniciar() {
    setPendiente(null);
    setEstado({ fase: 'elegir' });
    setErrorLectura(null);
    setErrorEnvio(null);
    setErrorAplicar(null);
    setFiltro('todas');
  }

  function mandar(envio: EnvioPendiente) {
    setErrorEnvio(null);
    enviar.mutate(envio, {
      onSuccess: (detalle) => {
        setPendiente(null);
        setFiltro('todas');
        setEstado(
          detalle.lote.estado === 'aplicado'
            ? { fase: 'aplicada', detalle, yaAplicado: true }
            : { fase: 'vista', detalle },
        );
      },
      onError: (error) => {
        setEstado({ fase: 'elegir' });
        setErrorEnvio(mensajeDeError(error, true));
      },
    });
  }

  async function alElegir(evento: ChangeEvent<HTMLInputElement>) {
    const archivo = evento.target.files?.[0];
    evento.target.value = '';
    if (archivo === undefined) {
      return;
    }
    setErrorLectura(null);
    setErrorEnvio(null);
    setPendiente(null);
    setEstado({ fase: 'leyendo', nombre: archivo.name });
    try {
      const lectura = await leerArchivoProductos(archivo);
      const envio = { nombre: archivo.name, lectura };
      setPendiente(envio);
      mandar(envio);
    } catch (error) {
      setEstado({ fase: 'elegir' });
      setErrorLectura(
        error instanceof ErrorLecturaArchivo
          ? error.message
          : 'No se pudo leer el archivo. Revise que no esté dañado e intente de nuevo.',
      );
    }
  }

  function alAplicar(detalle: DetalleImportacion) {
    setErrorAplicar(null);
    aplicar.mutate(detalle.lote.id, {
      onSuccess: (aplicada) =>
        setEstado({ fase: 'aplicada', detalle: aplicada, yaAplicado: false }),
      onError: (error) => {
        if (esCodigo(error, 'IMPORTACION_YA_APLICADA')) {
          // Otro intento (o la respuesta perdida) ya la aplicó: se carga el resultado.
          apiImportacion
            .detalle(detalle.lote.id)
            .then((aplicada) =>
              setEstado({ fase: 'aplicada', detalle: aplicada, yaAplicado: true }),
            )
            .catch((e: unknown) => setErrorAplicar(mensajeDeError(e)));
          return;
        }
        setErrorAplicar(mensajeDeError(error, true));
      },
    });
  }

  let cuerpo;
  if (estado.fase === 'elegir' || estado.fase === 'leyendo') {
    const leyendo = estado.fase === 'leyendo' || enviar.isPending;
    cuerpo = (
      <Tarjeta titulo="Elegir archivo" acento>
        <div className="flex flex-col gap-4">
          <Campo
            etiqueta="Archivo de productos (.xlsx o .csv)"
            type="file"
            accept=".xlsx,.csv"
            disabled={!enLinea || leyendo}
            ayuda="Columnas: CODIGO, CLIENTE, DESCRIPCION, MATERIAL y PESO (kg). El encabezado puede estar en las primeras 10 filas. Máximo 5 MB y 5.000 filas."
            onChange={(evento) => void alElegir(evento)}
          />
          {leyendo && (
            <TextoCargando
              texto={
                estado.fase === 'leyendo'
                  ? `Leyendo el archivo ${estado.nombre}…`
                  : 'Enviando las filas para la vista previa…'
              }
            />
          )}
          {errorLectura !== null && (
            <Aviso tono="error" anunciar titulo="No se pudo leer el archivo">
              {errorLectura}
            </Aviso>
          )}
          {errorEnvio !== null && (
            <Aviso
              tono="error"
              anunciar
              titulo="No se pudo crear la vista previa"
              accion={
                pendiente !== null ? (
                  <Boton variante="secundario" onClick={() => mandar(pendiente)}>
                    Reintentar envío
                  </Boton>
                ) : undefined
              }
            >
              {errorEnvio}
            </Aviso>
          )}
        </div>
      </Tarjeta>
    );
  } else if (estado.fase === 'vista') {
    const { lote, filas } = estado.detalle;
    const aplicables = lote.nuevas + lote.cambian;
    const visibles = filtro === 'todas' ? filas : filas.filter((f) => f.clase === filtro);
    cuerpo = (
      <Tarjeta titulo="Vista previa" acento>
        <div className="flex flex-col gap-5">
          <p className="text-base text-ink-700">
            Archivo <span className="font-semibold">{lote.nombre_archivo}</span>:{' '}
            {plural(lote.total_filas, 'fila', 'filas')}. Revise los cambios antes de aplicar; no se
            modifica ninguna orden existente y los productos nunca se desactivan desde aquí.
          </p>
          <ul
            aria-label="Resumen de la vista previa"
            className="grid grid-cols-2 gap-3 md:grid-cols-4"
          >
            <Contador etiqueta="Nuevas" valor={lote.nuevas} />
            <Contador etiqueta="Cambian" valor={lote.cambian} />
            <Contador etiqueta="Sin cambios" valor={lote.sin_cambios} />
            <Contador etiqueta="Con error" valor={lote.errores} />
          </ul>
          {lote.errores > 0 && (
            <Aviso tono="advertencia" titulo="Hay filas con error">
              Las filas con error no se importan. Corrija el archivo y vuelva a cargarlo, o aplique
              solo las demás.
            </Aviso>
          )}
          <SelectCorto
            etiqueta="Mostrar"
            opciones={OPCIONES_FILTRO}
            value={filtro}
            onChange={(evento) => setFiltro(evento.target.value as Filtro)}
            className="max-w-xs"
          />
          {visibles.length === 0 ? (
            <p className="text-base text-ink-700">No hay filas de esta clase.</p>
          ) : (
            <TablaFilas filas={visibles} nombre="Filas de la importación" />
          )}
          {errorAplicar !== null && (
            <Aviso tono="error" anunciar titulo="No se aplicó la importación">
              {errorAplicar}
            </Aviso>
          )}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Boton variante="secundario" tamano="grande" onClick={reiniciar}>
              Elegir otro archivo
            </Boton>
            <Boton
              tamano="grande"
              disabled={aplicables === 0 || !enLinea}
              cargando={aplicar.isPending}
              textoCargando="Aplicando…"
              onClick={() => alAplicar(estado.detalle)}
            >
              Aplicar importación
            </Boton>
          </div>
          {aplicables === 0 && (
            <p className="text-[0.9375rem] text-ink-700">
              No hay productos nuevos ni con cambios que aplicar.
            </p>
          )}
        </div>
      </Tarjeta>
    );
  } else {
    const { filas, lote } = estado.detalle;
    const conflictos = filas.filter((f) => f.clase === 'conflicto');
    cuerpo = (
      <Tarjeta titulo="Importación aplicada" acento>
        <div className="flex flex-col gap-5">
          {estado.yaAplicado && (
            <Aviso tono="info" titulo="Este archivo ya había sido aplicado">
              No se repitió ningún cambio. Este es el resultado de la aplicación anterior.
            </Aviso>
          )}
          <h2 className="sr-only">Resultado</h2>
          <ul className="flex flex-col gap-1 text-base text-ink-950">
            <li>
              {plural(cuenta(filas, 'nueva'), 'producto nuevo creado', 'productos nuevos creados')}.
            </li>
            <li>
              {plural(cuenta(filas, 'cambia'), 'producto actualizado', 'productos actualizados')}.
            </li>
            <li>
              {plural(cuenta(filas, 'sin_cambios'), 'fila sin cambios', 'filas sin cambios')}.
            </li>
            <li>
              {plural(
                cuenta(filas, 'error'),
                'fila con error (no se importó)',
                'filas con error (no se importaron)',
              )}
              .
            </li>
            <li>{plural(conflictos.length, 'fila en conflicto', 'filas en conflicto')}.</li>
          </ul>
          {conflictos.length > 0 && (
            <>
              <Aviso tono="advertencia" titulo="Algunos productos cambiaron mientras tanto">
                Otra persona modificó estos productos entre la vista previa y la aplicación, así que
                no se tocaron. Vuelva a cargar el archivo para revisar sus diferencias.
              </Aviso>
              <TablaFilas filas={conflictos} nombre="Filas con conflicto" />
            </>
          )}
          <p className="text-[0.9375rem] text-ink-500">
            Lote de <span className="font-semibold">{lote.nombre_archivo}</span>.
          </p>
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Boton variante="secundario" tamano="grande" onClick={reiniciar}>
              Importar otro archivo
            </Boton>
            <Link
              to="/coordinador/productos"
              className="inline-flex min-h-14 items-center justify-center rounded-lg bg-brand-600 px-6 text-base font-semibold text-white"
            >
              Ver productos
            </Link>
          </div>
        </div>
      </Tarjeta>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          to="/coordinador/productos"
          className="inline-flex min-h-11 items-center text-base font-semibold text-brand-600 underline underline-offset-4"
        >
          ← Productos
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-ink-950">Importar productos</h1>
      </div>
      <p className="text-base text-ink-700">
        Esta pantalla necesita conexión. El archivo se lee en este equipo; al servidor solo viajan
        las filas, y allí se revisan antes de aplicar.
      </p>
      {!enLinea && estado.fase === 'elegir' && <SinConexionAdmin />}
      {cuerpo}
    </div>
  );
}
