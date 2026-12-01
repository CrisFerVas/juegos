// Flujos principales de la app en un teléfono simulado (modo local, sin servidor).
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

test('arranca, carga el proyecto de ejemplo y recorre todas las pantallas sin errores', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  assert.ok(await page.locator('.empty').isVisible(), 'sin proyectos se ve el estado vacío');
  assert.ok(await page.evaluate(() => document.body.classList.contains('home-screen')), 'la pantalla de inicio lleva su fondo');

  const pid = await loadDemo(page);
  assert.equal(await page.evaluate(() => document.body.classList.contains('home-screen')), false);
  for (const section of ['dashboard', 'plans', 'tasks', 'models', 'forms', 'team', 'settings', 'trash']) {
    await page.goto(`${server.url}#/p/${pid}/${section}`);
    await page.waitForSelector('.appbar', { timeout: 10000 });
    await page.waitForTimeout(250);
  }
  // Botón Inicio de la barra superior
  await page.click('.appbar-home');
  await page.waitForSelector('.project-card');
  assert.equal(await page.locator('.project-card').count(), 1);

  for (const sec of ['', 'apariencia', 'copia', 'almacenamiento', 'acerca', 'diagnostico']) {
    await page.goto(`${server.url}#/config/${sec}`);
    await page.waitForSelector(sec ? `#sec-${sec}` : '.config-index');
  }
  await page.waitForSelector('#diag-body .kv');
  await expectNoErrors(page, errors);
  await context.close();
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

test('papelera: mover un plano y restaurarlo con sus tareas', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const sheetsActive = () => page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('sheets', p).then((l) => l.filter((s) => !s.trashedAt).length), pid);
  const total = await sheetsActive();
  const tasks = await countStore(page, 'tasks');

  // Abrir la carpeta y el diálogo de edición del primer plano
  if (!(await page.locator('[data-edit]').first().isVisible())) await page.locator('.folder-toggle').first().click();
  await page.locator('[data-edit]').first().click();
  await page.click('.modal #del');
  await until(page, (n) => import('/js/core/db.js').then((m) => m.db.all('sheets')).then((l) => l.filter((s) => !s.trashedAt).length === n - 1), total, { timeout: 10000 });

  await page.goto(`${server.url}#/p/${pid}/trash`);
  await page.click('[data-restore]');
  await until(page, (n) => import('/js/core/db.js').then((m) => m.db.all('sheets')).then((l) => l.filter((s) => !s.trashedAt).length === n), total, { timeout: 10000 });
  assert.equal(await countStore(page, 'tasks'), tasks, 'las tareas del plano se conservan');
  await expectNoErrors(page, errors);
  await context.close();
});

test('copia de seguridad .zip: se crea y se restaura en un teléfono vacío', async () => {
  const a = await newPhone(browser);
  await openApp(a.page, server.url);
  await loadDemo(a.page);
  const counts = {};
  for (const s of ['projects', 'sheets', 'tasks', 'files', 'markups']) counts[s] = await countStore(a.page, s);
  const zipB64 = await a.page.evaluate(async () => {
    const { buildBackupZip } = await import('/js/backup/devicebackup.js');
    const r = await buildBackupZip();
    const blob = r.blob || r;
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
  });
  assert.ok(zipB64.length > 1000, 'el zip tiene contenido');
  await expectNoErrors(a.page, a.errors);
  await a.context.close();

  const b = await newPhone(browser);
  await openApp(b.page, server.url);
  assert.equal(await countStore(b.page, 'projects'), 0);
  await b.page.evaluate(async (data) => {
    const bin = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const { restoreFromZip } = await import('/js/backup/devicebackup.js');
    await restoreFromZip(new File([bin], 'copia.zip', { type: 'application/zip' }));
  }, zipB64);
  for (const [s, n] of Object.entries(counts)) assert.equal(await countStore(b.page, s), n, `almacén ${s} restaurado`);
  await expectNoErrors(b.page, b.errors);
  await b.context.close();
});

test('migración: los datos de una base de datos antigua (v1) siguen apareciendo', async () => {
  const { page, context, errors } = await newPhone(browser);
  // Primero se crea, sin la app, una base de datos como la de las primeras versiones
  await page.goto(`${server.url}icons/icon-64.png`);
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('obraplan', 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          db.createObjectStore('projects', { keyPath: 'id' });
          for (const s of ['members', 'sheets', 'tasks', 'files']) db.createObjectStore(s, { keyPath: 'id' }).createIndex('projectId', 'projectId');
        };
        req.onsuccess = () => {
          const tx = req.result.transaction(['projects', 'tasks'], 'readwrite');
          tx.objectStore('projects').put({ id: 'p-antiguo', name: 'Proyecto antiguo', createdAt: 1, updatedAt: 1 });
          tx.objectStore('tasks').put({ id: 't1', projectId: 'p-antiguo', number: 1, title: 'Tarea antigua', status: 'p2', createdAt: 1, updatedAt: 1 });
          tx.oncomplete = () => (req.result.close(), resolve());
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      })
  );
  await openApp(page, server.url);
  await page.waitForSelector('.project-card');
  assert.match(await page.locator('.project-card h3').innerText(), /Proyecto antiguo/);
  await page.click('.project-card');
  await page.waitForSelector('.appbar');
  await page.goto(`${server.url}#/p/p-antiguo/tasks`);
  await page.waitForFunction(() => document.querySelector('#view').innerText.includes('Tarea antigua'), null, { timeout: 10000 });
  await expectNoErrors(page, errors);
  await context.close();
});

