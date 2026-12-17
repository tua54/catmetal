import { uuidv7 } from '@catmetal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import {
  AreaTexto,
  Boton,
  CampoNumerico,
  CapaModal,
  Tarjeta,
  TextoCargando,
  useAvisos,
} from '../../components/ui';
import { mensajeDeError } from '../../features/admin/errores';
import {
  apiV3,
  type PourDetalle,
  type RenglonPour,
  type TipoDecision,
} from '../../features/v3/api';
import { useEtiquetas } from '../../features/v3/useEtiquetas';
import { numeroDeTexto, validarNumero } from '../../lib/numero';

interface ConfigDecision {
  boton: string;
  titulo: string;
  /** El motivo es obligatorio salvo al aprobar y al recuperar (igual que el servidor). */
  motivo: boolean;
  tono: 'primario' | 'secundario';
  exito: string;
}

const DECISIONES: Record<TipoDecision, ConfigDecision> = {
  aprobar: {
    boton: 'Aprobar buenas',
    titulo: 'Aprobar piezas buenas',
    motivo: false,
    tono: 'primario',
    exito: 'Piezas aprobadas',
  },
  reproceso: {
    boton: 'A reproceso',
    titulo: 'Mandar piezas a reproceso',
    motivo: true,
    tono: 'secundario',
    exito: 'Piezas enviadas a reproceso',
  },
  rechazo: {
    boton: 'Rechazar',
    titulo: 'Rechazar piezas',
    motivo: true,
    tono: 'secundario',
    exito: 'Piezas rechazadas',
  },
  recuperar: {
    boton: 'Recuperar',
    titulo: 'Recuperar piezas de reproceso',
    motivo: false,
    tono: 'primario',
    exito: 'Piezas recuperadas y aprobadas',
  },
  reproceso_a_rechazo: {
    boton: 'Pasar a rechazo',
    titulo: 'Pasar piezas de reproceso a rechazo',
    motivo: true,
    tono: 'secundario',
    exito: 'Piezas pasadas a rechazo',
  },
};

interface Objetivo {
  pour: PourDetalle;
  renglon: RenglonPour;
  tipo: TipoDecision;
}

const disponible = (r: RenglonPour, tipo: TipoDecision): number =>
  tipo === 'recuperar' || tipo === 'reproceso_a_rechazo'
    ? (r.en_reproceso ?? 0)
    : (r.pendientes ?? r.buenas);

/** Formulario de una decisión: piezas (≤ disponibles), y motivo si hace falta. */
function DialogoDecision({
  objetivo,
  cargando,
  alConfirmar,
  alCancelar,
}: {
  objetivo: Objetivo;
  cargando: boolean;
  alConfirmar: (piezas: number, motivo: string | undefined) => void;
  alCancelar: () => void;
}) {
  const et = useEtiquetas();
  const idTitulo = useId();
  const cfg = DECISIONES[objetivo.tipo];
  const max = disponible(objetivo.renglon, objetivo.tipo);
  const [piezas, setPiezas] = useState(String(max));
  const [motivo, setMotivo] = useState('');
  const [intento, setIntento] = useState(false);
  const n = numeroDeTexto(piezas, 'entero');
  const valido = validarNumero(piezas, 'entero');
  const errorPiezas =
    !valido.ok || n < 1
      ? 'Escriba cuántas piezas (al menos 1).'
      : n > max
        ? `No puede pasar de ${String(max)} piezas disponibles.`
        : undefined;
  const errorMotivo =
    cfg.motivo && motivo.trim().length < 3 ? 'El motivo es obligatorio.' : undefined;
  const r = objetivo.renglon;
  return (
    <CapaModal
      abierto
      alCerrar={alCancelar}
      idTitulo={idTitulo}
      className="flex max-h-[calc(100dvh-2rem)] w-full max-w-lg flex-col overflow-y-auto rounded-xl bg-white p-6 shadow-xl"
    >
      <h2 id={idTitulo} className="text-xl font-bold text-ink-950">
        {cfg.titulo}
      </h2>
      <p className="mt-2 text-base text-ink-700">
        <span className="cifras font-semibold">{r.codigo ?? r.producto_codigo}</span>
        {r.descripcion ? ` · ${r.descripcion}` : ''} · {String(max)} piezas disponibles
      </p>
      <form
        noValidate
        className="mt-4 flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          setIntento(true);
          if (errorPiezas !== undefined || errorMotivo !== undefined) {
            return;
          }
          alConfirmar(n, cfg.motivo ? motivo.trim() : undefined);
        }}
      >
        <CampoNumerico
          etiqueta="Piezas"
          tipo="entero"
          requerido
          value={piezas}
          onValor={setPiezas}
          error={intento ? errorPiezas : undefined}
          ayuda={`Hasta ${String(max)}.`}
        />
        {cfg.motivo && (
          <AreaTexto
            etiqueta="Motivo"
            requerido
            maxLength={500}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            error={intento ? errorMotivo : undefined}
          />
        )}
        <p className="text-sm text-ink-700">Clase: {et(objetivo.pour.clase)}</p>
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Boton variante="secundario" tamano="grande" onClick={alCancelar}>
            Cancelar
          </Boton>
          <Boton type="submit" tamano="grande" cargando={cargando} textoCargando="Guardando…">
            Confirmar
          </Boton>
        </div>
      </form>
    </CapaModal>
  );
}

