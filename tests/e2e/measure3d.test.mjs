// Mediciones 3D (nº 87): valores conocidos de la casa generada por tests/e2e/fixtures/samplehouse.mjs (se sube como
// un archivo del usuario: la app ya no la trae, nº 91).
//   · hueco de ventana V-01 en fachada sur: 1,50 × 1,20 m (área 1,80 m², esquinas a 90°)
//   · conducto de impulsión ↔ forjado: 0,10 m · sofá ↔ muro sur: 0,35 m · esquina SE del muro: (10, 0, 0)
// Ejecutar: npm run test:e2e
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { houseIfc, houseGlb } from './fixtures/samplehouse.mjs';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors, until } from './helpers.mjs';

let server;
let browser;
before(async () => {
  server = await serveApp();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const viewer = 'document.querySelector(".m3d")._m3d()';
/** Ejecuta `fn(debug, arg)` con las ayudas de prueba del visor. */
const dbg = (page, fn, arg) =>
  page.evaluate(([f, a, v]) => new Function('d', 'a', `return (${f})(d, a)`)(eval(v)._debug, a), [fn.toString(), arg, viewer]);
const result = (page) => page.locator('.m3d-mresult').innerText();
const last = (page) => page.evaluate((v) => eval(v).measure.lastValue(), viewer);
const near = (a, b, tol = 0.002) => assert.ok(Math.abs(a - b) <= tol, `${a} debería ser ${b}`);

/** Sube la casa de prueba en IFC y GLB a la sección Modelos 3D. */
async function addHouse(page, pid) {
  await page.goto(`${server.url}#/p/${pid}/models`);
  await page.waitForSelector('#add-model-empty');
  const chooser = page.waitForEvent('filechooser');
  await page.click('#add-model-empty');
  await (await chooser).setFiles([
    { name: 'Casa (IFC).ifc', mimeType: 'application/x-step', buffer: Buffer.from(houseIfc()) },
    { name: 'Casa (GLB).glb', mimeType: 'model/gltf-binary', buffer: Buffer.from(houseGlb()) },
  ]);
  await page.waitForFunction(() => document.querySelectorAll('.model-card').length === 2);
}

async function openSample(page, pid, name) {
  await page.goto(`${server.url}#/p/${pid}/models`);
  await page.waitForSelector('.model-card');
  const id = await page.evaluate(async ([p, n]) => (await (await import('/js/core/db.js')).db.byProject('models', p)).find((m) => m.name.includes(n))?.id, [pid, name]);
  assert.ok(id, `existe el modelo ${name}`);
  await page.click(`[data-open="${id}"]`);
  await page.waitForFunction((v) => document.querySelector('.m3d canvas') && !document.querySelector('.m3d-loading') && eval(v), viewer, { timeout: 30000 });
}

/** Desvío hacia fuera del hueco de la ventana V-01 (centro 2,25 · 1,5): el toque cae en el muro, no en el marco. */
const corner = (p) => [p[0] < 2.25 ? -3 : 3, p[2] < 1.5 ? 2 : -2];
/** Toca unas coordenadas «de obra» (con un pequeño desvío: el imán debe llevarlo al vértice). */
async function tapAt(page, p, off = corner(p)) {
  const s = await dbg(page, (d, a) => d.screenOf(a), p);
  await page.touchscreen.tap(s.x + off[0], s.y + off[1]);
  await page.waitForTimeout(120);
}

test('casa de ejemplo y mediciones 3D: distancia, área, ángulo, distancia mínima, retícula, unidades y vistas', async () => {
  const { page, context, errors } = await newPhone(browser, { bypassCSP: true });
  await openApp(page, server.url);
  const pid = await loadDemo(page);

  await addHouse(page, pid);

  await openSample(page, pid, '(IFC)');
  // Capas por tipo IFC con nombres en español
  await page.click('[data-pop=layers]');
  const layers = await page.locator('.m3d-layers').innerText();
  for (const l of ['Muros', 'Puertas', 'Ventanas', 'Escaleras', 'Mobiliario', 'Conductos', 'Tuberías', 'Cubiertas']) assert.match(layers, new RegExp(l));
  await page.click('[data-pop=layers]');

  // Medir: botón de la regla
  await page.click('[data-act=measure]');
  await page.waitForSelector('.m3d-measure:not(.hidden)');

  // Coordenadas de la esquina noreste (vértice con imán): las del archivo IFC
  await page.click('[data-mtool=coord]');
  await tapAt(page, [10, 0, 0], [-4, -4]);
  assert.match(await result(page), /X 10,000 · Y 0,000 · Z 0,000/);

  // Distancia: ancho del hueco de la ventana V-01 (1,50 m) con ΔX/ΔY/ΔZ
  await page.click('[data-mtool=p2p]');
  await dbg(page, (d) => d.look([2.25, 0, 1.5], [0, -1, 0.15], 6.5));
  await tapAt(page, [1.5, 0, 0.9]);
  await tapAt(page, [3, 0, 0.9]);
  near(await last(page), 1.5);
  assert.match(await result(page), /1,500 m[\s\S]*ΔX 1,500 m[\s\S]*ΔY 0,000 m[\s\S]*ΔZ 0,000 m/);
  // Unidades: en centímetros
  await page.selectOption('[data-unit]', 'cm');
  assert.match(await result(page), /150,0 cm/);
  await page.selectOption('[data-unit]', 'm');

  // Área del hueco (1,80 m²) y ángulo de su esquina (90°)
  await page.click('[data-mtool=area]');
  for (const p of [[1.5, 0, 0.9], [3, 0, 0.9], [3, 0, 2.1], [1.5, 0, 2.1]]) await tapAt(page, p);
  await page.click('[data-mact=finish]');
  near(await last(page), 1.8, 0.005);
  assert.match(await result(page), /1,8 m²[\s\S]*Perímetro 5,400 m/);
  await page.click('[data-mtool=angle]');
  await tapAt(page, [1.5, 0, 0.9]);
  await tapAt(page, [3, 0, 0.9]);
  await tapAt(page, [3, 0, 2.1]);
  assert.match(await result(page), /90,0°/);

  // Retícula con el dedo: mantener pulsado, mover y soltar (el punto queda 80 px por encima del dedo)
  await page.click('[data-mtool=p2p]');
  await tapAt(page, [1.5, 0, 2.1]);
  const t = await dbg(page, (d, a) => d.screenOf(a), [3, 0, 2.1]);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: t.x - 40, y: t.y + 120 }] });
  await page.waitForTimeout(550);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: t.x - 20, y: t.y + 100 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: t.x + 3, y: t.y + 78 }] });
  await page.waitForTimeout(150);
  assert.ok(await page.locator('.m3d-loupe:not(.hidden)').isVisible(), 'se ve la lupa');
  assert.equal(await page.locator('.m3d-reticle').count(), 1);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(200);
  near(await last(page), 1.5);
  assert.ok(await page.locator('.m3d-loupe.hidden').count(), 'la lupa se oculta al soltar');

  // Bloqueo en Z: la medida solo cuenta la altura (de la esquina inferior a la superior del hueco = 1,20 m)
  await page.click('[data-lock=z]');
  await tapAt(page, [1.5, 0, 0.9]);
  await tapAt(page, [3, 0, 2.1]);
  near(await last(page), 1.2);
  await page.click('[data-lock=z]');

  // Distancia mínima: conducto ↔ forjado (0,10 m) y sofá ↔ muro sur (0,35 m)
  await page.click('[data-mtool=min]');
  await dbg(page, (d) => d.look([4, 3.4, 2.6], [0, -1, -0.35], 2.5));
  await tapAt(page, [4, 3.5, 2.45], [0, 0]);
  await tapAt(page, [4, 2.9, 2.8], [0, 0]);
  await page.waitForFunction(() => /↔/.test(document.querySelector('.m3d-mresult')?.innerText || ''), null, { timeout: 20000 });
  near(await last(page), 0.1);
  assert.match(await result(page), /0,100 m[\s\S]*Conducto de impulsión ↔ Forjado planta primera/);
  await dbg(page, (d) => d.look([2.5, 0.6, 0.5], [0.4, 1, 0.5], 3));
  await tapAt(page, [2.5, 0.6, 0.3], [0, 0]);
  await tapAt(page, [2.4, 0.25, 0.8], [0, 0]); // el muro, entre el sofá y la ventana
  await page.waitForFunction(() => /Sofá/.test(document.querySelector('.m3d-mresult')?.innerText || ''), null, { timeout: 20000 });
  near(await last(page), 0.35);

  // Guardar la vista con sus mediciones; borrar; al volver a la vista, vuelven
  const n = await page.evaluate((v) => eval(v).measure.count(), viewer);
  assert.ok(n >= 7, `hay ${n} mediciones`);
  await page.click('[data-pop=views]');
  await page.click('[data-saveview]');
  await page.fill('.modal input[name=name]', 'Cotas de prueba');
  await page.click('.modal [type=submit]');
  await until(page, (p) => import('/js/core/db.js').then((m) => m.db.byProject('models', p)).then((l) => l.some((x) => x.views?.[0]?.measures?.length >= 7)), pid);
  await page.click('[data-mact=clear]');
  assert.equal(await page.evaluate((v) => eval(v).measure.count(), viewer), 0);
  await page.click('[data-pop=views]');
  await page.click('.m3d-pop [data-saved]');
  assert.equal(await page.evaluate((v) => eval(v).measure.count(), viewer), n);

  // Teclado: Esc sale de la medición, M vuelve a entrar; también mientras una ventana termina de cerrarse (nº 226)
  await page.waitForSelector('.modal-backdrop', { state: 'detached' });
  await page.evaluate(() => document.querySelector('#modal-root').insertAdjacentHTML('beforeend', '<div class="modal-backdrop closing" inert></div>'));
  await page.keyboard.press('Escape');
  await page.waitForSelector('.m3d-measure.hidden', { state: 'attached', timeout: 5000 });
  await page.evaluate(() => document.querySelector('.modal-backdrop.closing').remove());
  await page.keyboard.press('m');
  await page.waitForSelector('.m3d-measure:not(.hidden)');
  await page.click('[data-act=close]');
  await page.waitForSelector('.m3d', { state: 'detached' });

  // La misma casa en GLB: capas por grupo y la misma distancia mínima
  await openSample(page, pid, '(GLB)');
  await page.click('[data-pop=layers]');
  assert.match(await page.locator('.m3d-layers').innerText(), /Muros[\s\S]*Climatización/);
  await page.click('[data-pop=layers]');
  await page.click('[data-act=measure]');
  await page.click('[data-mtool=min]');
  await dbg(page, (d) => d.look([4, 3.4, 2.6], [0, -1, -0.35], 2.5));
  await tapAt(page, [4, 3.5, 2.45], [0, 0]);
  await tapAt(page, [4, 2.9, 2.8], [0, 0]);
  await page.waitForFunction(() => /↔/.test(document.querySelector('.m3d-mresult')?.innerText || ''), null, { timeout: 20000 });
  near(await last(page), 0.1);
  await expectNoErrors(page, errors);
  await context.close();
});

