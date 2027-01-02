// Uso prolongado sin que la app se vuelva lenta (nº 177): las escuchas globales de cada plano, cámara o visor de fotos
// se sueltan al cerrarlos (antes se quedaban para siempre en el móvil con todo lo que retenían) y las fotos en calidad
// original se muestran en las listas con una miniatura ligera.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serveApp, newPhone, openApp, loadDemo, settle, expectNoErrors, until } from './helpers.mjs';

let server;
let browser;
before(async () => {
  server = await serveApp();
  browser = await chromium.launch({
    ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}),
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const listeners = (page) => page.evaluate(() => import('/js/core/ui.js').then((m) => m.listenerCount()));

for (const desktop of [false, true]) {
  test(`memoria: al salir de planos, cámara y visor de fotos no quedan escuchas (${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await context.grantPermissions(['camera', 'microphone'], { origin: server.url.replace(/\/$/, '') });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    const sheets = await page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('sheets', p).then((l) => l.map((s) => s.id)), pid);
    // Abrir varios planos seguidos (como pasar de uno a otro durante horas)
    for (let i = 0; i < 6; i++) {
      await page.evaluate(([p, s]) => (location.hash = `#/p/${p}/plans/${s}`), [pid, sheets[i % sheets.length]]);
      await page.waitForFunction((s) => location.hash.includes(s) && document.querySelector('#stage img, #stage canvas'), sheets[i % sheets.length], { timeout: 15000 });
      await settle(page).catch(() => {});
      await page.waitForTimeout(300);
    }
    // Un solo plano abierto: solo sus escuchas, 11 (antes se sumaban las de cada plano visitado)
    // Las del plano anterior se sueltan a los 400 ms (`sweepListeners`): se espera a que bajen; con una fuga no bajarían nunca
    await until(page, () => import('/js/core/ui.js').then((m) => m.listenerCount() <= 12), null, { timeout: 5000 })
      .catch(async () => assert.fail(`escuchas con un plano abierto: ${await listeners(page)}`));
    assert.ok(await listeners(page) > 0);
    // Cámara: abrir, hacer una foto y cerrar, tres veces
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => {
        window.__cam = import('/js/media/camera.js').then((m) => m.openCamera());
      });
      await page.waitForSelector('.camera-shutter');
      await page.waitForTimeout(600);
      await page.click('.camera-shutter');
      await page.waitForFunction(() => Number(document.querySelector('.camera-last:not([hidden]) span')?.textContent || 0) === 1, null, { timeout: 8000 });
      await page.click('[data-cam=done]');
      await page.waitForSelector('.camera', { state: 'detached' });
      const files = await page.evaluate(() => window.__cam);
      assert.equal(files.length, 1);
    }
    // Visor de fotos de un punto
    const photoPin = await page.evaluate(async ([p, s]) => {
      const { db, uid } = await import('/js/core/db.js');
      const { savePhotos } = await import('/js/media/media.js');
      const c = new OffscreenCanvas(1600, 1200);
      const g = c.getContext('2d');
      g.fillStyle = '#3a6';
      g.fillRect(0, 0, 1600, 1200);
      const f = new File([await c.convertToBlob({ type: 'image/jpeg' })], 'a.jpg', { type: 'image/jpeg' });
      const ids = await savePhotos(p, [f]);
      const pin = { id: uid(), projectId: p, sheetId: s, type: 'photo', points: [[0.5, 0.5]], photoIds: ids, caption: '', author: 'Yo', createdAt: Date.now() };
      await db.put('markups', pin);
      return pin.id;
    }, [pid, sheets[0]]);
    await page.evaluate(([p, s]) => (location.hash = `#/p/${p}/plans/${s}`), [pid, sheets[0]]);
    await page.waitForSelector(`[data-photo-pin="${photoPin}"]`, { timeout: 15000 });
    await settle(page).catch(() => {});
    await page.click(`[data-photo-pin="${photoPin}"]`);
    await page.waitForSelector('.pv-photo img');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.pv', { state: 'detached' });
    // Salir del visor: no queda ninguna escucha de lo que se cerró
    await page.evaluate((p) => (location.hash = `#/p/${p}/plans`), pid);
    await page.waitForSelector('.folder-card, .sheet-card');
    await until(page, () => import('/js/core/ui.js').then((m) => m.listenerCount() === 0), null, { timeout: 5000 });
    await expectNoErrors(page, errors);
    await context.close();
  });
}

