import {
  crearProductoSchema,
  esFamiliaMaterial,
  etiquetaDeFamilia,
  familiaDeMaterial,
  formatearCantidad,
  parsearCantidad,
  type CrearProducto,
  type EditarProducto,
  type Producto,
} from '@catmetal/shared';
import { useState, type FormEvent } from 'react';
import { Campo, SelectCorto } from '../../components/ui';
import { DialogoFormulario } from '../admin/DialogoFormulario';
import { campoDuplicado, erroresDeCampo, esCodigo, mensajeDeError } from '../admin/errores';
import { OPCIONES_FAMILIA, OPCIONES_RUTA } from './etiquetas';

export const MENSAJE_PRODUCTO_DUPLICADO = 'Ya existe un producto con ese código.';
const MENSAJE_PESO = 'El peso debe ser un número.';

type Campos =
  'codigo' | 'cliente' | 'descripcion' | 'material' | 'peso_kg' | 'ruta_habitual' | 'familia';
type Errores = Partial<Record<Campos, string>>;

export interface PropsDialogoProducto {
  /** `null`: crear. Con un producto: editar (solo se envía lo que cambió, con su versión). */
  producto: Producto | null;
  /** Guarda en el servidor; lanza el error de la API si falla. */
  alGuardar: (datos: CrearProducto | Omit<EditarProducto, 'version'>) => Promise<void>;
  /** El servidor respondió 409 por versión: la pantalla cierra, avisa y recarga. */
  alConflictoDeVersion: () => void;
  alCancelar: () => void;
}

/**
 * Crear o editar un producto (`POST` / `PATCH /products`). Se valida con los esquemas de shared; un
 * código repetido (409 con campo) se marca en su campo y un 409 sin campo en edición es un
 * conflicto de versión: alguien más cambió el producto. Los cambios no alteran las órdenes ya
 * creadas (la orden guarda su propia copia del producto).
 */
