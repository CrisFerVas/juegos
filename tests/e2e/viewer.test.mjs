// Visor de planos y anotaciones en un teléfono simulado y en PC (modo local; separadas de app.test.mjs para ejecutarlas en paralelo).
// Ejecutar: npm run test:e2e
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors, countStore, until, settle, quietBackupPrompt } from './helpers.mjs';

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

test('visor: crear una tarea en el plano, anotar y deshacer/rehacer', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const sheetId = await page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('sheets', p).then((l) => l[0].id), pid);
  await page.goto(`${server.url}#/p/${pid}/plans/${sheetId}`);
  await page.waitForSelector('#stage img, #stage canvas', { timeout: 15000 });
  await page.waitForTimeout(500);
  const tasksBefore = await countStore(page, 'tasks');

  // Nueva tarea: botón de la barra y toque en el centro del plano
  await page.click('#add-mode');
  const box = await page.locator('#stage').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.fill('.modal input[name="title"]', 'Revisar rejilla de impulsión');
  await page.click('.modal button[type="submit"]');
  await until(page, (n) => import('/js/core/db.js').then((m) => m.db.all('tasks')).then((l) => l.length === n + 1), tasksBefore, { timeout: 10000 });
  // Se abre la ficha de la tarea nueva: Atrás la cierra
  await page.waitForFunction(() => document.body.classList.contains('drawer-open'));
  await page.goBack();
  await page.waitForFunction(() => !document.body.classList.contains('drawer-open'));
  await page.waitForTimeout(300);

  // Anotar un rectángulo
  const saved = () => page.locator('.markups-saved > *').count();
  const before = await saved();
  await page.click('#markup-mode');
  await page.click('[data-group-btn="shapes"]');
  await page.click('.flyout [data-tool="rect"], [data-group="shapes"] [data-tool="rect"]');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx - 60, cy - 40);
  await page.mouse.down();
  await page.mouse.move(cx, cy, { steps: 5 });
  await page.mouse.move(cx + 60, cy + 40, { steps: 5 });
  await page.mouse.up();
  await page.waitForFunction((n) => document.querySelectorAll('.markups-saved > *').length === n + 1, before, { timeout: 5000 });

  await page.click('#markup-undo');
  await page.waitForFunction((n) => document.querySelectorAll('.markups-saved > *').length === n, before);
  await page.click('#markup-redo');
  await page.waitForFunction((n) => document.querySelectorAll('.markups-saved > *').length === n + 1, before);
  await page.click('#markup-done');
  assert.equal(await saved(), before + 1);
  await expectNoErrors(page, errors);
  await context.close();
});

test('visor: los iconos del plano se ven pequeños con el plano entero y crecen al ampliar', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const sid = await page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('sheets', p).then((l) => l[0].id), pid);
  assert.deepEqual(await page.evaluate(async () => {
    const { pinScaleFor: f } = await import('/js/plans/viewport.js');
    return [f(300), f(800), f(1600), f(5000)];
  }), [0.4, 0.5, 1, 1]);
  await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
  await page.waitForSelector('.stage .pin');
  await settle(page);
  await page.waitForTimeout(200);
  assert.ok(await page.evaluate(() => document.querySelector('.stage').classList.contains('pins-compact')), 'plano entero en el móvil: iconos reducidos');
  const small = (await page.locator('.stage .pin').first().boundingBox()).height;
  assert.ok(small < 16, `pin pequeño (${small}px)`);
  const c = await page.locator('#canvas').boundingBox();
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -200);
  await page.waitForTimeout(500);
  const big = (await page.locator('.stage .pin').first().boundingBox()).height;
  assert.ok(big > small * 1.5, `al ampliar crece (${small} → ${big}px)`);
  await expectNoErrors(page, errors);
  await context.close();
});

test('visor en escritorio: modo «solo el plano» oculta los menús laterales y se recuerda', async () => {
  const context = await browser.newContext({ viewport: { width: 1500, height: 850 } });
  await context.route(/cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net/, (r) => r.abort());
  await quietBackupPrompt(context);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const sid = await page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('sheets', p).then((l) => l[0].id), pid);
  await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
  await page.waitForSelector('#focus-toggle');
  await settle(page);
  assert.ok(await page.locator('.shell > .sidebar').isVisible());
  assert.ok(await page.locator('.viewer-list').isVisible());
  const before = (await page.locator('#canvas').boundingBox()).width;
  await page.click('#focus-toggle');
  await page.waitForTimeout(600);
  assert.equal(await page.locator('.shell > .sidebar').isVisible(), false);
  assert.equal(await page.locator('.viewer-list').isVisible(), false);
  assert.ok(await page.locator('#view-rail').isVisible(), 'la barra de herramientas sigue');
  const after = (await page.locator('#canvas').boundingBox()).width;
  assert.ok(after > before + 400, `el plano ocupa más ancho (${before} → ${after})`);
  await page.reload();
  await page.waitForSelector('#focus-toggle');
  assert.equal(await page.getAttribute('#focus-toggle', 'aria-pressed'), 'true', 'se recuerda');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
  assert.ok(await page.locator('.shell > .sidebar').isVisible());
  assert.deepEqual(errors, []);
  await context.close();
});

test('visor: ocultar anotaciones por color desde la ventana de capas', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const sheetId = await page.evaluate(async (p) => {
    const { db } = await import('/js/core/db.js');
    const sheet = (await db.byProject('sheets', p))[0];
    const mk = (id, color, y) => db.put('markups', { id, projectId: p, sheetId: sheet.id, type: 'rect', points: [[0.2, y], [0.4, y + 0.1]], color, width: 4, createdAt: Date.now() });
    await mk('m-rojo-1', '#e11d48', 0.1);
    await mk('m-rojo-2', '#e11d48', 0.3);
    await mk('m-azul', '#2563eb', 0.5);
    return sheet.id;
  }, pid);
  await page.goto(`${server.url}#/p/${pid}/plans/${sheetId}`);
  await page.waitForSelector('#stage img, #stage canvas', { timeout: 15000 });
  await page.waitForTimeout(500);
  const shown = () => page.evaluate(() => [...document.querySelectorAll('.markups-saved > *')].map((g) => g.getAttribute('stroke') || g.querySelector('[stroke]')?.getAttribute('stroke')));
  const total = (await shown()).length;

  await page.click('#filters-toggle');
  await page.waitForSelector('#color-filters [data-hide-color="#e11d48"]');
  assert.match(await page.locator('[data-hide-color="#e11d48"]').innerText(), /Rojo\s*2/);
  assert.match(await page.locator('[data-hide-color="#2563eb"]').innerText(), /Azul\s*1/);

  // Ocultar el rojo: quedan solo las demás y se recuerda al volver a entrar
  await page.click('[data-hide-color="#e11d48"]');
  await page.waitForFunction((n) => document.querySelectorAll('.markups-saved > *').length === n - 2, total);
  assert.equal(await page.getAttribute('[data-hide-color="#e11d48"]', 'aria-pressed'), 'false');
  await page.reload();
  await page.waitForSelector('#stage img, #stage canvas', { timeout: 15000 });
  await page.waitForFunction((n) => document.querySelectorAll('.markups-saved > *').length === n - 2, total, { timeout: 5000 });

  // «Mostrar todos» las devuelve
  await page.click('#filters-toggle');
  await page.click('[data-show-all-colors]');
  await page.waitForFunction((n) => document.querySelectorAll('.markups-saved > *').length === n, total);
  assert.equal(await page.locator('[data-show-all-colors]').count(), 0);
  await expectNoErrors(page, errors);
  await context.close();
});

test('visor: selector de planos desplegable con carpetas, buscador y Atrás', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const first = await page.evaluate(async (p) => {
    const { db } = await import('/js/core/db.js');
    const s = (await db.byProject('sheets', p))[0];
    for (let i = 1; i <= 6; i++) await db.put('sheets', { ...s, id: `pag${i}`, docId: 'D', docName: 'PLANOS-AA', docPage: i, folder: 'Aire acondicionado' });
    await db.put('sheets', { ...s, id: 'vest', name: 'Pre vestíbulo', folder: 'HVAC' });
    return s.id;
  }, pid);
  await page.goto(`${server.url}#/p/${pid}/plans/${first}`);
  await page.waitForSelector('#stage img, #stage canvas', { timeout: 15000 });
  await page.click('#sheet-switch');
  await page.waitForSelector('.sheet-picker');
  assert.equal(await page.getAttribute('#sheet-switch', 'aria-expanded'), 'true');
  assert.ok((await page.locator('.sp-folder').allInnerTexts()).some((t) => /hvac/i.test(t)));
  assert.equal(await page.locator('.sp-item.current').count(), 1);
  // Atrás cierra la ventana sin salir del plano
  await page.goBack();
  await page.waitForFunction(() => !document.querySelector('.sheet-picker-wrap'));
  assert.ok(page.url().endsWith(`/plans/${first}`));
  // Buscar y abrir otro plano
  await page.click('#sheet-switch');
  await page.fill('.sp-search input', 'vestíbulo');
  assert.equal(await page.locator('.sp-item:not(.hidden)').count(), 1);
  await page.click('.sp-item:not(.hidden)');
  await settle(page);
  await page.waitForFunction(() => location.hash.endsWith('/plans/vest'));
  await page.waitForFunction(() => !document.querySelector('.sheet-picker-wrap'));
  assert.equal(await page.locator('.sheet-switch-name').innerText(), 'Pre vestíbulo');
  await expectNoErrors(page, errors);
  await context.close();
});