test('visor 3D: calidad de imagen básica, media y alta (automática por defecto, se recuerda)', async () => {
  const { page, context, errors } = await newPhone(browser, { bypassCSP: true });
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await addHouse(page, pid);
  const q = () => dbg(page, (d) => d.quality());

  await openSample(page, pid, '(GLB)');
  let s = await q();
  assert.equal(s.pref, 'auto');
  assert.equal(s.level, s.auto, 'empieza con la calidad recomendada para el dispositivo');
  await page.click('[data-pop=views]');
  assert.equal(await page.locator('[data-quality]').count(), 3);

  // Básico: materiales sencillos, sin sombras ni aristas
  await page.click('[data-quality=basic]');
  s = await q();
  assert.equal(s.lambert, s.meshes);
  assert.equal(s.shadows, false);
  assert.equal(s.edges, 0);
  // Alto: materiales originales, sombras y aristas
  await page.click('[data-quality=high]');
  s = await q();
  assert.equal(s.lambert, 0, 'vuelven los materiales del modelo');
  assert.equal(s.shadows, true);
  assert.equal(s.edges, s.meshes);
  assert.match(await page.locator('.m3d-pop').innerText(), /Máximo detalle/);
  assert.equal(await page.evaluate(() => localStorage.getItem('obraplan.m3dQuality')), 'high');
  await page.click('[data-pop=views]');

  // Las aristas no estorban al medir: distancia mínima conducto ↔ forjado
  await page.click('[data-act=measure]');
  await page.click('[data-mtool=min]');
  await dbg(page, (d) => d.look([4, 3.4, 2.6], [0, -1, -0.35], 2.5));
  await tapAt(page, [4, 3.5, 2.45], [0, 0]);
  await tapAt(page, [4, 2.9, 2.8], [0, 0]);
  await page.waitForFunction(() => /↔/.test(document.querySelector('.m3d-mresult')?.innerText || ''), null, { timeout: 20000 });
  near(await last(page), 0.1);
  await page.click('[data-act=close]');
  await page.waitForSelector('.m3d', { state: 'detached' });

  // Se recuerda al volver a abrir (y con suavizado de bordes); «Automática» vuelve a la recomendada
  await openSample(page, pid, '(IFC)');
  s = await q();
  assert.equal(s.level, 'high');
  assert.equal(s.aa, true);
  await page.click('[data-pop=views]');
  await page.check('[data-qauto]');
  s = await q();
  assert.equal(s.pref, 'auto');
  assert.equal(s.level, s.auto);
  assert.equal(await page.evaluate(() => localStorage.getItem('obraplan.m3dQuality')), 'auto');
  await expectNoErrors(page, errors);
  await context.close();
});
