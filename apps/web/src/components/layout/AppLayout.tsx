import { useEffect, useRef } from 'react';
import { Outlet, useMatches, useNavigate } from 'react-router';
import { useEncabezado } from '../../app/encabezado';
import { useFocoAlNavegar, useTituloDocumento } from '../../app/navegacion-accesible';
import { useSesion } from '../../auth';
import { AvisoActualizacion } from '../../pwa/AvisoActualizacion';
import { RUTAS } from '../../rutas/acceso';
import { useEstadoSync } from '../../sync';
import { BarraSuperior } from '../ui/BarraSuperior';
import { PildoraConexion, type EstadoConexion } from '../ui/PildoraConexion';
import { AvisosSesion } from './AvisosSesion';
import { MenuUsuario } from './MenuUsuario';
import { registrarUso, vaciarUsoPendiente } from '../../lib/uso-pantalla';
import { MarcaDeAgua } from './MarcaDeAgua';
import { PantallaBloqueo } from './PantallaBloqueo';

/** Datos opcionales que cada ruta puede declarar en `handle` para la barra superior. */
export interface HandleRuta {
  titulo?: string;
  subtitulo?: string;
}

function esHandleRuta(valor: unknown): valor is HandleRuta {
  return typeof valor === 'object' && valor !== null && 'titulo' in valor;
}

const TITULO_POR_DEFECTO = 'Control de Materia Prima';
const SUBTITULO_POR_DEFECTO = 'Catmetal S.A.S.';

/** Píldora de la barra superior conectada al estado global de sincronización (§6 punto 8). */
function PildoraSync() {
  const navegar = useNavigate();
  const estado = useEstadoSync((s): EstadoConexion =>
    s.sincronizando ? 'sincronizando' : s.conexion,
  );
  // "Por sincronizar" cuenta registros y fotos, igual que `textoIndicador`.
  const pendientes = useEstadoSync((s) => s.pendientes + s.fotosPendientes);
  return (
    <PildoraConexion
      estado={estado}
      pendientes={pendientes}
      alPresionar={() => void navegar(RUTAS.sincronizacion)}
    />
  );
}

/**
 * Estructura común: barra superior (ADR 0011) con título y subtítulo del `handle` de la ruta más
 * profunda que los declare, píldora de conexión y menú de la cuenta; avisos permanentes; contenido
 * sobre surface-50. Sin usuario (solo `/diseno` en desarrollo) no muestra píldora ni cuenta.
 *
 * Al cambiar de pantalla, el título de la pestaña sigue al de la barra y el foco va al `<h1>` de la
 * pantalla nueva (`useFocoAlNavegar`, WCAG 2.4.3).
 */
export function AppLayout() {
  const matches = useMatches();
  const hayUsuario = useSesion((estado) => estado.usuario !== null);
  const subtituloDinamico = useEncabezado((estado) => estado.subtitulo);
  const handle = [...matches]
    .reverse()
    .map((match) => match.handle)
    .find(esHandleRuta);
  const titulo = handle?.titulo ?? TITULO_POR_DEFECTO;
  const subtitulo = subtituloDinamico ?? handle?.subtitulo ?? SUBTITULO_POR_DEFECTO;
  const refPrincipal = useRef<HTMLElement>(null);
  useTituloDocumento(handle?.titulo ? `${titulo} — ${subtitulo}` : null);
  useFocoAlNavegar(refPrincipal);
  // v3.5 (J10, I9): la tecla Imprimir Pantalla y cada impresión quedan en la auditoría.
  useEffect(() => {
    if (!hayUsuario) {
      return undefined;
    }
    const alTecla = (e: KeyboardEvent) => {
      if (e.key === 'PrintScreen') {
        registrarUso('captura_pantalla');
      }
    };
    const alImprimir = () => {
      registrarUso('impresion');
    };
    const alVolver = () => {
      void vaciarUsoPendiente();
    };
    window.addEventListener('keyup', alTecla);
    window.addEventListener('beforeprint', alImprimir);
    window.addEventListener('online', alVolver);
    void vaciarUsoPendiente();
    return () => {
      window.removeEventListener('keyup', alTecla);
      window.removeEventListener('beforeprint', alImprimir);
      window.removeEventListener('online', alVolver);
    };
  }, [hayUsuario]);

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-white focus:px-4 focus:py-3 focus:font-semibold focus:text-brand-600"
      >
        Saltar al contenido
      </a>

      <BarraSuperior
        titulo={titulo}
        subtitulo={subtitulo}
        conexion={hayUsuario ? <PildoraSync /> : undefined}
        usuario={hayUsuario ? <MenuUsuario /> : undefined}
      />

      <main
        ref={refPrincipal}
        id="contenido"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 focus:outline-none sm:px-6"
      >
        <AvisoActualizacion />
        <AvisosSesion />
        <div>
          <Outlet />
        </div>
      </main>

      <MarcaDeAgua />

      {/* Bloqueo por inactividad (ADR 0017 §1): tapa todo y deja el resto inerte. */}
      <PantallaBloqueo />
    </div>
  );
}
