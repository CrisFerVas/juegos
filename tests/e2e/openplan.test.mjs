// Abrir un plano desde la lista (nº 256): se ve al instante con su vista guardada, sin pasar por una pantalla en blanco.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, rgb } from 'pdf-lib';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors, until } from './helpers.mjs';

let server, browser;
before(async () => {
  server = await serveApp();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const views = (page) => page.evaluate(async () => (await (await import('/js/core/db.js')).db.metaKeys('view:v1:')).length);

for (const desktop of [false, true]) {
  test(`abrir un plano: la lista sigue a la vista hasta que el plano aparece, y luego llega la imagen completa (${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    await loadDemo(page);
    await page.evaluate(async () => { // fuera de las carpetas, para tenerlos a la vista
      const { db } = await import('/js/core/db.js');
      for (const s of await db.all('sheets')) await db.put('sheets', { ...s, folder: '' });
    });
    await page.reload();
    await page.waitForSelector('a.sheet-thumb');
    // Las vistas se preparan solas, sin abrir nada
    await until(page, async () => {
      const { db } = await import('/js/core/db.js');
      const sheets = (await db.all('sheets')).filter((s) => !s.trashedAt);
      return (await db.metaKeys('view:v1:')).length === new Set(sheets.map((s) => s.fileId)).size;
    }, null, { timeout: 25000 });
    await page.evaluate(() => {
      window.__f = { blank: 0, bare: 0, plan: 0 };
      const look = () => {
        const stage = document.querySelector('#stage');
        if (!stage) window.__f[document.querySelector('a.sheet-thumb') ? 'list' : 'blank']++;
        else if (stage.classList.contains('covered') && stage.querySelector('canvas.sheet-base')) window.__f.plan++;
        else if (!window.__f.plan) window.__f.bare++;
        if (window.__f.plan < 5) requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await page.locator('a.sheet-thumb').first().click();
    await page.waitForFunction(() => window.__f.plan >= 5);
    const f = await page.evaluate(() => window.__f);
    assert.deepEqual([f.blank, f.bare], [0, 0], 'hubo fotogramas sin lista ni plano');
    // La vista tiene la resolución de la pantalla o más
    assert.ok(await page.evaluate(() => {
      const c = document.querySelector('canvas.sheet-base'), s = document.querySelector('#stage');
      return c.width + 1 >= Math.min(s.offsetWidth, s.getBoundingClientRect().width * devicePixelRatio);
    }), 'vista con menos resolución que la pantalla');
    await page.waitForFunction(() => !document.querySelector('.stage.covered'));
    assert.ok(await page.evaluate(() => document.querySelector('#stage > img').complete));
    await expectNoErrors(page, errors);
    await context.close();
  });
}

test('sin vista guardada el plano se abre igual (miniatura y luego la imagen) y la guarda para la próxima; al borrar el plano se borra', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const fileId = await page.evaluate(async () => {
    const { db, createProject, saveFile } = await import('/js/core/db.js');
    const { fileToSheets } = await import('/js/media/media.js');
    const c = new OffscreenCanvas(3000, 2000);
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 3000, 2000);
    g.fillStyle = '#000';
    g.fillRect(500, 500, 900, 700);
    const { sheets: [s] } = await fileToSheets(new File([await c.convertToBlob()], 'p.png', { type: 'image/png' }));
    const p = await createProject({ name: 'Vistas' });
    const id = await saveFile(p.id, s.blob, 'p.png');
    await db.put('sheets', { id: 'v1', projectId: p.id, name: 'P-1', folder: '', version: 1, fileId: id, thumbId: await saveFile(p.id, s.thumb, 't'), width: s.width, height: s.height, createdAt: 1 });
    location.hash = `#/p/${p.id}/plans/v1`; // directo, sin pasar por la lista
    return id;
  });
  await page.waitForFunction(() => document.querySelector('#stage')?.style.backgroundImage.includes('blob:'));
  await page.waitForFunction(() => document.querySelector('#stage > img').naturalWidth === 3000);
  await page.waitForSelector('#stage > canvas.sheet-base', { state: 'attached' });
  await until(page, async (id) => !!(await (await import('/js/core/db.js')).db.metaGet(`view:v1:${id}`))?.length, fileId);
  await page.evaluate(async (id) => (await import('/js/core/db.js')).deleteFile(id), fileId);
  await until(page, async () => !(await (await import('/js/core/db.js')).db.metaKeys('view:v1:')).length);
  assert.equal(await views(page), 0);
  await expectNoErrors(page, errors);
  await context.close();
});

