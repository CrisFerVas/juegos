// Comprobaciones estáticas rápidas (sin dependencias). Uso: npm run check
//  1. Sintaxis de todos los .js (app, service worker, servidor, scripts, pruebas y pruebas/k6).
//  2. Importaciones entre módulos de la app: el archivo existe y exporta los nombres importados
//     (un error aquí deja la app en blanco en el teléfono).
//     Tampoco se usa un nombre de otro módulo sin importarlo.
//  3. La lista SHELL de sw.js coincide con los archivos reales (si no, falla el modo sin conexión).
//  4. La versión de sw.js (CACHE), package.json y CLAUDE.md coinciden.
//  5. Lo que index.html carga existe y su política de seguridad deja pasar el importmap.
//  6. Ninguna importación queda sin usar y nada se exporta si no lo usa otro archivo (restos de funciones quitadas).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, posix } from 'node:path';
import { ROOT, read, appScripts, expectedShell, readSW } from './project.mjs';

const problems = [];
const fail = (msg) => problems.push(msg);

// ---------- 1. Sintaxis ----------
const jsFiles = ['sw.js', ...appScripts()];
for (const dir of ['server', 'scripts', 'tests', 'pruebas']) {
  const walk = (d) => {
    if (!existsSync(join(ROOT, d))) return;
    for (const name of readdirSync(join(ROOT, d))) {
      const p = `${d}/${name}`;
      if (statSync(join(ROOT, p)).isDirectory()) walk(p);
      else if (/\.(m?js)$/.test(name)) jsFiles.push(p);
    }
  };
  walk(dir);
}
for (const f of jsFiles) {
  const r = spawnSync(process.execPath, ['--check', join(ROOT, f)], { encoding: 'utf8' });
  if (r.status !== 0) fail(`Sintaxis: ${f}\n${(r.stderr || '').trim().split('\n').slice(0, 6).join('\n')}`);
}

// ---------- 2. Importaciones de la app ----------
const exportsCache = new Map();
/** Nombres que exporta un módulo (análisis por expresiones regulares, suficiente para este código). */
function exportsOf(file) {
  if (exportsCache.has(file)) return exportsCache.get(file);
  const src = read(file);
  const names = new Set();
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g))
    for (const part of m[1].split(',')) {
      const n = part.trim().split(/\s+as\s+/).pop().trim();
      if (n) names.add(n);
    }
  // export const { a, b } = obj
  for (const m of src.matchAll(/export\s+(?:const|let|var)\s*\{([^}]*)\}\s*=/g))
    for (const part of m[1].split(',')) {
      const n = part.trim().split(/\s*:\s*/).pop().trim();
      if (n) names.add(n);
    }
  if (/export\s+default\b/.test(src)) names.add('default');
  exportsCache.set(file, names);
  return names;
}
const resolve = (from, spec) => posix.normalize(posix.join(posix.dirname(from), spec));

for (const file of appScripts()) {
  const src = read(file);
  // import { a, b as c } from './x.js'  ·  export { a } from './x.js'
  for (const m of src.matchAll(/(?:import|export)\s*(?:([\w$]+)\s*,?\s*)?(?:\{([^}]*)\})?\s*(?:\*\s+as\s+[\w$]+\s*)?from\s*['"](\.[^'"]+)['"]/g)) {
    const target = resolve(file, m[3]);
    if (!existsSync(join(ROOT, target))) {
      fail(`Importación: ${file} importa «${m[3]}», que no existe`);
      continue;
    }
    const names = exportsOf(target);
    if (m[1] && !names.has('default')) fail(`Importación: ${file} importa por defecto de ${target}, que no tiene export default`);
    for (const part of (m[2] || '').split(',')) {
      const name = part.trim().split(/\s+as\s+/)[0].trim();
      if (name && !names.has(name)) fail(`Importación: ${file} importa «${name}» de ${target}, que no lo exporta`);
    }
  }
  // import('./x.js') dinámico
  for (const m of src.matchAll(/import\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
    const target = resolve(file, m[1]);
    if (!existsSync(join(ROOT, target))) fail(`Importación dinámica: ${file} carga «${m[1]}», que no existe`);
  }
}

// Nombres de otro módulo usados sin importarlos: es un fallo que solo salta al llegar a esa línea en el teléfono (nº 266).
// Se avisa si `nombre(` o `nombre.` aparece en un archivo que ni lo importa ni lo declara (variable, parámetro, método…).
{
  const exported = new Set(appScripts().flatMap((f) => [...exportsOf(f)]).filter((n) => n !== 'default'));
  for (const file of appScripts()) {
    const src = read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
    for (const n of exported) {
      if (!new RegExp(`(?<![\\w.$'"\`#/-])${n}(?=\\s*[(.])`).test(src)) continue;
      const declared = new RegExp(`import[^;]*[{,\\s]${n}\\b[^;]*from|(?:const|let|var|function\\*?|class)\\s+${n}\\b|(?:const|let|var)\\s*\\{[^}]*\\b${n}\\b|(?:const|let|var)\\s[^;]*[,[]\\s*${n}\\b|[({,]\\s*${n}\\s*(?:=[^=>][^,)}]*)?[,)}]|\\b${n}\\s*=>|async ${n}\\(|^\\s+${n}\\([^)]*\\)\\s*\\{`, 'm');
      if (!declared.test(src)) fail(`Falta importar: ${file} usa «${n}» y no lo importa ni lo declara`);
    }
  }
}

