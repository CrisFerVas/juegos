// Bienvenida y Enviar comentarios (nº 110), en el teléfono y en PC.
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

test('librerías dentro de la app: descargar planos en PDF (pdf-lib) y leerlo (pdf.js) sin pedir nada fuera', async () => {
  const { page, context, errors } = await newPhone(browser);
  const external = [];
  page.on('request', (r) => { if (!r.url().startsWith(server.url) && !/^(blob|data):/.test(r.url())) external.push(r.url()); });
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const r = await page.evaluate(async (p) => {
    const { db } = await import('/js/core/db.js');
    const sheets = await db.byProject('sheets', p);
    const ctx = { project: await db.get('projects', p), sheets, tasks: await db.byProject('tasks', p), markups: await db.byProject('markups', p), members: await db.byProject('members', p), rfis: [] };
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
