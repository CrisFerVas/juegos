// Reconocer texto dibujado en los planos (OCR, nº 142): un PDF sin texto (los rótulos son dibujo, como las fuentes SHX de
// AutoCAD) → la búsqueda no encuentra nada → «Reconocer texto (OCR)» → se encuentra, sale en Equipos y en el visor.
// El lector (Tesseract) y el español van con la app: no se pide nada fuera.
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

/** Plano A4 apaisado cuyo único contenido es una imagen con rótulos (sin texto en el PDF). */
async function drawnPdf(page) {
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1684;
    c.height = 1190;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = '#000';
    g.lineWidth = 3;
    g.strokeRect(60, 60, 1564, 1070); // marco y unas líneas de dibujo
    for (const [x0, y0, x1, y1] of [[150, 500, 1500, 500], [800, 120, 800, 1100], [150, 820, 1300, 820]]) {
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
    }
    g.fillStyle = '#000';
    g.font = 'bold 34px Arial, sans-serif';
    g.fillText('UMA-07', 200, 300);
    g.fillText('VEX-21', 1000, 300);
    g.fillText('RJ. EXT. 400x200', 200, 700);
    g.save();
    g.translate(1450, 1050);
    g.rotate(-Math.PI / 2); // rótulo vertical, se lee de abajo arriba
    g.fillText('UMA-09', 0, 0);
    g.restore();
    return c.toDataURL('image/png').split(',')[1];
  });
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const p = pdf.addPage([842, 595]);
  p.drawImage(await pdf.embedPng(Buffer.from(png, 'base64')), { x: 0, y: 0, width: 842, height: 595 });
  return Buffer.from(await pdf.save()).toString('base64');
}

async function addPlan(page, pid, b64) {
  await page.evaluate(async ({ p, b64 }) => {
    const { db, saveFile } = await import('/js/core/db.js');
    const { fileToSheets } = await import('/js/media/media.js');
    const file = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'ventilacion.pdf', { type: 'application/pdf' });
    const { pdf, sheets } = await fileToSheets(file, () => {});
    const pdfFileId = await saveFile(p, pdf, file.name);
    const s = sheets[0];
    await db.put('sheets', { id: 'ocr-1', projectId: p, name: 'M-03 Ventilación', folder: '', version: 1,
      fileId: await saveFile(p, s.blob, s.name), thumbId: await saveFile(p, s.thumb, s.name), width: s.width, height: s.height,
      pdfFileId, pdfPage: 1, createdAt: Date.now() });
  }, { p: pid, b64 });
}

const outside = (requests, origin) => requests.filter((u) => !u.startsWith(origin) && !/^(data|blob):/.test(u));