test('barra del visor: en el teléfono se abre plegada abajo a la derecha y se despliega hacia arriba', async () => {
  const { page, context, errors } = await newPhone(browser);
  await page.addInitScript(() => localStorage.setItem('obraplan.railPhoneOpen', '0')); // comportamiento real del teléfono
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const sid = await page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('sheets', p).then((l) => l[0].id), pid);
  await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
  await page.waitForSelector('#view-rail.collapsed');
  await settle(page);
  assert.ok(!(await page.locator('#markup-mode').isVisible()), 'plegada: no se ven las herramientas');
  const btn = await page.locator('#rail-toggle').boundingBox();
  const vp = page.viewportSize();
  assert.ok(vp.height - (btn.y + btn.height) < 40 && vp.width - (btn.x + btn.width) < 30, 'botón en la esquina inferior derecha');
  await page.click('#rail-toggle');
  assert.ok(await page.locator('#markup-mode').isVisible());
  const btn2 = await page.locator('#rail-toggle').boundingBox();
  assert.ok(Math.abs(btn2.y - btn.y) < 2, 'el botón no se mueve: la barra crece hacia arriba');
  assert.ok((await page.locator('#add-mode').boundingBox()).y < btn.y);
  // Al volver a entrar en un plano, vuelve a salir plegada aunque se dejara abierta
  await page.goto(`${server.url}#/p/${pid}/plans`);
  await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
  await page.waitForSelector('#view-rail.collapsed');
  await expectNoErrors(page, errors);
  await context.close();
});

test('visor en horizontal: todas las herramientas de la barra y de anotar caben en la pantalla', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const sid = await page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('sheets', p).then((l) => l[0].id), pid);
  await page.setViewportSize({ width: 880, height: 400 });
  await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
  await page.waitForSelector('#stage img, #stage canvas', { timeout: 15000 });
  const outside = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)]
    .filter((b) => b.offsetParent)
    .filter((b) => { const r = b.getBoundingClientRect(); return r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth; })
    .map((b) => b.id || b.dataset.tool || b.dataset.groupBtn || b.className), sel);
  assert.deepEqual(await outside('#view-rail .rail-btn'), []);
  await page.click('#markup-mode');
  await page.waitForSelector('#markup-bar:not(.hidden)');
  assert.deepEqual(await outside('.markup-rail .rail-btn'), []);
  // El desplegable de color se abre entero dentro de la pantalla
  await page.click('[data-group-btn="style"]');
  assert.deepEqual(await outside('.rail-group.open .flyout .markup-color'), []);
  await expectNoErrors(page, errors);
  await context.close();
});

test('visor en horizontal (teléfono): la barra se despliega hacia arriba pegada a la derecha y «ver solo el plano» ocupa la pantalla', async () => {
  const { page, context, errors } = await newPhone(browser);
  await page.addInitScript(() => localStorage.setItem('obraplan.railPhoneOpen', '0'));
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const sid = await page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('sheets', p).then((l) => l[0].id), pid);
  await page.setViewportSize({ width: 832, height: 384 }); // el teléfono del usuario en horizontal
  await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
  await page.waitForSelector('#view-rail.collapsed');
  await settle(page);
  const vp = page.viewportSize();
  const btn = await page.locator('#rail-toggle').boundingBox();
  assert.ok(vp.width - (btn.x + btn.width) < 30 && vp.height - (btn.y + btn.height) < 30, 'plegada: botón en la esquina inferior derecha');
  await page.click('#rail-toggle');
  const btn2 = await page.locator('#rail-toggle').boundingBox();
  assert.ok(Math.abs(btn2.y - btn.y) < 2 && Math.abs(btn2.x - btn.x) < 2, 'el botón no se mueve');
  await page.waitForTimeout(450); // fin de la animación de apertura (rail-up)
  // Las herramientas quedan en columna ENCIMA del botón, alineadas con él (no en fila hacia la izquierda)
  for (const id of ['#add-mode', '#markup-mode']) {
    const b = await page.locator(id).boundingBox();
    assert.ok(b.y + b.height <= btn.y + 1, `${id} encima del botón`);
    assert.ok(b.x > btn.x - b.width - 10 && b.x < btn.x + 4, `${id} en una de las dos columnas (nº 286)`);
    assert.ok(b.y >= 0, `${id} dentro de la pantalla`);
  }
  // Desplegable de enlaces: se ve entero, a la izquierda de la barra
  await page.click('#view-rail [title="Enlaces y adjuntos"]');
  await page.waitForTimeout(350);
  const fly = await page.locator('#view-rail .rail-group.open .flyout').boundingBox();
  assert.ok(fly && fly.x >= 0 && fly.y >= 0 && fly.x + fly.width <= btn.x, 'desplegable a la izquierda y dentro de la pantalla');
  await page.keyboard.press('Escape');
  // Ver solo el plano: sin la barra de arriba, con botón para salir
  const imgBefore = await page.locator('#stage img').boundingBox();
  await page.click('#focus-toggle');
  await page.waitForSelector('.viewer.viewer-full');
  assert.ok(!(await page.locator('.viewer-toolbar').isVisible()));
  assert.ok(await page.locator('#exit-full').isVisible());
  await page.waitForTimeout(400);
  const imgAfter = await page.locator('#stage img').boundingBox();
  assert.ok(imgAfter.height > imgBefore.height, 'el plano se amplía al espacio libre');
  await page.click('#exit-full');
  assert.ok(await page.locator('.viewer-toolbar').isVisible());
  assert.ok(!(await page.locator('#exit-full').isVisible()));
  await expectNoErrors(page, errors);
  await context.close();
});

