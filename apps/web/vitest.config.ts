// Configuración de Vitest para la PWA (jsdom + Testing Library).
// Es independiente de vite.config.ts para no cargar Tailwind ni el plugin PWA en las pruebas.
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    // v2.1 (A4, ADR 0044): el módulo de consumo de la v1 está apagado por defecto en la app, pero sus
    // pantallas y pruebas se conservan. Las pruebas lo activan (como lo haría quien lo reactive) y las
    // que verifican que está oculto lo apagan con `vi.stubEnv('VITE_MODULO_CONSUMO', 'false')`.
    env: { VITE_MODULO_CONSUMO: 'true', VITE_ETAPAS_COMPLETAS: 'true' },
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
    // Node 25+ expone un `localStorage` global experimental que, sin --localstorage-file, vale
    // undefined y tapa el de jsdom (docs/notas-plataforma.md). Se apaga en los workers de prueba;
    // la bandera existe desde Node 22, así que también vale en Node 24 (.nvmrc).
    execArgv: ['--no-experimental-webstorage'],
    // La primera prueba de cada archivo que pinta una página carga en frío jsdom, React Router y
    // el contrato de @catmetal/shared. Con la suite completa en paralelo (Windows, Node 26) ya
    // rozaba los 5 s por defecto y los contratos de la v2 (F1.3) la pasan del borde. Es tiempo de
    // carga, no una espera de la lógica: ninguna aserción cambia.
    testTimeout: 15_000,
    // Con todos los núcleos en paralelo (jsdom + IndexedDB en memoria) la carga hacía fallar esperas
    // de Testing Library de forma intermitente; se limita el paralelismo (docs/notas-plataforma.md).
    maxWorkers: 4,
    coverage: {
      provider: 'istanbul',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**', 'src/main.tsx'],
      reporter: ['text', 'html', 'lcov'],
      // Sin umbral obligatorio en web por ahora: el 80 % aplica a apps/worker y packages/shared.
    },
  },
});
