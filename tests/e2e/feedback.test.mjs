// Bienvenida, Novedades («Funciona / No funciona») y Enviar comentarios (nº 110), en el teléfono y en PC.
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

/** navigator.share simulado: guarda lo compartido en window.__shared. */
const fakeShare = (context) =>
  context.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => { window.__shared = d; } });
  });

test('bienvenida: sale la primera vez sin proyectos y lleva al proyecto de ejemplo', async () => {
  const { page, context, errors } = await newPhone(browser);
  await context.addInitScript(() => localStorage.setItem('obraplan.welcomeAuto', '1'));
  await openApp(page, server.url);
  await page.waitForSelector('.welcome');
  assert.match(await page.locator('.modal').innerText(), /Bienvenido a PlanMark[\s\S]*se guardan en este dispositivo/);
  await page.click('[data-w=demo]');
  await page.waitForURL(/#\/p\/[^/]+\/plans/, { timeout: 20000 });
  await settle(page);
  await page.goto(`${server.url}#/`);
  await page.waitForSelector('.project-card');
  await page.waitForTimeout(800);
  assert.equal(await page.locator('.welcome').count(), 0, 'solo una vez');
  await expectNoErrors(page, errors);
  await context.close();
});

test('novedades: marcar «Funciona / No funciona» y enviarlo con el informe técnico', async () => {
  const { page, context, errors } = await newPhone(browser);
  await fakeShare(context);
  await openApp(page, server.url);
  await page.goto(`${server.url}#/config/novedades`);
  await page.waitForSelector('#sec-novedades .news-mark');
  const version = await page.evaluate(() => import('/js/core/changelog.js').then((m) => m.CURRENT_VERSION));
  assert.match(await page.locator('#sec-novedades').innerText(), new RegExp(`Versión ${version}`));
  const items = page.locator('#sec-novedades [data-item]');
  await items.nth(0).locator('[data-mark=ok]').click();
  await items.nth(1).locator('[data-mark=ko]').click();
  // Tocar otra vez la misma opción la quita
  await items.nth(2).locator('[data-mark=ok]').click();
  await items.nth(2).locator('[data-mark=ok]').click();
  assert.match(await page.locator('#news-count').innerText(), /1 que funcionan y 1 que no/);
  const marks = await page.evaluate(() => JSON.parse(localStorage.getItem('obraplan.feedbackMarks')));
  assert.equal(Object.keys(marks).length, 2);
  await page.fill('#news-note', 'La búsqueda tarda en un plano grande');
  await page.click('[data-news-send=share]');
  await page.waitForFunction(() => window.__shared);
  const shared = await page.evaluate(() => window.__shared);
  assert.match(shared.title, new RegExp(`v${version}`));
  assert.match(shared.text, /✓ Funciona ·[\s\S]*✗ NO funciona ·[\s\S]*Comentario: La búsqueda tarda[\s\S]*Informe técnico[\s\S]*Versión:/);
  // Se recuerda al volver
  await page.reload();
  await page.waitForSelector('#sec-novedades .news-mark');
  assert.equal(await page.locator('#sec-novedades .news-mark.on').count(), 2);
  await expectNoErrors(page, errors);
  await context.close();
});

test('enviar comentarios: pide el texto y lo copia con el informe (PC)', async () => {
  const { page, context, errors } = await newPhone(browser, { desktop: true });
  await openApp(page, server.url);
  await page.goto(`${server.url}#/config/comentarios`);
  await page.waitForSelector('#sec-comentarios [data-fb-send=copy]');
  await page.click('#sec-comentarios [data-fb-send=copy]');
  assert.ok(await page.locator('#fb-text.invalid').count(), 'sin texto no se envía');
  await page.click('#sec-comentarios [data-kind=idea]');
  await page.fill('#fb-text', 'Exportar las tareas a Excel');
  await page.click('#sec-comentarios [data-fb-send=copy]');
  await page.waitForFunction(() => document.querySelector('#fb-text').value === '');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(text, /PlanMark · Una idea\s+Exportar las tareas a Excel[\s\S]*Informe técnico/);
  // Sin el informe
  await page.fill('#fb-text', 'Me gusta el visor 3D');
  await page.click('#sec-comentarios [data-kind=like]');
  await page.uncheck('#fb-tech');
  await page.click('#sec-comentarios [data-fb-send=copy]');
  await page.waitForFunction(() => document.querySelector('#fb-text').value === '');
  assert.doesNotMatch(await page.evaluate(() => navigator.clipboard.readText()), /Informe técnico/);
  await expectNoErrors(page, errors);
  await context.close();
});

test('tras actualizar sale el aviso de novedades una sola vez', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  await loadDemo(page);
  await page.evaluate(() => localStorage.setItem('obraplan.newsSeen', '100'));
  await page.goto(`${server.url}#/`);
  await page.reload();
  const t = page.locator('.toast', { hasText: /se actualizó a la versión/ });
  await t.waitFor({ timeout: 8000 });
  await t.locator('button', { hasText: 'Ver novedades' }).click();
  await page.waitForURL(/#\/config\/novedades/);
  await page.waitForSelector('#sec-novedades .news-mark');
  await page.goto(`${server.url}#/`);
  await page.reload();
  await page.waitForSelector('.project-card');
  await page.waitForTimeout(2500);
  assert.equal(await page.locator('.toast', { hasText: /se actualizó a la versión/ }).count(), 0, 'una sola vez');
  await expectNoErrors(page, errors);
  await context.close();
});

test('librerías dentro de la app: descargar planos en PDF (pdf-lib) y leerlo (pdf.js) sin pedir nada fuera', async () => {
  const { page, context, errors } = await newPhone(browser);
  const external = [];
  page.on('request', (r) => { if (!r.url().startsWith(server.url) && !/^(blob|data):/.test(r.url())) external.push(r.url()); });
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const r = await page.evaluate(async (p) => {
    const { db } = await import('/js/core/db.js');
    const sheets = await db.byProject('sheets', p);
    const ctx = { project: await db.get('projects', p), sheets, tasks: await db.byProject('tasks', p), markups: await db.byProject('markups', p), members: await db.byProject('members', p) };
    const blob = await (await import('/js/plans/exportplan.js')).buildSheetsPdf(ctx, sheets);
    const pdfjs = await (await import('/js/media/media.js')).loadPdfJs();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
    return { sheets: sheets.length, pages: doc.numPages, worker: pdfjs.GlobalWorkerOptions.workerSrc };
  }, pid);
  assert.equal(r.pages, r.sheets, 'una página por plano');
  assert.match(r.worker, /\/vendor\/pdfjs\/pdf\.worker\.min\.mjs$/);
  assert.deepEqual(external, []);
  await expectNoErrors(page, errors);
  await context.close();
});
