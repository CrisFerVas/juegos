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
    g.fillText('VI-PCI', 300, 1000); // código sin cifras (nº 154: el filtro de ruido lo tiraba)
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

async function addPlan(page, pid, b64, id = 'ocr-1') {
  await page.evaluate(async ({ p, b64, id }) => {
    const { db, saveFile } = await import('/js/core/db.js');
    const { fileToSheets } = await import('/js/media/media.js');
    const file = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'ventilacion.pdf', { type: 'application/pdf' });
    const { pdf, sheets } = await fileToSheets(file, () => {});
    const pdfFileId = await saveFile(p, pdf, file.name);
    const s = sheets[0];
    await db.put('sheets', { id, projectId: p, name: 'M-03 Ventilación', folder: '', version: 1,
      fileId: await saveFile(p, s.blob, s.name), thumbId: await saveFile(p, s.thumb, s.name), width: s.width, height: s.height,
      pdfFileId, pdfPage: 1, createdAt: Date.now() });
  }, { p: pid, b64, id });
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
  for (const t of ['UMA-07', 'VEX-21', 'UMA-09', 'VI-PCI']) assert.ok(codes.includes(t), `Equipos: falta ${t} en ${codes}`);
  // Con todo reconocido, Equipos deja repetirlo (nº 151; antes solo decía «ya está reconocido»)
  await settle(page);
  await page.click('.eq-ocr-hint [data-ocr]');
  await page.waitForSelector('.ocr-option');
  assert.match(await page.locator('.ocr-option').innerText(), /Volver a reconocer todos los planos PDF \(1\)/);
  await page.click('.modal [data-close]');
  await page.waitForSelector('.modal', { state: 'detached' });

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

test('OCR desde Equipos (nº 155): la lista se va completando sola, sin recargar la pantalla', async () => {
  const { page, context, errors } = await newPhone(browser, { desktop: true });
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await addPlan(page, pid, await drawnPdf(page));
  await page.goto(`${server.url}#/p/${pid}/equipment`);
  await page.reload();
  await page.waitForSelector('.eq-empty [data-ocr]', { timeout: 20000 });
  await settle(page);
  await page.evaluate(() => (window.__sameView = document.querySelector('#eq-body')));
  await page.click('.eq-empty [data-ocr]');
  await page.waitForSelector('.ocr-option');
  await page.click('.modal [type=submit]');
  await page.waitForSelector('.eq-row', { timeout: 120000 });
  const codes = await page.locator('.eq-code').allInnerTexts();
  for (const t of ['UMA-07', 'VEX-21', 'VI-PCI']) assert.ok(codes.includes(t), `falta ${t} en ${codes}`);
  assert.ok(await page.evaluate(() => window.__sameView === document.querySelector('#eq-body')), 'la misma pantalla, sin recargar');
  // Un plano a medias (resultado parcial) ya cuenta para buscar pero no como reconocido
  const done = await page.evaluate(async () => {
    const { db } = await import('/js/core/db.js');
    const k = (await db.metaKeys('plantext:v1:')).find((x) => x.endsWith(':ocr'));
    const saved = await db.metaGet(k);
    await db.metaSet(k, { ...saved, partial: true });
    const { ocrDone } = await import('/js/plans/ocr.js');
    const sheet = await db.get('sheets', 'ocr-1');
    return ocrDone(sheet);
  });
  assert.equal(done, false);
  await expectNoErrors(page, errors);
  await context.close();
});

test('OCR: si el lector no se puede cargar (sin conexión la primera vez, vista previa), se explica sin registrar un error', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await addPlan(page, pid, await drawnPdf(page));
  // Un alojamiento que responde con una página en vez del idioma (nº 151): se detecta por los primeros bytes y se explica
  await page.route('**/vendor/tesseract/lang/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><p>No encontrado</p>' }));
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