for (const desktop of [false, true]) test(`fotos del plano: la información y las acciones van en un menú desplegable (${desktop ? 'PC' : 'teléfono'})`, async () => {
  const { page, context, errors } = await newPhone(browser, { desktop });
  if (!desktop) await page.setViewportSize({ width: 384, height: 832 }); // pantalla del Samsung del usuario (nº 215)
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const sid = await page.evaluate(async (p) => {
    const { db, saveFile } = await import('/js/core/db.js');
    const s = (await db.byProject('sheets', p))[0];
    const c = document.createElement('canvas');
    c.width = 800; c.height = 600;
    c.getContext('2d').fillStyle = '#3b82f6';
    c.getContext('2d').fillRect(0, 0, 800, 600);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg'));
    const f1 = await saveFile(p, blob, 'a.jpg'), f2 = await saveFile(p, blob, 'b.jpg');
    await db.put('markups', { id: 'ph1', projectId: p, sheetId: s.id, type: 'photo', points: [[0.5, 0.5]], photoIds: [f1, f2], author: 'Ana Torres', createdAt: Date.now() });
    return s.id;
  }, pid);
  await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
  await page.waitForSelector('[data-photo-pin="ph1"]');
  await settle(page);
  await page.click('[data-photo-pin="ph1"]');
  await page.waitForSelector('.pv-photo img, .pv-photo canvas');
  await page.waitForTimeout(500); // termina la animación de entrada de la ventana
  // Plegado: solo el botón; la foto ocupa la ventana
  assert.ok(await page.locator('#pv-menu-btn').isVisible());
  assert.ok(!(await page.locator('#pv-panel').isVisible()));
  assert.ok(!(await page.locator('[data-pv=delete-all]').isVisible()));
  const vp = page.viewportSize();
  const btn = await page.locator('#pv-menu-btn').boundingBox();
  assert.ok(btn.x + btn.width <= vp.width && btn.y + btn.height <= vp.height, 'botón dentro de la pantalla');
  // No choca con el zoom de la foto
  const zoom = await page.locator('.pv .photo-zoom').boundingBox();
  assert.ok(zoom.x + zoom.width < btn.x, 'el zoom queda a la izquierda del botón');
  // Botón «Añadir» junto al ⋮ (nº 198): entre el zoom y el menú, sin tapar los puntitos
  const add = await page.locator('#pv-add-btn').boundingBox();
  assert.ok(add && add.x + add.width <= btn.x && add.x >= zoom.x + zoom.width, `«Añadir» entre el zoom y el ⋮ ${JSON.stringify([zoom, add, btn])}`);
  const dots = await page.locator('.pv .pv-dots span').last().boundingBox();
  assert.ok(dots.x + dots.width <= add.x || dots.y + dots.height <= add.y, `los puntitos no quedan debajo ${JSON.stringify([dots, add])}`);
  const dot0 = await page.locator('.pv .pv-dots span').first().boundingBox();
  assert.ok(dot0.y + dot0.height <= zoom.y || dot0.x >= zoom.x + zoom.width, `los puntitos no quedan debajo del zoom ${JSON.stringify([dot0, zoom])}`);
  // «Descargar» y «Anotar» arriba a la derecha (nº 199), dentro de la pantalla y encima de la foto
  const top = await page.locator('#pv-download').boundingBox();
  const ann = await page.locator('#pv-annotate').boundingBox();
  const stage = await page.locator('.pv-stage').boundingBox();
  assert.ok(top.y < stage.y + 70 && ann.y < stage.y + 70, 'arriba');
  assert.ok(top.x + top.width <= ann.x && ann.x + ann.width <= vp.width, `en fila a la derecha ${JSON.stringify([top, ann])}`);
  assert.ok(ann.x + ann.width > stage.x + stage.width - 40 && top.x > stage.x + stage.width / 4, `a la derecha ${JSON.stringify([top, ann, stage])}`);
  let dl = page.waitForEvent('download');
  await page.click('#pv-download');
  assert.match((await dl).suggestedFilename(), /_foto_01\.jpg$/);
  // Anotar: un trazo → al volver, «Descargar» deja elegir con anotaciones u original
  await page.click('#pv-annotate');
  await page.waitForSelector('.photo-editor #pe-area .photo-stage-img');
  await settle(page);
  const r = await page.locator('#pe-area').boundingBox();
  await page.mouse.move(r.x + r.width * 0.3, r.y + r.height * 0.4);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(r.x + r.width * (0.3 + i * 0.04), r.y + r.height * 0.5, { steps: 2 });
  await page.mouse.up();
  await page.click('#pe-done');
  await page.waitForSelector('.photo-editor', { state: 'detached' });
  await page.waitForSelector('#pv-photo svg.markups .markups-saved > *');
  await page.waitForTimeout(300);
  await page.click('#pv-download');
  await page.waitForSelector('.modal [data-dl=marked]');
  dl = page.waitForEvent('download');
  await page.click('.modal [data-dl=marked]');
  assert.match((await dl).suggestedFilename(), /_foto_01_anotada\.jpg$/);
  await page.waitForSelector('.modal [data-dl=marked]', { state: 'detached' });
  await page.waitForTimeout(300);
  await page.click('#pv-add-btn');
  await page.waitForSelector('.modal .photo-source [data-src=gallery]');
  await page.locator('.modal:has(.photo-source) [data-close]').first().click();
  await page.waitForSelector('.modal .photo-source', { state: 'detached' });
  await page.waitForTimeout(300);
  // Desplegado hacia arriba con autor, fecha, descripción y acciones
  await page.click('#pv-menu-btn');
  await page.waitForSelector('#pv-panel', { state: 'visible' });
  await page.waitForTimeout(400); // termina la animación de apertura
  const panel = await page.locator('#pv-panel').boundingBox();
  assert.ok(panel.y + panel.height <= btn.y + 1 && panel.y >= 0, `el panel se abre encima del botón y cabe ${JSON.stringify([panel, btn])}`);
  assert.ok(panel.x + panel.width <= vp.width);
  assert.match(await page.locator('.pv-meta').innerText(), /Ana Torres/);
  for (const a of ['add', 'task', 'delete-one', 'delete-all']) assert.ok(await page.locator(`[data-pv=${a}]`).isVisible(), a);
  // Sigue abierto al pasar de foto; tocar la foto lo pliega
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => /Foto 2 de 2/.test(document.querySelector('.modal-head h2').textContent));
  await page.waitForSelector('#pv-panel', { state: 'visible' });
  await page.mouse.click(vp.width / 2, vp.height / 3);
  await page.waitForSelector('#pv-panel', { state: 'hidden' });
  // La descripción se guarda desde el menú
  await page.click('#pv-menu-btn');
  await page.fill('#pv-caption', 'Muro norte');
  await page.locator('#pv-caption').blur();
  await until(page, () => import('/js/core/db.js').then((m) => m.db.get('markups', 'ph1')).then((d) => d.caption === 'Muro norte'));
  await expectNoErrors(page, errors);
  await context.close();
});

for (const desktop of [false, true]) test(`fotos del plano: la tarea creada desde una foto queda pegada a su icono con cualquier zoom (${desktop ? 'PC' : 'teléfono'})`, async () => {
  const { page, context, errors } = await newPhone(browser, { desktop });
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const sid = await page.evaluate(async (p) => {
    const { db, saveFile } = await import('/js/core/db.js');
    const s = (await db.byProject('sheets', p))[0];
    const c = document.createElement('canvas');
    c.width = 400; c.height = 300;
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg'));
    const f = await saveFile(p, blob, 'a.jpg'), g = await saveFile(p, blob, 'b.jpg');
    await db.put('markups', { id: 'phA', projectId: p, sheetId: s.id, type: 'photo', points: [[0.3, 0.6]], photoIds: [f], author: 'Ana', createdAt: Date.now() });
    // Una tarea antigua creada desde una foto: misma altura y un poco a la derecha, sin vínculo guardado
    await db.put('markups', { id: 'phB', projectId: p, sheetId: s.id, type: 'photo', points: [[0.7, 0.3]], photoIds: [g], author: 'Ana', createdAt: Date.now() });
    const { createTask } = await import('/js/core/db.js');
    const project = await db.get('projects', p);
    await createTask(project, { title: 'Antigua', sheetId: s.id, x: 0.74, y: 0.3, photoIds: [g] }, 'Ana');
    return s.id;
  }, pid);
  await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
  await page.waitForSelector('[data-photo-pin="phA"]');
  await settle(page);
  // Crear la tarea desde el visor de la foto
  await page.click('[data-photo-pin="phA"]');
  await page.waitForSelector('#pv-menu-btn');
  await page.waitForTimeout(400);
  await page.click('#pv-menu-btn');
  await page.click('[data-pv=task]');
  await page.fill('input[name=title]', 'Fisura junto al conducto');
  await page.click('.modal [type=submit]');
  const task = await until(page, () => import('/js/core/db.js').then((m) => m.db.all('tasks')).then((l) => l.find((t) => t.title === 'Fisura junto al conducto')));
  assert.equal(task.photoPinId, 'phA');
  await page.click('.drawer [data-act=close]');
  await page.waitForSelector('.drawer', { state: 'detached' });
  await page.waitForSelector(`[data-pin="${task.id}"].pin-on-photo`);
  const gap = async (taskId, photoId) => {
    const a = await page.locator(`[data-pin="${taskId}"]`).boundingBox(), b = await page.locator(`[data-photo-pin="${photoId}"]`).boundingBox();
    const dx = (a.x + a.width / 2) - (b.x + b.width / 2), dy = (a.y + a.height / 2) - (b.y + b.height / 2);
    return { ratio: Math.hypot(dx, dy) / b.width, right: dx > 0, up: dy < 0 };
  };
  const g1 = await gap(task.id, 'phA');
  assert.ok(g1.ratio > 0.4 && g1.ratio < 1.1 && g1.right && g1.up, `pegada arriba a la derecha (${JSON.stringify(g1)})`);
  // La tarea antigua también se dibuja pegada a su foto
  const old = (await page.evaluate(() => import('/js/core/db.js').then((m) => m.db.all('tasks')))).find((t) => t.title === 'Antigua');
  assert.ok(await page.locator(`[data-pin="${old.id}"].pin-on-photo`).count());
  // Con más zoom sigue igual de pegada (la distancia es proporcional al icono)
  const ph = await page.locator('[data-photo-pin="phA"]').boundingBox();
  await page.mouse.move(ph.x + ph.width / 2, ph.y + ph.height / 2);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -200);
  await page.waitForTimeout(300);
  const g2 = await gap(task.id, 'phA');
  assert.ok(Math.abs(g2.ratio - g1.ratio) < 0.15, `misma separación con zoom (${g1.ratio.toFixed(2)} → ${g2.ratio.toFixed(2)})`);
  await expectNoErrors(page, errors);
  await context.close();
});

for (const mode of ['teléfono', 'horizontal', 'PC']) test(`visor: nombre completo del plano abajo en el centro, se renombra y se oculta al ampliar (${mode})`, async () => {
  const { page, context, errors } = await newPhone(browser, { desktop: mode === 'PC' });
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const sid = await page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('sheets', p).then((l) => l.sort((a, b) => a.name.localeCompare(b.name))[0].id), pid);
  if (mode === 'horizontal') await page.setViewportSize({ width: 832, height: 384 });
  await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
  await page.waitForSelector('#sheet-title-chip');
  await settle(page);
  const chip = page.locator('#sheet-title-chip');
  assert.equal(await page.locator('#stc-name').innerText(), 'A-101 Planta baja');
  // Centrado abajo y dentro de la pantalla
  const vp = page.viewportSize(), canvas = await page.locator('#canvas').boundingBox(), b = await chip.boundingBox();
  assert.ok(Math.abs(b.x + b.width / 2 - (canvas.x + canvas.width / 2)) < 3, 'centrado');
  assert.ok(b.y + b.height <= vp.height && canvas.y + canvas.height - (b.y + b.height) < 90, 'abajo');
  // No se monta con el chip de versión ni con la barra
  const v = await page.locator('#version-chip').boundingBox(), r = await page.locator('#rail-toggle').boundingBox();
  const overlap = (p, q) => p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height;
  assert.ok(!overlap(b, v) && !overlap(b, r), 'no tapa el chip de versión ni la barra');
  // Renombrar
  await page.click('#stc-rename');
  await page.fill('.modal input[name=name]', 'A-101 Planta baja · Ventilación y extracción del vestíbulo');
  await page.click('.modal [type=submit]');
  await page.waitForFunction(() => /Ventilación/.test(document.querySelector('#stc-name').textContent));
  assert.match(await page.locator('.sheet-switch-name').innerText(), /Ventilación/);
  await until(page, (s) => import('/js/core/db.js').then((m) => m.db.get('sheets', s)).then((x) => /Ventilación/.test(x.name)), sid);
  // Al ampliar la vista desaparece; al volver, reaparece
  await settle(page);
  await page.click('#focus-toggle');
  await page.waitForSelector('#sheet-title-chip', { state: 'hidden' });
  if (mode === 'PC') await page.click('#focus-toggle');
  else await page.click('#exit-full');
  await page.waitForSelector('#sheet-title-chip', { state: 'visible' });
  await expectNoErrors(page, errors);
  await context.close();
});

