// Análisis de accesibilidad con axe-core para los E2E de la v2. Mismos criterios que
// e2e/accesibilidad.spec.ts (WCAG 2.0/2.1 A y AA; fallan solo `serious` y `critical`; las demás se
// listan en la consola y como anotaciones). La función es una copia del helper `analizar` de ese
// archivo, para no tocar la prueba existente.

import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const ETIQUETAS_WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** Analiza la pantalla actual, informa de todo y falla solo con `serious` o `critical`. */
export async function analizar(page: Page, pantalla: string): Promise<void> {
  // Sin transiciones en curso: axe mide el contraste con la opacidad final.
  await page.evaluate(async () => {
    await Promise.all(
      document.getAnimations().map((animacion) => animacion.finished.catch(() => null)),
    );
  });
  let resultado = await new AxeBuilder({ page }).withTags(ETIQUETAS_WCAG).analyze();
  // Los avisos entran con una animación que `getAnimations` no siempre ve: si hay contraste, se espera
  // y se mide de nuevo (una violación real persiste; una transitoria no).
  if (resultado.violations.some((v) => v.id === 'color-contrast')) {
    await page.waitForTimeout(1000);
    resultado = await new AxeBuilder({ page }).withTags(ETIQUETAS_WCAG).analyze();
  }
  const resumen = (v: (typeof resultado.violations)[number]) =>
    `${v.id} [${v.impact ?? 'sin impacto'}] ${v.help} (${v.nodes.length} elemento(s)): ${v.nodes
      .slice(0, 3)
      .map((n) => n.target.join(' '))
      .join(' | ')}`;

  const graves = resultado.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  const leves = resultado.violations.filter((v) => v.impact === 'moderate' || v.impact === 'minor');
  for (const v of resultado.violations) {
    console.log(`[axe] ${pantalla}: ${resumen(v)}`);
    if (process.env.AXE_DETALLE === '1') {
      for (const n of v.nodes.slice(0, 15)) {
        console.log(
          `[axe-detalle] ${v.id} ${n.html.slice(0, 220)} :: ${JSON.stringify(n.any.map((a): unknown => a.data)).slice(0, 320)}`,
        );
      }
    }
    test.info().annotations.push({
      type: `axe ${v.impact ?? ''}`.trim(),
      description: `${pantalla}: ${resumen(v)}`,
    });
  }
  for (const i of resultado.incomplete) {
    console.log(`[axe] ${pantalla}: por revisar a mano: ${i.id} (${i.nodes.length} elemento(s))`);
  }
  console.log(
    `[axe] ${pantalla}: ${resultado.passes.length} reglas cumplidas, ${graves.length} graves/críticas, ${leves.length} moderadas/leves, ${resultado.incomplete.length} por revisar a mano`,
  );
  // `soft`: una violación no oculta las de las pantallas siguientes; la prueba falla al terminar.
  expect.soft(graves.map(resumen), `Violaciones serious/critical en "${pantalla}"`).toEqual([]);
}