export function DialogoProducto({
  producto,
  alGuardar,
  alConflictoDeVersion,
  alCancelar,
}: PropsDialogoProducto) {
  const [codigo, setCodigo] = useState(producto?.codigo ?? '');
  const [cliente, setCliente] = useState(producto?.cliente ?? '');
  const [descripcion, setDescripcion] = useState(producto?.descripcion ?? '');
  const [material, setMaterial] = useState(producto?.material ?? '');
  const [peso, setPeso] = useState(
    producto?.peso_kg == null ? '' : formatearCantidad(producto.peso_kg),
  );
  const [ruta, setRuta] = useState<string>(producto?.ruta_habitual ?? '');
  const [familia, setFamilia] = useState<string>(producto?.familia ?? '');
  const [errores, setErrores] = useState<Errores>({});
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErrores({});
    setErrorGeneral(null);
    const pesoTexto = peso.trim();
    const pesoLeido = pesoTexto === '' ? null : parsearCantidad(pesoTexto);
    const errorPeso = pesoTexto !== '' && pesoLeido === null ? MENSAJE_PESO : undefined;
    const resultado = crearProductoSchema.safeParse({
      codigo,
      cliente,
      descripcion,
      material,
      peso_kg: pesoLeido,
      ruta_habitual: ruta === '' ? null : ruta,
      // v2.2 (ADR 0046): vacío al crear = el servidor la deduce del material.
      ...(familia === '' ? {} : { familia }),
    });
    const nuevos: Errores = {};
    if (!resultado.success) {
      for (const problema of resultado.error.issues) {
        const campo = String(problema.path[0]) as Campos;
        nuevos[campo] ??= problema.message;
      }
    }
    if (errorPeso !== undefined) {
      nuevos.peso_kg = errorPeso;
    }
    if (!resultado.success || errorPeso !== undefined) {
      setErrores(nuevos);
      return;
    }
    const datos = resultado.data;
    let envio: CrearProducto | Omit<EditarProducto, 'version'> = datos;
    if (producto !== null) {
      const cambios: Omit<EditarProducto, 'version'> = {
        ...(datos.cliente === producto.cliente ? {} : { cliente: datos.cliente }),
        ...(datos.descripcion === producto.descripcion ? {} : { descripcion: datos.descripcion }),
        ...(datos.material === producto.material ? {} : { material: datos.material }),
        ...(datos.peso_kg === producto.peso_kg ? {} : { peso_kg: datos.peso_kg }),
        ...(datos.ruta_habitual === producto.ruta_habitual
          ? {}
          : { ruta_habitual: datos.ruta_habitual }),
        ...((datos.familia ?? null) === producto.familia ? {} : { familia: datos.familia ?? null }),
      };
      if (Object.keys(cambios).length === 0) {
        // Sin cambios: nada que enviar (el servidor exige al menos un campo).
        alCancelar();
        return;
      }
      envio = cambios;
    }
    setEnviando(true);
    try {
      await alGuardar(envio);
    } catch (error) {
      setEnviando(false);
      if (esCodigo(error, 'CODIGO_DUPLICADO') || campoDuplicado(error) === 'codigo') {
        setErrores({ codigo: MENSAJE_PRODUCTO_DUPLICADO });
      } else if (producto !== null && esCodigo(error, 'CONFLICTO')) {
        alConflictoDeVersion();
      } else {
        const porCampo = erroresDeCampo(error);
        if (Object.keys(porCampo).length > 0) {
          setErrores(porCampo);
        } else {
          setErrorGeneral(mensajeDeError(error, true));
        }
      }
    }
  }

  return (
    <DialogoFormulario
      titulo={producto === null ? 'Crear producto' : 'Editar producto'}
      descripcion="Los cambios del producto no alteran las órdenes ya creadas: cada orden guarda su propia copia."
      textoConfirmar="Guardar"
      enviando={enviando}
      error={errorGeneral}
      alEnviar={(evento) => void enviar(evento)}
      alCancelar={alCancelar}
    >
      <Campo
        etiqueta="Código"
        requerido
        autoComplete="off"
        value={codigo}
        error={errores.codigo}
        // v3.5 (I8): el código no se edita; si está mal, se desactiva el producto y se crea otro.
        readOnly={producto !== null}
        ayuda={
          producto !== null
            ? 'El código no se puede cambiar. Si está mal, desactive el producto y cree otro.'
            : undefined
        }
        onChange={(evento) => setCodigo(evento.target.value)}
      />
      <Campo
        etiqueta="Cliente"
        requerido
        autoComplete="off"
        value={cliente}
        error={errores.cliente}
        onChange={(evento) => setCliente(evento.target.value)}
      />
      <Campo
        etiqueta="Descripción"
        requerido
        autoComplete="off"
        value={descripcion}
        error={errores.descripcion}
        onChange={(evento) => setDescripcion(evento.target.value)}
      />
      <Campo
        etiqueta="Material"
        requerido
        autoComplete="off"
        value={material}
        error={errores.material}
        onChange={(evento) => setMaterial(evento.target.value)}
      />
      <Campo
        etiqueta="Peso (kg)"
        numerico
        sufijo="kg"
        ayuda="Opcional. Escriba el peso de una pieza; admite coma o punto decimal."
        value={peso}
        error={errores.peso_kg}
        onChange={(evento) => setPeso(evento.target.value)}
      />
      <SelectCorto
        etiqueta="Ruta habitual"
        ayuda="Solo es una sugerencia: en cada orden el coordinador elige la ruta."
        opciones={OPCIONES_RUTA.map((o) => ({ valor: o.valor, etiqueta: o.etiqueta }))}
        textoVacio="Sin ruta habitual"
        value={ruta}
        error={errores.ruta_habitual}
        onChange={(evento) => setRuta(evento.target.value)}
      />
      <SelectCorto
        etiqueta="Familia de material"
        ayuda={
          familiaDeMaterial(material) === null
            ? 'No se reconoce el material: elija la familia. Una colada solo admite órdenes de su familia.'
            : `Sugerida por el material: ${etiquetaDeFamilia(familiaDeMaterial(material))}. Si la deja vacía al crear, se asigna sola.`
        }
        opciones={OPCIONES_FAMILIA.map((o) => ({ valor: o.valor, etiqueta: o.etiqueta }))}
        textoVacio={producto === null ? 'Automática (según el material)' : 'Sin familia'}
        value={esFamiliaMaterial(familia) ? familia : ''}
        error={errores.familia}
        onChange={(evento) => setFamilia(evento.target.value)}
      />
    </DialogoFormulario>
  );
}