test('pantalla de inicio: solo los proyectos (sin resumen) y buscador de proyectos', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  await loadDemo(page);
  await page.click('.appbar-home');
  await page.waitForSelector('.project-card');
  // El resumen de tareas está en el Panel de cada proyecto, no en el inicio
  assert.equal(await page.locator('.home-stats, .home-attention, .home-summary').count(), 0);
  assert.match(await page.locator('.project-card').first().innerText(), /8\s*abiertas/);
  // Portada con la miniatura del primer plano
  await page.waitForFunction(() => document.querySelector('.project-cover img')?.src.startsWith('blob:'));

  // Varios proyectos → aparece el buscador
  await page.evaluate(async () => {
    const { createProject } = await import('/js/core/db.js');
    for (const name of ['Hospital Norte', 'Colegio Sur', 'Nave Industrial']) await createProject({ name });
  });
  await page.reload();
  await page.waitForSelector('#project-search');
  await page.fill('#project-search', 'colegio');
  assert.equal(await page.locator('.project-card:visible').count(), 1);
  await expectNoErrors(page, errors);
  await context.close();
});

test('temas: al instalar la app, «Como el sistema» con Azul Acero (v136)', async () => {
  const { page, context, errors } = await newPhone(browser);
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page, server.url, '#/config/apariencia');
  await page.waitForSelector('.theme-swatch');
  const css = (v) => page.evaluate((name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(), v);
  assert.equal(await page.locator('.theme-swatch.on .theme-name').innerText(), 'Azul Acero');
  assert.equal(await page.locator('[data-mode="system"]').evaluate((b) => b.classList.contains('on') || b.getAttribute('aria-pressed') === 'true' || b.classList.contains('active')), true);
  assert.equal((await css('--bg')).toUpperCase(), '#060A15');
  await page.emulateMedia({ colorScheme: 'light' });
  assert.equal((await css('--bg')).toUpperCase(), '#EEF3FB');
  await expectNoErrors(page, errors);
  await context.close();
});

