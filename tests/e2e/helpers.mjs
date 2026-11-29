// Ayudantes de las pruebas de extremo a extremo (Playwright + node:test, sin servidor de la API: modo local).
// - Sirve la app con un servidor estático propio (puerto libre).
// - Sustituye las librerías de cdnjs (pdf.js, pdf-lib) por las de node_modules: pruebas sin red y deterministas.
// - Cada página registra los errores de JavaScript; `expectNoErrors` hace fallar la prueba si hubo alguno.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';
import assert from 'node:assert/strict';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.pdf': 'application/pdf', '.wasm': 'application/wasm',
};

/** Servidor estático de la carpeta del proyecto. `overrides`: { '/ruta': cuerpo } para simular archivos rotos. */
export function serveApp(overrides = {}) {
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (overrides[path] != null) {
      res.writeHead(200, { 'Content-Type': MIME[extname(path)] || 'text/plain', 'Cache-Control': 'no-store' });
      return res.end(overrides[path]);
    }
    const file = normalize(join(ROOT, path.endsWith('/') ? `${path}index.html` : path));
    if (!file.startsWith(ROOT) || /[\\/](node_modules|server|tests|\.git)[\\/]/.test(file.slice(ROOT.length - 1))) {
      res.writeHead(404);
      return res.end();
    }
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise((r) => server.close(r)) })));
}

const CDN = {
  'pdf.min.mjs': 'node_modules/pdfjs-dist/legacy/build/pdf.min.mjs',
  'pdf.worker.min.mjs': 'node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs',
  'pdf-lib.min.js': 'node_modules/pdf-lib/dist/pdf-lib.min.js',
};

export async function launch() {
  return chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
}

/**
 * Página nueva como un teléfono (Pixel 7) en un contexto limpio (IndexedDB vacía).
 * Devuelve { page, context, errors }: `errors` acumula errores de JS de la página.
 */
export async function newPhone(browser, { serviceWorkers = 'block', desktop = false } = {}) {
  // desktop: PC con ratón (1440×900) en vez del teléfono
  const device = desktop ? { viewport: { width: 1440, height: 900 } } : devices['Pixel 7'];
  const context = await browser.newContext({ ...device, deviceScaleFactor: 1, serviceWorkers, locale: 'es-ES' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // pdf.js (jsDelivr) y pdf-lib (cdnjs) se sirven desde node_modules; pdf.js es un módulo ES: necesita CORS
  await context.route(/cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net/, async (route) => {
    const path = new URL(route.request().url()).pathname;
    // Visor 3D: three.js y web-ifc (cualquier archivo del paquete, con su versión exacta)
    const pkg = path.match(/^\/npm\/(three|web-ifc)@[\d.]+\/(.+)$/);
    if (pkg) {
      const file = join(ROOT, 'node_modules', pkg[1], pkg[2]);
      const body = await readFile(file).catch(() => null);
      if (!body) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ body, contentType: file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' } });
    }
    const name = path.split('/').pop();
    if (!CDN[name]) return route.abort();
    route.fulfill({ body: await readFile(join(ROOT, CDN[name])), contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await context.route(/fonts\.googleapis|accounts\.google\.com|googleapis\.com/, (route) => route.abort());
  await quietBackupPrompt(context);
  // En el teléfono la barra del visor se abre plegada (nº 99): las pruebas la quieren abierta salvo que pongan '0'
  await context.addInitScript(() => {
    try {
      if (localStorage.getItem('obraplan.railPhoneOpen') == null) localStorage.setItem('obraplan.railPhoneOpen', '1');
    } catch {
      /* sin almacenamiento */
    }
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource|net::ERR_FAILED/.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  return { page, context, errors };
}

/**
 * El aviso diario de copia de seguridad sale a las 21:00 (hora del navegador): sin esto, las pruebas que se ejecutan después
 * de esa hora se encuentran un diálogo encima. Se aplaza 10 años salvo que la prueba ya haya puesto su propio estado.
 */
export async function quietBackupPrompt(context) {
  await context.addInitScript(() => {
    try {
      if (!localStorage.getItem('obraplan.driveBackup')) localStorage.setItem('obraplan.driveBackup', JSON.stringify({ snoozeUntil: Date.now() + 3.15e11 }));
    } catch {
      /* sin almacenamiento */
    }
  });
}

/** Abre la app y espera a que pinte la primera pantalla. */
export async function openApp(page, url, hash = '#/') {
  await page.goto(url + hash);
  await page.waitForFunction(() => window.__obraplanBooted && document.querySelector('#view')?.children.length > 0, null, { timeout: 15000 });
}

/** Crea el proyecto de ejemplo desde la pantalla de inicio y espera a estar en sus planos. */
export async function loadDemo(page) {
  await page.click('#demo');
  await page.waitForURL(/#\/p\/[^/]+\/plans/, { timeout: 15000 });
  await page.waitForSelector('.folder-card, .sheet-card', { timeout: 15000 });
  return page.evaluate(() => location.hash.split('/')[2]);
}

/** Falla si la página tuvo errores de JS o si el registro de errores de la app no está vacío. */
export async function expectNoErrors(page, errors) {
  const logged = await page.evaluate(() => self.ObraErrors?.list() || []).catch(() => []);
  assert.deepEqual([...errors, ...logged.map((e) => `registro: ${e.where}: ${e.msg}`)], []);
}

/** Cuenta documentos de un almacén de IndexedDB. */
export const countStore = (page, store) =>
  page.evaluate(async (s) => (await import('/js/db.js')).db.all(s).then((l) => l.length), store);

/**
 * Espera a que `fn` (que se ejecuta en la página y puede ser asíncrona, p. ej. consultas a IndexedDB) devuelva
 * un valor verdadero. (page.waitForFunction no espera a las promesas: las da por buenas enseguida.)
 */
export async function until(page, fn, arg, { timeout = 10000, interval = 100 } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await page.evaluate(fn, arg);
    if (v) return v;
    if (Date.now() > end) throw new Error(`until: no se cumplió en ${timeout} ms: ${fn.toString().slice(0, 160)}`);
    await new Promise((r) => setTimeout(r, interval));
  }
}

/** Espera a que termine la transición de pantalla o de tema en curso (durante ella la página no responde). */
export const settle = (page) => page.waitForFunction(() => !document.documentElement.dataset.nav, null, { timeout: 5000 });
