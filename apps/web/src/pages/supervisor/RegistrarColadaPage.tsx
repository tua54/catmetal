import {
  ahoraIso,
  calcularColada,
  EFICIENCIA_PLAUSIBLE_MAX_PCT,
  EFICIENCIA_PLAUSIBLE_MIN_PCT,
  esFamiliaMaterial,
  etiquetaDeFamilia,
  formatearCantidad,
  parsearCantidad,
  redondear,
  registrarColadaSchema,
  uuidv7,
  type FamiliaMaterial,
} from '@catmetal/shared';
import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useSincronizacion } from '../../app/contexto-sincronizacion';
import { useSesion } from '../../auth';
import {
  Aviso,
  Boton,
  Campo,
  EnlaceBoton,
  EstadoVacio,
  SelectCorto,
  Tarjeta,
  TextoCargando,
  useAvisos,
} from '../../components/ui';
import { registrarColadaLocal } from '../../datos/outbox-planta';
import { OPCIONES_FAMILIA } from '../../features/logistica/etiquetas';
import { useTableroPlanta } from '../../sync/use-tablero-planta';

/** `AAAA-MM-DDThh:mm` en hora local del dispositivo (el valor de un `datetime-local`). */
function ahoraLocalParaCampo(ahora: Date = new Date()): string {
  const local = new Date(ahora.getTime() - ahora.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

/** Kilogramos escritos con coma o punto; vacío = 0; `null` si no es un número válido. */
function leerKg(texto: string): number | null {
  const limpio = texto.trim();
  if (limpio === '') {
    return 0;
  }
  const valor = parsearCantidad(limpio);
  return valor === null || valor < 0 ? null : valor;
}

const kg = (valor: number) => `${formatearCantidad(redondear(valor, 3))} kg`;

/**
 * `/supervisor/coladas/nueva` (v2.2, ADR 0045): registra una colada —carga al horno con chatarra,
 * retorno y aleaciones— y las órdenes que se vaciaron en ella con sus piezas. Funciona sin conexión
 * (outbox, `colada.registrar`). Muestra al instante el peso bruto, el neto, la eficiencia y el
 * retorno; el servidor valida la familia, el peso del producto y que el neto no supere el bruto.
 */
export function RegistrarColadaPage() {
  const navegar = useNavigate();
  const avisos = useAvisos();
  const userId = useSesion((estado) => estado.usuario?.id ?? null);
  const { cambioLocal } = useSincronizacion();
  const vista = useTableroPlanta(userId);
  const [fechaHora, setFechaHora] = useState(() => ahoraLocalParaCampo());
  const [familia, setFamilia] = useState<string>('');
  const [chatarra, setChatarra] = useState('');
  const [retorno, setRetorno] = useState('');
  const [aleaciones, setAleaciones] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [piezas, setPiezas] = useState<Record<string, string>>({});
  const [errores, setErrores] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);

  const familiaElegida: FamiliaMaterial | null = esFamiliaMaterial(familia) ? familia : null;
  const ordenes = useMemo(() => vista.tablero?.ordenes ?? [], [vista.tablero]);
  const deLaFamilia = useMemo(
    () =>
      familiaElegida === null
        ? []
        : ordenes.filter(
            (o) =>
              o.estado === 'abierta' &&
              o.ruta.split(',').includes('fundicion') &&
              o.producto_familia === familiaElegida,
          ),
    [ordenes, familiaElegida],
  );
  const elegibles = deLaFamilia.filter((o) => o.producto_peso_kg !== null);
  const sinPeso = deLaFamilia.length - elegibles.length;
  const texto = busqueda.trim().toLowerCase();
  const visibles = elegibles
    .filter(
      (o) =>
        texto === '' ||
        o.codigo.toLowerCase().includes(texto) ||
        o.producto_codigo.toLowerCase().includes(texto) ||
        (piezas[o.id] ?? '') !== '',
    )
    .slice(0, 60);

  // Vista previa con lo escrito (las piezas vacías o en 0 no se vacían en esta colada).
  const lecturaChatarra = leerKg(chatarra);
  const lecturaRetorno = leerKg(retorno);
  const lecturaAleaciones = leerKg(aleaciones);
  const seleccion = elegibles
    .map((o) => ({ orden: o, piezas: Number(piezas[o.id]?.trim() ?? '') }))
    .filter((s) => Number.isInteger(s.piezas) && s.piezas > 0);
  const calculo = calcularColada(
    lecturaChatarra ?? 0,
    lecturaRetorno ?? 0,
    lecturaAleaciones ?? 0,
    seleccion.map((s) => ({
      order_id: s.orden.id,
      piezas: s.piezas,
      peso_kg: s.orden.producto_peso_kg ?? 0,
    })),
  );

  async function guardar(evento: FormEvent) {
    evento.preventDefault();
    if (userId === null) {
      return;
    }
    const problemas: string[] = [];
    if (familiaElegida === null) {
      problemas.push('Elija la familia de material de la colada.');
    }
    if (lecturaChatarra === null || lecturaRetorno === null || lecturaAleaciones === null) {
      problemas.push('Los kilogramos deben ser números (use coma o punto).');
    }
    const invalidas = elegibles.filter((o) => {
      const t = (piezas[o.id] ?? '').trim();
      return t !== '' && !/^\d{1,9}$/.test(t);
    });
    if (invalidas.length > 0) {
      problemas.push('Las piezas de cada orden deben ser un número entero.');
    }
    if (problemas.length > 0) {
      setErrores(problemas);
      return;
    }
    const candidato = {
      id: uuidv7(),
      fecha_hora: new Date(fechaHora).toISOString(),
      familia: familiaElegida,
      chatarra_kg: lecturaChatarra ?? 0,
      retorno_kg: lecturaRetorno ?? 0,
      aleaciones_kg: lecturaAleaciones ?? 0,
      ordenes: seleccion.map((s) => ({ id: uuidv7(), order_id: s.orden.id, piezas: s.piezas })),
      client_created_at: ahoraIso(),
    };
    const resultado = registrarColadaSchema.safeParse(candidato);
    if (!resultado.success) {
      setErrores([...new Set(resultado.error.issues.map((i) => i.message))]);
      return;
    }
    if (calculo.excede) {
      setErrores([
        `El peso neto (${kg(calculo.neto_kg)}) supera el bruto (${kg(calculo.bruto_kg)}). Revise los kilogramos y las piezas.`,
      ]);
      return;
    }
    setErrores([]);
    setEnviando(true);
    try {
      await registrarColadaLocal(userId, resultado.data);
      cambioLocal();
      avisos.mostrar({
        tono: 'exito',
        titulo: 'Colada guardada',
        mensaje: `${etiquetaDeFamilia(resultado.data.familia)} · bruto ${kg(calculo.bruto_kg)}. Quedó guardada en esta tablet y se enviará cuando haya conexión.`,
      });
      void navegar('/supervisor');
    } catch {
      setEnviando(false);
      setErrores(['No se pudo guardar en esta tablet. Intente de nuevo.']);
    }
  }

  if (vista.cargando) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-bold text-ink-950">Registrar colada</h1>
        <TextoCargando texto="Cargando el tablero…" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">Registrar colada</h1>
      <p className="text-base text-ink-700">
        Funciona sin conexión: la colada se guarda en esta tablet y se envía sola. Una colada es de
        una sola familia de material y solo admite órdenes de esa familia.
      </p>
      {vista.tablero === null && (
        <Tarjeta>
          <EstadoVacio
            nivelTitulo={2}
            titulo="Aún no se ha descargado el tablero"
            texto="Con conexión, abra el tablero de planta para descargar las órdenes. Sin ellas no se puede elegir qué se vació."
            accion={<EnlaceBoton to="/supervisor">Ir al tablero</EnlaceBoton>}
          />
        </Tarjeta>
      )}
      {vista.tablero !== null && (
        <form noValidate onSubmit={(evento) => void guardar(evento)}>
          <Tarjeta titulo="Carga al horno" acento>
            <div className="flex flex-col gap-5">
              <div className="grid gap-5 md:grid-cols-2">
                <Campo
                  etiqueta="Fecha y hora de la colada"
                  requerido
                  type="datetime-local"
                  value={fechaHora}
                  onChange={(evento) => setFechaHora(evento.target.value)}
                />
                <SelectCorto
                  etiqueta="Familia de material"
                  requerido
                  opciones={OPCIONES_FAMILIA.map((o) => ({ valor: o.valor, etiqueta: o.etiqueta }))}
                  textoVacio="Seleccione…"
                  value={familia}
                  onChange={(evento) => setFamilia(evento.target.value)}
                />
              </div>
              <div className="grid gap-5 md:grid-cols-3">
                <Campo
                  etiqueta="Chatarra"
                  numerico
                  sufijo="kg"
                  value={chatarra}
                  onChange={(evento) => setChatarra(evento.target.value)}
                />
                <Campo
                  etiqueta="Retorno"
                  numerico
                  sufijo="kg"
                  value={retorno}
                  onChange={(evento) => setRetorno(evento.target.value)}
                />
                <Campo
                  etiqueta="Aleaciones"
                  numerico
                  sufijo="kg"
                  value={aleaciones}
                  onChange={(evento) => setAleaciones(evento.target.value)}
                />
              </div>
              <p className="text-base text-ink-700">
                Peso bruto (chatarra + retorno + aleaciones):{' '}
                <strong className="cifras text-ink-950">{kg(calculo.bruto_kg)}</strong>
              </p>
            </div>
          </Tarjeta>

          <div className="mt-6">
            <Tarjeta titulo="Órdenes vaciadas en esta colada">
              {familiaElegida === null ? (
                <p className="text-base text-ink-700">
                  Elija la familia para ver las órdenes que se pueden vaciar.
                </p>
              ) : (
                <div className="flex flex-col gap-4">
                  {sinPeso > 0 && (
                    <Aviso tono="advertencia" titulo="Órdenes sin peso">
                      {String(sinPeso)} orden{sinPeso === 1 ? '' : 'es'} de esta familia no se puede
                      vaciar en una colada porque su producto no tiene peso. Avise al coordinador.
                    </Aviso>
                  )}
                  {elegibles.length === 0 ? (
                    <p className="text-base text-ink-700">
                      No hay órdenes abiertas de {etiquetaDeFamilia(familiaElegida)} con fundición
                      en su ruta.
                    </p>
                  ) : (
                    <>
                      <Campo
                        etiqueta="Buscar orden"
                        type="search"
                        autoComplete="off"
                        ayuda={`${String(elegibles.length)} órdenes abiertas de ${etiquetaDeFamilia(familiaElegida)}. Escriba las piezas vaciadas en cada una.`}
                        value={busqueda}
                        onChange={(evento) => setBusqueda(evento.target.value)}
                      />
                      <ul aria-label="Órdenes" className="flex flex-col divide-y divide-line-200">
                        {visibles.map((o) => (
                          <li
                            key={o.id}
                            className="grid items-end gap-3 py-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
                          >
                            <div className="min-w-0">
                              <p className="text-base font-semibold text-ink-950">
                                <span className="cifras">{o.codigo}</span> · {o.producto_codigo}
                              </p>
                              <p className="cifras text-[0.9375rem] text-ink-500">
                                {formatearCantidad(o.producto_peso_kg ?? 0)} kg por pieza ·{' '}
                                {String(o.cantidad)} piezas pedidas
                              </p>
                            </div>
                            <Campo
                              etiqueta={`Piezas · ${o.codigo}`}
                              numerico
                              sufijo="piezas"
                              value={piezas[o.id] ?? ''}
                              onChange={(evento) =>
                                setPiezas((previo) => ({ ...previo, [o.id]: evento.target.value }))
                              }
                            />
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}
            </Tarjeta>
          </div>

          <div className="mt-6">
            <Tarjeta titulo="Resultado">
              <dl className="grid gap-3 text-base sm:grid-cols-4">
                <div>
                  <dt className="text-ink-500">Bruto</dt>
                  <dd className="cifras font-bold text-ink-950">{kg(calculo.bruto_kg)}</dd>
                </div>
                <div>
                  <dt className="text-ink-500">Neto de las piezas</dt>
                  <dd className="cifras font-bold text-ink-950">{kg(calculo.neto_kg)}</dd>
                </div>
                <div>
                  <dt className="text-ink-500">Eficiencia</dt>
                  <dd className="cifras font-bold text-ink-950">
                    {calculo.eficiencia_pct === null || calculo.neto_kg === 0
                      ? 'Sin datos'
                      : `${formatearCantidad(redondear(calculo.eficiencia_pct, 1))} %`}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-500">Retorno y alimentaciones</dt>
                  <dd className="cifras font-bold text-ink-950">{kg(calculo.diferencia_kg)}</dd>
                </div>
              </dl>
              {calculo.fuera_de_rango && (
                <div className="mt-4">
                  <Aviso tono="advertencia" titulo="Eficiencia poco común">
                    La eficiencia queda fuera de {String(EFICIENCIA_PLAUSIBLE_MIN_PCT)} % a{' '}
                    {String(EFICIENCIA_PLAUSIBLE_MAX_PCT)} %. Puede guardarla, pero revise los pesos
                    por si hay un error de pesaje.
                  </Aviso>
                </div>
              )}
              {calculo.excede && (
                <div className="mt-4">
                  <Aviso tono="error" titulo="El neto supera al bruto">
                    El peso de las piezas no puede ser mayor que lo cargado al horno. Revise los
                    kilogramos y las piezas.
                  </Aviso>
                </div>
              )}
            </Tarjeta>
          </div>

          {errores.length > 0 && (
            <div className="mt-6">
              <Aviso tono="error" anunciar titulo="Revise la colada">
                <ul className="list-disc pl-5">
                  {errores.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              </Aviso>
            </div>
          )}
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <EnlaceBoton to="/supervisor">Cancelar</EnlaceBoton>
            <Boton type="submit" tamano="grande" cargando={enviando} textoCargando="Guardando…">
              Guardar colada
            </Boton>
          </div>
        </form>
      )}
    </div>
  );
}