function Resumen({ r }: { r: RenglonPour }) {
  return (
    <span className="text-sm text-ink-700">
      Buenas {String(r.buenas)} · Aprobadas {String(r.aprobadas ?? 0)} · En reproceso{' '}
      {String(r.en_reproceso ?? 0)} · Rechazadas {String(r.rechazadas ?? 0)} · Por decidir{' '}
      {String(r.pendientes ?? 0)}
    </span>
  );
}

function Nombre({ r }: { r: RenglonPour }) {
  return (
    <span className="flex flex-col">
      <span className="text-base">
        <span className="cifras font-semibold">
          {r.codigo ?? r.producto_codigo ?? r.product_id}
        </span>
        {r.descripcion ? ` · ${r.descripcion}` : ''}
      </span>
      <Resumen r={r} />
    </span>
  );
}

/** Aprobación del inventario por el coordinador: por renglón, aprobar, reproceso o rechazo (parcial). */
export function AprobacionColadasPage() {
  const et = useEtiquetas();
  const avisos = useAvisos();
  const cliente = useQueryClient();
  const [objetivo, setObjetivo] = useState<Objetivo | null>(null);
  const q = useQuery({
    queryKey: ['v3', 'pours', 'pendiente'],
    queryFn: () => apiV3.pours('pendiente'),
  });
  // Las coladas ya aprobadas pueden tener piezas en reproceso por recuperar o rechazar.
  const aprobadas = useQuery({
    queryKey: ['v3', 'pours', 'aprobada'],
    queryFn: () => apiV3.pours('aprobada'),
  });
  const decidir = useMutation({
    mutationFn: ({
      o,
      piezas,
      motivo,
    }: {
      o: Objetivo;
      piezas: number;
      motivo: string | undefined;
    }) =>
      apiV3.decidir(o.pour.id, [
        {
          id: uuidv7(),
          item_id: o.renglon.id,
          tipo: o.tipo,
          piezas,
          ...(motivo === undefined ? {} : { motivo }),
        },
      ]),
    onSuccess: (_r, { o }) => {
      setObjetivo(null);
      void cliente.invalidateQueries({ queryKey: ['v3'] });
      avisos.mostrar({ tono: 'exito', titulo: DECISIONES[o.tipo].exito });
    },
    onError: (e) =>
      avisos.mostrar({ tono: 'error', titulo: 'No se guardó', mensaje: mensajeDeError(e) }),
  });
  const pendientes = q.data ?? [];
  const conReproceso = (aprobadas.data ?? [])
    .map((p) => ({ p, rs: p.renglones.filter((r) => (r.en_reproceso ?? 0) > 0) }))
    .filter((x) => x.rs.length > 0);
  const abrir = (o: Objetivo) => setObjetivo(o);
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">Coladas por aprobar</h1>
      {q.isPending ? (
        <TextoCargando texto="Cargando…" />
      ) : q.isError ? (
        <p className="text-base text-ink-700">No se pudo cargar. Se necesita conexión.</p>
      ) : pendientes.length === 0 ? (
        <p className="text-base text-ink-700">No hay coladas pendientes de aprobación.</p>
      ) : (
        pendientes.map((p) => (
          <Tarjeta
            key={p.id}
            titulo={`Colada ${p.fecha} · N.º ${String(p.numero)} · ${et(p.clase)}`}
          >
            <ul className="flex flex-col divide-y divide-line-200">
              {p.renglones.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <Nombre r={r} />
                  {(r.pendientes ?? r.buenas) > 0 && (
                    <span className="flex flex-wrap gap-2">
                      {(['aprobar', 'reproceso', 'rechazo'] as const).map((t) => (
                        <Boton
                          key={t}
                          variante={DECISIONES[t].tono}
                          onClick={() => abrir({ pour: p, renglon: r, tipo: t })}
                        >
                          {DECISIONES[t].boton}
                        </Boton>
                      ))}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </Tarjeta>
        ))
      )}
      {conReproceso.length > 0 && (
        <>
          <h2 className="text-xl font-bold text-ink-950">Piezas en reproceso</h2>
          {conReproceso.map(({ p, rs }) => (
            <Tarjeta
              key={p.id}
              titulo={`Colada ${p.fecha} · N.º ${String(p.numero)} · ${et(p.clase)}`}
            >
              <ul className="flex flex-col divide-y divide-line-200">
                {rs.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <Nombre r={r} />
                    <span className="flex flex-wrap gap-2">
                      {(['recuperar', 'reproceso_a_rechazo'] as const).map((t) => (
                        <Boton
                          key={t}
                          variante={DECISIONES[t].tono}
                          onClick={() => abrir({ pour: p, renglon: r, tipo: t })}
                        >
                          {DECISIONES[t].boton}
                        </Boton>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </Tarjeta>
          ))}
        </>
      )}
      {objetivo !== null && (
        <DialogoDecision
          objetivo={objetivo}
          cargando={decidir.isPending}
          alConfirmar={(piezas, motivo) => decidir.mutate({ o: objetivo, piezas, motivo })}
          alCancelar={() => setObjetivo(null)}
        />
      )}
    </div>
  );
}
