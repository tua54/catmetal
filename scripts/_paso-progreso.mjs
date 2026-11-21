// Auxiliar temporal: actualiza docs/progreso.md y docs/plan-v2.md (uso: node scripts/_paso-progreso.mjs <archivo.json>).
import { readFileSync, writeFileSync } from 'node:fs';

const { siguiente, registro, plan } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
let t = readFileSync('docs/progreso.md', 'utf8');
t = t.replace(/## Siguiente paso\n\n[^\n]*\n/, `## Siguiente paso\n\n${siguiente}\n`);
t = t.replace('\n## Sesión de correcciones v1.2', `${registro}\n\n## Sesión de correcciones v1.2`);
writeFileSync('docs/progreso.md', t);
let p = readFileSync('docs/plan-v2.md', 'utf8');
for (const [id, estado] of Object.entries(plan)) {
  p = p.replace(new RegExp(`(\\| ${id} \\|[^\\n]*)⏳ \\|`), `$1${estado} |`);
}
writeFileSync('docs/plan-v2.md', p);
