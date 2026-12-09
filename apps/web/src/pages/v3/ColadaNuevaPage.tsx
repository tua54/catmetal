import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useSincronizacion } from '../../app/contexto-sincronizacion';
import { useSesion } from '../../auth';
import {
  Aviso,
  Boton,
  CampoNumerico,
  DialogoConfirmacion,
  SelectCorto,
  Tarjeta,
  useAvisos,
} from '../../components/ui';
import { registrarColada3Local } from '../../datos/outbox-planta';
import {
  CARGA_VACIA,
  cargasDeValores,
  erroresDeCarga,
  hayCarga,
  type ValoresCarga,
} from '../../features/coladas/carga';
import { SeccionCarga } from '../../features/coladas/SeccionCarga';
import { apiV3 } from '../../features/v3/api';
import { numeroDeTexto, validarNumero } from '../../lib/numero';

/** Nueva colada v3: cuba, familia, clase, cargas y piezas buenas/malas por producto. Sin conexión (outbox). */
export function ColadaNuevaPage() {
  const avisos = useAvisos();
  const navegar = useNavigate();
  const [params] = useSearchParams();
  const { cambioLocal } = useSincronizacion();
  const userId = useSesion((e) => e.usuario?.id ?? null);
  const cat = useQuery({
    queryKey: ['v3', 'catalogos'],
    queryFn: apiV3.catalogos,
    staleTime: 3_600_000,
  });
  const pend = useQuery({
    queryKey: ['v3', 'consolidado'],
    queryFn: apiV3.consolidado,
    staleTime: 600_000,
  });
  const [cuba, setCuba] = useState('');
  const [familia, setFamilia] = useState(params.get('familia') ?? '');
  const [clase, setClase] = useState('');
  const [sinter, setSinter] = useState(false);
  const [carga, setCarga] = useState<ValoresCarga>(CARGA_VACIA);
  const [familiaPendiente, setFamiliaPendiente] = useState<string | null>(null);
  const [piezas, setPiezas] = useState<Record<string, { buenas: string; malas: string }>>({});
  const [errores, setErrores] = useState<string[]>([]);
  const items = cat.data?.filter((i) => i.activo === 1) ?? [];
  const op = (tipo: string, fam?: string) =>
    items
      .filter(
        (i) => i.tipo === tipo && (fam === undefined || i.familia === null || i.familia === fam),
      )
      .map((i) => ({ valor: i.clave, etiqueta: i.nombre }));
  const productos = (pend.data ?? []).filter((p) => p.clase === clase);

  const cambiarFamilia = (nueva: string) => {
    setFamilia(nueva);
    setClase('');
    setCarga(CARGA_VACIA);
  };

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    const renglones = productos
      .map((p) => ({
        product_id: p.product_id,
        buenas: numeroDeTexto(piezas[p.product_id]?.buenas ?? '', 'entero'),
        malas: numeroDeTexto(piezas[p.product_id]?.malas ?? '', 'entero'),
      }))
      .filter((r) => r.buenas + r.malas > 0);
    const faltas: string[] = [];
    if (cuba === '' || familia === '' || clase === '') faltas.push('Elija cuba, familia y clase.');
    if (renglones.length === 0) faltas.push('Registre piezas de al menos un producto.');
    const cargas = cargasDeValores(carga, items, familia);
    if (!cargas.some((c) => c.tipo === 'material'))
      faltas.push('Indique los kilogramos de al menos un material.');
    faltas.push(...erroresDeCarga(carga));
    const malasPiezas = Object.values(piezas).some(
      (v) => !validarNumero(v.buenas, 'entero').ok || !validarNumero(v.malas, 'entero').ok,
    );
    if (malasPiezas) faltas.push('Corrija las piezas: solo números enteros.');
    setErrores(faltas);
    if (faltas.length > 0 || userId === null) return;
    await registrarColada3Local(userId, {
      cuba,
      familia: familia as 'gris',
      clase,
      sinterizacion: sinter,
      cargas,
      renglones,
    });
    cambioLocal();
    avisos.mostrar({
      tono: 'exito',
      titulo: 'Colada guardada',
      mensaje: 'Se enviará cuando haya conexión.',
    });
    void navegar('/supervisor');
  };
  return (
    <form onSubmit={(e) => void guardar(e)} className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">Nueva colada</h1>
      <Tarjeta titulo="Datos de la colada">
        <div className="grid gap-3 md:grid-cols-3">
          <SelectCorto
            etiqueta="Cuba"
            textoVacio="Seleccione…"
            opciones={op('cuba')}
            value={cuba}
            onChange={(e) => setCuba(e.target.value)}
          />
          <SelectCorto
            etiqueta="Familia"
            textoVacio="Seleccione…"
            opciones={op('familia')}
            value={familia}
            onChange={(e) => {
              const nueva = e.target.value;
              if (hayCarga(carga) && nueva !== familia) setFamiliaPendiente(nueva);
              else cambiarFamilia(nueva);
            }}
          />
          <SelectCorto
            etiqueta="Clase"
            textoVacio="Seleccione…"
            opciones={op('clase', familia)}
            value={clase}
            onChange={(e) => setClase(e.target.value)}
          />
        </div>
        <label className="mt-3 flex items-center gap-2 text-base">
          <input type="checkbox" checked={sinter} onChange={(e) => setSinter(e.target.checked)} />{' '}
          Con sinterización
        </label>
      </Tarjeta>
      <SeccionCarga catalogo={items} familia={familia} valores={carga} onCambio={setCarga} />
      <Tarjeta titulo="Qué se produjo">
        {clase === '' ? (
          <p className="text-base text-ink-700">
            Elija la clase para ver los productos pendientes.
          </p>
        ) : productos.length === 0 ? (
          <p className="text-base text-ink-700">No hay productos pendientes de esta clase.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line-200">
            {productos.map((p) => (
              <li
                key={p.product_id}
                className="grid items-end gap-3 py-3 md:grid-cols-[2fr_1fr_1fr]"
              >
                <span className="text-base">
                  <span className="cifras font-semibold">{p.codigo}</span> · {p.pendientes}{' '}
                  pendientes
                </span>
                <CampoNumerico
                  etiqueta={`Buenas · ${p.codigo}`}
                  tipo="entero"
                  value={piezas[p.product_id]?.buenas ?? ''}
                  onValor={(t) =>
                    setPiezas((x) => ({
                      ...x,
                      [p.product_id]: {
                        buenas: t,
                        malas: x[p.product_id]?.malas ?? '',
                      },
                    }))
                  }
                />
                <CampoNumerico
                  etiqueta={`Malas · ${p.codigo}`}
                  tipo="entero"
                  value={piezas[p.product_id]?.malas ?? ''}
                  onValor={(t) =>
                    setPiezas((x) => ({
                      ...x,
                      [p.product_id]: {
                        malas: t,
                        buenas: x[p.product_id]?.buenas ?? '',
                      },
                    }))
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </Tarjeta>
      {errores.length > 0 && (
        <Aviso tono="error" anunciar titulo="Revise la colada">
          <ul className="list-disc pl-5">
            {errores.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </Aviso>
      )}
      <div className="flex justify-end">
        <Boton type="submit" tamano="grande">
          Guardar colada
        </Boton>
      </div>
      <DialogoConfirmacion
        abierto={familiaPendiente !== null}
        titulo="¿Cambiar de familia?"
        descripcion="Ya escribió kilogramos o unidades. Al cambiar de familia se borra la carga escrita."
        textoConfirmar="Cambiar y limpiar"
        tono="peligro"
        alConfirmar={() => {
          cambiarFamilia(familiaPendiente ?? '');
          setFamiliaPendiente(null);
        }}
        alCancelar={() => setFamiliaPendiente(null)}
      />
    </form>
  );
}
