import { ahoraIso, reportarEtapaSchema, uuidv7 } from '@catmetal/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useSincronizacion } from '../../app/contexto-sincronizacion';
import { Aviso, Boton, EnlaceBoton, Interruptor, Tarjeta, useAvisos } from '../../components/ui';
import { registrarEtapaLocal } from '../../datos/outbox-planta';
import type { OrdenTablero, SaldoTablero } from '../../features/produccion/etiquetas';

/**
 * Registrar la etapa de Ingeniería (v2.2, ADR 0048): inicio, avances que van marcando el plano, el
 * modelo y el molde, y el fin, que exige los tres. No cuenta piezas: al terminarla pasa la cantidad
 * completa de la orden a la siguiente etapa. Funciona sin conexión (outbox, `etapa.reportar`).
 */
export function RegistrarIngenieriaPage({
  userId,
  orden,
  saldo,
  vieja,
}: {
  userId: string;
  orden: OrdenTablero;
  saldo: SaldoTablero;
  vieja: boolean;
}) {
  const navegar = useNavigate();
  const avisos = useAvisos();
  const { cambioLocal } = useSincronizacion();
  const [plano, setPlano] = useState(false);
  const [modelo, setModelo] = useState(false);
  const [molde, setMolde] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const completo = plano && modelo && molde;

  async function registrar(tipo: 'inicio' | 'avance', fin: boolean) {
    setError(null);
    if (tipo === 'avance') {
      // Los mismos límites que aplicará el servidor (terminar exige los tres elementos).
      const resultado = reportarEtapaSchema.safeParse({
        id: uuidv7(),
        etapa: 'ingenieria',
        tipo,
        fin,
        plano,
        modelo,
        molde,
        client_created_at: ahoraIso(),
      });
      if (!resultado.success) {
        setError(resultado.error.issues[0]?.message ?? 'Revise los datos.');
        return;
      }
    }
    setEnviando(true);
    try {
      await registrarEtapaLocal(userId, {
        order_id: orden.id,
        etapa: 'ingenieria',
        tipo,
        ...(tipo === 'avance' ? { fin, plano, modelo, molde } : {}),
      });
      cambioLocal();
      avisos.mostrar({
        tono: 'exito',
        titulo:
          tipo === 'inicio'
            ? 'Ingeniería iniciada'
            : fin
              ? 'Ingeniería terminada'
              : 'Avance de Ingeniería guardado',
        mensaje: `${orden.codigo}. Quedó guardado en esta tablet y se enviará cuando haya conexión.`,
      });
      if (tipo === 'avance') {
        void navegar('/supervisor');
      }
    } catch {
      setError('No se pudo guardar en esta tablet. Intente de nuevo.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink-950">
        Registrar etapa · Ingeniería · {orden.codigo}
      </h1>
      <p className="text-base text-ink-700">
        Funciona sin conexión: el registro se guarda en esta tablet y se envía solo. Ingeniería no
        cuenta piezas: al terminarla, las {String(orden.cantidad)} piezas de la orden pasan a la
        siguiente etapa.
      </p>
      {vieja && (
        <p className="text-[0.9375rem] font-semibold text-warning-800">
          El tablero tiene más de 10 minutos: el estado puede no ser el vigente.
        </p>
      )}

      {saldo.estado === 'pendiente' && (
        <Tarjeta titulo="La etapa aún no ha iniciado" acento>
          <p className="mb-4 text-base text-ink-700">
            Inicie Ingeniería para poder marcar el plano, el modelo y el molde.
          </p>
          <Boton
            tamano="grande"
            cargando={enviando}
            textoCargando="Guardando…"
            onClick={() => void registrar('inicio', false)}
          >
            Iniciar etapa
          </Boton>
        </Tarjeta>
      )}

      {saldo.estado === 'terminada' && (
        <Aviso tono="info" titulo="Ingeniería ya terminó">
          Las {String(orden.cantidad)} piezas de la orden ya pasaron a la siguiente etapa.
        </Aviso>
      )}

      {saldo.estado === 'en_proceso' && (
        <Tarjeta titulo="Plano, modelo y molde" acento>
          <div className="flex flex-col gap-4">
            <Interruptor
              etiqueta="Plano listo"
              activado={plano}
              alCambiar={setPlano}
              ayuda="Marque todo lo que ya está listo: cada avance repite el estado de los tres."
            />
            <Interruptor etiqueta="Modelo listo" activado={modelo} alCambiar={setModelo} />
            <Interruptor etiqueta="Molde listo" activado={molde} alCambiar={setMolde} />
            {error !== null && (
              <Aviso tono="error" anunciar titulo="No se pudo guardar">
                {error}
              </Aviso>
            )}
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <EnlaceBoton to="/supervisor" variante="secundario">
                Cancelar
              </EnlaceBoton>
              <Boton
                variante="secundario"
                tamano="grande"
                cargando={enviando}
                textoCargando="Guardando…"
                onClick={() => void registrar('avance', false)}
              >
                Guardar avance
              </Boton>
              <Boton
                tamano="grande"
                cargando={enviando}
                textoCargando="Guardando…"
                motivoDeshabilitado={
                  completo ? undefined : 'Para terminar marque el plano, el modelo y el molde.'
                }
                onClick={() => void registrar('avance', true)}
              >
                Terminar Ingeniería
              </Boton>
            </div>
          </div>
        </Tarjeta>
      )}

      <div>
        <EnlaceBoton to={`/supervisor/planta/${orden.id}/ingenieria/novedad`} variante="secundario">
          Registrar una novedad (molde dañado, plano en revisión…)
        </EnlaceBoton>
      </div>
    </div>
  );
}