// Importaciones sin usar: restos de código quitado que confunden al leer el módulo
for (const file of appScripts()) {
  const src = read(file);
  for (const m of src.matchAll(/^import\s*\{([^}]*)\}\s*from\s*['"][^'"]+['"];?\s*$/gm)) {
    const rest = src.slice(0, m.index) + src.slice(m.index + m[0].length);
    for (const part of m[1].split(',')) {
      const local = part.trim().split(/\s+as\s+/).pop().trim();
      if (local && !new RegExp(`(^|[^\\w$.]|\\.\\.\\.)${local.replace(/\$/g, '\\$')}(?![\\w$])`).test(rest)) fail(`Importación sin usar: ${file} importa «${local}» y no lo usa`);
    }
  }
}

// Exportaciones sin usar: un nombre exportado que ningún otro archivo (app, pruebas, scripts) menciona es un resto o
// debería ser interno. Se revisa por nombre, así que una mención en otro archivo basta para darlo por usado.
{
  const others = new Map(jsFiles.filter((f) => f !== 'sw.js').map((f) => [f, read(f)]));
  for (const file of appScripts()) {
    const src = others.get(file) ?? read(file);
    for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:const|let|function\*?|class)\s+([A-Za-z_$][\w$]*)/gm)) {
      const re = new RegExp(`(^|[^\\w$])${m[1].replace(/\$/g, '\\$')}(?![\\w$])`);
      let used = false;
      for (const [f, text] of others) if (f !== file && re.test(text)) { used = true; break; }
      if (!used) fail(`Exportación sin usar: ${file} exporta «${m[1]}» y ningún otro archivo lo usa (quítalo o déjalo interno)`);
    }
  }
}

// ---------- 3 y 4. Service worker y versión ----------
const sw = readSW();
if (sw.version == null) fail('sw.js: no se encuentra «const CACHE = \'obraplan-vNN\'»');
if (!sw.shell) fail('sw.js: no se encuentra la lista SHELL');
else {
  const want = expectedShell();
  const missing = want.filter((f) => !sw.shell.includes(f));
  const extra = sw.shell.filter((f) => !want.includes(f));
  if (missing.length) fail(`sw.js: faltan en SHELL (no funcionarían sin conexión): ${missing.join(', ')}  → npm run release`);
  if (extra.length) fail(`sw.js: SHELL incluye archivos que no existen: ${extra.join(', ')}  → npm run release`);
}
const pkg = JSON.parse(read('package.json'));
if (sw.version != null && pkg.version !== `0.${sw.version}.0`) fail(`Versión: package.json dice ${pkg.version} y sw.js v${sw.version} (deberían coincidir: 0.${sw.version}.0)  → npm run release`);
const claude = read('CLAUDE.md').match(/Última versión publicada: \*\*v(\d+)\*\*/);
if (claude && sw.version != null && Number(claude[1]) !== sw.version) fail(`Versión: CLAUDE.md dice v${claude[1]} y sw.js v${sw.version}  → npm run release`);

// ---------- 5. index.html ----------
const html = read('index.html');
for (const m of html.matchAll(/(?:src|href)="([^"#:]+)"/g)) {
  if (!existsSync(join(ROOT, dirname('index.html'), m[1]))) fail(`index.html carga «${m[1]}», que no existe`);
}

// Política de seguridad (nº 237): el importmap es el único script escrito dentro de la página que se permite, por su huella
const importmap = html.match(/<script type="importmap">([\s\S]*?)<\/script>/)?.[1] ?? '';
const mapHash = `'sha256-${createHash('sha256').update(importmap).digest('base64')}'`;
if (!html.includes(mapHash)) fail(`index.html: la política de seguridad no lleva la huella del importmap (el visor 3D no cargaría): pon ${mapHash}`);

// ---------- 6. Manifiesto: lo que Chrome Android necesita para instalar la app ----------
try {
  const man = JSON.parse(read('manifest.webmanifest'));
  for (const ic of man.icons || []) if (!existsSync(join(ROOT, ic.src))) fail(`manifest.webmanifest: no existe el icono ${ic.src}`);
  const png = (size) => (man.icons || []).some((ic) => ic.type === 'image/png' && String(ic.sizes).split(' ').includes(size));
  if (!png('192x192') || !png('512x512')) fail('manifest.webmanifest: faltan iconos PNG de 192x192 y 512x512 (sin ellos Android no instala la app)');
  if (!(man.icons || []).some((ic) => /maskable/.test(ic.purpose || ''))) fail('manifest.webmanifest: falta un icono «maskable»');
  for (const k of ['name', 'short_name', 'start_url', 'display', 'id']) if (!man[k]) fail(`manifest.webmanifest: falta «${k}»`);
} catch (err) {
  fail(`manifest.webmanifest no es JSON válido: ${err.message}`);
}

if (problems.length) {
  console.error(`✗ ${problems.length} problema(s):\n\n${problems.map((p) => `• ${p}`).join('\n\n')}`);
  process.exit(1);
}
console.log(`✓ Todo correcto: ${jsFiles.length} archivos .js, importaciones, sw.js (v${sw.version}, ${sw.shell.length} archivos) e index.html`);
