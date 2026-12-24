// Utilidades compartidas por scripts/check.mjs y scripts/release.mjs.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const read = (p) => readFileSync(join(ROOT, p), 'utf8');

/** Hojas de estilo de css/ (styles.css primero): cualquier .css que se añada o se quite entra o sale solo de la lista (nº 218). */
const cssFiles = () => readdirSync(join(ROOT, 'css')).filter((f) => f.endsWith('.css'))
  .sort((a, b) => (b === 'styles.css') - (a === 'styles.css') || a.localeCompare(b)).map((f) => `css/${f}`);

/** Archivos que el service worker guarda para funcionar sin conexión (además de todos los js/). */
export const STATIC_SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-64.png', 'icons/icon-192.png', ...cssFiles(),
  // Lector y generador de PDF: hacen falta sin conexión desde el primer día (three.js y web-ifc se guardan al usarlos)
  'vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs', 'vendor/pdfjs/pdf.renderer.min.mjs',
  'vendor/pdfjs/wasm/openjpeg.wasm', 'vendor/pdfjs/wasm/jbig2.wasm', 'vendor/pdfjs/wasm/qcms_bg.wasm', 'vendor/pdf-lib/pdf-lib.min.js'];

/** Todos los .js de la app (rutas relativas con «/»), ordenados. */
export function appScripts() {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(join(ROOT, dir))) {
      const rel = `${dir}/${name}`;
      if (statSync(join(ROOT, rel)).isDirectory()) walk(rel);
      else if (name.endsWith('.js')) out.push(rel.split(sep).join('/'));
    }
  };
  walk('js');
  return out.sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
}

/** Lista que el service worker debería precargar. */
export const expectedShell = () => [...STATIC_SHELL, ...appScripts()];

/** Lee `CACHE` y `SHELL` de sw.js. */
export function readSW() {
  const src = read('sw.js');
  const cache = src.match(/const CACHE = 'obraplan-v(\d+)';/);
  const shell = src.match(/const SHELL = \[([\s\S]*?)\];/);
  return {
    src,
    version: cache ? Number(cache[1]) : null,
    shell: shell ? [...shell[1].matchAll(/'([^']+)'/g)].map((m) => m[1]) : null,
  };
}

export const rel = (p) => relative(ROOT, p).split(sep).join('/');