test('anotar: no se dibuja fuera de la hoja y los trazos que salen se quedan en el borde', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const sid = await page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('sheets', p).then((l) => l[0].id), pid);
  await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
  await page.waitForSelector('#stage img', { timeout: 15000 });
  await page.waitForTimeout(500);
  await page.click('#markup-mode');
  await page.click('[data-group-btn="draw"]');
  await page.click('.flyout [data-tool="pen"]');
  const img = await page.locator('#stage img').boundingBox();
  const mine = () => page.evaluate(async (s) => (await (await import('/js/core/db.js')).db.all('markups')).filter((m) => m.sheetId === s && m.type === 'pen'), sid);
  // Empieza fuera (debajo de la hoja): no crea nada
  const below = img.y + img.height + 25;
  await page.mouse.move(img.x + 40, below);
  await page.mouse.down();
  await page.mouse.move(img.x + 120, below - 60, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  assert.equal((await mine()).length, 0);
  // Empieza dentro y sale por debajo: se guarda, con todos los puntos dentro de la hoja
  // (el gesto anterior, al empezar fuera, movió el plano: se vuelve a medir)
  const img2 = await page.locator('#stage img').boundingBox();
  await page.mouse.move(img2.x + 60, img2.y + img2.height - 30);
  await page.mouse.down();
  await page.mouse.move(img2.x + 90, img2.y + img2.height + 60, { steps: 8 });
  await page.mouse.up();
  await until(page, (s) => import('/js/core/db.js').then((m) => m.db.all('markups')).then((l) => l.some((x) => x.sheetId === s && x.type === 'pen')), sid);
  const [m] = await mine();
  assert.ok(m.points.every(([x, y]) => x >= 0 && x <= 1 && y >= 0 && y <= 1), JSON.stringify(m.points));
  assert.ok(m.points.some(([, y]) => y === 1));
  await expectNoErrors(page, errors);
  await context.close();
});

test('buscar texto dentro de los planos PDF: resultados en Planos y el visor centra y resalta la palabra', async () => {
  const { PDFDocument, StandardFonts, degrees } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const p1 = pdf.addPage([842, 595]);
  p1.drawText('Ventilacion general', { x: 60, y: 540, size: 14, font });
  p1.drawText('UMA-01 Climatizadora', { x: 100, y: 120, size: 10, font });
  const p2 = pdf.addPage([842, 595]);
  p2.setRotation(degrees(90));
  p2.drawText('UMA-07 Cubierta', { x: 400, y: 300, size: 10, font });
  const b64 = Buffer.from(await pdf.save()).toString('base64');

  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await page.evaluate(async ({ p, b64 }) => {
    const { db, saveFile } = await import('/js/core/db.js');
    const { fileToSheets } = await import('/js/media/media.js');
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const file = new File([bytes], 'climatizacion.pdf', { type: 'application/pdf' });
    const { pdf, sheets } = await fileToSheets(file, () => {});
    const pdfFileId = await saveFile(p, pdf, file.name);
    for (const s of sheets) {
      await db.put('sheets', { id: `clima-${s.pdfPage}`, projectId: p, name: s.name, folder: 'Climatización', version: 1,
        fileId: await saveFile(p, s.blob, s.name), thumbId: await saveFile(p, s.thumb, s.name), width: s.width, height: s.height,
        pdfFileId, pdfPage: s.pdfPage, createdAt: Date.now() });
    }
  }, { p: pid, b64 });
  await page.goto(`${server.url}#/p/${pid}/plans`);
  await page.reload(); // los planos se añadieron por debajo: se vuelve a cargar el proyecto
  await page.waitForSelector('#q');
  await settle(page);
  await page.fill('#q', 'uma-0');
  await page.waitForSelector('.tr-item', { timeout: 15000 });
  await page.waitForFunction(() => /2 plano/.test(document.querySelector('.tr-status')?.textContent || ''), null, { timeout: 15000 });
  assert.equal(await page.locator('.tr-item').count(), 2);
  assert.match(await page.locator('.tr-item').first().innerText(), /UMA-01/);
  // Sin el recuadro de foco del propio campo dentro de la barra
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#q')).boxShadow), 'none');

  // Página 1: la palabra queda en el centro de la pantalla, resaltada
  await page.click('.tr-item[href*="clima-1"]');
  await page.waitForSelector('#find-bar:not(.hidden)', { timeout: 15000 });
  await page.waitForTimeout(700);
  assert.equal(await page.locator('#find-bar .find-n').innerText(), '1 / 1');
  const centerGap = () => page.evaluate(() => {
    const h = document.querySelector('.find-hit.current').getBoundingClientRect();
    const c = document.querySelector('#canvas').getBoundingClientRect();
    return Math.hypot(h.left + h.width / 2 - (c.left + c.width / 2), h.top + h.height / 2 - (c.top + c.height / 2));
  });
  assert.ok((await centerGap()) < 8, `lejos del centro: ${await centerGap()}`);
  const hit = await page.evaluate(() => { const s = document.querySelector('.find-hit.current').style; return [parseFloat(s.left), parseFloat(s.top)]; });
  assert.ok(Math.abs(hit[0] - (100 / 842) * 100) < 1.5 && Math.abs(hit[1] - ((595 - 120 - 10) / 595) * 100) < 3, JSON.stringify(hit));
  // Página girada: también la encuentra donde está
  await page.goto(`${server.url}#/p/${pid}/plans/clima-2?find=UMA-07`);
  await page.waitForSelector('#find-bar:not(.hidden)', { timeout: 15000 });
  await page.waitForTimeout(700);
  assert.ok((await centerGap()) < 8);
  await page.click('[data-find="close"]');
  assert.equal(await page.locator('.find-hit').count(), 0);
  // Al desaparecer el PDF, su texto guardado se limpia
  const left = await page.evaluate(async () => {
    const { db } = await import('/js/core/db.js');
    const { pruneOrphanText } = await import('/js/plans/plantext.js');
    const before = (await db.metaKeys('plantext:')).length;
    const sheet = await db.get('sheets', 'clima-1');
    await db.del('files', sheet.pdfFileId);
    await pruneOrphanText();
    return [before, (await db.metaKeys('plantext:')).length];
  });
  assert.deepEqual(left, [2, 0]);
  await expectNoErrors(page, errors);
  await context.close();
});

test('anotar: línea múltiple, cada trazo sigue desde el final del anterior hasta pulsar Terminar', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const sid = await page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('sheets', p).then((l) => l[0].id), pid);
  await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
  await page.waitForSelector('#stage img', { timeout: 15000 });
  await page.waitForTimeout(500);
  await page.click('#markup-mode');
  await page.click('[data-group-btn="shapes"]');
  await page.click('.flyout [data-tool="polyline"]');
  const img = await page.locator('#stage img').boundingBox();
  const at = (fx, fy) => [img.x + img.width * fx, img.y + img.height * fy];
  const drag = async (from, to) => {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(150);
  };
  const polys = () => page.evaluate(async (s) => (await (await import('/js/core/db.js')).db.all('markups')).filter((m) => m.sheetId === s && m.type === 'polyline'), sid);
  await drag(at(0.2, 0.3), at(0.4, 0.3));
  await drag(at(0.7, 0.9), at(0.4, 0.6)); // empieza lejos: igualmente sale del final anterior
  await drag(at(0.1, 0.1), at(0.6, 0.6));
  assert.equal((await polys()).length, 0, 'no se guarda hasta Terminar');
  assert.match(await page.locator('#markup-finish').innerText(), /3 tramos/);
  // ↶ quita el último tramo
  await page.click('#markup-undo');
  assert.match(await page.locator('#markup-finish').innerText(), /2 tramos/);
  await page.click('#markup-finish');
  await until(page, (s) => import('/js/core/db.js').then((m) => m.db.all('markups')).then((l) => l.some((x) => x.sheetId === s && x.type === 'polyline')), sid);
  const [m] = await polys();
  assert.equal(m.points.length, 3);
  const near = (p, x, y) => Math.abs(p[0] - x) < 0.02 && Math.abs(p[1] - y) < 0.02;
  assert.ok(near(m.points[0], 0.2, 0.3) && near(m.points[1], 0.4, 0.3) && near(m.points[2], 0.4, 0.6), JSON.stringify(m.points));
  assert.ok(await page.locator('#markup-finish.hidden').count());
  await expectNoErrors(page, errors);
  await context.close();
});

