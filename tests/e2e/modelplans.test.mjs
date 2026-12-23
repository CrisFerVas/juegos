// Proyecto de prueba 3D (nº 240): planos sacados del modelo y tareas del 3D reflejadas en ellos. En teléfono y en PC.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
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

const rows = (page, store, pid) => page.evaluate(async ([s, p]) => (await import('/js/core/db.js')).db.byProject(s, p), [store, pid]);
const waitViewer = (page) => page.waitForFunction(() => document.querySelector('.m3d canvas') && !document.querySelector('.m3d-loading') && document.querySelector('.m3d')._m3d()?._debug.ifc.props, null, { timeout: 30000 });
// Lo mismo que dice la hoja, calculado aparte: A2 a 1:75, edificio de 36 × 22 m centrado sobre el cajetín
const expected = ([X, Y]) => {
  const k = (1000 / 75) * (72 / 25.4), W = 594 * (72 / 25.4), H = 420 * (72 / 25.4);
  return [((W - 36 * k) / 2 + X * k) / W, 1 - (92 + (H - 92 - 22 * k) / 2 - 10 + Y * k) / H];
};
const close = (a, b, tol) => a.every((v, i) => Math.abs(v - b[i]) < tol);

for (const desktop of [false, true]) {
  test(`proyecto de prueba 3D (${desktop ? 'PC' : 'teléfono'}): un plano por piso y la tarea creada en el modelo sale en su plano`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    if (desktop) { // también con proyectos ya creados
      await loadDemo(page);
      await page.goto(`${server.url}#/`);
    }
    await page.click('#demo3d');
    await page.waitForURL(/#\/p\/[^/]+\/plans/, { timeout: 60000 });
    const pid = await page.evaluate(() => location.hash.split('/')[2]);
    const sheets = await rows(page, 'sheets', pid);
    assert.equal(sheets.length, 10);
    assert.deepEqual(sheets.map((s) => s.name).sort(), ['IM-00 Planta baja', ...[1, 2, 3, 4, 5, 6, 7].map((i) => `IM-0${i} Planta ${i}`), 'IM-08 Cubierta', 'IM-S1 Sótano 1']);
    const seeds = await rows(page, 'tasks', pid);
    assert.equal(seeds.length, 5);
    for (const t of seeds) {
      const s = sheets.find((x) => x.id === t.sheetId);
      assert.equal(s?.fromModel.storey, t.location, t.title);
      assert.ok(close([t.x, t.y], expected(t.modelPin.site), 1e-6), `${t.title}: en su sitio del plano`);
    }
    // El pin de ejemplo cae dentro de su elemento en el 3D
    await page.goto(`${server.url}#/p/${pid}/models`);
    await page.click('.model-card [data-open]');
    await waitViewer(page);
    await page.waitForSelector('.m3d-pin', { state: 'attached' });
    assert.equal(await page.locator('.m3d-pin').count(), 5);
    const vav = seeds.find((t) => /VAV-3/.test(t.title));
    const inside = await page.evaluate((pin) => {
      const { ifc } = document.querySelector('.m3d')._m3d()._debug;
      const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      for (const p of ifc.elements.get(pin.el).parts) {
        const pos = p.bucket.mesh.geometry.attributes.position;
        for (let k = p.start; k < p.start + p.count; k++) ['getX', 'getY', 'getZ'].forEach((g, a) => {
          const v = pos[g](p.bucket.fullIndex[k]);
          lo[a] = Math.min(lo[a], v);
          hi[a] = Math.max(hi[a], v);
        });
      }
      const [x, y, z] = pin.site, o = ifc.origin;
      return [x + o[0], z + o[1], o[2] - y].every((v, i) => Math.abs(v - (lo[i] + hi[i]) / 2) < 0.01);
    }, vav.modelPin);
    assert.ok(inside, 'el punto en metros del edificio coincide con el elemento en el visor');

    // Tarea nueva desde el 3D, en otro piso
    await page.click('[data-act=search]');
    await page.waitForSelector('.m3d-search .m3d-group');
    await page.fill('.m3d-search input', 'vav-2 planta 5');
    await page.waitForFunction(() => document.querySelectorAll('.m3d-item').length === 1);
    await page.click('.m3d-item');
    await page.click('.m3d-info [data-info=task]');
    await page.fill('.modal [name=title]', 'Regular el caudal');
    await page.press('.modal [name=title]', 'Enter');
    await page.waitForSelector('.drawer-body');
    const t = (await rows(page, 'tasks', pid)).find((x) => x.title === 'Regular el caudal');
    const sheet = sheets.find((s) => s.id === t.sheetId);
    assert.equal(sheet.name, 'IM-05 Planta 5');
    assert.ok(close([t.x, t.y], expected(t.modelPin.site), 1e-6));

    // De la ficha al plano: se cierra el visor 3D y el pin está en la hoja
    await page.click('.drawer a[href*="/plans/"]');
    await page.waitForSelector('.pins .pin', { timeout: 15000 });
    await page.waitForSelector('.m3d', { state: 'detached' });
    assert.ok((await page.locator('.pins .pin').allInnerTexts()).some((x) => x.trim() === String(t.number)));
    // Y del plano de vuelta al 3D
    if (!(await page.locator('.drawer-body').count())) await page.locator('.pins .pin', { hasText: String(t.number) }).first().click();
    await page.click('.drawer [data-act=model]');
    await page.waitForSelector('.m3d-pin.active', { timeout: 30000 });
    await expectNoErrors(page, errors);

    if (!desktop) { // la copia restaurada conserva la unión entre planos y modelo
      const ok = await page.evaluate(async (p) => {
        const { db, exportProject, importProject } = await import('/js/core/db.js');
        const n = await importProject(await exportProject(p));
        const [m] = await db.byProject('models', n.id);
        return (await db.byProject('sheets', n.id)).every((s) => s.fromModel.modelId === m.id);
      }, pid);
      assert.ok(ok);
    }
    if (process.env.SHOTS) {
      const n = desktop ? 'pc' : 'tel';
      await page.waitForTimeout(900);
      await page.screenshot({ path: `${process.env.SHOTS}/p-${n}-3d.png` });
      await page.goto(`${server.url}#/p/${pid}/plans/${sheets.find((s) => /Planta 3/.test(s.name)).id}`);
      await page.waitForSelector('.pins .pin'); await page.waitForTimeout(2500);
      await page.screenshot({ path: `${process.env.SHOTS}/p-${n}-plano.png` });
      await page.goto(`${server.url}#/`); await page.waitForTimeout(800);
      await page.screenshot({ path: `${process.env.SHOTS}/p-${n}-home.png` });
      if (desktop) for (const name of ['IM-03 Planta 3', 'IM-S1 Sótano 1', 'IM-08 Cubierta', 'IM-00 Planta baja']) {
        const b64 = await page.evaluate(async (id) => { const { db } = await import('/js/core/db.js'); const b = (await db.get('files', id)).blob; const a = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192)); return btoa(s); }, sheets.find((s) => s.name === name).fileId);
        (await import('node:fs')).writeFileSync(`${process.env.SHOTS}/hoja-${name.slice(0, 5)}.png`, Buffer.from(b64, 'base64'));
      }
    }
    await context.close();
  });
}
