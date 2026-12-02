// La app abre aunque la red esté «colgada» (conectada pero sin avanzar, como con mala cobertura en obra, nº 122):
// el service worker espera al servidor como mucho unos segundos y abre con la copia guardada en el teléfono.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors } from './helpers.mjs';

let server, browser;
before(async () => {
  server = await serveApp();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

test('con la red colgada la app arranca con la copia guardada (no se queda en el logo)', async () => {
  const { page, context, errors } = await newPhone(browser, { serviceWorkers: 'allow' });
  await openApp(page, server.url);
  await loadDemo(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20000 });
  // Todo lo que carga el arranque queda guardado (la primera carga ya pasó por el service worker)
  await page.reload();
  await page.waitForFunction(() => window.__obraplanBooted, null, { timeout: 15000 });
  server.stall(true);
  try {
    const t = Date.now();
    await page.reload({ waitUntil: 'commit', timeout: 15000 });
    await page.waitForFunction(() => window.__obraplanBooted, null, { timeout: 20000 });
    const ms = Date.now() - t;
    assert.ok(ms < 9000, `arrancó en ${ms} ms`);
    // Pinta la pantalla de verdad (la de Planos, donde estaba), no la de rescate
    await page.waitForFunction(() => /Arquitectura/.test(document.querySelector('#view')?.innerText || ''), null, { timeout: 6000 });
    assert.ok(Date.now() - t < 11000, `pintó en ${Date.now() - t} ms`);
    assert.equal(await page.locator('#rescue-reload').count(), 0);
    assert.match(await page.title(), /PlanMark/);
  } finally {
    server.stall(false);
  }
  await expectNoErrors(page, errors);
  await context.close();
});

// Al volver del selector de archivos la app busca actualizaciones; si había una versión nueva se recargaba en plena subida de
// planos (se veía un momento la versión anterior y la subida se cortaba). Ahora espera a que termine (nº 172).
for (const desktop of [false, true]) {
  test(`versión nueva (${desktop ? 'PC' : 'teléfono'}): no se recarga la app mientras sube planos; sí al terminar`, async () => {
    const { page, context, errors } = await newPhone(browser, { serviceWorkers: 'allow', desktop });
    await openApp(page, server.url);
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20000 });
    await page.reload();
    await page.waitForFunction(() => window.__obraplanBooted && navigator.serviceWorker.controller, null, { timeout: 15000 });
    await page.evaluate(async () => {
      const { progressToast } = await import('/js/core/ui.js');
      window.__job = progressToast('Subiendo 3 archivos', 'a.pdf');
      window.__mark = 1;
      navigator.serviceWorker.dispatchEvent(new Event('controllerchange')); // llega la versión nueva
    });
    await page.waitForTimeout(4000);
    assert.equal(await page.evaluate(() => window.__mark), 1, 'no se recarga en plena subida');
    const reloaded = page.waitForEvent('load', { timeout: 10000 }); // al terminar, sí
    await page.evaluate(() => window.__job.done('3 planos añadidos', 'Planos subidos'));
    await reloaded;
    assert.equal(await page.evaluate(() => window.__mark), undefined);
    await page.waitForFunction(() => window.__obraplanBooted, null, { timeout: 15000 });
    await expectNoErrors(page, errors);
    await context.close();
  });
}
