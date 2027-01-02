// RFI (nº 286): crearlos desde el plano y desde el menú del proyecto, responderlos, cerrarlos y encontrarlos en todas partes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { serveApp, launch, newPhone, openApp, loadDemo, settle, until, expectNoErrors } from './helpers.mjs';

let server, browser;
before(async () => {
  server = await serveApp();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const first = (page, pid) => page.evaluate(async (p) => (await (await import('/js/core/db.js')).db.byProject('sheets', p))[0].id, pid);
const rfis = (page) => page.evaluate(async () => (await (await import('/js/core/db.js')).db.all('rfis')).sort((a, b) => a.number - b.number));
const go = async (page, hash) => {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await settle(page);
};

for (const desktop of [false, true]) {
  const where = desktop ? 'PC' : 'teléfono';
  test(`RFI desde el plano: botón, pin, respuesta, aclaración y cierre (${where})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await go(page, `#/p/${pid}/plans/${await first(page, pid)}`);
    await page.waitForSelector('#rfi-mode');
    await page.click('#rfi-mode');
    assert.match(await page.locator('#hint').innerText(), /^Toca el plano para añadir un RFI/);
    const box = await page.locator('#stage').boundingBox();
    const tap = (x, y) => (desktop ? page.mouse.click(x, y) : page.touchscreen.tap(x, y));
    await tap(box.x + box.width * 0.3, box.y + box.height * 0.6);
    await page.waitForFunction(() => document.activeElement?.name === 'title');
    await page.fill('.modal [name=title]', 'Altura del ducto');
    await page.fill('.modal [name=question]', '¿Va a +2,40 o a +2,60?');
    await page.fill('.modal [name=dueDate]', '2020-01-15');
    await page.click('.modal button[type=submit]');
    // Queda en el plano con su pin y se abre su ficha
    await page.waitForSelector('.rfi-card');
    const pin = page.locator('.pins [data-rfi-pin]');
    assert.equal(await pin.innerText(), 'RFI 1');
    assert.match(await pin.getAttribute('class'), /pin-overdue/);
    let [r] = await rfis(page);
    assert.ok(Math.abs(r.x - 0.3) < 0.03 && Math.abs(r.y - 0.6) < 0.03, `${r.x} ${r.y}`);
    assert.match(await page.locator('.drawer-head').innerText(), /Abierto[\s\S]*Vencido/);
    // Lo que se está escribiendo no se pierde si llega un cambio de otra persona
    await page.fill('.rfi-answer [name=text]', 'A +2,60');
    await page.fill('.rfi-answer [name=from]', 'Ing. Salas');
    await page.evaluate(async () => (await import('/js/views/rficard.js')).refreshRfiCard({ ...window, project: { id: '' }, member: () => null, sheet: () => null, sheets: [] }).catch(() => {}));
    assert.equal(await page.inputValue('.rfi-answer [name=text]'), 'A +2,60');
    await page.click('.drawer [data-act=close]');
    await page.waitForSelector('.drawer', { state: 'detached' });
    await pin.click();
    assert.equal(await page.inputValue('.rfi-answer [name=text]'), 'A +2,60');
    await page.click('.rfi-answer button:not([type])');
    await page.waitForSelector('[data-act=finish]');
    assert.match(await page.locator('.rfi-answers').innerText(), /Ing\. Salas[\s\S]*A \+2,60/);
    // Falta aclarar: vuelve a estar abierto; una segunda respuesta y se cierra
    await page.click('[data-act=reopen]');
    await page.waitForFunction(() => document.activeElement?.closest('.modal') && document.activeElement.name === 'text');
    await page.fill('.modal [name=text]', '¿Desde qué nivel?');
    await page.click('.modal button[type=submit]');
    await page.waitForSelector('.rfi-answers .is-ask');
    await page.fill('.rfi-answer [name=text]', 'Desde el piso terminado');
    await page.click('.rfi-answer button:not([type])');
    await page.click('[data-act=finish]');
    await page.waitForFunction(() => /Cerrado/.test(document.querySelector('.drawer-head').textContent));
    [r] = await rfis(page);
    assert.equal(r.status, 'closed');
    assert.deepEqual(r.answers.map((a) => a.kind), ['answer', 'ask', 'answer']);
    await page.click('.drawer [data-act=close]');
    await page.waitForSelector('.drawer', { state: 'detached' });
    // Ocultarlos desde Capas
    await page.evaluate(() => document.querySelector('#filter-rfi').click());
    assert.equal(await pin.count(), 0);
    await expectNoErrors(page, errors);
    await context.close();
  });

  test(`RFI desde el menú del proyecto: lista, filtros, ubicar en un plano, Excel, PDF y papelera (${where})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await settle(page);
    if (!desktop) await page.click('[data-drawer]');
    await page.locator('.sidebar .nav-item').filter({ hasText: /^\s*RFI/ }).first().click();
    await page.waitForSelector('#new-rfi');
    assert.equal(await page.locator('#rfi-list .empty').count(), 1);
    await page.click('#new-rfi');
    await page.waitForFunction(() => document.activeElement?.name === 'title');
    await page.fill('.modal [name=title]', 'Marca de rejillas');
    await page.fill('.modal [name=question]', '¿Equivalente?');
    await page.click('.modal button[type=submit]');
    await page.waitForSelector('.rfi-card');
    // Ubicarlo en un plano desde la ficha
    const sheet = await first(page, pid);
    await page.evaluate((id) => {
      const s = document.querySelector('#rfi-sheet');
      s.value = id;
      s.dispatchEvent(new Event('change', { bubbles: true }));
    }, sheet);
    await page.waitForSelector('#stage');
    await settle(page);
    await page.waitForFunction(() => /RFI 1/.test(document.querySelector('.viewer-hint, #viewer-hint, .hint')?.textContent || document.querySelector('.viewer').textContent));
    const box = await page.locator('#stage').boundingBox();
    if (desktop) await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
    else await page.touchscreen.tap(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.waitForSelector('.rfi-card .plan-ref');
    assert.equal((await rfis(page))[0].sheetId, sheet);
    // PDF con el recorte del plano, y Excel
    const [pdf] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=pdf]')]);
    assert.match(pdf.suggestedFilename(), /^RFI-1_.*\.pdf$/);
    await page.click('.drawer [data-act=close]');
    await page.waitForSelector('.drawer', { state: 'detached' });
    await page.evaluate(async (p) => {
      const { db } = await import('/js/core/db.js');
      const { createRfi, answerRfi } = await import('/js/project/rfis.js');
      const project = await db.get('projects', p);
      await answerRfi(await createRfi(project, { title: 'Color del tablero', question: '¿RAL?' }), { text: '7035' });
      await createRfi(project, { title: 'Vencido', question: '¿?', dueDate: '2020-01-01' });
    }, pid);
    await go(page, `#/p/${pid}/rfis`);
    await page.waitForSelector('.rfi-item');
    const titles = () => page.locator('.rfi-item .form-card-title').allInnerTexts();
    assert.deepEqual(await titles(), ['Vencido', 'Color del tablero', 'Marca de rejillas']);
    await page.click('[data-f=late]');
    assert.deepEqual(await titles(), ['Vencido']);
    await page.click('[data-f=answered]');
    assert.deepEqual(await titles(), ['Color del tablero']);
    await page.click('[data-f=all]');
    await page.fill('#rfi-q', 'rejillas');
    assert.deepEqual(await titles(), ['Marca de rejillas']);
    const [xlsx] = await Promise.all([page.waitForEvent('download'), page.click('#rfi-xlsx')]);
    assert.match(xlsx.suggestedFilename(), /^RFI_.*\.xlsx$/);
    // A la papelera y de vuelta
    await page.click('.rfi-item');
    await page.click('.drawer [data-act=delete]');
    await page.click('.modal .btn-danger');
    await until(page, async () => (await (await import('/js/core/db.js')).db.all('rfis')).some((r) => r.trashedAt));
    await go(page, `#/p/${pid}/trash`);
    await page.waitForFunction(() => /RFI 1 · Marca de rejillas/.test(document.querySelector('#view').textContent));
    await expectNoErrors(page, errors);
    await context.close();
  });

  test(`RFI: crear con documento y asignar, o subir solo el documento aprobado (${where}, nº 288)`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await go(page, `#/p/${pid}/rfis`);
    const pdf = Buffer.from(await page.evaluate(async () => {
      const { PDFDocument } = await (await import('/js/plans/exportplan.js')).loadPdfLib();
      const d = await PDFDocument.create();
      d.addPage([300, 200]);
      d.addPage([300, 200]);
      return [...await d.save()];
    }));
    const pick = async (sel, name) => {
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(sel)]);
      await chooser.setFiles({ name, mimeType: 'application/pdf', buffer: pdf });
    };
    // Crear y asignar: con el documento, la pregunta deja de ser obligatoria
    await page.click('#new-rfi');
    await page.waitForFunction(() => document.activeElement?.name === 'title');
    assert.equal(await page.getAttribute('[data-kind=ask]', 'aria-pressed'), 'true');
    await page.fill('.modal [name=title]', 'Paso en viga');
    await pick('.modal [data-pick]', 'RFI-012.pdf');
    await page.waitForSelector('.modal .rfi-doc-list li');
    const member = await page.evaluate(() => {
      const s = document.querySelector('.modal [name=assigneeId]');
      s.value = s.options[1].value;
      return s.value;
    });
    await page.click('.modal button[type=submit]');
    await page.waitForSelector('.rfi-card');
    let [r] = await rfis(page);
    assert.deepEqual([r.status, r.assigneeId, r.fileIds.length], ['open', member, 1]);
    assert.match(await page.locator('.rfi-card .rfi-doc-list').innerText(), /RFI-012\.pdf/);
    // El PDF que se envía lleva las páginas del documento al final
    const [sent] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=pdf]')]);
    const pages = await page.evaluate(async (b) => (await (await (await import('/js/plans/exportplan.js')).loadPdfLib()).PDFDocument.load(new Uint8Array(b))).getPages().map((p) => p.getWidth()), [...await readFile(await sent.path())]);
    assert.deepEqual(pages.slice(-2), [300, 300]);
    assert.ok(pages.length >= 3);
    await page.click('.drawer [data-act=close]');
    await page.waitForSelector('.drawer', { state: 'detached' });
    // Subir aprobado: sin pregunta ni responsable, y el documento es obligatorio
    await page.click('#new-rfi');
    await page.waitForFunction(() => document.activeElement?.name === 'title');
    await page.click('[data-kind=approved]');
    assert.equal(await page.locator('.modal [name=assigneeId]').isVisible(), false);
    assert.equal(await page.locator('.modal [name=question]').isVisible(), false);
    await page.fill('.modal [name=title]', 'x');
    await page.click('.modal button[type=submit]');
    await page.waitForTimeout(600);
    assert.equal((await rfis(page)).length, 1, 'sin documento no se guarda');
    await page.fill('.modal [name=title]', '');
    await pick('.modal [data-pick]', 'RFI-045 revisión.pdf');
    await page.waitForFunction(() => document.querySelector('.modal [name=title]').value === 'RFI-045 revisión'); // el nombre del archivo
    await page.click('.modal button[type=submit]');
    await page.waitForSelector('.rfi-card');
    r = (await rfis(page))[1];
    assert.deepEqual([r.status, r.assigneeId, r.question, r.fileIds.length], ['approved', '', '', 1]);
    assert.equal(await page.locator('.rfi-answer').count(), 0);
    const [doc] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=pdf]')]);
    assert.equal(doc.suggestedFilename(), 'RFI-045 revision.pdf'); // Chrome descarta los nombres con tildes (nº 291)
    await page.click('.drawer [data-act=close]');
    await page.waitForSelector('.drawer', { state: 'detached' });
    await page.click('[data-f=approved]');
    assert.equal(await page.locator('.rfi-item').count(), 1);
    await expectNoErrors(page, errors);
    await context.close();
  });
}
