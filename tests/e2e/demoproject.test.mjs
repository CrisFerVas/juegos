// Proyecto de ejemplo de la app (nº 242): Torre Mirador con su modelo 3D y un plano por piso. En teléfono y en PC.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors } from './helpers.mjs';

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

const rows = (page, store, pid) => page.evaluate(async ([s, p]) => (await import('/js/core/db.js')).db.byProject(s, p), [store, pid]);
// Lo mismo que dice la hoja, calculado aparte: A2 a 1:75, edificio de 36 × 22 m centrado sobre el cajetín
const expected = ([X, Y]) => {
  const k = (1000 / 75) * (72 / 25.4), W = 594 * (72 / 25.4), H = 420 * (72 / 25.4);
  return [((W - 36 * k) / 2 + X * k) / W, 1 - (92 + (H - 92 - 22 * k) / 2 - 10 + Y * k) / H];
};

for (const desktop of [false, true]) {
  test(`proyecto de ejemplo (${desktop ? 'PC, con otros proyectos' : 'teléfono, app vacía'}): modelo 3D, un plano por piso y tareas en su sitio`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    if (desktop) {
      await loadDemo(page);
      await page.goto(`${server.url}#/`);
    }
    await page.click('#demo');
    await page.waitForURL(/#\/p\/[^/]+\/plans/, { timeout: 60000 });
    const pid = await page.evaluate(() => location.hash.split('/')[2]);
    const sheets = await rows(page, 'sheets', pid);
    assert.deepEqual(sheets.map((s) => s.name).sort(), ['IM-00 Planta baja', ...[1, 2, 3, 4, 5, 6, 7].map((i) => `IM-0${i} Planta ${i}`), 'IM-08 Cubierta', 'IM-S1 Sótano 1']);
    const tasks = await rows(page, 'tasks', pid);
    assert.equal(tasks.length, 9);
    for (const t of tasks) assert.ok(sheets.find((s) => s.id === t.sheetId).name.endsWith(t.location), t.title);
    const vav = tasks.find((t) => /VAV-3/.test(t.title));
    const at = expected(await page.evaluate(async () => {
      const d = (await import('/js/models3d/samplebuilding.js')).buildingData();
      return d.centerOf(d.elements.find((e) => e.name === 'Caja VAV-3 · Planta 3'));
    }));
    assert.ok(Math.abs(vav.x - at[0]) < 1e-6 && Math.abs(vav.y - at[1]) < 1e-6, 'la tarea está sobre su caja');
    const plan = sheets.find((s) => s.name === 'IM-03 Planta 3');
    await page.goto(`${server.url}#/p/${pid}/plans/${plan.id}`);
    await page.waitForFunction(() => document.querySelectorAll('.pins .pin').length === 3);

    // Su modelo está en Modelos 3D y se abre
    await page.goto(`${server.url}#/p/${pid}/models`);
    assert.equal(await page.locator('.model-card').count() || (await page.waitForSelector('.model-card'), 1), 1);
    await page.click('.model-card [data-open]');
    await page.waitForFunction(() => document.querySelector('.m3d canvas') && !document.querySelector('.m3d-loading') && document.querySelector('.m3d')._m3d(), null, { timeout: 30000 });
    await page.click('.m3d-bar [data-act=close]');
    await page.waitForSelector('.m3d', { state: 'detached' });

    // Ya creado, no se ofrece otra vez
    await page.goto(`${server.url}#/`);
    await page.waitForSelector('.project-card');
    assert.equal(await page.locator('#demo').count(), 0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/d-${desktop ? 'pc' : 'tel'}.png` });
    await expectNoErrors(page, errors);
    await context.close();
  });
}
