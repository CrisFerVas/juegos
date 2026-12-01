// Equipos sacados de los planos (nº 141): lista automática desde el texto de los PDF, ficha con estado y descripción,
// equipo añadido a mano, ir al plano desde la ficha, tocar el código en el visor y cambiar los prefijos que se buscan.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors, until, settle } from './helpers.mjs';

let server, browser, b64;
before(async () => {
  server = await serveApp();
  browser = await launch();
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const p1 = pdf.addPage([842, 595]);
  p1.drawText('M-01 CLIMATIZACION', { x: 600, y: 40, size: 14, font });
  p1.drawText('UMA-01', { x: 200, y: 400, size: 22, font });
  p1.drawText('VEX-02', { x: 450, y: 400, size: 22, font });
  p1.drawText('FC 3A', { x: 200, y: 250, size: 22, font });
  p1.drawText('TABLERO TG-1', { x: 450, y: 250, size: 22, font });
  p1.drawText('Planta UMA nueva y ver M-02', { x: 60, y: 520, size: 12, font }); // sin número / código de plano: nada
  // Código completo con local y unidad (nº 144): son dos equipos distintos, no «UI-3»
  p1.drawText('UI-3.11/2 SPLIT PARED', { x: 200, y: 120, size: 18, font });
  p1.drawText('UI-3.11/1 SPLIT PARED', { x: 450, y: 120, size: 18, font });
  const p2 = pdf.addPage([842, 595]);
  p2.drawText('M-02 VENTILACION', { x: 600, y: 40, size: 14, font });
  p2.drawText('UMA 01', { x: 300, y: 300, size: 22, font }); // el mismo equipo escrito de otra forma
  p2.drawText('VEX-12', { x: 300, y: 200, size: 22, font });
  // Palabra entre el prefijo y el número, con guion largo de AutoCAD (nº 145): «VE-SAN2», dos veces en el plano
  p2.drawText('VE-SAN2', { x: 500, y: 450, size: 18, font });
  p2.drawText('SUBE A NIVEL VE\u2013SAN2 450x250', { x: 450, y: 120, size: 18, font });
  b64 = Buffer.from(await pdf.save()).toString('base64');
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function addPlans(page, pid) {
  await page.evaluate(async ({ p, b64 }) => {
    const { db, saveFile } = await import('/js/core/db.js');
    const { fileToSheets } = await import('/js/media/media.js');
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const file = new File([bytes], 'clima.pdf', { type: 'application/pdf' });
    const { pdf, sheets } = await fileToSheets(file, () => {});
    const pdfFileId = await saveFile(p, pdf, file.name);
    const names = ['M-01 Climatización', 'M-02 Ventilación'];
    for (const s of sheets) {
      await db.put('sheets', { id: `eq-${s.pdfPage}`, projectId: p, name: names[s.pdfPage - 1], folder: 'Mecánicas', version: 1,
        fileId: await saveFile(p, s.blob, s.name), thumbId: await saveFile(p, s.thumb, s.name), width: s.width, height: s.height,
        pdfFileId, pdfPage: s.pdfPage, createdAt: Date.now() });
    }
  }, { p: pid, b64 });
}

const rowOf = (page, code) => page.locator('.eq-row', { has: page.locator('.eq-code', { hasText: new RegExp(`^${code}$`) }) });
const equipDocs = (page, pid) => page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('equipment', p), pid);

for (const desktop of [false, true]) {
  test(`equipos (${desktop ? 'PC' : 'teléfono'}): la lista sale de los planos PDF, con estado, fichas y enlace al plano`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await addPlans(page, pid);
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);

    // 8 equipos: UMA-01 (en los dos planos, escrito de dos formas), VEX-02, FC-3A, TG-1, VEX-12, las dos unidades UI-3.11/… y
    // VE-SAN2; nada de «M-02» ni «UMA» sin número
    const codes = await page.locator('.eq-code').allInnerTexts();
    assert.deepEqual([...codes].sort(), ['FC-3A', 'TG-1', 'UI-3.11/1', 'UI-3.11/2', 'UMA-01', 'VE-SAN2', 'VEX-02', 'VEX-12'], codes.join(', '));
    assert.match(await rowOf(page, 'VE-SAN2').innerText(), /1 plano/);
    assert.match(await rowOf(page, 'UMA-01').innerText(), /2 planos/);
    assert.match(await page.locator('.eq-group h3').allInnerTexts().then((l) => l.join('|')), /unidades manejadoras de aire/i);
    assert.match(await page.locator('#eq-sub').innerText(), /8 equipos · 0 en marcha/);

    // Ficha: estado y descripción se guardan
    await rowOf(page, 'UMA-01').click();
    await page.waitForSelector('#eq-detail [data-set]');
    await page.click('#eq-detail [data-set=installed]');
    await page.fill('#eq-name', 'UMA de oficinas');
    await page.press('#eq-name', 'Tab');
    await until(page, async (p) => {
      const d = (await (await import('/js/core/db.js')).db.byProject('equipment', p))[0];
      return d?.status === 'installed' && d?.name === 'UMA de oficinas';
    }, pid);
    assert.equal(await page.locator('#eq-detail [data-set=installed]').getAttribute('aria-checked'), 'true');
    await page.keyboard.press('Escape');
    await settle(page);
    assert.match(await rowOf(page, 'UMA-01').innerText(), /Instalado/);
    assert.match(await rowOf(page, 'UMA-01').innerText(), /UMA de oficinas/);

    // Filtro por estado
    await page.click('.eq-filter[data-status=installed]');
    assert.equal(await page.locator('.eq-row').count(), 1);
    await page.click('.eq-filter[data-status=""]');

    // Equipo añadido a mano (no está en ningún plano)
    await page.click('#eq-add');
    await page.fill('[name=code]', 'uma 7');
    await page.press('[name=code]', 'Enter'); // (el clic en «Añadir» a veces no llega mientras la ventana se anima con el equipo cargado)
    await rowOf(page, 'UMA-7').waitFor();
    assert.match(await rowOf(page, 'UMA-7').innerText(), /añadido a mano/);

    // Al volver a abrir la pantalla se conserva todo
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    assert.equal(await page.locator('.eq-row').count(), 9);
    assert.match(await rowOf(page, 'UMA-01').innerText(), /Instalado/);
    assert.equal((await equipDocs(page, pid)).length, 2);

    // Desde la ficha, «En los planos» abre el plano y busca el código
    await rowOf(page, 'UMA-01').click();
    await page.waitForSelector('.eq-place');
    assert.equal(await page.locator('.eq-place').count(), 2);
    await page.locator('.eq-place').first().click();
    await page.waitForFunction(() => /plans\/eq-\d\?find=UMA/.test(location.hash), null, { timeout: 10000 });
    await page.waitForSelector('.find-bar:not(.hidden)', { timeout: 15000 });

    // En el visor: los códigos están marcados y tocar uno abre su ficha
    await page.goto(`${server.url}#/p/${pid}/plans/eq-1`);
    await page.waitForSelector('.equip-link', { timeout: 15000 });
    assert.equal(await page.locator('.equip-link').count(), 6);
    await settle(page);
    await page.click('#filters-toggle');
    assert.equal(await page.locator('#filter-equip').innerText(), 'Equipos (6)');
    await page.click('#filters-toggle');
    await page.waitForTimeout(300);
    const boxes = await page.locator('.equip-link').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
    const uma = boxes.sort((a, b) => a.y - b.y || a.x - b.x)[0]; // UMA-01 está arriba a la izquierda
    await page.mouse.click(uma.x + uma.width / 2, uma.y + uma.height / 2);
    await page.waitForSelector('.modal #eq-detail [data-set]', { timeout: 10000 });
    assert.equal(await page.locator('.modal h2').innerText(), 'UMA-01');
    assert.equal(await page.locator('#eq-detail [data-set=installed]').getAttribute('aria-checked'), 'true');
    await page.keyboard.press('Escape');

    // Prefijos: solo «VEX» → quedan los dos VEX y los equipos que ya tienen datos (UMA-01 instalado y el añadido a mano)
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    await page.click('#eq-types');
    await page.fill('[name=prefixes]', 'vex');
    await page.click('.modal [type=submit]');
    await until(page, () => document.querySelectorAll('.eq-row').length === 4);
    assert.deepEqual((await page.locator('.eq-code').allInnerTexts()).sort(), ['UMA-01', 'UMA-7', 'VEX-02', 'VEX-12']);
    await expectNoErrors(page, errors);
    await context.close();
  });
}
