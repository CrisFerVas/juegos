// Escala del plano leída de su texto (nº 222): «ESCALA: 1:50» del cajetín se aplica sola; con varias escalas sin una clara,
// se proponen en «Escala del plano». Teléfono y PC.
// Ejecutar: npm run test:e2e
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors, until, settle } from './helpers.mjs';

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

// A3 apaisado (420 mm de ancho): hoja 1 con detalle a 1:20 y cajetín «ESCALA: 1:50»; hoja 2 con dos dibujos y sin cajetín
async function samplePdf() {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const W = (420 / 25.4) * 72, H = (297 / 25.4) * 72;
  const p1 = pdf.addPage([W, H]);
  p1.drawText('PLANTA GENERAL', { x: 80, y: 700, size: 16, font });
  p1.drawText('DETALLE A  ESC 1:20', { x: 300, y: 300, size: 12, font });
  p1.drawText('Tuberia 1/2"  pendiente 1:2', { x: 120, y: 420, size: 10, font });
  p1.drawText('ESCALA:', { x: 960, y: 70, size: 10, font });
  p1.drawText('1:50', { x: 1012, y: 70, size: 10, font });
  p1.drawText('FECHA: 1/12/2026', { x: 960, y: 50, size: 10, font });
  const p2 = pdf.addPage([W, H]);
  p2.drawText('PLANTA  ESC 1:50', { x: 100, y: 400, size: 12, font });
  p2.drawText('CORTE B-B  ESC 1:25', { x: 500, y: 400, size: 12, font });
  return Buffer.from(await pdf.save()).toString('base64');
}

// El botón de la escala está en la barra de medir
async function measuring(page) {
  await page.waitForSelector('#stage img', { timeout: 15000 });
  await settle(page);
  await page.click('#markup-mode');
  await page.click('[data-group-btn="measure"]');
  await page.click('.flyout [data-tool="measure"]');
  await page.waitForSelector('#scale-chip', { state: 'visible' });
}
const calibration = (page, id) => page.evaluate((s) => import('/js/core/db.js').then((m) => m.db.get('sheets', s)).then((x) => x?.calibration || null), id);