/** Abre la lista con un plano PDF. Devuelve la dirección del plano. */
async function pdfPlan(page) {
  const doc = await PDFDocument.create();
  const pg = doc.addPage([1684, 1191]);
  for (let i = 0; i < 20; i++) pg.drawLine({ start: { x: 50 + i * 80, y: 50 }, end: { x: 50 + i * 80, y: 1140 }, thickness: 2, color: rgb(0, 0, 0) });
  const hash = await page.evaluate(async (data) => {
    const { db, createProject, saveFile } = await import('/js/core/db.js');
    const { fileToSheets } = await import('/js/media/media.js');
    const r = await fileToSheets(new File([await (await fetch(`data:application/pdf;base64,${data}`)).blob()], 'p.pdf', { type: 'application/pdf' }));
    const s = r.sheets[0], p = await createProject({ name: 'Lento' });
    await db.put('sheets', { id: 'pdf1', projectId: p.id, name: 'P-1', folder: '', version: 1, fileId: await saveFile(p.id, s.blob, 'p.png'), thumbId: await saveFile(p.id, s.thumb, 't'),
      pdfFileId: await saveFile(p.id, r.pdf, 'p.pdf'), pdfPage: 1, width: s.width, height: s.height, createdAt: 1 });
    location.hash = `#/p/${p.id}/plans`;
    return `#/p/${p.id}/plans/pdf1`;
  }, Buffer.from(await doc.save()).toString('base64'));
  await page.waitForSelector('a.sheet-thumb');
  return hash;
}

for (const desktop of [false, true]) {
  test(`teléfono que tarda en leer la imagen: la hoja aparece ya, sin pantalla negra ni vacía (nº 264, ${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await page.emulateMedia({ colorScheme: 'dark' });
    await openApp(page, server.url);
    const hash = await pdfPlan(page);
    await page.evaluate(async (h) => {
      const { db } = await import('/js/core/db.js');
      const get = db.get;
      db.get = async (store, id) => {
        const r = await get(store, id);
        if (store === 'files') await new Promise((ok) => setTimeout(ok, 1200));
        return r;
      };
      window.__f = { empty: 0, sheet: 0 };
      const look = () => {
        const s = document.querySelector('#stage'), r = s?.getBoundingClientRect();
        const here = r && r.width > 100 && getComputedStyle(s).backgroundColor === 'rgb(255, 255, 255)';
        if (here) window.__f.sheet++;
        else if (!document.querySelector('a.sheet-thumb')) window.__f.empty++;
        if (!document.querySelector('#stage > img')?.naturalWidth) requestAnimationFrame(look);
        else window.__f.done = true;
      };
      requestAnimationFrame(look);
      location.hash = h;
    }, hash);
    await page.waitForFunction(() => window.__f.done, null, { timeout: 15000 });
    const f = await page.evaluate(() => window.__f);
    assert.ok(f.empty <= 1 && f.sheet > 5, JSON.stringify(f)); // antes, vacía todo el segundo largo
    await expectNoErrors(page, errors);
    await context.close();
  });
}

test('el sistema vacía la memoria gráfica: el plano se vuelve a dibujar solo; sin ampliar no se guarda la imagen completa (nº 264)', async () => {
  const { page, context, errors } = await newPhone(browser);
  await page.addInitScript(() => {
    window.__workers = [];
    const W = Worker;
    window.Worker = class extends W { constructor(url, o) { super(url, o); window.__workers.push(String(url)); } };
  });
  await openApp(page, server.url);
  const hash = await pdfPlan(page);
  await page.evaluate((h) => (location.hash = h), hash);
  await page.waitForSelector('#stage.lite', { state: 'attached', timeout: 15000 });
  await page.waitForTimeout(1200);
  assert.ok(!(await page.evaluate(() => window.__workers.some((w) => w.includes('tileworker')))), 'imagen completa leída sin ampliar');
  await page.evaluate(() => {
    window.__old = document.querySelector('.sheet-base');
    window.__old.width = window.__old.height = 0; // así quedan los lienzos
    window.dispatchEvent(new Event('obraplan:gpu'));
  });
  // Al momento, la imagen completa; después, otra vez el fondo ligero
  assert.ok(await page.evaluate(() => !document.querySelector('#stage').matches('.lite, .covered') && !document.querySelector('.sheet-base')));
  await page.waitForFunction(() => document.querySelector('#stage.lite > .sheet-base')?.width > 1000 && document.querySelector('.sheet-base') !== window.__old, null, { timeout: 15000 });
  await expectNoErrors(page, errors);
  await context.close();
});
