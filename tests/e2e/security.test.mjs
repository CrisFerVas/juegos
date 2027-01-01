// Seguridad de la app (auditoría nº 237): un proyecto recibido con datos manipulados no ejecuta nada, y la política de seguridad
// de la página bloquea cualquier script que no sea de la app.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors, settle } from './helpers.mjs';

let server, browser;
before(async () => {
  server = await serveApp();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

for (const desktop of [false, true]) {
  const where = desktop ? 'PC' : 'teléfono';
  test(`un proyecto recibido con código escondido se abre sin ejecutarlo (${where})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const demo = await loadDemo(page);
    const pid = await page.evaluate(async (id) => {
      const { exportProject, importProject } = await import('/js/core/db.js');
      const copy = await exportProject(id);
      const BAD = '"><img class="intruso" src="data:x" onerror="window.__hacked=1"><b class="intruso" x="';
      // Todos los textos, ids, colores y estados de la copia llevan el código escondido
      const spoil = (v, k) => {
        if (typeof v === 'string') return /^(data|format|sheetId|fileId|thumbId|pdfFileId|status|type|kind|dueDate|date|startDate)$/.test(k) ? v : v + BAD;
        if (Array.isArray(v)) return v.map((x) => spoil(x, k));
        return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, spoil(b, a)])) : v;
      };
      const evil = { ...copy, project: spoil(copy.project, 'project') };
      for (const s of ['members', 'tasks', 'markups', 'forms', 'folders', 'equipment', 'quantities', 'rfis', 'specs', 'templates']) evil[s] = spoil(copy[s] || [], s);
      evil.sheets = copy.sheets.map((s) => ({ ...s, name: s.name + BAD, version: `2${BAD}` }));
      evil.tasks.forEach((t, i) => { t.id = copy.tasks[i].id; });
      evil.quantities.push({ id: 'q1', name: `Ducto${BAD}`, color: `red${BAD}`, unit: 'm' });
      evil.markups.push({ id: 'r1', type: 'run', itemId: 'q1', sheetId: copy.sheets[0].id, points: [[0.1, 0.1], [0.5, 0.5]], done: [] });
      return (await importProject(evil)).id;
    }, demo);
    const sheet = await page.evaluate(async (p) => (await (await import('/js/core/db.js')).db.byProject('sheets', p))[0].id, pid);
    for (const s of ['plans', 'dashboard', 'tasks', 'forms', 'rfis', 'specs', 'equipment', 'metrados', 'team', 'settings', 'trash', `plans/${sheet}`]) {
      await page.evaluate((h) => { location.hash = h; }, `#/p/${pid}/${s}`);
      await settle(page);
      await page.waitForTimeout(250);
      assert.equal(await page.locator('.intruso').count(), 0, `código colado en «${s}»`);
    }
    assert.equal(await page.evaluate(() => window.__hacked), undefined);
    await expectNoErrors(page, errors);
    await context.close();
  });
}

// Lo encontró CodeQL (nº 267): el botón «volver» del visor copiaba en la página un trozo de la dirección sin protegerlo
test('un enlace manipulado a un plano no mete nada en la página', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const sheet = await page.evaluate(async (p) => (await (await import('/js/core/db.js')).db.byProject('sheets', p))[0].id, pid);
  const back = encodeURIComponent(`#/p/${pid}/x"><form class="intruso"><input name="clave"></form>`);
  await page.evaluate((h) => { location.hash = h; }, `#/p/${pid}/plans/${sheet}?back=${back}`);
  await page.waitForSelector('#viewer-back');
  assert.equal(await page.locator('.intruso').count(), 0);
  // Una sección con el nombre de una función propia de JavaScript abre los planos, sin error
  await page.evaluate((h) => { location.hash = h; }, `#/p/${pid}/__proto__`);
  await page.waitForSelector('.sheet-card, .folder-card');
  await expectNoErrors(page, errors);
  await context.close();
});

test('la política de seguridad bloquea los scripts ajenos', async () => {
  const { page, context } = await newPhone(browser);
  await openApp(page, server.url);
  const r = await page.evaluate(async () => {
    const blocked = [];
    document.addEventListener('securitypolicyviolation', (e) => blocked.push(e.effectiveDirective));
    const box = document.createElement('div');
    box.innerHTML = '<img src="data:x" onerror="window.__hacked=1">';
    document.body.append(box);
    const s = document.createElement('script');
    s.textContent = 'window.__hacked=2';
    document.body.append(s);
    await new Promise((ok) => setTimeout(ok, 300));
    return { hacked: window.__hacked, blocked };
  });
  assert.equal(r.hacked, undefined);
  assert.ok(r.blocked.length >= 2, r.blocked.join());
  await context.close();
});

test('imprimir un parte sigue funcionando con la política de seguridad', async () => {
  const { page, context, errors } = await newPhone(browser, { desktop: true });
  await context.addInitScript(() => { window.print = () => { window.__printed = true; }; });
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const [popup] = await Promise.all([
    context.waitForEvent('page'),
    page.evaluate(async (id) => {
      const [{ db }, forms] = await Promise.all([import('/js/core/db.js'), import('/js/project/forms.js')]);
      const project = await db.get('projects', id);
      const form = await forms.createForm(project, (await forms.listTemplates(id))[0]);
      const open = window.open.bind(window);
      window.open = (...a) => {
        const w = open(...a);
        w.print = () => { window.__printed = true; };
        return w;
      };
      await forms.printForm(form, project);
    }, pid),
  ]);
  await page.waitForFunction(() => window.__printed, null, { timeout: 5000 });
  assert.match(await popup.locator('h1').textContent(), /nº/);
  await expectNoErrors(page, errors);
  await context.close();
});
