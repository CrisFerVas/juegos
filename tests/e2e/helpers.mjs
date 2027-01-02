// Ayudantes de las pruebas de extremo a extremo (Playwright + node:test, sin servidor de la API: modo local).
// - Sirve la app con un servidor estático propio (puerto libre).
// - Bloquea cdnjs y jsDelivr: las librerías van con la app en vendor/ (nº 110) y la app no debe necesitar ningún CDN.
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
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.webm': 'video/webm', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.pdf': 'application/pdf', '.wasm': 'application/wasm',
};

/**
 * Servidor estático de la carpeta del proyecto. `overrides`: { '/ruta': cuerpo } para simular archivos rotos.
 * Un cuerpo que es función recibe la respuesta (p. ej. `(res) => res.destroy()`: la red se corta en ese archivo).
 * `stall(true)` deja las peticiones sin responder (red conectada pero que no avanza, como con mala cobertura).
 */
export function serveApp(overrides = {}) {
  let stalled = false;
  const held = [];
  const server = createServer(async (req, res) => {
    if (stalled) return void held.push(res);
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (typeof overrides[path] === 'function') return overrides[path](res);
    if (overrides[path] != null) {
      res.writeHead(200, { 'Content-Type': MIME[extname(path)] || 'text/plain', 'Cache-Control': 'no-store' });
      return res.end(overrides[path]);
    }
    if (path === '/__demo.mjs') {
      res.writeHead(200, { 'Content-Type': MIME['.mjs'], 'Cache-Control': 'no-store' });
      return res.end(await readFile(new URL('./fixtures/demoproject.mjs', import.meta.url)));
    }
    if (path === '/__backuppdf.mjs') {
      res.writeHead(200, { 'Content-Type': MIME['.mjs'], 'Cache-Control': 'no-store' });
      return res.end(await readFile(new URL('./fixtures/backuppdf.mjs', import.meta.url)));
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
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    url: `http://127.0.0.1:${server.address().port}/`,
    stall: (on) => {
      stalled = on;
      if (!on) held.splice(0).forEach((r) => r.destroy());
    },
    close: () => {
      held.splice(0).forEach((r) => r.destroy());
      server.closeAllConnections?.();
      return new Promise((r) => server.close(r));
    },
  })));
}


export async function launch() {
  return chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
}

/**
 * Página nueva como un teléfono (Pixel 7) en un contexto limpio (IndexedDB vacía).
 * Devuelve { page, context, errors }: `errors` acumula errores de JS de la página.
 */
export async function newPhone(browser, { serviceWorkers = 'block', desktop = false, bypassCSP = false, perf = { level: 0, fixed: true } } = {}) {
  // perf: nivel de rendimiento fijo (nº 260), para que las pruebas no dependan de lo rápido que sea el ordenador; null = lo mide la app
  // bypassCSP: solo para pruebas que evalúan código como texto (measure3d); las demás corren con la política de seguridad puesta
  // desktop: PC con ratón (1440×900) en vez del teléfono
  const device = desktop ? { viewport: { width: 1440, height: 900 } } : devices['Pixel 7'];
  const context = await browser.newContext({ ...device, deviceScaleFactor: 1, serviceWorkers, bypassCSP, locale: 'es-ES' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // Ningún CDN: pdf.js, pdf-lib, three.js y web-ifc van en vendor/ (si la app pidiera uno, la prueba fallaría)
  await context.route(/cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net/, (route) => route.abort());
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
  if (perf) await context.addInitScript((v) => { try { localStorage.setItem('obraplan.perf', v); } catch { /* sin almacenamiento */ } }, JSON.stringify(perf));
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
  await page.waitForSelector('#demo');
  await page.evaluate(async () => {
    const p = await (await import('/__demo.mjs')).seedDemo();
    location.hash = `#/p/${p.id}/plans`;
  });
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
  page.evaluate(async (s) => (await import('/js/core/db.js')).db.all(s).then((l) => l.length), store);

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

/** GLB mínimo: un cubo (8 vértices) usado por varios nodos con nombre, posición y escala. */
export function makeGlb(nodes) {
  const pos = new Float32Array([-0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, -0.5, -0.5, 0.5, -0.5, -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5]);
  const idx = new Uint16Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 1, 2, 6, 1, 6, 5, 0, 4, 7, 0, 7, 3]);
  const bin = Buffer.concat([Buffer.from(pos.buffer), Buffer.from(idx.buffer)]);
  const binPadded = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes: nodes.map((n) => ({ name: n.name, mesh: 0, translation: n.t, scale: n.s })),
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ name: 'Hormigón', pbrMetallicRoughness: { baseColorFactor: [0.7, 0.72, 0.75, 1], metallicFactor: 0, roughnessFactor: 1 } }],
    buffers: [{ byteLength: binPadded.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pos.byteLength }, { buffer: 0, byteOffset: pos.byteLength, byteLength: idx.byteLength }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
      { bufferView: 1, componentType: 5123, count: idx.length, type: 'SCALAR' },
    ],
  };
  let js = Buffer.from(JSON.stringify(json));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + js.length + 8 + binPadded.length, 8);
  const chunk = (type, data) => {
    const h = Buffer.alloc(8);
    h.writeUInt32LE(data.length, 0);
    h.writeUInt32LE(type, 4);
    return Buffer.concat([h, data]);
  };
  return Buffer.concat([header, chunk(0x4e4f534a, js), chunk(0x004e4942, binPadded)]);
}