test('OCR automático (nº 144): al subir un plano sin texto empieza solo; uno con texto normal no lo necesita', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const drawn = Buffer.from(await drawnPdf(page), 'base64');
  // ¿Hace falta? El dibujado (imagen sin texto) sí; un PDF con su texto normal no
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const txt = await PDFDocument.create();
  const font = await txt.embedFont(StandardFonts.Helvetica);
  txt.addPage([842, 595]).drawText('UMA-07 VEX-21 RJ. EXT. 400x200', { x: 100, y: 300, size: 20, font });
  await addPlan(page, pid, Buffer.from(await txt.save()).toString('base64'));
  assert.equal(await page.evaluate(async () => (await import('/js/plans/ocr.js')).needsOcr(await (await import('/js/core/db.js')).db.get('sheets', 'ocr-1'))), false);
  // Rótulos SHX: sin texto y miles de rayitas → sí
  const shx = await PDFDocument.create();
  const sp = shx.addPage([842, 595]);
  let d = '';
  for (let i = 0; i < 4000; i++) d += `M${(i % 80) * 10} ${Math.floor(i / 80) * 10} l4 6 `;
  sp.drawSvgPath(d, { x: 20, y: 575, borderWidth: 0.5 });
  await addPlan(page, pid, Buffer.from(await shx.save()).toString('base64'), 'shx-1');
  assert.equal(await page.evaluate(async () => (await import('/js/plans/ocr.js')).needsOcr(await (await import('/js/core/db.js')).db.get('sheets', 'shx-1'))), true);
  await page.evaluate(async () => (await import('/js/core/db.js')).db.del('sheets', 'shx-1'));

  await page.goto(`${server.url}#/p/${pid}/plans`);
  await page.waitForSelector('#q');
  await settle(page);
  const chooser = page.waitForEvent('filechooser');
  await page.click('#plans-fab');
  await page.click('.fab-menu button:has-text("Subir planos")');
  await (await chooser).setFiles({ name: 'escaneado.pdf', mimeType: 'application/pdf', buffer: drawn });
  await page.waitForSelector('.modal input[name=ocr]');
  assert.equal(await page.isChecked('.modal input[name=ocr]'), true, 'activado por defecto');
  await page.waitForFunction(() => /página/.test(document.querySelector('.modal [data-pages]')?.textContent || ''), null, { timeout: 20000 });
  await page.click('.modal [type=submit]');
  // Sin hacer nada más: se reconoce solo
  await page.waitForSelector('.toast-ok:has-text("Texto reconocido")', { timeout: 120000 });
  const state = await page.evaluate(async () => {
    const { db } = await import('/js/core/db.js');
    const keys = await db.metaKeys('plantext:v1:');
    return { queue: await db.metaGet('ocr:queue'), ocr: keys.filter((k) => k.endsWith(':ocr')).length };
  });
  assert.equal(state.queue, undefined, 'la cola queda vacía');
  assert.equal(state.ocr, 1, 'solo el plano que lo necesitaba');
  await expectNoErrors(page, errors);
  await context.close();
});

test('OCR (nº 144): si la app se cerró a mitad, la cola continúa al volver a abrirla', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await addPlan(page, pid, await drawnPdf(page));
  // Lo que quedaría guardado si se cerró la app con el plano en la cola
  await page.evaluate(async (p) => (await import('/js/core/db.js')).db.metaSet('ocr:queue', [{ projectId: p, sheetId: 'ocr-1', force: false }]), pid);
  await page.reload();
  await page.waitForSelector('.toast-ok:has-text("Texto reconocido")', { timeout: 120000 });
  const left = await page.evaluate(async () => (await import('/js/core/db.js')).db.metaGet('ocr:queue'));
  assert.equal(left, undefined);
  await page.goto(`${server.url}#/p/${pid}/equipment`);
  await page.waitForSelector('.eq-row', { timeout: 20000 });
  assert.ok((await page.locator('.eq-code').allInnerTexts()).includes('UMA-07'));
  await expectNoErrors(page, errors);
  await context.close();
});