for (const desktop of [false, true]) {
  test(`escala leída del plano: se aplica la del cajetín y se proponen las demás (nº 222, ${desktop ? 'PC' : 'teléfono'})`, async () => {
    const b64 = await samplePdf();
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await page.evaluate(async ({ p, b64 }) => {
      const { db, saveFile } = await import('/js/core/db.js');
      const { fileToSheets } = await import('/js/media/media.js');
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const file = new File([bytes], 'clima.pdf', { type: 'application/pdf' });
      const { pdf, sheets } = await fileToSheets(file, () => {});
      const pdfFileId = await saveFile(p, pdf, file.name);
      for (const s of sheets) {
        await db.put('sheets', { id: `esc-${s.pdfPage}`, projectId: p, name: `M-0${s.pdfPage} Climatización`, folder: 'Clima', version: 1,
          fileId: await saveFile(p, s.blob, s.name), thumbId: await saveFile(p, s.thumb, s.name), width: s.width, height: s.height,
          pdfFileId, pdfPage: s.pdfPage, createdAt: Date.now() });
      }
    }, { p: pid, b64 });

    // Hoja 1: toma sola la escala del cajetín (1:50, no la del detalle 1:20 ni la pendiente 1:2)
    await page.goto(`${server.url}#/p/${pid}/plans/esc-1`);
    await page.reload();
    await page.waitForSelector('#scale-chip.scale-set', { state: 'attached', timeout: 15000 });
    await measuring(page);
    assert.equal(await page.locator('#scale-chip').innerText(), 'Escala 1:50');
    const cal = await calibration(page, 'esc-1');
    assert.equal(cal.auto, true);
    assert.equal(cal.scale, 50);
    assert.ok(Math.abs(cal.metersPerWidth - 21) < 0.05, `420 mm a 1:50 = 21 m de ancho (${cal.metersPerWidth})`);
    assert.match(await page.locator('.toast', { hasText: 'leída del' }).innerText(), /Escala 1:50 leída del cajetín/);
    // La ventana muestra de dónde salió y las escalas escritas, con la del cajetín primero
    await page.click('#scale-chip');
    await page.waitForSelector('.modal .cal-pick');
    assert.deepEqual((await page.locator('.modal .cal-pick').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ')), ['1:50 cajetín', '1:20']);
    assert.match(await page.locator('.modal').innerText(), /Leída del cajetín del plano/);
    assert.equal(await page.locator('.modal .cal-pick.active').getAttribute('data-scale'), '50', 'la que está en uso, marcada');
    // Quitarla a mano: no vuelve a aplicarse al abrir el plano
    await page.click('.modal #cal-clear');
    await page.waitForSelector('.modal', { state: 'detached' });
    await until(page, (s) => import('/js/core/db.js').then((m) => m.db.get('sheets', s)).then((x) => !x.calibration && x.noAutoScale), 'esc-1');
    await page.reload();
    await measuring(page);
    await page.waitForTimeout(1500);
    assert.equal(await page.locator('#scale-chip').innerText(), 'Sin escala');

    // Hoja 2: dos escalas sin cajetín → no se aplica ninguna; se eligen con un toque
    await page.goto(`${server.url}#/p/${pid}/plans/esc-2`);
    await measuring(page);
    await page.waitForTimeout(1500);
    assert.equal(await page.locator('#scale-chip').innerText(), 'Sin escala');
    assert.equal(await calibration(page, 'esc-2'), null);
    await page.click('#scale-chip');
    await page.waitForSelector('.modal .cal-pick');
    assert.deepEqual((await page.locator('.modal .cal-pick').allInnerTexts()).sort(), ['1:25', '1:50']);
    await page.click('.modal .cal-pick[data-scale="25"]');
    assert.equal(await page.locator('.modal #cal-scale').inputValue(), '25');
    await page.click('.modal [type=submit]');
    await page.waitForSelector('.modal', { state: 'detached' });
    await page.waitForFunction(() => document.querySelector('#scale-chip').textContent === 'Escala 1:25');
    assert.equal((await calibration(page, 'esc-2')).auto, undefined, 'elegida a mano');
    await expectNoErrors(page, errors);
    await context.close();
  });
}

// Escala general del proyecto (nº 233): se mide una distancia entre columnas en un plano y vale para todos, aunque el papel sea
// de otro tamaño; un plano puede tener la suya. Hoja 1 A3 y hoja 2 A1, sin escala escrita; hoja 3 A3 dice 1:20
async function generalPdf() {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const [w, h, text] of [[420, 297, 'PLANTA NIVEL 1'], [841, 594, 'PLANTA NIVEL 2'], [420, 297, 'DETALLE ESCALA 1:20']]) {
    pdf.addPage([(w / 25.4) * 72, (h / 25.4) * 72]).drawText(text, { x: 700, y: 60, size: 12, font });
  }
  return Buffer.from(await pdf.save()).toString('base64');
}

for (const desktop of [false, true]) {
  test(`escala general del proyecto medida entre dos columnas (nº 233, ${desktop ? 'PC' : 'teléfono'})`, async () => {
    const b64 = await generalPdf();
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await page.evaluate(async ({ p, b64 }) => {
      const { db, saveFile } = await import('/js/core/db.js');
      const { fileToSheets } = await import('/js/media/media.js');
      const file = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'g.pdf', { type: 'application/pdf' });
      const { pdf, sheets } = await fileToSheets(file, () => {});
      const pdfFileId = await saveFile(p, pdf, file.name);
      // La hoja 2, como un plano antiguo: sin el ancho del papel guardado
      for (const s of sheets) {
        await db.put('sheets', { id: `gen-${s.pdfPage}`, projectId: p, name: `G-0${s.pdfPage}`, folder: 'Clima', version: 1,
          fileId: await saveFile(p, s.blob, s.name), thumbId: await saveFile(p, s.thumb, s.name), width: s.width, height: s.height,
          pdfFileId, pdfPage: s.pdfPage, ...(s.pdfPage === 2 ? {} : { pageWidthMm: s.pageWidthMm }), createdAt: Date.now() });
      }
    }, { p: pid, b64 });
    const project = () => page.evaluate((id) => import('/js/core/db.js').then((m) => m.db.get('projects', id)), pid);
    const chip = (text) => page.waitForFunction((t) => document.querySelector('#scale-chip')?.textContent === t, text);

    // Ajustes › Escala de los planos › Medir en un plano
    await page.goto(`${server.url}#/p/${pid}/settings`);
    await page.reload();
    await page.click('#scale-measure');
    await page.waitForSelector('.modal select[name="sheet"]', { state: 'attached' });
    await page.evaluate(() => { document.querySelector('.modal select[name="sheet"]').value = 'gen-1'; });
    await page.click('.modal [type=submit]');
    await page.waitForSelector('#stage img');
    await settle(page);
    assert.equal(await page.locator('#canvas').getAttribute('data-tool'), 'calibrate', 'se abre con Calibrar elegida');
    assert.match(await page.locator('#hint').innerText(), /entre dos columnas/);
    // Línea del 30 % al 70 % del ancho: 0,4 × 420 mm = 168 mm de papel; a 1:50 son 8,40 m
    const box = await page.locator('#stage img').first().boundingBox();
    const y = box.y + box.height * 0.5;
    await page.mouse.move(box.x + box.width * 0.3, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5, y, { steps: 4 });
    await page.mouse.move(box.x + box.width * 0.7, y, { steps: 4 });
    await page.mouse.up();
    await page.waitForSelector('#cal-len');
    assert.equal(await page.locator('.modal [name="all"]').isChecked(), true);
    await page.fill('#cal-len', '8,40');
    assert.match(await page.locator('#cal-preview').innerText(), /1:50/);
    await page.click('.modal [type=submit]');
    await chip('Escala 1:50');
    const g = (await project()).planScale;
    assert.equal(g.n, 50);
    assert.equal(g.reference, '8,40 m');
    assert.equal(await calibration(page, 'gen-1'), null, 'no se copia a cada plano');

    // Otro tamaño de papel (A1, sin el ancho guardado): misma escala, el doble de ancho real
    await page.goto(`${server.url}#/p/${pid}/plans/gen-2`);
    await measuring(page);
    await chip('Escala 1:50');
    const mpw = await page.evaluate(async (id) => {
      const { db } = await import('/js/core/db.js');
      const { calibrationOf } = await import('/js/plans/planscale.js');
      return calibrationOf(await db.get('sheets', 'gen-2'), await db.get('projects', id), 841).metersPerWidth;
    }, pid);
    assert.ok(Math.abs(mpw - 42.05) < 0.01, `841 mm a 1:50 = 42,05 m (${mpw})`);

    // Un plano que dice otra escala: la general manda, pero se ofrece la suya
    await page.goto(`${server.url}#/p/${pid}/plans/gen-3`);
    await measuring(page);
    await chip('Escala 1:50');
    await page.click('.toast >> text=Usar 1:20');
    await chip('Escala 1:20');
    assert.equal((await calibration(page, 'gen-3')).scale, 20);

    // Ajustes lo cuenta; la escala propia sigue al cambiar la general, y se puede volver a la general desde el plano
    await page.goto(`${server.url}#/p/${pid}/settings`);
    await page.waitForSelector('#scale-card .scale-now');
    assert.match(await page.locator('#scale-card .scale-now').innerText(), /1:50[\s\S]*G-01[\s\S]*8,40 m/);
    assert.match(await page.locator('#scale-card').innerText(), /1 plano con su propia escala/);
    await page.click('#scale-write');
    await page.fill('.modal [name="n"]', '75');
    await page.click('.modal [type=submit]');
    await page.waitForFunction(() => /1:75/.test(document.querySelector('#scale-card .scale-now')?.textContent));
    // Guardar los datos del proyecto después no pierde la escala
    await page.click('#project-form .btn-primary');
    await until(page, (id) => import('/js/core/db.js').then((m) => m.db.get('projects', id)).then((p) => p.planScale?.n === 75), pid);
    await page.goto(`${server.url}#/p/${pid}/plans/gen-3`);
    await measuring(page);
    await chip('Escala 1:20');
    await page.click('#scale-chip');
    assert.match(await page.locator('#cal-status').innerText(), /su propia escala \(1:20\); la general del proyecto es 1:75/);
    await page.click('#cal-clear');
    await chip('Escala 1:75');
    await expectNoErrors(page, errors);
    await context.close();
  });
}
