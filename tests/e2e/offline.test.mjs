// La app abre aunque la red esté «colgada» (conectada pero sin avanzar, como con mala cobertura en obra, nº 122):
// el service worker espera al servidor como mucho unos segundos y abre con la copia guardada en el teléfono.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors, ROOT } from './helpers.mjs';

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

// Si la cobertura fallaba mientras llegaba una versión nueva, quedaban mezclados archivos de las dos y la app no volvía a arrancar,
// tampoco sin conexión (auditoría nº 266).
test('corte de red a mitad de una actualización: sigue la versión de antes entera; con red, entra la nueva entera', async () => {
  const files = {};
  const own = await serveApp(files);
  const { page, context, errors } = await newPhone(browser, { serviceWorkers: 'allow' });
  const version = () => page.evaluate(async () => (await import('./js/core/icons.js')).NUEVA || 'antes');
  const reload = async () => {
    await page.goto('about:blank');
    await openApp(page, own.url);
  };
  try {
    await openApp(page, own.url);
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20000 });
    // Versión nueva: app.js pide algo que solo tiene el icons.js nuevo, y justo ese no llega
    const read = (f) => readFile(`${ROOT}/${f}`, 'utf8');
    files['/sw.js'] = (await read('sw.js')).replace(/obraplan-v\d+/, 'obraplan-v99999');
    files['/js/app.js'] = `import { NUEVA } from './core/icons.js';\nwindow.__nueva = NUEVA;\n${await read('js/app.js')}`;
    files['/js/core/icons.js'] = (res) => res.destroy();
    await reload();
    assert.equal(await version(), 'antes');
    own.stall(true); // y después, sin red
    await reload();
    assert.equal(await version(), 'antes');
    own.stall(false);
    files['/js/core/icons.js'] = `${await read('js/core/icons.js')}\nexport const NUEVA = 'nueva';`;
    await reload();
    await page.waitForFunction(() => window.__nueva === 'nueva' && window.__obraplanBooted, null, { timeout: 20000 }); // se recarga sola
    await expectNoErrors(page, errors);
  } finally {
    await context.close();
    await own.close();
  }
});

test('un trazo a medias no se pierde porque llegue una versión nueva o termine el OCR del plano', async () => {
  const { page, context, errors } = await newPhone(browser, { serviceWorkers: 'allow' });
  await openApp(page, server.url);
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20000 });
  await page.reload();
  await page.waitForFunction(() => window.__obraplanBooted && navigator.serviceWorker.controller, null, { timeout: 15000 });
  const pid = await loadDemo(page);
  const sid = await page.evaluate(async (p) => (await (await import('/js/core/db.js')).db.byProject('sheets', p))[0].id, pid);
  await page.evaluate((h) => (location.hash = h), `#/p/${pid}/plans/${sid}`);
  await page.waitForSelector('#stage img', { timeout: 15000 });
  await page.waitForTimeout(500);
  await page.click('#markup-mode');
  await page.click('[data-group-btn="shapes"]');
  await page.click('.flyout [data-tool="polyline"]');
  const img = await page.locator('#stage img').boundingBox();
  await page.mouse.move(img.x + img.width * 0.2, img.y + img.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(img.x + img.width * 0.5, img.y + img.height * 0.5, { steps: 6 });
  await page.mouse.up();
  await page.evaluate((s) => {
    window.__mark = 1;
    window.dispatchEvent(new CustomEvent('obraplan:ocr', { detail: { sheetId: s } }));
    navigator.serviceWorker.dispatchEvent(new Event('controllerchange'));
  }, sid);
  await page.waitForTimeout(2500);
  assert.equal(await page.evaluate(() => window.__mark), 1, 'no se recarga con el trazo a medias');
  const reloaded = page.waitForEvent('load', { timeout: 10000 });
  await page.click('#markup-finish'); // al terminarlo se guarda y entonces sí
  await reloaded;
  await page.waitForFunction(() => window.__obraplanBooted, null, { timeout: 15000 });
  assert.equal(await page.evaluate(async (s) => (await (await import('/js/core/db.js')).db.all('markups')).filter((m) => m.sheetId === s && m.type === 'polyline').length, sid), 1);
  await expectNoErrors(page, errors);
  await context.close();
});
