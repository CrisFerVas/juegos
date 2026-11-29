// Prepara una versión nueva de la app. Uso: npm run release   (o: npm run release -- --keep para no subir el número)
//  - Sube CACHE en sw.js (obraplan-vNN → vNN+1): los teléfonos descargan la versión nueva.
//  - Regenera la lista SHELL de sw.js con todos los archivos de la app (modo sin conexión).
//  - Pone la misma versión en package.json (0.NN.0) y en CLAUDE.md («Última versión publicada»).
//  - Ejecuta `npm run check`.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, read, expectedShell, readSW } from './project.mjs';

const keep = process.argv.includes('--keep');
const sw = readSW();
if (sw.version == null || !sw.shell) {
  console.error('sw.js no tiene el formato esperado (CACHE y SHELL)');
  process.exit(1);
}
const version = keep ? sw.version : sw.version + 1;
const shell = expectedShell()
  .map((f) => `  '${f}',`)
  .join('\n');
const swSrc = sw.src
  .replace(/const CACHE = 'obraplan-v\d+';/, `const CACHE = 'obraplan-v${version}';`)
  .replace(/const SHELL = \[[\s\S]*?\];/, `const SHELL = [\n${shell}\n];`);
writeFileSync(join(ROOT, 'sw.js'), swSrc);

const pkg = JSON.parse(read('package.json'));
pkg.version = `0.${version}.0`;
writeFileSync(join(ROOT, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);

const claude = read('CLAUDE.md');
writeFileSync(join(ROOT, 'CLAUDE.md'), claude.replace(/Última versión publicada: \*\*v\d+\*\*/, `Última versión publicada: **v${version}**`));

console.log(`Versión v${version}${keep ? ' (sin cambiar el número)' : ` (antes v${sw.version})`} · ${expectedShell().length} archivos en el service worker`);
const r = spawnSync(process.execPath, [join(ROOT, 'scripts/check.mjs')], { stdio: 'inherit' });
process.exit(r.status ?? 1);
