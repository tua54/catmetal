import { diaBogota, formatearCantidad } from '@catmetal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  Boton,
  Campo,
  CampoNumerico,
  SelectCorto,
  Tarjeta,
  TextoCargando,
  useAvisos,
} from '../../components/ui';
import { mensajeDeError } from '../../features/admin/errores';
import { SeccionEtapas } from '../../features/v3/SeccionEtapas';
import { apiV3, type ItemCatalogo } from '../../features/v3/api';
import { useEtiquetas } from '../../features/v3/useEtiquetas';
import { claveDeNombre } from '../../lib/etiquetas';
import { numeroDeTexto } from '../../lib/numero';

const FAMILIAS = ['nodular', 'gris', 'aceros'] as const;

/**
 * v3.4 (H6): Configuración del administrador. Catálogos de materiales, consumibles y clases (con la
 * eficiencia por defecto de cada clase), costos de producción por kg y los interruptores de etapas.
 * Usa las rutas que ya existían (`/catalogs`, `/costs`, `/stage-switches`), sin cambiar permisos.
 */
export function ConfiguracionPage() {
  const avisos = useAvisos();
  const cliente = useQueryClient();
  const et = useEtiquetas();
  const [familia, setFamilia] = useState<string>('nodular');
  const cat = useQuery({ queryKey: ['v3', 'catalogos'], queryFn: apiV3.catalogos });
  const costos = useQuery({ queryKey: ['v3', 'costos'], queryFn: apiV3.costos });
  const exito = (titulo: string) => {
    void cliente.invalidateQueries({ queryKey: ['v3'] });
    avisos.mostrar({ tono: 'exito', titulo, mensaje: 'Queda registrado en el historial.' });
  };
  const fallo = (e: unknown) =>
    avisos.mostrar({ tono: 'error', titulo: 'No se guardó', mensaje: mensajeDeError(e) });
  const guardar = useMutation({
    mutationFn: (item: Parameters<typeof apiV3.guardarCatalogo>[0]) => apiV3.guardarCatalogo(item),
    onSuccess: () => {
      exito('Catálogo guardado');
    },
    onError: fallo,
  });
  const costo = useMutation({
    mutationFn: (v: Parameters<typeof apiV3.crearCosto>[0]) => apiV3.crearCosto(v),
    onSuccess: () => {
      exito('Costo guardado');
    },
    onError: fallo,
  });
  const items = cat.data ?? [];
  const deFamilia = (tipo: string) =>
    items
      .filter((i) => i.tipo === tipo && i.familia === familia)
      .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
  const reenviar = (i: ItemCatalogo, cambios: { activo?: boolean; valor?: number }) => {
    guardar.mutate({
      tipo: i.tipo,
      clave: i.clave,
      nombre: i.nombre,
      ...(i.familia === null ? {} : { familia: i.familia }),
      ...(i.unidad === null ? {} : { unidad: i.unidad }),
      ...(cambios.valor !== undefined
        ? { valor: cambios.valor }
        : i.valor === null || i.valor === undefined
          ? {}
          : { valor: i.valor }),
      activo: cambios.activo ?? i.activo === 1,
    });
  };

  // Formulario de elemento nuevo (material, consumible o clase) de la familia elegida.
  const [nuevo, setNuevo] = useState({ tipo: 'material', nombre: '', valor: '' });
  const agregar = (e: FormEvent) => {
    e.preventDefault();
    const nombre = nuevo.nombre.trim();
    if (nombre === '' || claveDeNombre(nombre) === '') return;
    const valor = numeroDeTexto(nuevo.valor, 'kg');
    guardar.mutate({
      tipo: nuevo.tipo,
      clave: claveDeNombre(nombre),
      nombre,
      familia,
      ...(nuevo.tipo === 'material' ? { unidad: 'kg' } : {}),
      ...(nuevo.tipo === 'consumible' ? { unidad: 'und' } : {}),
      ...(nuevo.tipo === 'clase' && valor > 0 ? { valor } : {}),
      activo: true,
    });
    setNuevo({ ...nuevo, nombre: '', valor: '' });
  };

  // Eficiencia por defecto escrita por clase (texto mientras se edita).
  const [eficiencias, setEficiencias] = useState<Record<string, string>>({});
  // Costo nuevo.
  const [c, setC] = useState({ clase: '', costo: '', desde: diaBogota(new Date().toISOString()) });

  // v3.5 (I7): a qué clases aplica cada material o consumible, en qué orden y en qué otras familias.
  const clasesDeFamilia = deFamilia('clase').filter((c) => c.activo === 1);
  const cambiarClase = (i: ItemCatalogo, clase: string, marcada: boolean) => {
    const actuales = new Set(i.clases ?? clasesDeFamilia.map((c) => c.clave));
    if (marcada) actuales.add(clase);
    else actuales.delete(clase);
    const todas = clasesDeFamilia.every((c) => actuales.has(c.clave));
    // Ninguna marcada no tiene sentido: se deja la última (para ocultarlo, se desactiva).
    if (actuales.size === 0) return;
    guardar.mutate({
      tipo: i.tipo,
      clave: i.clave,
      nombre: i.nombre,
      ...(i.familia === null ? {} : { familia: i.familia }),
      ...(i.unidad === null ? {} : { unidad: i.unidad }),
      activo: i.activo === 1,
      clases: todas ? null : [...actuales],
    });
  };
  const mover = async (tipo: 'material' | 'consumible', i: ItemCatalogo, delta: -1 | 1) => {
    const lista = deFamilia(tipo);
    const pos = lista.findIndex((x) => x.id === i.id);
    const otro = pos + delta;
    if (pos < 0 || otro < 0 || otro >= lista.length) return;
    const nueva = [...lista];
    [nueva[pos], nueva[otro]] = [nueva[otro]!, nueva[pos]!];
    // Se renumera toda la lista (de 10 en 10) para que no queden empates.
    for (const [k, x] of nueva.entries()) {
      if ((x.orden ?? 0) === (k + 1) * 10) continue;
      await apiV3.guardarCatalogo({
        tipo: x.tipo,
        clave: x.clave,
        nombre: x.nombre,
        ...(x.familia === null ? {} : { familia: x.familia }),
        ...(x.unidad === null ? {} : { unidad: x.unidad }),
        activo: x.activo === 1,
        orden: (k + 1) * 10,
      });
    }
    exito('Orden guardado');
  };
  const aplicarEnOtraFamilia = (i: ItemCatalogo, otra: string) => {
    guardar.mutate({
      tipo: i.tipo,
      clave: i.clave,
      nombre: i.nombre,
      familia: otra,
      ...(i.unidad === null ? {} : { unidad: i.unidad }),
      activo: true,
    });
  };

  const tabla = (tipo: 'material' | 'consumible', titulo: string) => (
    <table className="w-full text-left text-base">
      <caption className="sr-only">{titulo}</caption>
      <thead>
        <tr>
          <th scope="col">{titulo}</th>
          <th scope="col">Unidad</th>
          <th scope="col">Aplica a las clases</th>
          <th scope="col">Estado</th>
          <th scope="col">Orden</th>
          <th scope="col">Acción</th>
        </tr>
      </thead>
      <tbody>
        {deFamilia(tipo).map((i, pos, lista) => (
          <tr key={i.id}>
            <td>{i.nombre}</td>
            <td>{i.unidad}</td>
            <td>
              <span className="flex flex-wrap gap-x-4 gap-y-1">
                {clasesDeFamilia.map((c) => (
                  <label key={c.clave} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      className="size-5"
                      aria-label={`${i.nombre} aplica a ${c.nombre}`}
                      checked={i.clases == null || i.clases.includes(c.clave)}
                      onChange={(e) => {
                        cambiarClase(i, c.clave, e.target.checked);
                      }}
                    />
                    {c.nombre}
                  </label>
                ))}
              </span>
              <label className="mt-1 flex items-center gap-2 text-sm text-ink-700">
                También en
                <select
                  aria-label={`Agregar ${i.nombre} a otra familia`}
                  className="rounded border border-ink-300 p-1"
                  value=""
                  onChange={(e) => {
                    if (e.target.value !== '') aplicarEnOtraFamilia(i, e.target.value);
                  }}
                >
                  <option value="">Elija una familia…</option>
                  {FAMILIAS.filter(
                    (f) =>
                      f !== familia &&
                      !items.some(
                        (x) => x.tipo === i.tipo && x.clave === i.clave && x.familia === f,
                      ),
                  ).map((f) => (
                    <option key={f} value={f}>
                      {et(f)}
                    </option>
                  ))}
                </select>
              </label>
            </td>
            <td>{i.activo === 1 ? 'Activo' : 'Inactivo'}</td>
            <td>
              <span className="flex gap-1">
                <Boton
                  variante="secundario"
                  aria-label={`Subir ${i.nombre}`}
                  disabled={pos === 0}
                  onClick={() => void mover(tipo, i, -1)}
                >
                  ↑
                </Boton>
                <Boton
                  variante="secundario"
                  aria-label={`Bajar ${i.nombre}`}
                  disabled={pos === lista.length - 1}
                  onClick={() => void mover(tipo, i, 1)}
                >
                  ↓
                </Boton>
              </span>
            </td>
            <td>
              <Boton
                variante="secundario"
                aria-label={`${i.activo === 1 ? 'Desactivar' : 'Activar'} ${i.nombre}`}
                onClick={() => {
                  reenviar(i, { activo: i.activo !== 1 });
                }}
              >
                {i.activo === 1 ? 'Desactivar' : 'Activar'}
              </Boton>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <div className="flex flex-col gap-6">
      <h2 className="text-2xl font-bold text-ink-950">Configuración</h2>
      <Tarjeta titulo="Familia">
        <SelectCorto
          etiqueta="Familia que se configura"
          opciones={FAMILIAS.map((f) => ({ valor: f, etiqueta: et(f) }))}
          value={familia}
          onChange={(e) => {
            setFamilia(e.target.value);
          }}
        />
      </Tarjeta>
      {cat.isPending ? (
        <TextoCargando texto="Cargando catálogos…" />
      ) : cat.isError ? (
        <p className="text-base text-ink-700">No se pudo cargar. Se necesita conexión.</p>
      ) : (
        <>
          <Tarjeta titulo="Clases y eficiencia por defecto">
            <table className="w-full text-left text-base">
              <caption className="sr-only">Clases</caption>
              <thead>
                <tr>
                  <th scope="col">Clase</th>
                  <th scope="col">Eficiencia por defecto (%)</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Acción</th>
                </tr>
              </thead>
              <tbody>
                {deFamilia('clase').map((i) => {
                  const texto = eficiencias[i.id] ?? (i.valor == null ? '' : String(i.valor));
                  const n = numeroDeTexto(texto, 'kg');
                  return (
                    <tr key={i.id}>
                      <td>{i.nombre}</td>
                      <td>
                        <CampoNumerico
                          etiqueta={`Eficiencia de ${i.nombre}`}
                          etiquetaOculta
                          tipo="kg"
                          value={texto}
                          onValor={(t) => {
                            setEficiencias((v) => ({ ...v, [i.id]: t }));
                          }}
                        />
                      </td>
                      <td>{i.activo === 1 ? 'Activa' : 'Inactiva'}</td>
                      <td className="flex flex-wrap gap-2">
                        <Boton
                          variante="secundario"
                          aria-label={`Guardar eficiencia de ${i.nombre}`}
                          disabled={!(n > 0 && n <= 100) || n === i.valor}
                          onClick={() => {
                            reenviar(i, { valor: n });
                          }}
                        >
                          Guardar
                        </Boton>
                        <Boton
                          variante="secundario"
                          aria-label={`${i.activo === 1 ? 'Desactivar' : 'Activar'} ${i.nombre}`}
                          onClick={() => {
                            reenviar(i, { activo: i.activo !== 1 });
                          }}
                        >
                          {i.activo === 1 ? 'Desactivar' : 'Activar'}
                        </Boton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Tarjeta>
          <Tarjeta titulo="Materiales de la carga">{tabla('material', 'Material (kg)')}</Tarjeta>
          <Tarjeta titulo="Consumibles">{tabla('consumible', 'Consumible (unidades)')}</Tarjeta>
          <Tarjeta titulo={`Agregar a ${et(familia)}`}>
            <form onSubmit={agregar} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <SelectCorto
                etiqueta="Tipo"
                opciones={[
                  { valor: 'material', etiqueta: 'Material (kg)' },
                  { valor: 'consumible', etiqueta: 'Consumible (unidades)' },
                  { valor: 'clase', etiqueta: 'Clase' },
                ]}
                value={nuevo.tipo}
                onChange={(e) => {
                  setNuevo({ ...nuevo, tipo: e.target.value });
                }}
              />
              <Campo
                etiqueta="Nombre"
                maxLength={120}
                value={nuevo.nombre}
                onChange={(e) => {
                  setNuevo({ ...nuevo, nombre: e.target.value });
                }}
              />
              {nuevo.tipo === 'clase' && (
                <CampoNumerico
                  etiqueta="Eficiencia por defecto (%)"
                  tipo="kg"
                  value={nuevo.valor}
                  onValor={(t) => {
                    setNuevo({ ...nuevo, valor: t });
                  }}
                />
              )}
              <div className="flex items-end">
                <Boton
                  type="submit"
                  disabled={claveDeNombre(nuevo.nombre) === ''}
                  cargando={guardar.isPending}
                >
                  Agregar
                </Boton>
              </div>
            </form>
          </Tarjeta>
          <Tarjeta titulo="Costo de producción por kg">
            <table className="w-full text-left text-base">
              <caption className="sr-only">Costos por kg</caption>
              <thead>
                <tr>
                  <th scope="col">Clase</th>
                  <th scope="col">Costo por kg</th>
                  <th scope="col">Vigente desde</th>
                </tr>
              </thead>
              <tbody>
                {(costos.data ?? [])
                  .filter((x) => x.familia === familia)
                  .map((x) => (
                    <tr key={x.id}>
                      <td>{et(x.clase)}</td>
                      <td className="cifras">{formatearCantidad(x.costo_kg)}</td>
                      <td className="cifras">{x.vigente_desde}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <form
              className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4"
              onSubmit={(e) => {
                e.preventDefault();
                const n = numeroDeTexto(c.costo, 'kg');
                if (c.clase === '' || !(n > 0)) return;
                costo.mutate({ familia, clase: c.clase, costo_kg: n, vigente_desde: c.desde });
                setC({ ...c, costo: '' });
              }}
            >
              <SelectCorto
                etiqueta="Clase del costo"
                textoVacio="Elija la clase"
                opciones={deFamilia('clase')
                  .filter((i) => i.activo === 1)
                  .map((i) => ({ valor: i.clave, etiqueta: i.nombre }))}
                value={c.clase}
                onChange={(e) => {
                  setC({ ...c, clase: e.target.value });
                }}
              />
              <CampoNumerico
                etiqueta="Costo por kg"
                tipo="kg"
                value={c.costo}
                onValor={(t) => {
                  setC({ ...c, costo: t });
                }}
              />
              <Campo
                etiqueta="Vigente desde"
                type="date"
                value={c.desde}
                onChange={(e) => {
                  setC({ ...c, desde: e.target.value });
                }}
              />
              <div className="flex items-end">
                <Boton
                  type="submit"
                  disabled={c.clase === '' || !(numeroDeTexto(c.costo, 'kg') > 0)}
                  cargando={costo.isPending}
                >
                  Guardar costo
                </Boton>
              </div>
            </form>
          </Tarjeta>
        </>
      )}
      <SeccionEtapas />
    </div>
  );
}
