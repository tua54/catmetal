import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useSincronizacion } from '../../app/contexto-sincronizacion';
import { useSesion } from '../../auth';
import { Aviso, Boton, Campo, SelectCorto, Tarjeta, useAvisos } from '../../components/ui';
import { registrarColada3Local } from '../../datos/outbox-planta';
import { apiV3 } from '../../features/v3/api';

/** Nueva colada v3: cuba, familia, clase, cargas y piezas buenas/malas por producto. Sin conexión (outbox). */
export function ColadaNuevaPage() {
  const avisos = useAvisos();
  const navegar = useNavigate();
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
  const [familia, setFamilia] = useState('');
  const [clase, setClase] = useState('');
  const [sinter, setSinter] = useState(false);
  const [material, setMaterial] = useState('');
  const [kg, setKg] = useState('');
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

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    const renglones = productos
      .map((p) => ({
        product_id: p.product_id,
        buenas: Number(piezas[p.product_id]?.buenas ?? 0),
        malas: Number(piezas[p.product_id]?.malas ?? 0),
      }))
      .filter((r) => r.buenas + r.malas > 0);
    const faltas: string[] = [];
    if (cuba === '' || familia === '' || clase === '') faltas.push('Elija cuba, familia y clase.');
    if (renglones.length === 0) faltas.push('Registre piezas de al menos un producto.');
    const kgNum = Number(kg.replace(',', '.'));
    if (material === '' || !(kgNum > 0))
      faltas.push('Indique el material cargado y sus kilogramos.');
    setErrores(faltas);
    if (faltas.length > 0 || userId === null) return;
    await registrarColada3Local(userId, {
      cuba,
      familia: familia as 'gris',
      clase,
      sinterizacion: sinter,
      cargas: [{ tipo: 'material', clave: material, cantidad: kgNum, unidad: 'kg' }],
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
              setFamilia(e.target.value);
              setClase('');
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
      <Tarjeta titulo="Carga (kg)">
        <div className="grid gap-3 md:grid-cols-2">
          <SelectCorto
            etiqueta="Material"
            textoVacio="Seleccione…"
            opciones={op('material')}
            value={material}
            onChange={(e) => setMaterial(e.target.value)}
          />
          <Campo
            etiqueta="Kilogramos"
            numerico
            sufijo="kg"
            value={kg}
            onChange={(e) => setKg(e.target.value)}
          />
        </div>
      </Tarjeta>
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
                <Campo
                  etiqueta={`Buenas · ${p.codigo}`}
                  numerico
                  value={piezas[p.product_id]?.buenas ?? ''}
                  onChange={(e) =>
                    setPiezas((x) => ({
                      ...x,
                      [p.product_id]: {
                        buenas: e.target.value,
                        malas: x[p.product_id]?.malas ?? '',
                      },
                    }))
                  }
                />
                <Campo
                  etiqueta={`Malas · ${p.codigo}`}
                  numerico
                  value={piezas[p.product_id]?.malas ?? ''}
                  onChange={(e) =>
                    setPiezas((x) => ({
                      ...x,
                      [p.product_id]: {
                        malas: e.target.value,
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
    </form>
  );
}