test('anotar: resaltar zona, se cierra sobre el primer punto y avisa si queda abierta', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const sid = await page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('sheets', p).then((l) => l[0].id), pid);
  await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
  await page.waitForSelector('#stage img', { timeout: 15000 });
  await page.waitForTimeout(500);
  await page.click('#markup-mode');
  await page.click('[data-group-btn="draw"]');
  await page.click('.flyout [data-tool="zone"]');
  const img = await page.locator('#stage img').boundingBox();
  const at = (fx, fy) => [img.x + img.width * fx, img.y + img.height * fy];
  const drag = async (from, to) => {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(150);
  };
  const zones = () => page.evaluate(async (s) => (await (await import('/js/core/db.js')).db.all('markups')).filter((m) => m.sheetId === s && m.type === 'zone'), sid);
  // Triángulo cerrado: el último trazo termina sobre el primer punto
  await drag(at(0.2, 0.2), at(0.5, 0.2));
  await drag(at(0.5, 0.2), at(0.35, 0.5));
  assert.equal((await zones()).length, 0);
  await drag(at(0.35, 0.5), at(0.2 + 0.004, 0.2 + 0.004));
  await until(page, (s) => import('/js/core/db.js').then((m) => m.db.all('markups')).then((l) => l.some((x) => x.sheetId === s && x.type === 'zone')), sid);
  const [z] = await zones();
  assert.equal(z.points.length, 3);
  assert.equal(await page.locator('.markups-saved [fill-opacity="0.35"]').count(), 1);
  assert.ok(await page.locator('#markup-finish.hidden').count());

  // Zona abierta: «Terminar» avisa y no guarda; «Cerrar y resaltar» la cierra
  await drag(at(0.6, 0.6), at(0.8, 0.6));
  await drag(at(0.8, 0.6), at(0.8, 0.8));
  await page.click('#markup-finish');
  await page.waitForSelector('.toast:has-text("no está cerrada")');
  assert.equal((await zones()).length, 1);
  await page.click('.toast .toast-action');
  await until(page, (s) => import('/js/core/db.js').then((m) => m.db.all('markups')).then((l) => l.filter((x) => x.sheetId === s && x.type === 'zone').length === 2), sid);
  await expectNoErrors(page, errors);
  await context.close();
});

test('anotar: copiar una anotación seleccionada (desplazada, seleccionada y se puede deshacer)', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const sid = await page.evaluate(async (p) => {
    const { db } = await import('/js/core/db.js');
    const s = (await db.byProject('sheets', p))[0];
    await db.put('markups', { id: 'z-orig', projectId: p, sheetId: s.id, type: 'zone', points: [[0.3, 0.3], [0.5, 0.3], [0.5, 0.5], [0.3, 0.5]], color: '#e11d48', width: 0.003, createdAt: Date.now() });
    return s.id;
  }, pid);
  await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
  await page.waitForSelector('#stage img', { timeout: 15000 });
  await settle(page);
  await page.waitForFunction(() => document.querySelectorAll('.markups-saved > *').length > 0);
  await page.waitForTimeout(400);
  const img = await page.locator('#stage img').boundingBox();
  // Pulsación larga dentro de la zona: se selecciona
  await page.mouse.move(img.x + img.width * 0.33, img.y + img.height * 0.47);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await page.waitForSelector('#sel-bar:not(.hidden)');
  const zones = () => page.evaluate(async (s) => (await (await import('/js/core/db.js')).db.all('markups')).filter((m) => m.sheetId === s && m.type === 'zone'), sid);
  await page.click('#sel-copy');
  await until(page, (s) => import('/js/core/db.js').then((m) => m.db.all('markups')).then((l) => l.filter((x) => x.sheetId === s && x.type === 'zone').length === 2), sid);
  const copy = (await zones()).find((m) => m.id !== 'z-orig');
  assert.equal(copy.points.length, 4);
  assert.equal(copy.color, '#e11d48');
  assert.ok(copy.points[0][0] > 0.3 && copy.points[0][1] > 0.3, 'desplazada');
  assert.ok(await page.locator('#sel-bar:not(.hidden)').count(), 'la copia queda seleccionada');
  // Otra copia más y deshacer la última
  await page.click('#sel-copy');
  await until(page, (s) => import('/js/core/db.js').then((m) => m.db.all('markups')).then((l) => l.filter((x) => x.sheetId === s && x.type === 'zone').length === 3), sid);
  await page.click('#sel-done');
  await page.click('#hist-undo');
  await until(page, (s) => import('/js/core/db.js').then((m) => m.db.all('markups')).then((l) => l.filter((x) => x.sheetId === s && x.type === 'zone').length === 2), sid);
  await expectNoErrors(page, errors);
  await context.close();
});

for (const desktop of [false, true]) test(`anotar: al seleccionar se ve quién la hizo y quién la modificó, con fecha y hora (${desktop ? 'PC' : 'teléfono'})`, async () => {
  const { page, context, errors } = await newPhone(browser, { desktop });
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const created = new Date(2026, 10, 28, 9, 15).getTime();
  const sid = await page.evaluate(async ([p, at]) => {
    localStorage.setItem('obraplan.user', 'Ben Ruiz');
    const { db } = await import('/js/core/db.js');
    const s = (await db.byProject('sheets', p))[0];
    await db.put('markups', { id: 'a-orig', projectId: p, sheetId: s.id, type: 'zone', points: [[0.3, 0.3], [0.5, 0.3], [0.5, 0.5], [0.3, 0.5]], color: '#e11d48', width: 0.003, author: 'Ana Torres', createdAt: at });
    return s.id;
  }, [pid, created]);
  await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
  await page.waitForSelector('#stage img', { timeout: 15000 });
  await settle(page);
  await page.waitForFunction(() => document.querySelectorAll('.markups-saved > *').length > 0);
  await page.waitForTimeout(400);
  const img = await page.locator('#stage img').boundingBox();
  const at = [img.x + img.width * 0.4, img.y + img.height * 0.4];
  await page.mouse.move(...at);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await page.waitForSelector('#sel-bar:not(.hidden)');
  const info = page.locator('#sel-info');
  assert.match(await info.innerText(), /Creada por Ana Torres · 28 nov 2026,? 09:15/);
  assert.doesNotMatch(await info.innerText(), /Modificada/);
  // Se ve entero dentro de la pantalla
  const box = await info.boundingBox(), vp = page.viewportSize();
  assert.ok(box.x >= 0 && box.x + box.width <= vp.width && box.y >= 0 && box.y + box.height <= vp.height, 'la autoría se ve en pantalla');
  // Moverla: queda «Modificada por» quien la movió, con la hora
  await page.mouse.move(...at);
  await page.mouse.down();
  await page.mouse.move(at[0] + 30, at[1] + 20, { steps: 6 });
  await page.mouse.up();
  await until(page, () => import('/js/core/db.js').then((m) => m.db.get('markups', 'a-orig')).then((d) => d?.editedBy === 'Ben Ruiz'));
  await page.waitForFunction(() => /Modificada por Ben Ruiz/.test(document.querySelector('#sel-info').innerText));
  const doc = await page.evaluate(() => import('/js/core/db.js').then((m) => m.db.get('markups', 'a-orig')));
  assert.equal(doc.author, 'Ana Torres', 'el autor no cambia');
  assert.ok(Date.now() - doc.editedAt < 60000);
  // Cambiar el color también cuenta como modificación; la copia es de quien la copia, sin «Modificada»
  await page.click('#sel-copy');
  await page.waitForFunction(() => /Creada por Ben Ruiz/.test(document.querySelector('#sel-info').innerText));
  assert.doesNotMatch(await info.innerText(), /Modificada/);
  await expectNoErrors(page, errors);
  await context.close();
});

test('visor con teclado (PC): Ctrl+D copia, Supr elimina, Intro termina la línea múltiple y Retroceso quita un tramo', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const sid = await page.evaluate(async (p) => {
    const { db } = await import('/js/core/db.js');
    const s = (await db.byProject('sheets', p))[0];
    await db.put('markups', { id: 'r-orig', projectId: p, sheetId: s.id, type: 'zone', points: [[0.3, 0.3], [0.5, 0.3], [0.5, 0.5], [0.3, 0.5]], color: '#2563eb', width: 0.003, createdAt: Date.now() });
    return s.id;
  }, pid);
  await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
  await page.waitForSelector('#stage img', { timeout: 15000 });
  await settle(page);
  await page.waitForFunction(() => document.querySelectorAll('.markups-saved > *').length > 0);
  await page.waitForTimeout(400);
  const img = await page.locator('#stage img').boundingBox();
  const count = (type) => page.evaluate(async ([s, t]) => (await (await import('/js/core/db.js')).db.all('markups')).filter((m) => m.sheetId === s && m.type === t).length, [sid, type]);
  await page.mouse.move(img.x + img.width * 0.33, img.y + img.height * 0.47);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await page.waitForSelector('#sel-bar:not(.hidden)');
  await page.keyboard.press('Control+d');
  await until(page, ([s]) => import('/js/core/db.js').then((m) => m.db.all('markups')).then((l) => l.filter((x) => x.sheetId === s && x.type === 'zone').length === 2), [sid]);
  await page.keyboard.press('Delete');
  await until(page, ([s]) => import('/js/core/db.js').then((m) => m.db.all('markups')).then((l) => l.filter((x) => x.sheetId === s && x.type === 'zone').length === 1), [sid]);
  // Línea múltiple: 3 tramos, Retroceso quita uno, Intro la guarda
  await page.click('#markup-mode');
  await page.click('[data-group-btn="shapes"]');
  await page.click('.flyout [data-tool="polyline"]');
  const at = (fx, fy) => [img.x + img.width * fx, img.y + img.height * fy];
  for (const [a, b] of [[at(0.1, 0.1), at(0.2, 0.1)], [at(0.2, 0.1), at(0.2, 0.2)], [at(0.2, 0.2), at(0.25, 0.25)]]) {
    await page.mouse.move(...a);
    await page.mouse.down();
    await page.mouse.move(...b, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(120);
  }
  await page.keyboard.press('Backspace');
  assert.match(await page.locator('#markup-finish').innerText(), /2 tramos/);
  await page.keyboard.press('Enter');
  await until(page, ([s]) => import('/js/core/db.js').then((m) => m.db.all('markups')).then((l) => l.some((x) => x.sheetId === s && x.type === 'polyline' && x.points.length === 3)), [sid]);
  assert.equal(await count('polyline'), 1);
  await expectNoErrors(page, errors);
  await context.close();
});

