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

  for (const sec of ['', 'copia', 'almacenamiento', 'acerca', 'diagnostico']) {
    await page.goto(`${server.url}#/config/${sec}`);
    await page.waitForSelector(sec ? `#sec-${sec}` : '.config-index');
  }
  await page.waitForSelector('#diag-body .kv');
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
  await page.click('.modal .action-item.danger'); // menú ⋮ del plano (nº 157) › Mover a la papelera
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
    const { restoreFromZips } = await import('/js/backup/devicebackup.js');
    await restoreFromZips([new File([bin], 'copia.zip', { type: 'application/zip' })]);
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

for (const desktop of [false, true]) test(`aspecto: Claro y Oscuro (los del dispositivo hasta elegir), encabezados azules y vidrio en capas legible (nº 227 y 273, ${desktop ? 'PC' : 'teléfono'})`, async () => {
  const { page, context, errors } = await newPhone(browser, { desktop });
  // Restos de una versión con temas: modo claro fijo y su hoja de variables guardada
  await page.goto(`${server.url}icons/icon-64.png`);
  await page.evaluate(() => {
    localStorage.setItem('obraplan.themeConfig', JSON.stringify({ mode: 'light', preset: 'senal' }));
    localStorage.setItem('obraplan.theme', 'light');
    localStorage.setItem('obraplan.themeVars', JSON.stringify({ css: 'html:root{--bg:#ff0000}', theme: 'light', bars: { light: '#fff', dark: '#000' } }));
  });
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page, server.url);
  const css = (v) => page.evaluate((name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(), v);
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  assert.equal(await css('--bg'), '#05062e', 'sigue al dispositivo aunque un tema antiguo estuviera fijo en claro');
  assert.equal(await page.evaluate(() => ['obraplan.theme', 'obraplan.themeConfig', 'obraplan.themeVars'].filter((k) => localStorage.getItem(k) != null).length), 0);
  await page.emulateMedia({ colorScheme: 'light' });
  await until(page, () => document.documentElement.dataset.theme === 'light'); // sin elegir nada, cambia con el dispositivo
  assert.equal(await css('--bg'), '#f4f7ff');
  assert.equal(await page.getAttribute('meta[name=theme-color]', 'content'), '#0152f0');

  // ⚙ › Apariencia: solo Claro y Oscuro; lo elegido manda sobre el dispositivo y se recuerda
  await page.goto(`${server.url}#/config/apariencia`);
  await page.waitForSelector('#sec-apariencia .theme-opt');
  assert.deepEqual((await page.locator('[aria-label=Tema] .theme-opt').allInnerTexts()).map((x) => x.trim()), ['Claro', 'Oscuro']);
  assert.ok(await page.locator('.theme-opt input[value=light]').isChecked());
  await page.click('.theme-opt:has([value=dark])');
  assert.equal(await css('--bg'), '#05062e');
  await page.reload({ waitUntil: 'domcontentloaded' });
  assert.equal(await theme(), 'dark', 'oscuro desde el primer momento, con el dispositivo en claro');
  await page.waitForSelector('.theme-opt input[value=dark]:checked');
  await page.click('.theme-opt:has([value=light])');
  await page.emulateMedia({ colorScheme: 'dark' });
  assert.equal(await css('--bg'), '#f4f7ff');
  // Combinaciones de colores de cada tema (nº 292 y 295): cada muestra es la que se aplica, al momento, y cada tema recuerda la suya
  const colorsNow = async () => [await css('--bar'), await css('--side'), await page.getAttribute('meta[name=theme-color]', 'content')];
  const COLORS = await page.evaluate(() => import('/js/core/theme.js').then((m) => m.COLORS));
  for (const [theme, labels, last] of [['light', ['Azul vivo', 'Azul marino', 'Ciruela', 'Aurora', 'Ónix'], 'onix-claro'], ['dark', ['Azul noche', 'Ciruela', 'Aurora', 'Ónix'], 'onix']]) {
    await page.click(`.theme-opt:has([value=${theme}])`);
    assert.deepEqual((await page.locator('.colors-pick:visible .theme-opt').allInnerTexts()).map((x) => x.trim()), labels);
    assert.ok(await page.locator('.colors-pick:visible input').first().isChecked());
    for (const [id, { bar, side }] of Object.entries(COLORS[theme])) {
      await page.click(`.theme-opt:has([value=${id}])`);
      assert.deepEqual(await colorsNow(), [bar, side, bar], id);
      assert.equal(await page.evaluate((t) => document.querySelector(`[data-demo=${t}]`).style.getPropertyValue('--demo-bar'), theme), bar, 'la muestra del tema lleva los colores elegidos');
    }
    await page.reload({ waitUntil: 'domcontentloaded' });
    assert.equal(await css('--bar'), COLORS[theme][last].bar, 'desde el primer momento');
    await page.waitForSelector(`.colors-pick [value=${last}]:checked`);
  }
  await page.click('.theme-opt:has([value=light])');
  assert.equal(await css('--bar'), COLORS.light['onix-claro'].bar, 'el claro conserva la suya');
  // Quien tenía una de las combinaciones que se quitaron ve la primera
  await page.evaluate(() => localStorage.setItem('obraplan.colores', 'marino'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.colors-pick [value=vivo]:checked');
  assert.deepEqual(await colorsNow(), ['#0152f0', '#ffffff', '#0152f0']);
  await page.evaluate(() => import('/js/core/prefs.js').then((m) => m.resetPrefs()));
  assert.equal(await css('--bg'), '#05062e', 'al restablecer vuelve a seguir al dispositivo');

  const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  await page.goto(`${server.url}#/`);
  const pid = await loadDemo(page);
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await until(page, (t) => document.documentElement.dataset.theme === t, colorScheme);
    for (const [a, b, min] of [['--text', '--bg', 7], ['--muted', '--bg', 4.5], ['--muted', '--surface-2', 4.5], ['--on-accent', '--accent', 4.5], ['--side-on-icon', '--side-on', 3], ['--accent', '--accent-soft', 4.5], ...(colorScheme === 'dark' ? [['--on-btn', '--btn', 4.5]] : []),
      ['--side-text', '--side', 7], ['--side-on-text', '--side-on', 4.5], ['--side-muted', '--side', 4.5], ['--bar-text', '--bar', 4.5], ['--on-fab', '--fab', 4], ['--danger-text', '--surface', 4.5], ['--on-danger', '--danger', 4.5], ['--danger-text', '--danger-soft', 4.5]]) {
      for (const colors of Object.keys(COLORS[colorScheme]).reverse()) {
        await page.evaluate((c) => { document.documentElement.dataset.colors = c; }, colors);
        const r = ratio(await css(a), await css(b));
        assert.ok(r >= min, `${colorScheme}, ${colors}: ${a} sobre ${b} = ${r.toFixed(2)}`);
      }
    }
    // Vidrio en capas (nº 273): legible en el peor caso (lo que puede quedar debajo) y sin desenfoque donde frenaría
    const poor = await page.evaluate(({ dark, all }) => all.flatMap((colors) => {
      document.documentElement.dataset.colors = colors;
      const rgba = (value) => {
        const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        const probe = document.body.appendChild(Object.assign(document.createElement('i'), { style: `color:${value}` }));
        c.fillStyle = getComputedStyle(probe).color;
        probe.remove();
        c.fillRect(0, 0, 1, 1);
        const [r, g, b, al] = c.getImageData(0, 0, 1, 1).data;
        return [r, g, b, al / 255];
      };
      const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
      const lum = (c) => c.slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
      const v = (n) => rgba(`var(${n})`);
      const washes = ['--bg', '--wash-1', '--wash-2'].map(v);
      // Bajo una ventana, todo está oscurecido (.modal-backdrop); bajo la barra puede pasar un plano, blanco
      const behind = over([4, 18, 48, 0.4], dark ? [160, 160, 160] : [90, 100, 120]);
      const cases = [...washes.flatMap((w) => [['--text', w], ['--muted', w], ['--danger-text', over(v('--card'), w)], ['--muted', over(v('--card'), w)]]),
        ['--text', over(v('--glass'), behind)], ['--muted', over(v('--glass'), behind)], ['--danger-text', over(v('--glass'), behind)],
        ['--bar-text', over(v('--bar-glass'), [255, 255, 255])], ['--side-text', over(v('--side-glass'), [255, 255, 255])]];
      return cases.map(([n, bg]) => {
        const [x, y] = [lum(v(n)), lum(bg)].sort((m, k) => k - m);
        return [colors, n, bg.map(Math.round).join(), +((x + 0.05) / (y + 0.05)).toFixed(2)];
      }).filter(([, , , r]) => r < 4.5);
    }), { dark: colorScheme === 'dark', all: Object.keys(COLORS[colorScheme]).reverse() });
    assert.deepEqual(poor, [], colorScheme);
    for (const hash of ['#/', `#/p/${pid}/dashboard`, `#/p/${pid}/plans`, `#/p/${pid}/tasks`]) {
      await page.goto(server.url + hash);
      await settle(page);
      // Las tarjetas no llevan desenfoque (se desplazan con la lista) y ningún botón ni campo es translúcido
      const bad = await page.evaluate(() => [...document.querySelectorAll('.card, .kpis, .folder-card, .project-card, .sheet-card, .table-wrap, .btn, .input, .fab')].filter((e) => e.offsetParent).filter((e) => {
        const s = getComputedStyle(e);
        const alpha = s.backgroundColor.match(/rgba\(.*, ([\d.]+)\)/);
        return s.backdropFilter !== 'none' || /gradient/.test(s.backgroundImage) || (e.matches('.btn, .input, .fab') && alpha && +alpha[1] > 0 && +alpha[1] < 1) || parseFloat(s.borderTopLeftRadius) > 18;
      }).map((e) => e.className));
      assert.deepEqual(bad, [], `${colorScheme} ${hash}`);
      const blurs = () => page.evaluate(() => [...document.querySelectorAll('.topbar, .appbar, .sidebar')].filter((e) => e.offsetParent).some((e) => [e, '::before'].some((x) => getComputedStyle(e, x === e ? null : x).backdropFilter !== 'none')));
      await page.evaluate(() => { document.documentElement.dataset.perf = '0'; });
      if (!desktop) assert.ok(await blurs(), `${hash}: la barra desenfoca lo que pasa por debajo`);
      for (const level of ['1', '2']) {
        await page.evaluate((l) => { document.documentElement.dataset.perf = l; }, level);
        assert.equal(await blurs(), false, `${hash}: sin desenfoque en el nivel ${level}`);
      }
    }
    // Sobre el plano, ni un desenfoque: frenaría el zoom
    await page.evaluate(() => { document.documentElement.dataset.perf = '0'; });
    const plan = await page.evaluate(async (id) => (await (await import('/js/core/db.js')).db.byProject('sheets', id))[0].id, pid);
    await page.goto(`${server.url}#/p/${pid}/plans/${plan}`);
    await page.waitForSelector('.tool-rail');
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.viewer, .viewer *')].filter((e) => getComputedStyle(e).backdropFilter !== 'none').map((e) => e.className)), []);
    await page.goto(`${server.url}#/p/${pid}/tasks`);
    await page.waitForSelector('.page-head .btn-primary');
  }
  // Las ventanas y la ficha de tarea llevan el mismo encabezado, en claro y en oscuro
  const head = (sel) => page.locator(sel).evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color, getComputedStyle(e).borderBottomWidth]);
  const blue = (dark) => [`color(srgb ${dark ? '0.0156863 0.0235294 0.505882' : '0.00392157 0.321569 0.941177'} / 0.88)`, 'rgb(255, 255, 255)', '0px']; // sin raya debajo (nº 232)
  assert.equal(await page.locator('.page-head .btn-primary').evaluate((e) => getComputedStyle(e).boxShadow), 'none');
  await page.click('.page-head .btn-primary');
  await page.waitForSelector('.modal-head h2');
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await until(page, (t) => document.documentElement.dataset.theme === t, colorScheme);
    assert.deepEqual(await head('.modal-head'), blue(colorScheme === 'dark'), `ventana, ${colorScheme}`);
    const btn = 'rgb(1, 82, 240)';
    await until(page, (c) => getComputedStyle(document.querySelector('.modal-foot .btn-primary')).backgroundColor === c, btn); // azul en los dos temas
  }
  await page.keyboard.press('Escape');
  await page.locator('.modal').waitFor({ state: 'detached' });
  await page.locator('.table tbody tr td:nth-child(3)').first().click();
  await page.waitForSelector('.drawer-head');
  assert.deepEqual(await head('.drawer-head'), blue(true));
  await expectNoErrors(page, errors);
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
  // Vista previa: círculo con las iniciales
  assert.equal(await page.locator('#profile-avatar').innerText(), 'FP');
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
      toastAllowed('Solo quien creó la tarea…', 'warn'), toastAllowed('Tarea movida', 'info', { action: { label: 'Deshacer' } }),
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