test('OCR (teléfono): la búsqueda sin resultados ofrece reconocer el texto dibujado y después lo encuentra', async () => {
  const { page, context, errors } = await newPhone(browser);
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await addPlan(page, pid, await drawnPdf(page));

  // El PDF no tiene texto: no se encuentra «RJ. EXT»
  await page.goto(`${server.url}#/p/${pid}/plans`);
  await page.reload();
  await page.waitForSelector('#q');
  await settle(page);
  await page.fill('#q', 'RJ. EXT');
  await page.waitForSelector('.tr-ocr', { timeout: 15000 });

  // Reconocer: sin plano abierto solo se ofrece «Todos los planos PDF sin reconocer»
  await page.click('.tr-ocr');
  await page.waitForSelector('.ocr-option');
  assert.equal(await page.locator('.ocr-option').count(), 1);
  assert.match(await page.locator('.ocr-option').innerText(), /Todos los planos PDF sin reconocer \(1\)/);
  await page.click('.modal [type=submit]');
  await page.waitForSelector('.toast-progress .toast-action', { timeout: 10000 }); // se puede cancelar
  await page.waitForSelector('.toast-ok', { timeout: 120000 });
  assert.match(await page.locator('.toast-ok').innerText(), /Texto reconocido/);

  // La búsqueda se repite sola y ahora lo encuentra
  await page.waitForSelector('.tr-item', { timeout: 15000 });
  assert.match(await page.locator('.tr-item').first().innerText(), /M-03 Ventilación/);
  const saved = await page.evaluate(async () => {
    const { db } = await import('/js/core/db.js');
    const keys = await db.metaKeys('plantext:v1:');
    const k = keys.find((x) => x.endsWith(':ocr'));
    return k ? (await db.metaGet(k)).items.map((i) => i.s) : [];
  });
  const all = saved.join(' | ');
  for (const t of ['UMA-07', 'VEX-21', 'UMA-09']) assert.ok(all.includes(t), `falta ${t}: ${all}`);
  // Nada de basura de las líneas del dibujo («AN», «NN»…): todo tiene al menos 3 letras o cifras
  assert.ok(saved.every((t) => (t.match(/[0-9A-Za-zÁÉÍÓÚÑáéíóúñ]/g) || []).length >= 3), all);

  // Equipos: salen los del OCR, también el vertical
  await page.goto(`${server.url}#/p/${pid}/equipment`);
  await page.waitForSelector('.eq-row', { timeout: 20000 });
  const codes = await page.locator('.eq-code').allInnerTexts();
  for (const t of ['UMA-07', 'VEX-21', 'UMA-09']) assert.ok(codes.includes(t), `Equipos: falta ${t} en ${codes}`);

  // El rótulo vertical queda en su sitio: a la derecha y abajo, más alto que ancho
  const box = await page.evaluate(async () => {
    const { db } = await import('/js/core/db.js');
    const k = (await db.metaKeys('plantext:v1:')).find((x) => x.endsWith(':ocr'));
    return (await db.metaGet(k)).items.find((i) => i.s.includes('UMA-09'))?.b;
  });
  assert.ok(box[0] > 0.8 && box[1] > 0.6 && box[3] - box[1] > box[2] - box[0], JSON.stringify(box));
  assert.deepEqual(outside(requests, server.url), [], 'no se pidió nada fuera de la app');
  await expectNoErrors(page, errors);
  await context.close();
});

test('OCR (PC): desde el menú ⋮ del visor, solo este plano; después los equipos salen marcados en el plano', async () => {
  const { page, context, errors } = await newPhone(browser, { desktop: true });
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await addPlan(page, pid, await drawnPdf(page));
  await page.goto(`${server.url}#/p/${pid}/plans/ocr-1`);
  await page.reload();
  await page.waitForSelector('#viewer-more');
  await settle(page);
  assert.equal(await page.locator('.equip-link').count(), 0);
  await page.click('#viewer-more');
  await page.click('#ocr-text');
  await page.waitForSelector('.ocr-option');
  assert.match(await page.locator('.ocr-option').first().innerText(), /Solo este plano/);
  await page.click('.modal [type=submit]');
  await page.waitForSelector('.toast-ok', { timeout: 120000 });
  // El visor se vuelve a abrir con lo reconocido: los equipos salen marcados
  await page.waitForSelector('.equip-link', { timeout: 20000 });
  assert.ok((await page.locator('.equip-link').count()) >= 3);
  // Y el menú ya ofrece volver a reconocerlo
  await settle(page);
  await page.click('#viewer-more');
  await page.click('#ocr-text');
  await page.waitForSelector('.ocr-option');
  assert.match(await page.locator('.ocr-option').first().innerText(), /Volver a reconocer este plano/);
  await expectNoErrors(page, errors);
  await context.close();
});

test('OCR: si el lector no se puede cargar (sin conexión la primera vez, vista previa), se explica sin registrar un error', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await addPlan(page, pid, await drawnPdf(page));
  await page.route('**/vendor/tesseract/lang/**', (r) => r.abort());
  await page.goto(`${server.url}#/p/${pid}/plans/ocr-1`);
  await page.reload();
  await page.waitForSelector('#viewer-more');
  await settle(page);
  await page.click('#viewer-more');
  await page.click('#ocr-text');
  await page.waitForSelector('.ocr-option');
  await page.click('.modal [type=submit]');
  await page.waitForSelector('.toast-error', { timeout: 60000 });
  assert.match(await page.locator('.toast-error').innerText(), /No se pudo cargar el lector de texto/);
  await expectNoErrors(page, errors);
  await context.close();
});