for (const desktop of [false, true]) {
  test(`visor: los códigos de otros planos escritos en el plano («VER A-501») abren ese plano (nº 132, ${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { PDFDocument, StandardFonts } = await import('pdf-lib');
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const p1 = pdf.addPage([842, 595]);
    p1.drawText('A-101 PLANTA GENERAL', { x: 600, y: 40, size: 14, font }); // su propio código (cajetín): no se enlaza
    p1.drawText('VER DETALLE 3/A-501', { x: 300, y: 300, size: 24, font });
    p1.drawText('Planta 2 y tabla B 3', { x: 60, y: 500, size: 12, font }); // palabras normales: nada
    const p2 = pdf.addPage([842, 595]);
    p2.drawText('A-501 DETALLES', { x: 600, y: 40, size: 14, font });
    const b64 = Buffer.from(await pdf.save()).toString('base64');

    const { page, context, errors } = await newPhone(browser, desktop ? { desktop: true } : {});
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await page.evaluate(async ({ p, b64 }) => {
      const { db, saveFile } = await import('/js/core/db.js');
      const { fileToSheets } = await import('/js/media/media.js');
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const file = new File([bytes], 'arquitectura.pdf', { type: 'application/pdf' });
      const { pdf, sheets } = await fileToSheets(file, () => {});
      const pdfFileId = await saveFile(p, pdf, file.name);
      const names = ['A-101 Planta general', 'A-501 Detalles'];
      for (const s of sheets) {
        await db.put('sheets', { id: `arq-${s.pdfPage}`, projectId: p, name: names[s.pdfPage - 1], folder: 'Arquitectura', version: 1,
          fileId: await saveFile(p, s.blob, s.name), thumbId: await saveFile(p, s.thumb, s.name), width: s.width, height: s.height,
          pdfFileId, pdfPage: s.pdfPage, createdAt: Date.now() });
      }
    }, { p: pid, b64 });
    await page.goto(`${server.url}#/p/${pid}/plans/arq-1`);
    await page.reload();
    await page.waitForSelector('.auto-link', { timeout: 15000 });
    assert.equal(await page.locator('.auto-link').count(), 1);
    const st = await page.locator('.auto-link').evaluate((el) => [parseFloat(el.style.left), parseFloat(el.style.top), parseFloat(el.style.width)]);
    // «A-501» es el final de «VER DETALLE 3/A-501»: la caja empieza bastante a la derecha del inicio del texto (x = 300)
    assert.ok(st[0] > (300 / 842) * 100 + 15 && st[0] < 75, JSON.stringify(st));
    assert.ok(Math.abs(st[1] - ((595 - 300 - 24) / 595) * 100) < 6, JSON.stringify(st));
    // 👁: la capa aparece con su número
    await settle(page);
    await page.click('#filters-toggle');
    assert.equal(await page.locator('#filter-autolinks').innerText(), 'Citas a otros planos (1)');
    await page.click('#filter-autolinks');
    assert.equal(await page.locator('#auto-links').isHidden(), true);
    await page.click('#filter-autolinks');
    await page.click('#filters-toggle');
    // Tocar la cita abre el plano A-501
    await page.waitForTimeout(300);
    const box = await page.locator('.auto-link').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForFunction(() => /plans\/arq-2/.test(location.hash), null, { timeout: 10000 });
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`visor: deslizar (o ← → en PC) pasa por todos los planos del proyecto, de carpeta en carpeta (nº 160, 179, ${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    // Tres planos en una carpeta y uno en su subcarpeta (va antes, como en la lista de Planos: Z-00, Z-01, Z-02, Z-03)
    const { seq, order } = await page.evaluate(async (p) => {
      const { db } = await import('/js/core/db.js');
      const all = (await db.byProject('sheets', p)).filter((s) => !s.docId);
      const base = all[0];
      const names = ['Z-01 Planta', 'Z-02 Planta', 'Z-03 Planta'];
      const ids = [];
      for (const name of names) {
        const id = 'swp-' + name.slice(2, 4);
        await db.put('sheets', { ...base, id, name, folder: 'Deslizar' });
        ids.push(id);
      }
      await db.put('sheets', { ...base, id: 'swp-00', name: 'Z-00 Otra', folder: 'Deslizar/Sub' });
      const { projectSequence } = await import('/js/plans/sheetnav.js');
      const sheets = (await db.byProject('sheets', p)).filter((s) => !s.trashedAt);
      sheets.sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
      const folders = await db.byProject('folders', p);
      return { seq: ids, order: projectSequence({ sheets, folders }).map((s) => s.id) };
    }, pid);
    const pos = (id) => order.indexOf(id);
    assert.deepEqual(['swp-00', ...seq].map(pos), [0, 1, 2, 3].map((k) => pos('swp-00') + k), 'subcarpeta antes que los planos de la carpeta');
    assert.ok(order.length > 4, 'hay planos de otras carpetas');
    await page.goto(`${server.url}#/p/${pid}/plans`);
    await settle(page);
    await page.goto(`${server.url}#/p/${pid}/plans/${seq[0]}`);
    await page.waitForSelector('#stage img', { timeout: 15000 });
    await settle(page);
    const lenBefore = await page.evaluate(() => history.length);
    const current = () => page.evaluate(() => location.hash.split('/').pop());
    const cdp = desktop ? null : await context.newCDPSession(page);
    const go = async (dir) => {
      if (desktop) return page.keyboard.press(dir > 0 ? 'ArrowRight' : 'ArrowLeft');
      const box = await page.locator('.viewer-canvas').boundingBox();
      const y = box.y + box.height / 2, x0 = box.x + box.width / 2 + (dir > 0 ? 120 : -120);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
      for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 - dir * i * 40, y: y + 3 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    // Espera a que el visor del plano nuevo esté pintado (el cambio de dirección llega antes que la pantalla)
    const waitAt = async (id) => {
      const name = `Z-${id.slice(-2)}`;
      await page.waitForFunction((x) => location.hash.endsWith(x), id, { timeout: 8000 }); // el nombre cambia ya al soltar
      await page.waitForFunction((n) => (document.querySelector('#stc-name')?.textContent || '').includes(n) && document.querySelectorAll('#canvas').length === 1 && !document.querySelector('.stage.arriving') && !document.documentElement.dataset.nav, name, { timeout: 8000 });
      assert.equal(await current(), id);
      await page.waitForSelector('#stage img');
      await settle(page);
    };
    // Sin puntitos encima del nombre (se quitaron en el nº 180)
    assert.equal(await page.locator('#sheet-dots, .sd-dot').count(), 0);
    if (!desktop) {
      // A medio deslizar asoma el plano vecino; si se suelta pronto, vuelve a su sitio sin cambiar de plano
      const box = await page.locator('.viewer-canvas').boundingBox();
      const y = box.y + box.height / 2, x0 = box.x + box.width / 2;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
      for (let i = 1; i <= 3; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 - i * 45, y }] });
      const peeking = () => page.evaluate(() => {
        const c = document.querySelector('#canvas').getBoundingClientRect();
        return [...document.querySelectorAll('.sheet-peek')].filter((el) => { const q = el.getBoundingClientRect(); return q.right > c.left + 1 && q.left < c.right - 1; }).length;
      });
      assert.equal(await peeking(), 1);
      assert.match(await page.locator('#stage').evaluate((el) => el.style.translate), /^-\d+px/);
      await page.waitForTimeout(250); // despacio: no es un gesto rápido
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForFunction(() => !document.querySelector('#stage').style.translate && !document.querySelector('#stage').getAnimations().length);
      assert.equal(await peeking(), 0);
      assert.equal(await current(), seq[0]);
    }
    // El plano nuevo está ajustado a la pantalla desde su primer fotograma (nº 166: antes se pintaba a tamaño real → destello)
    await page.evaluate(() => {
      window.__firstPaint = null;
      document.querySelector('#stage').dataset.seen = '1'; // el del plano actual no cuenta
      new MutationObserver((list, obs) => {
        const st = document.querySelector('#stage');
        if (!st || st.dataset.seen) return;
        st.dataset.seen = '1';
        obs.disconnect();
        window.__firstPaint = st.style.transform || 'sin ajustar'; // antes de cualquier espera del visor
      }).observe(document.getElementById('app'), { childList: true, subtree: true });
    });
    await go(1);
    await waitAt(seq[1]);
    assert.match(await page.evaluate(() => window.__firstPaint), /scale\(/, 'primer fotograma sin ajustar');
    await go(1);
    await waitAt(seq[2]);
    // Y hacia atrás vuelve por el mismo orden
    await go(-1);
    await waitAt(seq[1]);
    await go(-1);
    await waitAt(seq[0]);
    // Hacia atrás pasa a la subcarpeta (otra carpeta)
    await go(-1);
    await waitAt('swp-00');
    await go(1);
    await waitAt(seq[0]);
    await go(1);
    await waitAt(seq[1]);
    // Botones ‹ › junto al nombre del plano (nº 207): en PC pasan de plano; en el teléfono no se ven (se desliza)
    if (desktop) {
      assert.match(await page.locator("#version-chip").innerText(), /^V1 - Subido: \d{2} \S+ \d{4}$/);
      assert.ok(await page.locator('#stc-next').isVisible());
      assert.match(await page.locator('#stc-next').getAttribute('title'), /Plano siguiente: Z-03/);
      await page.click('#stc-next');
      await waitAt(seq[2]);
      await page.click('#stc-prev');
      await waitAt(seq[1]);
    } else {
      assert.equal(await page.locator('#stc-prev').isVisible(), false);
      assert.equal(await page.locator('#stc-next').isVisible(), false);
    }
    // No se acumulan en el historial: Atrás vuelve a la lista de Planos
    assert.equal(await page.evaluate(() => history.length), lenBefore);
    if (!desktop) {
      // Con el plano ampliado, arrastrar mueve el plano y no cambia de plano
      await page.evaluate(() => document.querySelector('#zoom-in, [data-zoom=in]')?.click());
      const box = await page.locator('.viewer-canvas').boundingBox();
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2 - 60, y: box.y + box.height / 2 - 60 }, { x: box.x + box.width / 2 + 60, y: box.y + box.height / 2 + 60 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + box.width / 2 - 140, y: box.y + box.height / 2 - 140 }, { x: box.x + box.width / 2 + 140, y: box.y + box.height / 2 + 140 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(300);
      await go(1);
      await page.waitForTimeout(1200);
      assert.equal(await current(), seq[1], 'con zoom no cambia de plano');
    }
    // Doble toque (doble clic en PC) en el plano ampliado: vuelve a verse entero y ya se puede deslizar (nº 189)
    {
      await page.evaluate(() => { for (let i = 0; i < 3; i++) document.querySelector('#zoom-in')?.click(); });
      const scale = () => page.locator('#stage').evaluate((el) => +(/scale\(([\d.]+)/.exec(el.style.transform)?.[1] || 0));
      const zoomed = await scale();
      const box = await page.locator('.viewer-canvas').boundingBox();
      const x = box.x + box.width / 2 + 7, y = box.y + box.height / 2 + 9;
      if (desktop) await page.mouse.dblclick(x, y);
      else for (let k = 0; k < 2; k++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await page.waitForTimeout(80);
      }
      await page.waitForTimeout(700);
      const fitted = await scale();
      assert.ok(fitted < zoomed / 1.5, `vuelve a verse entero (${zoomed} → ${fitted})`);
      const fitScale = await page.evaluate(() => {
        const r = document.querySelector('#canvas').getBoundingClientRect(), img = document.querySelector('#stage img');
        return Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight) * 0.95;
      });
      assert.ok(Math.abs(fitted - fitScale) / fitScale < 0.02, 'ajustado a la pantalla');
      await go(1);
      await waitAt(seq[2]);
      await go(-1);
      await waitAt(seq[1]);
      // Muy alejado también se puede deslizar
      await page.evaluate(() => { for (let i = 0; i < 4; i++) document.querySelector('#zoom-out')?.click(); });
      await page.waitForTimeout(200);
      await go(1);
      await waitAt(seq[2]);
      await go(-1);
      await waitAt(seq[1]);
    }
    // En el último plano del proyecto: avisa y no se mueve
    const last = order[order.length - 1];
    await page.goto(`${server.url}#/p/${pid}/plans/${last}`);
    await page.waitForFunction((id) => location.hash.endsWith(id) && document.querySelectorAll('#canvas').length === 1, last);
    await page.waitForSelector('#stage img');
    await settle(page);
    await go(1);
    await page.waitForSelector('.toast', { timeout: 5000 });
    assert.match(await page.locator('.toast').last().innerText(), /último plano del proyecto/);
    assert.equal(await current(), last);
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`anotar: «Recortar resaltado» va dentro del grupo de dibujo y la primera vez muestra un vídeo que avisa de que es experimental (nº 186 y 248, ${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, desktop ? { desktop: true } : {});
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    const sid = await page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('sheets', p).then((l) => l[0].id), pid);
    await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
    await page.waitForSelector('#stage img', { timeout: 15000 });
    await page.waitForTimeout(500);
    await page.click('#markup-mode');
    // Ya no es un botón suelto de la barra: está en el desplegable del lápiz/rotulador/zona
    assert.equal(await page.locator('.markup-rail .rail-tools > [data-tool="clip"]').count(), 0);
    assert.equal(await page.locator('.rail-group[data-group="draw"] .flyout [data-tool="clip"]').count(), 1);
    await page.click('[data-group-btn="draw"]');
    await page.click('.flyout [data-tool="clip"]');
    await page.waitForSelector('.tut-card', { timeout: 5000 });
    assert.match(await page.textContent('.tut-card'), /experimental/i);
    assert.match(await page.textContent('.tut-card'), /Recortar resaltado/);
    // Es un vídeo que se reproduce solo (nº 248)
    await page.waitForFunction(() => document.querySelector('.tut-card video').currentTime > 0.3);
    assert.equal(await page.isVisible('#clip-cut'), true, 'el recuadro y sus botones siguen activos');
    await page.click('.tut-card [data-tut="close"]');
    await page.waitForSelector('.tut-wrap', { state: 'detached' });
    // Cambiar a otra herramienta y volver: no se repite; el botón del grupo no se queda en «recortar»
    await page.click('[data-group-btn="draw"]');
    await page.click('.flyout [data-tool="pen"]');
    await page.click('[data-group-btn="draw"]');
    await page.click('.flyout [data-tool="clip"]');
    await page.waitForTimeout(700);
    assert.equal(await page.locator('.tut-card').count(), 0, 'el tutorial solo sale la primera vez');
    // Botón «Ver vídeo» junto a «Dejar solo dentro» (nº 188): lo vuelve a abrir cuando se quiera
    const help = page.locator('#clip-help');
    assert.equal(await help.isVisible(), true);
    const [kb, hb] = [await page.locator('#clip-keep').boundingBox(), await help.boundingBox()];
    assert.ok(hb.x >= kb.x + kb.width - 1 || hb.y >= kb.y + kb.height - 1, 'va después de «Dejar solo dentro»');
    const vw = page.viewportSize().width;
    assert.ok(hb.x + hb.width <= vw, 'cabe en la pantalla');
    await help.click();
    await page.waitForSelector('.tut-card', { timeout: 5000 });
    assert.match(await page.textContent('.tut-card'), /experimental/i);
    await page.click('.tut-card [data-tut="close"]');
    await page.waitForSelector('.tut-wrap', { state: 'detached' });
    await page.click('[data-group-btn="draw"]');
    await page.click('.flyout [data-tool="pen"]');
    assert.equal(await help.isVisible(), false, 'solo con Recortar');
    await expectNoErrors(page, errors);
    await context.close();
  });
}

test('visor: el PDF a la vista sigue nítido aunque se lean otros PDF en segundo plano (nº 206)', async () => {
  // Informe del usuario (v211, 47 planos): «Cannot read properties of null (reading 'sendWithPromise')» en hires.js. La caché
  // guardaba 3 PDF abiertos y, al leer el texto de otros planos, cerraba el del plano que se estaba ampliando.
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const files = [];
  for (let i = 1; i <= 5; i++) {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const pg = pdf.addPage([842, 595]);
    pg.drawText(`Plano ${i} UMA-0${i}`, { x: 80, y: 300, size: 18, font });
    for (let k = 0; k < 40; k++) pg.drawLine({ start: { x: 20 + k * 20, y: 20 }, end: { x: 20 + k * 20, y: 575 }, thickness: 0.5 });
    files.push(Buffer.from(await pdf.save()).toString('base64'));
  }
  const { page, context, errors } = await newPhone(browser, { desktop: true });
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await page.evaluate(async ({ p, files }) => {
    const { db, saveFile } = await import('/js/core/db.js');
    const { fileToSheets } = await import('/js/media/media.js');
    for (const [i, b64] of files.entries()) {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const file = new File([bytes], `p${i + 1}.pdf`, { type: 'application/pdf' });
      const { pdf, sheets: [s] } = await fileToSheets(file, () => {});
      const pdfFileId = await saveFile(p, pdf, file.name);
      await db.put('sheets', { id: `pdf-${i + 1}`, projectId: p, name: `P-0${i + 1} Plano`, folder: 'PDF', version: 1,
        fileId: await saveFile(p, s.blob, s.name), thumbId: await saveFile(p, s.thumb, s.name), width: s.width, height: s.height,
        pdfFileId, pdfPage: 1, createdAt: Date.now() });
    }
  }, { p: pid, files });
  await page.goto(`${server.url}#/p/${pid}/plans/pdf-1`);
  await page.reload();
  await page.waitForSelector('#stage img', { timeout: 15000 });
  await settle(page);
  const c = await page.locator('#canvas').boundingBox();
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
  for (let i = 0; i < 9; i++) await page.mouse.wheel(0, -200);
  await page.waitForSelector('#stage canvas.hires', { timeout: 15000 });
  // Se leen los otros 4 PDF (como hace la búsqueda de texto en segundo plano): antes cerraban el del plano a la vista
  await page.evaluate(async () => {
    const { db } = await import('/js/core/db.js');
    const { sheetTextIndex } = await import('/js/plans/plantext.js');
    for (const id of ['pdf-2', 'pdf-3', 'pdf-4', 'pdf-5']) await sheetTextIndex(await db.get('sheets', id));
  });
  // Más zoom y desplazamiento: la capa nítida se vuelve a dibujar sin errores
  await page.evaluate(() => document.querySelector('#stage canvas.hires')?.setAttribute('data-old', '1'));
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -200);
  await page.mouse.wheel(120, 0);
  await page.waitForSelector('#stage canvas.hires:not([data-old])', { timeout: 15000 });
  await page.waitForTimeout(500);
  await expectNoErrors(page, errors);
  await context.close();
});