for (const desktop of [false, true]) {
  test(`tutoriales (${desktop ? 'PC' : 'teléfono'}): al menos 12, en vídeo, con su texto; pausa, cierre y aviso sin conexión (nº 248 y 283)`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    await page.waitForTimeout(800);
    assert.equal(await page.locator('.tut-card').count(), 0, 'no salen solos');
    // Desde el inicio, con y sin proyectos (nº 249)
    assert.equal(await page.locator('.empty .home-tut').isVisible(), true);
    await loadDemo(page);
    await page.goto(`${server.url}#/`);
    await page.click(desktop ? '.home-side a[href="#/config/tutoriales"]' : '.home-more .home-tut');
    await page.waitForSelector('.tut-item');
    await settle(page);
    await page.goBack();
    await page.waitForSelector('.project-card');
    await page.click(desktop ? '.home-side a[href="#/config/tutoriales"]' : '.home-more .home-tut');
    await page.waitForSelector('.tut-item');
    await settle(page);
    const n = await page.locator('.tut-item').count();
    assert.ok(n >= 12, `faltan tutoriales (${n})`);
    assert.equal(await page.locator('.tut-group').count(), 4, 'por grupos');
    // Todas las portadas y todos los vídeos existen y se pueden reproducir
    const bad = await page.evaluate(async () => {
      const { TUTORIALS } = await import('/js/core/tutorials.js');
      const { TUT_CUES } = await import('/js/core/tutcues.js');
      const out = [];
      for (const t of TUTORIALS) {
        const img = new Image();
        img.src = t.cover;
        await img.decode().catch(() => out.push(`${t.id}: portada`));
        const v = document.createElement('video');
        v.src = t.cover.replace('.webp', '.webm');
        await new Promise((r) => { v.onloadedmetadata = r; v.onerror = r; });
        if (!(v.duration > 5 && v.duration < 25)) out.push(`${t.id}: vídeo de ${v.duration} s`);
        if (TUT_CUES[t.id].cues.at(-1)[0] > v.duration - 1) out.push(`${t.id}: el último texto no da tiempo a leerlo`);
      }
      return out;
    });
    assert.deepEqual(bad, []);
    await page.click('.tut-item[data-open-tut="tareas"]');
    await page.waitForFunction(() => document.querySelector('.tut-card video').currentTime > 0.3);
    const vp = page.viewportSize();
    const card = await page.locator('.tut-card').boundingBox();
    assert.ok(card.x >= 0 && card.y >= 0 && card.x + card.width <= vp.width && card.y + card.height <= vp.height, 'cabe entero');
    const first = await page.locator('.tut-text').innerText();
    await page.waitForFunction((t) => document.querySelector('.tut-text').innerText !== t, first);
    await page.click('.tut-screen');
    assert.equal(await page.evaluate(() => document.querySelector('.tut-card video').paused), true, 'tocar el vídeo lo para');
    await page.click('.tut-screen');
    await page.waitForFunction(() => !document.querySelector('.tut-card video').paused);
    if (desktop) await page.keyboard.press('Escape');
    else await page.click('[data-tut=close]');
    await page.waitForSelector('.tut-wrap', { state: 'detached' });
    await page.waitForFunction(() => !history.state?.ovl);
    // El del PC es apaisado: también cabe, y no se deforma
    const wideFits = async (where) => {
      await page.click('.tut-item[data-open-tut="pc"]');
      await page.waitForFunction(() => document.querySelector('.tut-card video').videoWidth > 0);
      const [c, r, size] = [await page.locator('.tut-card').boundingBox(), await page.evaluate(() => {
        const v = document.querySelector('.tut-card video');
        return [v.videoWidth / v.videoHeight, v.clientWidth / v.clientHeight];
      }), page.viewportSize()];
      assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.width <= size.width && c.y + c.height <= size.height, `el del PC cabe entero (${where})`);
      assert.ok(Math.abs(r[0] - r[1]) < 0.06, `el del PC, con su forma (${where}): ${r}`);
      await page.click('[data-tut=close]');
      await page.waitForSelector('.tut-wrap', { state: 'detached' });
      await page.waitForFunction(() => !history.state?.ovl);
    };
    await wideFits('normal');
    if (!desktop) {
      await page.setViewportSize({ width: 830, height: 380 }); // en horizontal
      await wideFits('horizontal');
      await page.click('.tut-item[data-open-tut="medir"]');
      const c = await page.locator('.tut-card').boundingBox();
      assert.ok(c.y >= 0 && c.y + c.height <= 380, 'cabe en horizontal');
      await page.goBack(); // Atrás lo cierra y sigue en Tutoriales
      await page.waitForSelector('.tut-wrap', { state: 'detached' });
      assert.match(page.url(), /config\/tutoriales/);
    }
    await expectNoErrors(page, errors);
    // Sin conexión y sin haberlo visto antes: lo dice en lugar de quedarse en blanco
    await page.route('**/*.webm', (r) => r.abort());
    await page.click('.tut-item[data-open-tut="copias"]');
    await page.waitForFunction(() => /hace falta conexión/.test(document.querySelector('.tut-text').innerText));
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`respuesta: un toque justo después de cambiar de pantalla o de cerrar una ventana se atiende (nº 231, ${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, desktop ? { desktop: true } : {});
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    // En cuanto la pantalla nueva está pintada, lo que hay bajo el dedo es ella (antes, ~0,35 s congelada)
    for (const [hash, sel] of [[`#/p/${pid}/dashboard`, '.kpis'], [`#/p/${pid}/plans`, '.folder-card'], ['#/', '.project-card']]) {
      const hit = await page.evaluate(([h, s]) => new Promise((resolve) => {
        const look = () => {
          const el = document.querySelector(s);
          if (!el) return requestAnimationFrame(look);
          requestAnimationFrame(() => {
            const r = el.getBoundingClientRect();
            const at = document.elementFromPoint(r.x + r.width / 2, r.y + Math.min(r.height / 2, 60));
            resolve(!!at && (el.contains(at) || at.contains(el)) && at !== document.documentElement);
          });
        };
        location.hash = h;
        look();
      }), [hash, sel]);
      assert.ok(hit, `${hash}: responde desde el primer instante`);
    }
    // Ninguna animación de la interfaz al cambiar de pantalla dura más de 0,2 s
    await page.evaluate((p) => (location.hash = `#/p/${p}/tasks`), pid);
    await page.waitForSelector('.table-wrap');
    const slow = await page.evaluate(() => document.getAnimations().map((x) => [x.animationName || x.transitionProperty, x.effect.getComputedTiming()])
      .filter(([, c]) => c.iterations !== Infinity && c.delay + c.duration > 200).map(([n]) => n));
    assert.deepEqual(slow, []);
    await expectNoErrors(page, errors);
    await context.close();
  });
}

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
    // Cuenta las entradas que empiezan desde que la pantalla queda como «ya entrada»: no debe haber ninguna
    await page.waitForFunction(() => document.getElementById('view').classList.contains('entered'));
    await page.waitForTimeout(80);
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
    assert.match(await link.textContent(), new RegExp(`Por verificar\\s*${demoDone}`));
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`subir planos: sin ventana para renombrar con el cajetín; cada plano conserva su nombre (nº 160, ${desktop ? 'PC' : 'teléfono'})`, async () => {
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
    assert.equal(await page.locator('.modal input[name=titleblock]').count(), 0, 'ya no se ofrece leer el cajetín');
    await page.click('.modal .pdf-choice label:has(input[value=split])');
    assert.equal(await page.isChecked('.modal .pdf-choice input[value=split]'), true);
    await page.click('.modal [type=submit]');
    await until(page, (p) => import('/js/core/db.js').then((m) => m.db.byProject('sheets', p)).then((l) => l.filter((s) => /^climatizacion/.test(s.name)).length === 3), pid, { timeout: 30000 });
    await page.waitForTimeout(1500);
    assert.equal(await page.locator('.modal').count(), 0, 'no se abre ninguna ventana para renombrar');
    const all = await page.evaluate(async (p) => (await (await import('/js/core/db.js')).db.byProject('sheets', p)).map((s) => s.name), pid);
    for (const n of [1, 2, 3]) assert.ok(all.includes(`climatizacion – pág. ${n}`), `pág. ${n} conserva su nombre`);
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`subir planos: un PDF de una página no muestra la pregunta de separar ni un instante (nº 184, ${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { PDFDocument } = await import('pdf-lib');
    const one = async () => {
      const pdf = await PDFDocument.create();
      pdf.addPage([842, 595]);
      return Buffer.from(await pdf.save());
    };
    const two = await PDFDocument.create();
    two.addPage([842, 595]);
    two.addPage([842, 595]);
    const { page, context, errors } = await newPhone(browser, desktop ? { desktop: true } : {});
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await page.goto(`${server.url}#/p/${pid}/plans`);
    await page.waitForSelector('#q');
    await settle(page);
    // Se anota cualquier aparición de la pregunta o del «comprobando» (aunque dure un instante)
    await page.evaluate(() => {
      window.__seen = [];
      new MutationObserver(() => {
        for (const li of document.querySelectorAll('.modal [data-file]')) {
          if (li.querySelector('.pdf-choice') || /comprobando/.test(li.textContent)) window.__seen.push(li.dataset.file);
        }
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    });
    const chooser = page.waitForEvent('filechooser');
    if (desktop) await page.click('#upload');
    else {
      await page.click('#plans-fab');
      await page.click('.fab-menu button:has-text("Subir planos")');
    }
    await (await chooser).setFiles([
      { name: 'uno.pdf', mimeType: 'application/pdf', buffer: await one() },
      { name: 'dos.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await two.save()) },
      { name: 'otro.pdf', mimeType: 'application/pdf', buffer: await one() },
    ]);
    // Solo el de dos páginas pregunta
    await page.waitForSelector('.modal [data-file="1"] .pdf-choice', { timeout: 20000 });
    assert.match(await page.textContent('.modal [data-file="1"] legend'), /2 planos/);
    await page.waitForTimeout(500);
    assert.deepEqual([...new Set(await page.evaluate(() => window.__seen))], ['1'], 'los PDF de una página nunca muestran nada');
    // Sin elegir no se sube
    await page.click('.modal [type=submit]');
    await page.waitForSelector('.modal [data-file="1"] .pdf-choice.invalid');
    await page.click('.modal [data-file="1"] label:has(input[value=doc])');
    await page.waitForTimeout(600);
    await page.click('.modal [type=submit]');
    await until(page, (p) => import('/js/core/db.js').then((m) => m.db.byProject('sheets', p)).then((l) => {
      const mine = l.filter((s) => /^(uno|dos|otro)/.test(s.name));
      return mine.length === 4 && mine.filter((s) => s.docName === 'dos').length === 2;
    }), pid, { timeout: 30000 });
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`planos: una carpeta vacía tiene el botón «Agregar plano» que sube a esa carpeta (nº 185, ${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { PDFDocument } = await import('pdf-lib');
    const pdf = await PDFDocument.create();
    pdf.addPage([842, 595]);
    const { page, context, errors } = await newPhone(browser, desktop ? { desktop: true } : {});
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await page.evaluate(async (p) => (await import('/js/core/db.js')).db.put('folders', { id: 'f-vacia', projectId: p, path: 'Sobrepresión' }), pid);
    await page.goto(`${server.url}#/p/${pid}/plans?f=${encodeURIComponent('Sobrepresión')}`);
    await page.waitForSelector('[data-upload-here="Sobrepresión"]', { timeout: 15000 });
    await settle(page);
    const chooser = page.waitForEvent('filechooser');
    await page.click('[data-upload-here="Sobrepresión"]');
    await (await chooser).setFiles({ name: 'S-01.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
    await page.waitForSelector('.modal [type=submit]');
    // Ventana sencilla (nº 186): solo dice a dónde se suben; sin elegir carpeta, subcarpeta ni casilla de OCR
    assert.match(await page.textContent('.modal .upload-dest'), /Sobrepresión/);
    assert.equal(await page.locator('.modal [name=folder], .modal [name=newFolder], .modal [name=ocr]').count(), 0);
    await page.click('.modal [type=submit]');
    await until(page, (p) => import('/js/core/db.js').then((m) => m.db.byProject('sheets', p)).then((l) => l.some((s) => /^S-01/.test(s.name) && s.folder === 'Sobrepresión')), pid, { timeout: 30000 });
    await page.waitForSelector('.folder-card[data-path="Sobrepresión"] .sheet-card', { timeout: 15000 });
    assert.equal(await page.locator('[data-upload-here="Sobrepresión"]').count(), 0, 'con planos ya no sale el botón');
    await expectNoErrors(page, errors);
    await context.close();
  });

  test(`ventanas: se distinguen de lo de debajo y un toque que la cierra no actúa sobre lo de debajo (nº 185, ${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, desktop ? { desktop: true } : {});
    await openApp(page, server.url);
    await loadDemo(page);
    await settle(page);
    // Un botón de la pantalla que queda justo debajo del «Guardar» de una ventana
    await page.evaluate(async () => {
      const { modal } = await import('/js/core/ui.js');
      window.__hits = 0;
      window.__saved = 0;
      modal({ title: 'Prueba', body: '<p>texto</p>', onSubmit: () => { window.__saved++; } });
      const r = document.querySelector('.modal [type=submit]').getBoundingClientRect();
      const b = document.createElement('button');
      b.id = 'debajo';
      b.style.cssText = `position:fixed;z-index:1;left:${r.left - 40}px;top:${r.top - 40}px;width:${r.width + 80}px;height:${r.height + 80}px`;
      b.onclick = () => window.__hits++;
      document.body.appendChild(b);
    });
    // Vidrio con desenfoque (nº 273): nunca translúcida sin desenfocar, que era lo que confundía una ventana con la de debajo
    for (const [level, min, blur] of [['0', 0.8, true], ['1', 0.95, false], ['2', 0.95, false]]) {
      const [bg, filter] = await page.evaluate((l) => {
        document.documentElement.dataset.perf = l;
        const s = getComputedStyle(document.querySelector('.modal'));
        return [s.backgroundColor, s.backdropFilter];
      }, level);
      assert.ok(Number(bg.match(/, ([\d.]+)\)$/)?.[1] ?? 1) >= min, `nivel ${level}: ${bg}`);
      assert.equal(filter !== 'none', blur, `nivel ${level}: ${filter}`);
    }
    await page.waitForTimeout(500);
    // Doble toque rápido en «Guardar»: el segundo cae mientras la ventana se cierra
    const r = await page.locator('.modal [type=submit]').boundingBox();
    await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
    await page.waitForTimeout(60);
    await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
    await page.waitForTimeout(400);
    assert.deepEqual(await page.evaluate(() => [window.__saved, window.__hits]), [1, 0], 'se guarda una vez y el botón de debajo no se toca');
    // Un menú que se cierra al tocar su fondo (en pointerdown): ese toque tampoco llega al botón de debajo
    await page.evaluate(async () => {
      const { trackOverlay } = await import('/js/core/ui.js');
      const scrim = document.createElement('div');
      scrim.id = 'scrim';
      scrim.style.cssText = 'position:fixed;inset:0;z-index:50';
      scrim.addEventListener('pointerdown', () => scrim.remove());
      document.body.appendChild(scrim);
      trackOverlay(scrim, () => scrim.remove());
    });
    const d = await page.locator('#debajo').boundingBox();
    await page.mouse.click(d.x + d.width / 2, d.y + d.height / 2);
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#scrim').count(), 0);
    assert.equal(await page.evaluate(() => window.__hits), 0, 'el toque que cierra el menú no pulsa lo de debajo');
    // Sin capas, el botón responde normal
    await page.mouse.click(d.x + d.width / 2, d.y + d.height / 2);
    assert.equal(await page.evaluate(() => window.__hits), 1);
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

for (const desktop of [false, true]) {
  test(`ventanas: un botón con texto largo no se sale y el de borrar es rojo (nº 163, ${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    await loadDemo(page); // dentro de un proyecto (con el tema del proyecto) y no en el inicio
    await settle(page);
    await page.evaluate(() => import('/js/core/ui.js').then((m) => { m.confirmDialog('¿Eliminar definitivamente «ML2-CML-2L2-C-010-SJUA-IMVES-DIS-PL-7061-02»? No se puede deshacer.', { okLabel: 'Eliminar definitivamente' }); }));
    await page.waitForSelector('.modal [type=submit]');
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
      const b = document.querySelector('.modal [type=submit]');
      const box = b.getBoundingClientRect(), modal = b.closest('.modal').getBoundingClientRect();
      return { fits: b.scrollWidth <= b.clientWidth + 1, inside: box.right <= modal.right && box.left >= modal.left, bg: getComputedStyle(b).backgroundColor };
    });
    assert.ok(r.fits && r.inside, JSON.stringify(r));
    assert.equal(r.bg, 'rgb(169, 50, 38)', 'rojo de peligro, no el color de acento');
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`abrir un plano justo al cerrarse una ventana: no se vuelve a la pantalla de antes (nº 259, ${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    const id = await page.evaluate(async (p) => (await (await import('/js/core/db.js')).db.byProject('sheets', p))[0].id, pid);
    for (const wait of [-1, 0, 1, 2, 4]) { // el «atrás» de la ventana aún está en camino
      await page.goto(`${server.url}#/p/${pid}/settings`);
      await page.waitForSelector('#scale-write');
      await page.click('#scale-write');
      await page.waitForSelector('.modal');
      await page.waitForTimeout(450);
      await page.evaluate(([hash, ms]) => {
        const back = history.back;
        history.back = () => {
          history.back = back;
          back.call(history);
          if (ms < 0) location.hash = hash;
          else setTimeout(() => (location.hash = hash), ms);
        };
        document.querySelector('.modal [data-close]').click();
      }, [`#/p/${pid}/plans/${id}`, wait]);
      await page.waitForTimeout(600);
      assert.ok(await page.evaluate((i) => location.hash.endsWith(i) && !!document.querySelector('#stage'), id), `espera ${wait}: volvió a ${await page.evaluate(() => location.hash)}`);
      await page.goBack(); // y Atrás sigue llevando a la pantalla de antes
      await page.waitForSelector('#scale-write');
    }
    await expectNoErrors(page, errors);
    await context.close();
  });
}