test('temas: 4 temas en claro/oscuro, «Como el sistema» sigue al teléfono y los temas antiguos pasan a Sistema', async () => {
  const { page, context, errors } = await newPhone(browser);
  // Configuración de una versión anterior (tema Grafito, que ya no existe)
  await page.goto(`${server.url}icons/icon-64.png`);
  await page.evaluate(() => {
    localStorage.setItem('obraplan.themeConfig', JSON.stringify({ mode: 'light', preset: 'grafito', custom: { accent: '#ff0000' } }));
    localStorage.setItem('obraplan.theme', 'light');
  });
  await openApp(page, server.url, '#/config/apariencia');
  await page.waitForSelector('.theme-swatch');
  const css = (v) => page.evaluate((name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(), v);
  assert.equal(await page.locator('.theme-swatch').count(), 4);
  assert.equal(await page.locator('.theme-swatch.on .theme-name').innerText(), 'Sistema');
  assert.equal((await css('--bg')).toUpperCase(), '#F2F2F7');

  // Azul Acero en oscuro
  await page.click('[data-preset="acero"]');
  await settle(page);
  await page.click('[data-mode="dark"]');
  await settle(page);
  assert.equal((await css('--bg')).toUpperCase(), '#060A15');
  assert.equal((await css('--accent')).toUpperCase(), '#3B82F6');
  assert.equal(await page.getAttribute('meta[name=theme-color]', 'content'), '#0B1530');

  // Como el sistema: cambia con el modo del teléfono
  await page.click('[data-mode="system"]');
  await settle(page);
  await page.emulateMedia({ colorScheme: 'light' });
  assert.equal((await css('--bg')).toUpperCase(), '#EEF3FB');
  await page.emulateMedia({ colorScheme: 'dark' });
  assert.equal((await css('--bg')).toUpperCase(), '#060A15');

  // Se conserva al recargar (sin destellos: la hoja la pone index.html antes de la app)
  await page.reload();
  assert.equal(await page.evaluate(() => !!document.getElementById('theme-vars')), true);
  assert.equal((await css('--bg')).toUpperCase(), '#060A15');
  await expectNoErrors(page, errors);
  await context.close();
});

test('visor: los iconos del plano se ven pequeños con el plano entero y crecen al ampliar', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const sid = await page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('sheets', p).then((l) => l[0].id), pid);
  assert.deepEqual(await page.evaluate(async () => {
    const { pinScaleFor: f } = await import('/js/views/viewer.js');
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

test('panel: gráfico de avance con 4 vistas, detalle al pasar y tabla', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  // Cálculo de la serie (lógica pura)
  const s = await page.evaluate(async () => {
    const { progressSeries, categoryProgress } = await import('/js/project/progresschart.js');
    const d = 86400000;
    const now = Date.now();
    const tasks = [
      { createdAt: now - 20 * d, status: 'p1' },
      { createdAt: now - 15 * d, status: 'done', completedAt: now - 3 * d, category: 'A' },
      { createdAt: now - 2 * d, status: 'p2', category: 'A' },
    ];
    const r = progressSeries(tasks, now);
    const last = r.points[r.points.length - 1];
    return { unit: r.unit, last, cats: categoryProgress(tasks) };
  });
  assert.equal(s.unit, 'semana');
  assert.deepEqual([s.last.total, s.last.closed, s.last.open], [3, 1, 2]);
  assert.deepEqual(s.cats.map((c) => [c.label, c.closed, c.total]), [['A', 1, 2], ['Sin categoría', 0, 1]]);

  await page.goto(`${server.url}#/p/${pid}/dashboard`);
  await page.waitForSelector('#progress-chart .viz-svg');
  await settle(page);
  assert.match(await page.locator('#progress-chart .viz-sub').innerText(), /20 % de las tareas cerradas · 2 de 10/);
  assert.equal(await page.locator('#progress-chart .viz-line').count(), 2);
  await page.locator('#progress-chart').scrollIntoViewIfNeeded();
  const b2 = await page.locator('#progress-chart .viz-hit').boundingBox();
  await page.mouse.move(b2.x + b2.width - 4, b2.y + 40);
  await page.waitForSelector('#progress-chart .viz-tip:not([hidden])');
  assert.match(await page.locator('#progress-chart .viz-tip').innerText(), /Total 10/);
  for (const v of ['pendientes', 'ritmo']) {
    await page.click(`[data-view=${v}]`);
    await page.waitForSelector('#progress-chart .viz-svg');
  }
  assert.ok((await page.locator('#progress-chart .viz-bar').count()) >= 1);
  await page.click('[data-view=categoria]');
  assert.equal(await page.locator('#progress-chart .viz-cat').count(), 7);
  await page.click('#progress-chart .viz-table-btn');
  assert.equal(await page.locator('#progress-chart .viz-tbl tbody tr').count(), 7);
  // Se recuerda la vista elegida
  await page.reload();
  await page.waitForSelector('#progress-chart [data-view=categoria][aria-selected=true]');
  await expectNoErrors(page, errors);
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
  // Las herramientas quedan en columna ENCIMA del botón, alineadas con él (no en fila hacia la izquierda)
  for (const id of ['#add-mode', '#markup-mode']) {
    const b = await page.locator(id).boundingBox();
    assert.ok(b.y + b.height <= btn.y + 1, `${id} encima del botón`);
    assert.ok(Math.abs(b.x - btn.x) < 4, `${id} en la misma columna`);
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
  // Desplegado hacia arriba con autor, fecha, descripción y acciones
  await page.click('#pv-menu-btn');
  await page.waitForSelector('#pv-panel', { state: 'visible' });
  await page.waitForTimeout(400); // termina la animación de apertura
  const panel = await page.locator('#pv-panel').boundingBox();
  assert.ok(panel.y + panel.height <= btn.y + 1 && panel.y >= 0, `el panel se abre encima del botón y cabe ${JSON.stringify([panel, btn])}`);
  assert.ok(panel.x + panel.width <= vp.width);
  assert.match(await page.locator('.pv-meta').innerText(), /Ana Torres/);
  for (const a of ['annotate', 'add', 'task', 'delete-one', 'delete-all']) assert.ok(await page.locator(`[data-pv=${a}]`).isVisible(), a);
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

test('configuración en el teléfono: un índice y cada opción abre solo su ventana', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url, '#/config');
  await page.waitForSelector('.config-index');
  assert.equal(await page.locator('.config-card').count(), 0, 'el índice no muestra ninguna ventana');
  assert.ok((await page.locator('.config-index-item').count()) >= 10);
  await page.click('.config-index-item[href="#/config/fotos"]');
  await page.waitForSelector('#sec-fotos:not([hidden])');
  await settle(page);
  const visible = await page.locator('.config-card:visible').count();
  assert.equal(visible, 1, 'solo la ventana de Fotos y cámara');
  assert.match(await page.locator('.config-title').innerText(), /Fotos y cámara/);
  assert.ok(!(await page.locator('.config-nav').isVisible()), 'sin la fila de secciones en el teléfono');
  // Desde el menú ⚙ también se abre solo esa ventana
  await page.goto(`${server.url}#/config/avisos`);
  await page.waitForSelector('#sec-avisos:not([hidden])');
  assert.equal(await page.locator('.config-card:visible').count(), 1);
  await page.click('.config-back');
  await page.waitForSelector('.config-index');
  await expectNoErrors(page, errors);
  await context.close();
});

test('configuración en PC: columna de secciones y a la derecha solo la elegida', async () => {
  const { page, context, errors } = await newPhone(browser, { desktop: true });
  await openApp(page, server.url, '#/config');
  await page.waitForSelector('#sec-perfil:not([hidden])');
  assert.ok(await page.locator('.config-nav').isVisible());
  assert.equal(await page.locator('.config-card:visible').count(), 1);
  await page.click('.config-nav a[data-sec="acerca"]');
  await page.waitForSelector('#sec-acerca:not([hidden])');
  await settle(page);
  assert.equal(await page.locator('.config-card:visible').count(), 1);
  assert.match(await page.locator('.config-nav a.on').innerText(), /Acerca/);
  await expectNoErrors(page, errors);
  await context.close();
});

for (const desktop of [false, true]) test(`perfil: los mismos datos que un colaborador y aparece en el Equipo de cada proyecto (${desktop ? 'PC' : 'teléfono'})`, async () => {
  const { page, context, errors } = await newPhone(browser, { desktop });
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await page.goto(`${server.url}#/config/perfil`);
  await page.waitForSelector('#user-form');
  await settle(page);
  for (const n of ['name', 'role', 'company', 'email', 'phone']) assert.ok(await page.locator(`#user-form [name=${n}]`).isVisible(), n);
  await page.fill('#user-form [name=name]', 'Fernando Prueba');
  // Vista previa: círculo con las iniciales que cambia de color al elegir otro
  assert.equal(await page.locator('#profile-avatar').innerText(), 'FP');
  const bg = () => page.$eval('#profile-avatar', (e) => e.style.backgroundColor);
  assert.notEqual(await bg(), 'rgb(190, 18, 60)');
  await page.locator('#user-form .colors label').nth(6).click();
  assert.equal(await bg(), 'rgb(190, 18, 60)');
  await page.fill('#user-form [name=role]', 'Supervisor HVAC');
  await page.fill('#user-form [name=company]', 'Clima SAC');
  await page.fill('#user-form [name=email]', 'fernando@ejemplo.com');
  await page.fill('#user-form [name=phone]', '+51 987 654 321');
  await page.click('#user-form .btn-primary');
  const mine = () => page.evaluate((p) => import('/js/core/db.js').then((m) => m.db.byProject('members', p)).then((l) => l.filter((x) => x.selfOf)), pid);
  await until(page, (p) => import('/js/core/db.js').then((m) => m.db.byProject('members', p)).then((l) => l.some((x) => x.selfOf)), pid);
  let me = await mine();
  assert.equal(me.length, 1);
  assert.deepEqual([me[0].name, me[0].role, me[0].company, me[0].email, me[0].phone], ['Fernando Prueba', 'Supervisor HVAC', 'Clima SAC', 'fernando@ejemplo.com', '+51 987 654 321']);
  // Cambiar el teléfono actualiza la misma ficha (no crea otra)
  await page.fill('#user-form [name=phone]', '+51 900 000 000');
  await page.click('#user-form .btn-primary');
  await until(page, (p) => import('/js/core/db.js').then((m) => m.db.byProject('members', p)).then((l) => l.some((x) => x.selfOf && x.phone === '+51 900 000 000')), pid);
  me = await mine();
  assert.equal(me.length, 1);
  // Se ve en Equipo y se guarda en las preferencias (viajan en la copia)
  await page.goto(`${server.url}#/p/${pid}/team`);
  await page.waitForSelector('text=Fernando Prueba');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('obraplan.profile')).company), 'Clima SAC');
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

test('avisos: solo los importantes; el mismo no se repite mientras se ve y uno con la misma clave se actualiza en su sitio', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url, '#/config/acerca');
  await page.waitForSelector('#check-update');
  for (let i = 0; i < 4; i++) {
    await page.click('#check-update');
    await page.waitForTimeout(150);
  }
  assert.equal(await page.locator('.toast:not(.leaving)').count(), 1);
  await page.evaluate(async () => {
    const { toast } = await import('/js/core/ui.js');
    toast('Uno', 'info', { key: 'k', important: true });
    toast('Dos', 'info', { key: 'k', important: true });
    toast('Foto eliminada', 'ok');
    toast('Foto eliminada', 'ok');
  });
  await page.waitForTimeout(100);
  assert.equal(await page.locator('.toast:not(.leaving)').count(), 3);
  assert.equal(await page.locator('.toast:not(.leaving) .toast-msg', { hasText: 'Dos' }).count(), 1);
  assert.equal(await page.locator('.toast:not(.leaving) .toast-msg', { hasText: 'Uno' }).count(), 0);
  // Cuando desaparece, puede volver a salir
  await page.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 8000 });
  // Nº 112: las confirmaciones normales ya no salen; borrar, errores, advertencias y avisos con botón sí
  const shown = await page.evaluate(async () => {
    const { toastAllowed } = await import('/js/core/ui.js');
    return [
      toastAllowed('Proyecto de ejemplo creado', 'ok'), toastAllowed('Guardado', 'info'),
      toastAllowed('Tarea #3 en la papelera', 'ok'), toastAllowed('Persona eliminada', 'ok'), toastAllowed('No se pudo leer', 'error'),
      toastAllowed('Solo quien creó la tarea…', 'warn'), toastAllowed('Mira lo nuevo', 'info', { action: { label: 'Ver novedades' } }),
    ];
  });
  assert.deepEqual(shown, [false, false, true, true, true, true, true]);
  await page.evaluate(async () => (await import('/js/core/ui.js')).toast('Proyecto de ejemplo creado', 'ok'));
  await page.waitForTimeout(150);
  assert.equal(await page.locator('.toast').count(), 0, 'una confirmación normal no sale');
  await page.click('#check-update');
  await page.waitForSelector('.toast');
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

test('panel: las tarjetas de resumen despliegan su detalle y el avance de tareas es semanal y general', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await page.goto(`${server.url}#/p/${pid}/dashboard`);
  await page.waitForSelector('[data-kpi="open"]');
  await settle(page);
  // Las tarjetas sueltas de antes ya no están; el detalle sale al tocar cada resumen
  assert.equal(await page.locator('.dash-grid h3', { hasText: /Abiertas por|Vencidas/ }).count(), 0);
  assert.ok(await page.locator('#kpi-detail.hidden').count());
  await page.click('[data-kpi="open"]');
  await page.waitForSelector('#kpi-detail:not(.hidden)');
  assert.match(await page.locator('#kpi-detail').innerText(), /Por responsable[\s\S]*Por categoría/);
  assert.equal(await page.getAttribute('[data-kpi="open"]', 'aria-expanded'), 'true');
  await page.click('[data-kpi="overdue"]');
  assert.match(await page.locator('#kpi-detail h3').innerText(), /Vencidas/);
  assert.equal(await page.getAttribute('[data-kpi="open"]', 'aria-expanded'), 'false');
  await page.click('[data-kpi="total"]');
  assert.match(await page.locator('#kpi-detail').innerText(), /Tareas por estado/);
  await page.click('[data-kpi="total"]');
  assert.ok(await page.locator('#kpi-detail.hidden').count());
  // Dos barras de avance: esta semana y general
  const txt = await page.locator('.progress-card').innerText();
  assert.match(txt, /Esta semana[\s\S]*General[\s\S]*20 %/);
  assert.equal(await page.locator('.progress-card .progress').count(), 2);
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

test('papelera: tareas y fotos del plano van a la papelera, se restauran y se eliminan definitivamente', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const { taskId, sid, fileId } = await page.evaluate(async (p) => {
    const { db, saveFile } = await import('/js/core/db.js');
    const sheet = (await db.byProject('sheets', p)).sort((a, b) => a.name.localeCompare(b.name))[0];
    const task = (await db.byProject('tasks', p)).sort((a, b) => a.number - b.number)[0];
    const c = document.createElement('canvas'); c.width = c.height = 8;
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const fileId = await saveFile(p, blob, 'foto.png');
    await db.put('markups', { id: 'foto-1', projectId: p, sheetId: sheet.id, type: 'photo', points: [[0.15, 0.85]], photoIds: [fileId], createdAt: Date.now() });
    return { taskId: task.id, sid: sheet.id, fileId };
  }, pid);
  const get = (store, id) => page.evaluate(async ([s, i]) => (await import('/js/core/db.js')).db.get(s, i), [store, id]);

  // Tarea: Editar › 🗑 › confirmar → en la papelera (no se borra)
  await page.goto(`${server.url}#/p/${pid}/tasks?task=${taskId}`);
  await page.reload();
  await page.waitForSelector('.drawer [data-act=edit]');
  await page.click('.drawer [data-act=edit]');
  await page.click('.drawer [data-act=delete]');
  await page.click('.modal [type=submit]');
  await until(page, (id) => import('/js/core/db.js').then((m) => m.db.get('tasks', id)).then((t) => !!t?.trashedAt), taskId);

  // Foto del plano: pulsación larga › Eliminar › confirmar → en la papelera; ↶ la recupera; se vuelve a eliminar
  await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
  await page.waitForSelector('[data-photo-pin="foto-1"]', { timeout: 15000 });
  await settle(page);
  const pin = await page.locator('[data-photo-pin="foto-1"]').boundingBox();
  await page.mouse.move(pin.x + pin.width / 2, pin.y + pin.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await page.click('.modal [data-act=remove]');
  await page.click('.modal [type=submit]');
  await until(page, () => import('/js/core/db.js').then((m) => m.db.get('markups', 'foto-1')).then((d) => !!d?.trashedAt));
  await page.click('#hist-undo');
  await until(page, () => import('/js/core/db.js').then((m) => m.db.get('markups', 'foto-1')).then((d) => d && !d.trashedAt));
  await page.click('#hist-redo');
  await until(page, () => import('/js/core/db.js').then((m) => m.db.get('markups', 'foto-1')).then((d) => !!d?.trashedAt));

  // Papelera: dos apartados; restaurar la tarea; eliminar la foto definitivamente (borra su archivo)
  await page.goto(`${server.url}#/p/${pid}/trash`);
  await page.reload();
  await page.waitForSelector('.trash-item');
  assert.match(await page.locator('#view').innerText(), /tareas[\s\S]*fotos y adjuntos/i);
  await page.click(`[data-restore="task:${taskId}"]`);
  await until(page, (id) => import('/js/core/db.js').then((m) => m.db.get('tasks', id)).then((t) => t && !t.trashedAt), taskId);
  await page.waitForSelector('[data-purge="pin:foto-1"]');
  await page.click('[data-purge="pin:foto-1"]');
  await page.click('.modal [type=submit]');
  await until(page, () => import('/js/core/db.js').then((m) => m.db.get('markups', 'foto-1')).then((d) => !d));
  assert.equal(await get('files', fileId), undefined);
  await expectNoErrors(page, errors);
  await context.close();
});

for (const desktop of [false, true]) {
  test(`papelera: vista previa de planos, tareas y fotos antes de restaurar o eliminar (${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    const { taskId, sid } = await page.evaluate(async (p) => {
      const { db, saveFile } = await import('/js/core/db.js');
      const sheets = (await db.byProject('sheets', p)).sort((a, b) => a.name.localeCompare(b.name));
      const task = (await db.byProject('tasks', p)).sort((a, b) => a.number - b.number)[0];
      const c = document.createElement('canvas'); c.width = 40; c.height = 30;
      const g = c.getContext('2d'); g.fillStyle = '#c00'; g.fillRect(0, 0, 40, 30);
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      const ids = [await saveFile(p, blob, 'a.png'), await saveFile(p, blob, 'b.png')];
      const now = Date.now();
      await db.put('markups', { id: 'foto-tp', projectId: p, sheetId: sheets[0].id, type: 'photo', points: [[0.2, 0.2]], photoIds: ids, createdAt: now, trashedAt: now, trashedBy: 'Yo' });
      await db.put('tasks', { ...task, description: 'Revisar la rejilla', trashedAt: now, trashedBy: 'Yo' });
      await db.put('sheets', { ...sheets[1], trashedAt: now, trashedBy: 'Yo' });
      return { taskId: task.id, sid: sheets[1].id };
    }, pid);
    await page.goto(`${server.url}#/p/${pid}/trash`);
    await page.reload();
    await page.waitForSelector('.trash-item');

    // Plano: tocar la miniatura → imagen con zoom; cerrar
    await page.click(`.trash-thumb[data-preview="${sid}"]`);
    await page.waitForSelector('.trash-preview .tp-photo img');
    assert.match(await page.locator('.trash-preview').innerText(), /Restaurar[\s\S]*Eliminar definitivamente/);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.trash-preview', { state: 'detached' });

    // Fotos: «Ver» → 1 / 2, pasar a la siguiente
    await page.click('.trash-actions [data-preview="pin:foto-tp"]');
    await page.waitForSelector('.trash-preview .tp-photo img');
    assert.match(await page.locator('.tp-count').innerText(), /1 \/ 2/);
    await page.click('.tp-nav [data-nav="1"]');
    await page.waitForFunction(() => /2 \/ 2/.test(document.querySelector('.tp-count')?.textContent || ''));
    // Eliminar definitivamente desde la vista previa (pide confirmación)
    await page.click('[data-tp=purge]');
    await page.click('.modal [type=submit]');
    await until(page, () => import('/js/core/db.js').then((m) => m.db.get('markups', 'foto-tp')).then((d) => !d));

    // Tarea: tocar el nombre → datos y descripción; restaurar desde la vista previa
    await page.waitForSelector(`.trash-name[data-preview="task:${taskId}"]`);
    await page.click(`.trash-name[data-preview="task:${taskId}"]`);
    await page.waitForSelector('.trash-preview .tp-dl');
    assert.match(await page.locator('.trash-preview').innerText(), /Revisar la rejilla/);
    await page.click('[data-tp=restore]');
    await until(page, (id) => import('/js/core/db.js').then((m) => m.db.get('tasks', id)).then((t) => t && !t.trashedAt), taskId);
    await expectNoErrors(page, errors);
    await context.close();
  });
}

test('tutoriales: por defecto no salen solos; activados en Configuración salen la primera vez y se pueden omitir', async () => {
  const { page, context, errors } = await newPhone(browser);
  // Por defecto (v135) no sale ningún tutorial y la casilla de Configuración › Tutoriales está desmarcada
  await openApp(page, server.url);
  await page.waitForTimeout(1500);
  assert.equal(await page.locator('.tut-card').count(), 0);
  await page.goto(`${server.url}#/config/tutoriales`);
  await page.waitForSelector('#tut-auto');
  assert.equal(await page.isChecked('#tut-auto'), false);
  await settle(page);
  await page.check('#tut-auto');
  assert.equal(await page.evaluate(() => localStorage.getItem('obraplan.tutorialsAuto')), '1');
  await page.goto(`${server.url}#/`);
  await page.reload();
  // Inicio: «Primeros pasos» sale solo, con pasos que se recorren
  await page.waitForSelector('.tut-card', { timeout: 5000 });
  assert.match(await page.locator('.tut-kicker').innerText(), /Primeros pasos · 1\/\d/);
  await page.click('[data-tut=next]');
  assert.match(await page.locator('.tut-kicker').innerText(), /2\//);
  await page.click('[data-tut=prev]');
  assert.match(await page.locator('.tut-kicker').innerText(), /1\//);
  await page.click('[data-tut=skip]'); // Omitir
  await page.waitForFunction(() => !document.querySelector('.tut-wrap'));
  // Visto: no vuelve a salir solo
  await page.reload();
  await page.waitForTimeout(1500);
  assert.equal(await page.locator('.tut-card').count(), 0);
  // Al usar otra función por primera vez sale el suyo (Planos)
  await loadDemo(page);
  await page.waitForSelector('.tut-card', { timeout: 5000 });
  assert.match(await page.locator('.tut-kicker').innerText(), /Organizar planos/);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.tut-wrap'));
  // Configuración › Tutoriales: lista con título y resumen; abrir uno y recorrerlo hasta «Entendido»
  await page.goto(`${server.url}#/config/tutoriales`);
  await page.waitForSelector('.tut-item');
  assert.ok((await page.locator('.tut-item').count()) >= 12);
  assert.match(await page.locator('.tut-item', { hasText: 'Primeros pasos' }).innerText(), /Visto/);
  await page.locator('.tut-item', { hasText: 'Medir distancias' }).click();
  await page.waitForSelector('.tut-card');
  for (let k = 0; k < 10 && (await page.locator('.tut-wrap').count()); k++) { await page.click('[data-tut=next]', { timeout: 1500 }).catch(() => {}); await page.waitForTimeout(250); }
  await page.waitForFunction(() => !document.querySelector('.tut-wrap'));
  // Mostrarlos otra vez al usar cada función
  await page.click('#tut-reset');
  await page.waitForFunction(() => !/Visto/.test(document.querySelector('#tut-list').innerText));
  await expectNoErrors(page, errors);
  await context.close();
});

test('sin parpadeo: al terminar la transición la pantalla no repite su animación de entrada (nº 115)', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  // Animaciones de entrada que siguen activas en la pantalla un rato después de navegar (con la transición ya terminada)
  const restarted = () => page.evaluate(() => {
    const view = document.getElementById('view');
    return [...view.querySelectorAll(':scope > *, .project-card, .sheet-grid > *')]
      .flatMap((el) => el.getAnimations()).filter((a) => /view-in|fade|card-in|rise/.test(a.animationName || '')).length;
  });
  for (const hash of [`#/p/${pid}/dashboard`, `#/p/${pid}/tasks`, '#/', `#/p/${pid}/plans`]) {
    await page.evaluate((h) => (location.hash = h), hash);
    await page.waitForFunction(() => !document.documentElement.dataset.nav, null, { timeout: 5000 });
    await page.waitForTimeout(80); // justo después de terminar la transición
    assert.equal(await restarted(), 0, `${hash}: la entrada no vuelve a empezar al acabar la transición`);
    assert.ok(await page.evaluate(() => document.getElementById('view').classList.contains('entered')));
  }
  await expectNoErrors(page, errors);
  await context.close();
});

for (const desktop of [false, true]) {
  test(`tareas: verificación en dos pasos, completar → rechazar con motivo → completar → verificar (nº 131, ${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, desktop ? { desktop: true } : {});
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await page.evaluate(() => localStorage.setItem('obraplan.user', 'Fernando'));
    const taskId = await page.evaluate(async (p) => {
      const { db } = await import('/js/core/db.js');
      return (await db.byProject('tasks', p)).find((t) => t.status === 'p2').id;
    }, pid);
    const get = () => page.evaluate(async (i) => (await import('/js/core/db.js')).db.get('tasks', i), taskId);
    await page.goto(`${server.url}#/p/${pid}/tasks?task=${taskId}`);
    await page.reload();
    // Completar (desde Editar: quien la creó)
    await page.waitForSelector('.drawer [data-act=edit]');
    await page.click('.drawer [data-act=edit]');
    await page.click('.drawer .status-picker [data-status=done]');
    await until(page, (i) => import('/js/core/db.js').then((m) => m.db.get('tasks', i)).then((t) => t.status === 'done'), taskId);
    let t = await get();
    assert.equal(t.completedBy, 'Fernando');
    assert.equal(t.reopenStatus, 'p2');
    await page.click('.drawer [data-act=done]');
    // Ficha: «Pendiente de verificar» con Verificar / Rechazar
    await page.waitForSelector('.tv-verify-pending');
    assert.match(await page.locator('.tv-verify-pending').innerText(), /Pendiente de verificar[\s\S]*Fernando/);
    // Rechazar: el motivo es obligatorio
    await page.click('[data-verify=reject]');
    await page.waitForSelector('.modal textarea[name=reason]');
    await page.click('.modal [type=submit]');
    assert.equal(await page.locator('.modal textarea.invalid').count(), 1);
    await page.fill('.modal textarea[name=reason]', 'Falta sellar la junta del ducto');
    await page.click('.modal [type=submit]');
    await page.waitForSelector('.tv-verify-rejected');
    t = await get();
    assert.equal(t.status, 'p2', 'vuelve a su prioridad');
    assert.equal(t.rejections.length, 1);
    assert.ok(t.comments.some((c) => c.text === '✗ Rechazada: Falta sellar la junta del ducto'));
    assert.match(await page.locator('.tv-verify-rejected').innerText(), /Falta sellar la junta del ducto/);
    // Se completa otra vez y se verifica
    await page.click('.drawer [data-act=edit]');
    await page.click('.drawer .status-picker [data-status=done]');
    await page.click('.drawer [data-act=done]');
    await page.waitForSelector('[data-verify=ok]');
    await page.click('[data-verify=ok]');
    await page.waitForSelector('.tv-verify-ok');
    t = await get();
    assert.equal(t.status, 'verified');
    assert.equal(t.verifiedBy, 'Fernando');
    assert.match(await page.locator('.tv-verify-ok').innerText(), /Verificada[\s\S]*Fernando/);
    // Menú lateral: acceso «Por verificar» (tareas completadas sin verificar)
    const demoDone = await page.evaluate(async (p) => (await (await import('/js/core/db.js')).db.byProject('tasks', p)).filter((x) => x.status === 'done').length, pid);
    await page.goto(`${server.url}#/p/${pid}/tasks?status=done`);
    await page.reload();
    await page.waitForSelector('.table, .board, .empty');
    const link = page.locator(`.sidebar a[href$="tasks?status=done"]`);
    assert.match(await link.innerText(), new RegExp(`Por verificar\\s*${demoDone}`));
    await expectNoErrors(page, errors);
    await context.close();
  });
}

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
  test(`subir planos: el código y el título se leen del cajetín y se revisan antes de aplicarlos (nº 133, ${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { PDFDocument, StandardFonts } = await import('pdf-lib');
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    // Cajetín abajo a la derecha (A1 apaisado a escala: 842 × 595)
    const sheet = (code, title1, title2) => {
      const p = pdf.addPage([842, 595]);
      p.drawText('PLANTA DE DUCTOS - ZONA NORTE', { x: 80, y: 520, size: 12, font }); // texto del dibujo
      p.drawText('UMA-01', { x: 300, y: 300, size: 10, font });
      p.drawText('PROYECTO:', { x: 600, y: 140, size: 6, font });
      p.drawText('TORRE EMPRESARIAL MIRAFLORES', { x: 600, y: 130, size: 8, font: bold });
      if (title1) {
        p.drawText('TITULO:', { x: 600, y: 110, size: 6, font });
        p.drawText(title1, { x: 600, y: 98, size: 10, font: bold });
        if (title2) p.drawText(title2, { x: 600, y: 86, size: 10, font: bold });
      }
      p.drawText('ESCALA: 1/100', { x: 600, y: 60, size: 6, font });
      p.drawText('FORMATO: A1', { x: 680, y: 60, size: 6, font });
      p.drawText('LÁMINA:', { x: 760, y: 60, size: 6, font });
      if (code) p.drawText(code, { x: 760, y: 40, size: 16, font: bold });
    };
    sheet('IM-01', 'INSTALACIONES MECÁNICAS', 'SÓTANO 1');
    sheet('IM-02', 'PLANTA TÍPICA');
    sheet(null, null); // sin cajetín legible: se deja como está
    const bytes = Buffer.from(await pdf.save());

    const { page, context, errors } = await newPhone(browser, desktop ? { desktop: true } : {});
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await page.goto(`${server.url}#/p/${pid}/plans`);
    await page.waitForSelector('#q');
    await settle(page);
    const chooser = page.waitForEvent('filechooser');
    if (desktop) await page.click('#upload');
    else {
      await page.click('#plans-fab');
      await page.click('.fab-menu button:has-text("Subir planos")');
    }
    await (await chooser).setFiles({ name: 'climatizacion.pdf', mimeType: 'application/pdf', buffer: bytes });
    // Se espera al recuento de páginas (la pregunta se vuelve a dibujar con el número) antes de elegir
    await page.waitForFunction(() => /3 páginas/.test(document.querySelector('.modal [data-pages]')?.textContent || ''), null, { timeout: 20000 });
    assert.equal(await page.isChecked('.modal input[name=titleblock]'), true, 'activado por defecto');
    await page.click('.modal .pdf-choice label:has(input[value=split])');
    assert.equal(await page.isChecked('.modal .pdf-choice input[value=split]'), true);
    await page.click('.modal [type=submit]');
    // Ventana de revisión con las propuestas (la página sin cajetín no aparece)
    await page.waitForSelector('.modal .tb-row', { timeout: 30000 });
    const names = await page.locator('.modal .tb-row input[type=text]').evaluateAll((l) => l.map((i) => i.value));
    assert.deepEqual(names, ['IM-01 INSTALACIONES MECÁNICAS SÓTANO 1', 'IM-02 PLANTA TÍPICA']);
    // Corregir uno y aplicar
    await page.fill('.modal input[name=name-1]', 'IM-02 PLANTA TÍPICA (PISOS 2-10)');
    await page.click('.modal [type=submit]');
    await until(page, (p) => import('/js/core/db.js').then((m) => m.db.byProject('sheets', p)).then((l) => l.some((s) => s.name === 'IM-02 PLANTA TÍPICA (PISOS 2-10)')), pid);
    const all = await page.evaluate(async (p) => (await (await import('/js/core/db.js')).db.byProject('sheets', p)).map((s) => s.name), pid);
    assert.ok(all.includes('IM-01 INSTALACIONES MECÁNICAS SÓTANO 1'));
    assert.ok(all.includes('climatizacion – pág. 3'), 'sin cajetín: conserva su nombre');
    await expectNoErrors(page, errors);
    await context.close();
  });
}

test('ventanas: una que se abre mientras llega el «atrás» de la que se cerró no se cierra sola (menú + → Subir planos)', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  await loadDemo(page);
  const r = await page.evaluate(async () => {
    const { modal } = await import('/js/core/ui.js');
    const tick = () => new Promise((res) => setTimeout(res, 0));
    const a = modal({ title: 'A', body: '<p>a</p>' });
    await new Promise((res) => setTimeout(res, 50));
    a.el.remove(); // se cierra desde la app: pide history.back() (llega más tarde)
    await Promise.resolve();
    await tick(); // ya se pidió el «atrás»
    const b = modal({ title: 'B', body: '<p>b</p>' }); // se abre antes de que llegue
    await new Promise((res) => setTimeout(res, 400));
    const alive = b.el.isConnected;
    history.back(); // Atrás del usuario: ahora sí la cierra
    await new Promise((res) => setTimeout(res, 400));
    return { alive, closed: !b.el.isConnected || b.el.classList.contains('closing') };
  });
  assert.deepEqual(r, { alive: true, closed: true });
  await expectNoErrors(page, errors);
  await context.close();
});