for (const desktop of [false, true]) {
  test(`deslizadores de grosor, letra y atenuación (nº 297): selección y lo siguiente que se dibuje (${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    const shot = async (n) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${n}-${desktop ? 'pc' : 'tel'}.png` });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    const sid = await page.evaluate(async (p) => {
      const { db } = await import('/js/core/db.js');
      const s = (await db.byProject('sheets', p))[0];
      const base = { projectId: p, sheetId: s.id, color: '#db2777', createdAt: Date.now() };
      await db.put('markups', { ...base, id: 'd-rect', type: 'rect', points: [[0.2, 0.2], [0.45, 0.35]], width: 0.004 });
      await db.put('markups', { ...base, id: 'd-zone', type: 'zone', points: [[0.55, 0.2], [0.8, 0.2], [0.8, 0.35], [0.55, 0.35]], width: 0.004 });
      await db.put('markups', { ...base, id: 'd-text', type: 'text', text: 'Ducto', points: [[0.3, 0.5]], width: 0, fontSize: 0.05 });
      await db.put('markups', { ...base, id: 'd-xss', type: 'marker', points: [[0.1, 0.1], [0.12, 0.1]], width: 0.004, opacity: '"/><img src=x onerror=alert(1)>' });
      return s.id;
    }, pid);
    const doc = (id) => page.evaluate((i) => import('/js/core/db.js').then((m) => m.db.get('markups', i)), id);
    const saved = (id, key, was) => until(page, ([i, k, w]) => import('/js/core/db.js').then((m) => m.db.get('markups', i)).then((d) => d && d[k] !== undefined && d[k] !== w), [id, key, was]);
    await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
    await page.waitForSelector('#stage img', { timeout: 15000 });
    await settle(page);
    await page.waitForFunction(() => document.querySelectorAll('.markups-saved > *').length === 4);
    await page.waitForTimeout(400);
    assert.equal(await page.locator('.markups-saved img').count(), 0, 'una opacidad manipulada no entra en la página');
    const img = await page.locator('#stage img').boundingBox();
    const pick = async (x, y) => {
      if (await page.locator('#sel-bar:not(.hidden)').count()) await page.click('#sel-done');
      await page.mouse.move(img.x + img.width * x, img.y + img.height * y);
      await page.mouse.down();
      await page.waitForTimeout(700);
      await page.mouse.up();
      await page.waitForSelector('#sel-bar:not(.hidden)');
    };
    const keys = (host) => page.locator(`${host} [data-style]`).evaluateAll((l) => l.map((i) => i.dataset.style));
    /** Arrastra de verdad el mando hasta `to` (0-1); con el dedo en el teléfono. */
    const slide = async (sel, to, mid = () => {}) => {
      const l = page.locator(sel);
      const b = await l.boundingBox();
      const pos = Number(await l.inputValue()) / 200;
      const x = (f) => b.x + 12 + (b.width - 24) * f, y = b.y + b.height / 2;
      if (desktop) {
        await page.mouse.move(x(pos), y);
        await page.mouse.down();
        await page.mouse.move(x(to), y, { steps: 8 });
        await mid();
        await page.mouse.up();
      } else {
        const cdp = await context.newCDPSession(page);
        const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([px, py]) => ({ x: px, y: py })) });
        await touch('touchStart', [[x(pos), y]]);
        for (let i = 1; i <= 8; i++) await touch('touchMove', [[x(pos + ((to - pos) * i) / 8), y + i]]);
        await mid();
        await touch('touchEnd', []);
      }
      await page.waitForTimeout(80);
    };
    const view = () => page.locator('#stage').evaluate((el) => el.style.transform);

    // Línea: se ve cambiar mientras se desliza, se guarda una vez al soltar y se deshace de una vez
    await pick(0.2, 0.28);
    assert.deepEqual(await keys('#sel-sliders'), ['width']);
    const still = await view();
    const drawn = () => page.locator('[data-markup="d-rect"] rect').getAttribute('stroke-width').then(Number);
    const thin = await drawn();
    await slide('#sel-sliders [data-style="width"]', 0.95, async () => {
      assert.ok(await drawn() > thin * 3, 'se ve al instante');
      assert.equal((await doc('d-rect')).width, 0.004, 'no se guarda a cada paso');
    });
    await saved('d-rect', 'width', 0.004);
    const thick = (await doc('d-rect')).width;
    assert.ok(thick > 0.012, String(thick));
    assert.equal(await view(), still, 'el plano no se mueve al deslizar');
    await shot('linea');
    await page.keyboard.press('Control+z');
    await until(page, () => import('/js/core/db.js').then((m) => m.db.get('markups', 'd-rect')).then((d) => d.width === 0.004));
    await page.keyboard.press('Control+y');
    await saved('d-rect', 'width', 0.004);

    // Resaltado: grosor y atenuación
    await pick(0.67, 0.28);
    assert.deepEqual(await keys('#sel-sliders'), ['width', 'fade']);
    await slide('#sel-sliders [data-style="fade"]', 0.9);
    await saved('d-zone', 'opacity');
    const faded = (await doc('d-zone')).opacity;
    assert.ok(faded > 0.08 && faded < 0.25, String(faded));
    assert.equal(Number(await page.locator('[data-markup="d-zone"] path').getAttribute('fill-opacity')), faded);
    await shot('zona');

    // Texto: solo el tamaño de la letra
    await pick(0.33, 0.495);
    assert.deepEqual(await keys('#sel-sliders'), ['letter']);
    await slide('#sel-sliders [data-style="letter"]', 0.1);
    await saved('d-text', 'fontSize', 0.05);
    assert.ok((await doc('d-text')).fontSize < 0.03);
    // Todo cabe en pantalla
    const bar = await page.locator('#sel-bar').boundingBox(), vp = page.viewportSize();
    assert.ok(bar.x >= 0 && bar.x + bar.width <= vp.width && bar.y + bar.height <= vp.height);
    await page.click('#sel-done');

    // Lo siguiente que se dibuje: el rotulador sale con lo elegido, que no cambia el grosor del lápiz
    await page.click('#markup-mode');
    await page.click('[data-group-btn="draw"]');
    await page.click('.flyout [data-tool="marker"]');
    await page.click('[data-group-btn="style"]');
    assert.deepEqual(await keys('#markup-bar'), ['width', 'fade']);
    await slide('#markup-bar [data-style="fade"]', 0.2);
    await slide('#markup-bar [data-style="width"]', 0.8);
    assert.ok(await page.locator('.rail-group.open .flyout-style').count(), 'el menú sigue abierto al deslizar');
    await shot('menu');
    const set = await page.evaluate(() => JSON.parse(localStorage.getItem('obraplan.markup')));
    assert.ok(set.marker > 40 && set.width === 4 && set.fade < 0.3, JSON.stringify(set));
    await page.click('[data-group-btn="style"]');
    await page.mouse.move(img.x + img.width * 0.2, img.y + img.height * 0.7);
    await page.mouse.down();
    await page.mouse.move(img.x + img.width * 0.5, img.y + img.height * 0.7, { steps: 6 });
    await page.mouse.up();
    await until(page, () => import('/js/core/db.js').then((m) => m.db.all('markups')).then((l) => l.some((x) => x.type === 'marker' && x.opacity > 0.7)));
    await expectNoErrors(page, errors);
    await context.close();
  });
}