test('memoria: las fotos en calidad original se muestran en las listas con una miniatura ligera', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const info = await page.evaluate(async (p) => {
    const { db, thumbUrl, fileUrl } = await import('/js/core/db.js');
    const { savePhotos } = await import('/js/media/media.js');
    const mk = async (w, h, name) => {
      const c = new OffscreenCanvas(w, h);
      const g = c.getContext('2d');
      g.fillStyle = '#c84';
      g.fillRect(0, 0, w, h);
      return new File([await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })], name, { type: 'image/jpeg' });
    };
    // Foto nueva (4000×3000): la miniatura se crea al guardarla
    const [id] = await savePhotos(p, [await mk(4000, 3000, 'grande.jpg')]);
    const stored = await db.metaGet(`thumb:v1:${id}`);
    // Foto antigua sin miniatura (guardada antes de esta versión): se crea al pedirla
    const { saveFile } = await import('/js/core/db.js');
    const old = await saveFile(p, await mk(3000, 4000, 'vieja.jpg'), 'vieja.jpg');
    const before = await db.metaGet(`thumb:v1:${old}`);
    const oldUrl = await thumbUrl(old);
    const oldThumb = await db.metaGet(`thumb:v1:${old}`);
    const size = async (blob) => { const b = await createImageBitmap(blob); const r = [b.width, b.height]; b.close(); return r; };
    const task = (await db.byProject('tasks', p))[0];
    task.photoIds = [id, old];
    await db.put('tasks', task);
    return { id, old, task: task.id, stored: stored && (await size(stored)), before: !!before, oldThumb: oldThumb && (await size(oldThumb)), differs: oldUrl !== (await fileUrl(old)) };
  }, pid);
  assert.deepEqual(info.stored, [360, 270]);
  assert.equal(info.before, false);
  assert.deepEqual(info.oldThumb, [270, 360]);
  assert.ok(info.differs, 'la miniatura no es la foto entera');
  // Ficha de la tarea: las miniaturas son las ligeras; al tocarlas se abre la foto entera
  await page.goto(`${server.url}#/p/${pid}/tasks?task=${info.task}`);
  await page.waitForSelector('.drawer .photos img[data-photo="1"]');
  const widths = await page.$$eval('.drawer .photos img', (l) => Promise.all(l.map((i) => i.decode().then(() => i.naturalWidth))));
  assert.deepEqual(widths, [360, 270]);
  await page.click('.drawer .photos img[data-photo="0"]');
  await page.waitForFunction(() => document.querySelector('.photo-stage-img')?.naturalWidth === 4000, null, { timeout: 10000 });
  // Al borrar el archivo se borra también su miniatura
  const gone = await page.evaluate(async (id) => {
    const { db, deleteFile } = await import('/js/core/db.js');
    await deleteFile(id);
    await new Promise((r) => setTimeout(r, 100));
    return !(await db.metaGet(`thumb:v1:${id}`));
  }, info.old);
  assert.ok(gone);
  await expectNoErrors(page, errors);
  await context.close();
});

// La caché de vistas y la de PDF abiertos guardaban el visor entero de cada plano visitado (auditoría nº 266): la memoria subía sin
// parar al recorrer planos. Se cuentan los elementos vivos tras recoger la basura; las escuchas ya no bastaban para verlo.
test('memoria: al recorrer planos PDF no se acumulan los visores ya cerrados', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const { pid, sheets } = await page.evaluate(async () => {
    const { createDemoProject } = await import('/js/project/modeldemo.js');
    const p = await createDemoProject();
    return { pid: p.id, sheets: (await (await import('/js/core/db.js')).db.byProject('sheets', p.id)).sort((a, b) => (a.name < b.name ? -1 : 1)).map((s) => s.id) };
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  const nodes = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    return (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'Nodes').value;
  };
  const visit = async (n, limit = 900) => { // el inicio son unos 450; cada visor, unos 930 más
    for (let i = 0; i < n; i++) {
      await page.evaluate((h) => (location.hash = h), `#/p/${pid}/plans/${sheets[i % sheets.length]}`);
      await page.locator('#stage img').waitFor({ state: 'attached' });
      await page.waitForTimeout(500);
    }
    await page.evaluate(() => (location.hash = '#/'));
    let min = Infinity; // lo del último plano se suelta a los pocos segundos, o más con la máquina cargada; lo retenido de verdad no se suelta nunca
    for (let i = 0; i < 60 && min > limit; i++) {
      await page.waitForTimeout(500);
      min = Math.min(min, await nodes());
    }
    return min;
  };
  const n = await visit(12); // antes: más de 9000
  assert.ok(n <= 900, `elementos vivos en el inicio tras 12 planos: ${n}`);
  // Abrir un plano y salir enseguida: las vistas de sus vecinos llegan con el visor ya cerrado, como en un teléfono cargado (nº 295)
  await page.reload();
  await page.waitForFunction(() => window.__obraplanBooted);
  await page.evaluate(() => {
    const real = window.createImageBitmap.bind(window);
    window.createImageBitmap = async (...a) => {
      const bitmap = await real(...a);
      await new Promise((r) => setTimeout(r, 1200));
      return bitmap;
    };
  });
  await page.evaluate((h) => (location.hash = h), `#/p/${pid}/plans/${sheets[4]}`);
  await page.waitForFunction(() => document.querySelectorAll('.sheet-peek').length === 2);
  await page.evaluate(() => (location.hash = '#/'));
  await page.waitForTimeout(2500);
  const m = await visit(0);
  assert.ok(m <= 900, `elementos vivos tras abrir un plano y salir enseguida: ${m}`);
  await expectNoErrors(page, errors);
  await context.close();
});
