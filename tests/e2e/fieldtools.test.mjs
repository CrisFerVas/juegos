// Instalar la app desde el inicio, botón de escala y medir del plano, y etiqueta Antes/Después de las fotos (nº 281), en teléfono y PC.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors, until, settle } from './helpers.mjs';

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
  test(`instalar la app: botón en el inicio y en ⚙, y desaparece al instalarla (${where})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    // Sin el aviso del navegador: explica cómo hacerlo
    await page.click('#install-app');
    await page.waitForSelector('.modal .install-steps');
    await page.click('.modal [data-close]');
    await page.waitForFunction(() => !document.querySelector('.modal'));
    // Con él: la instalación del navegador
    await page.evaluate(() => {
      const e = new Event('beforeinstallprompt', { cancelable: true });
      window.__asked = 0;
      e.prompt = async () => void window.__asked++;
      e.userChoice = Promise.resolve({ outcome: 'accepted' });
      window.dispatchEvent(e);
    });
    await page.click('#install-app');
    await page.waitForFunction(() => window.__asked === 1);
    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
    await page.waitForFunction(() => !document.querySelector('#install-app'));
    await page.waitForSelector('.toast:has-text("instalada")');
    await page.goto(`${server.url}#/config/acerca`);
    await page.waitForFunction(() => document.querySelector('#install-state')?.textContent === 'Sí');
    assert.equal(await page.locator('#install-app-cfg').count(), 0);
    assert.equal(await page.locator('#sync-wifi-only').count(), 0, 'sin servidor no hay nada que esperar');
    await expectNoErrors(page, errors);
    await context.close();
    // Dentro de la app de Android ya está instalada
    const inApp = await newPhone(browser, { desktop });
    await inApp.context.addInitScript(() => (window.PlanMarkAndroid = {}));
    await openApp(inApp.page, server.url);
    await settle(inApp.page);
    assert.equal(await inApp.page.locator('#install-app').count(), 0);
    await inApp.context.close();
  });

  test(`escala y medir desde la barra del plano; foto marcada Antes o Después (${where})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    const sid = await page.evaluate(async (p) => (await (await import('/js/core/db.js')).db.byProject('sheets', p))[0].id, pid);
    await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
    await page.waitForSelector('#stage img, #stage canvas', { timeout: 15000 });
    const inside = (sel) => page.locator(sel).evaluate((e) => {
      const r = e.getBoundingClientRect();
      return r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
    });
    if (!desktop) { // apaisado: la barra tiene un botón más y debe seguir siendo alcanzable
      await page.setViewportSize({ width: 832, height: 384 });
      await page.locator('#scale-rail-btn').scrollIntoViewIfNeeded();
      await page.click('#scale-rail-btn');
      assert.ok(await inside('[data-vgroup=scale] .flyout'), 'menú fuera de la pantalla en horizontal');
      await page.click('#scale-rail-btn');
      await page.setViewportSize({ width: 384, height: 832 });
    }
    await page.click('#scale-rail-btn');
    assert.equal(await page.getAttribute('#scale-rail-btn', 'aria-expanded'), 'true');
    assert.ok(await inside('[data-vgroup=scale] .flyout'));
    // Ninguna opción queda debajo del nombre del plano
    assert.equal(await page.locator('[data-vgroup=scale] .flyout-item').evaluateAll((l) => l.filter((b) => {
      const r = b.getBoundingClientRect();
      return b.contains(document.elementFromPoint(r.left + 12, r.bottom - 4));
    }).length), 4);
    await page.click('#scale-calibrate');
    await page.waitForSelector('.modal');
    await page.locator('.modal [data-close]').first().click();
    await page.waitForFunction(() => !document.querySelector('.modal'));
    await page.click('#scale-rail-btn');
    await page.click('[data-quick-measure=area]');
    await page.waitForSelector('[data-tool=area].active, [data-tool=area][aria-pressed=true]', { state: 'attached' });

    // Foto de una tarea: Antes, Después y quitar; un valor extraño de otro dispositivo no llega a la página
    const tid = await page.evaluate(async (p) => {
      const { db, saveFile, createTask } = await import('/js/core/db.js');
      const c = Object.assign(document.createElement('canvas'), { width: 80, height: 60 });
      const id = await saveFile(p, await new Promise((r) => c.toBlob(r, 'image/jpeg')), 'f.jpg');
      const t = await createTask(await db.get('projects', p), { title: 'Con foto', photoIds: [id] });
      await db.put('tasks', { ...t, photoStages: { [id]: 'x"><img src=x onerror=alert(1)>' } });
      return t.id;
    }, pid);
    await page.goto(`${server.url}#/p/${pid}/tasks?task=${tid}`);
    await page.waitForSelector('.drawer [data-photo="0"]');
    assert.equal(await page.locator('.photo-stage-tag').count(), 0);
    await page.click('[data-act=edit]');
    await page.click('.drawer .photo:has(.photo-del) [data-photo="0"]');
    await page.click('[data-set-stage=before]');
    await page.waitForSelector('.drawer .photo-stage-tag.is-before', { state: 'attached' });
    await page.click('[data-set-stage=after]');
    await until(page, async (id) => Object.values((await (await import('/js/core/db.js')).db.get('tasks', id)).photoStages)[0] === 'after', tid);
    assert.equal(await page.getAttribute('[data-set-stage=after]', 'aria-pressed'), 'true');
    await page.click('[data-set-stage=after]');
    await until(page, async (id) => !Object.keys((await (await import('/js/core/db.js')).db.get('tasks', id)).photoStages).length, tid);
    await expectNoErrors(page, errors);
    await context.close();
  });
}
