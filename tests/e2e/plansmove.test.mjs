// Menú ⋮ de los planos (nº 157): mover a otra carpeta (deja de estar en la original) y copiar (el original se queda),
// y borrar la copia no borra los archivos que comparte con el original.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors, until, settle } from './helpers.mjs';

let server, browser;
before(async () => {
  server = await serveApp();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const sheets = (page, pid) => page.evaluate(async (p) => (await (await import('/js/core/db.js')).db.byProject('sheets', p)).filter((s) => !s.trashedAt), pid);
const inFolder = (page, path, id) => page.locator(`.folder-card[data-path="${path}"] > .folder-body > .sheet-grid [data-sheet-card="${id}"]`);

/** Abre el menú ⋮ de un plano y elige una acción. */
async function sheetAction(page, id, label) {
  await page.locator(`[data-edit="${id}"]`).click();
  await page.locator('.modal .action-item', { hasText: label }).click();
  await page.locator('.modal-backdrop:not(.closing) form .modal-foot').waitFor();
}

for (const desktop of [false, true]) {
  test(`planos: mover y copiar a otra carpeta (${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    const sheet = (await sheets(page, pid)).find((s) => s.folder && !s.docId);
    const from = sheet.folder;
    const total = (await sheets(page, pid)).length;
    const markups = await page.evaluate(async ({ p, id }) => (await (await import('/js/core/db.js')).db.byProject('markups', p))
      .filter((m) => m.sheetId === id && !m.trashedAt && m.type !== 'photo' && m.type !== 'attach').length, { p: pid, id: sheet.id });

    // Mover a una carpeta nueva en la raíz: deja de estar en la original
    await page.goto(`${server.url}#/p/${pid}/plans?f=${encodeURIComponent(from)}`);
    await settle(page);
    await sheetAction(page, sheet.id, 'Mover a otra carpeta');
    await page.selectOption('.modal-backdrop:not(.closing) select[name=folder]', '');
    await page.fill('.modal-backdrop:not(.closing) input[name=newFolder]', 'Destino');
    // Enter dentro del campo: la ventana enfoca su primer campo a los 30 ms y en la CI lenta eso llegaba después del fill (nº 215)
    if (desktop) await page.press('.modal-backdrop:not(.closing) input[name=newFolder]', 'Enter');
    else await page.click('.modal-backdrop:not(.closing) button[type=submit]');
    await until(page, ({ p, id }) => import('/js/core/db.js').then((m) => m.db.get('sheets', id)).then((s) => s.folder === 'Destino'), { p: pid, id: sheet.id });
    await inFolder(page, 'Destino', sheet.id).waitFor();
    assert.equal(await inFolder(page, from, sheet.id).count(), 0, 'ya no aparece en la carpeta original');
    assert.equal((await sheets(page, pid)).length, total, 'mover no crea planos');

    // Mover a la misma carpeta: avisa y no cierra
    await sheetAction(page, sheet.id, 'Mover a otra carpeta');
    await page.selectOption('.modal-backdrop:not(.closing) select[name=folder]', 'Destino');
    await page.click('.modal-backdrop:not(.closing) button[type=submit]');
    await page.locator('.mc-error:not(.hidden)').waitFor();
    await page.click('.modal-backdrop:not(.closing) [data-close]');
    await page.waitForSelector('.modal-backdrop', { state: 'detached' });

    // Copiar de vuelta a la carpeta original: el plano sigue en «Destino» y aparece una copia en la original
    await sheetAction(page, sheet.id, 'Copiar a otra carpeta');
    await page.selectOption('.modal-backdrop:not(.closing) select[name=folder]', from);
    await page.click('.modal-backdrop:not(.closing) button[type=submit]');
    await until(page, ({ p, n }) => import('/js/core/db.js').then((m) => m.db.byProject('sheets', p)).then((l) => l.filter((s) => !s.trashedAt).length === n + 1), { p: pid, n: total });
    const copy = (await sheets(page, pid)).find((s) => s.copiedFrom === sheet.id);
    assert.equal(copy.folder, from);
    assert.equal(copy.name, sheet.name);
    assert.equal(copy.fileId, sheet.fileId, 'la copia comparte la imagen del plano');
    assert.equal((await page.evaluate(async (id) => (await import('/js/core/db.js')).db.get('sheets', id), sheet.id)).folder, 'Destino', 'el original se queda donde estaba');
    await inFolder(page, from, copy.id).waitFor();
    await inFolder(page, 'Destino', sheet.id).waitFor();
    const copied = await page.evaluate(async ({ p, id }) => (await (await import('/js/core/db.js')).db.byProject('markups', p)).filter((m) => m.sheetId === id).length, { p: pid, id: copy.id });
    assert.equal(copied, markups, 'se copian las anotaciones');

    // Borrar la copia para siempre no borra los archivos del original
    const fileOk = await page.evaluate(async ({ p, id }) => {
      const { db } = await import('/js/core/db.js');
      const { purgeSheet } = await import('/js/views/plans.js');
      const all = (await db.byProject('sheets', p)).filter((s) => !s.trashedAt);
      const copy = all.find((s) => s.id === id);
      await purgeSheet({ project: { id: p }, sheets: all, trash: [], tasks: [], rfis: [], trashRfis: [] }, copy);
      const orig = await db.get('sheets', copy.copiedFrom);
      return !!(await db.get('files', orig.fileId)) && !!(await db.get('files', orig.thumbId));
    }, { p: pid, id: copy.id });
    assert.ok(fileOk, 'la imagen y la miniatura del original siguen');
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`barra de Planos sin «Nueva carpeta» y con botones grandes (nº 293, ${desktop ? 'PC' : 'teléfono'})`, { timeout: 60000 }, async () => {
    const { context, page, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    // Proyecto vacío: la carpeta se crea desde el recuadro del centro
    const pid = await page.evaluate(async () => {
      const { db, uid } = await import('/js/core/db.js');
      const id = uid();
      await db.put('projects', { id, name: 'Vacío', createdAt: Date.now() });
      return id;
    });
    await page.goto(`${server.url}#/p/${pid}/plans`);
    const create = async (name) => {
      await page.waitForSelector('.modal input');
      await page.fill('.modal input', name);
      await page.press('.modal input', 'Enter');
      await page.waitForFunction((n) => [...document.querySelectorAll('.folder-list strong')].some((e) => e.textContent === n), name);
      await page.locator('.modal').waitFor({ state: 'detached' });
    };
    await page.click('#drop #add-folder');
    await create('Una');
    await page.click('.folder-list #add-folder');
    await create('Dos');
    if (!desktop) {
      await page.click('#plans-fab');
      await page.click('.fab-menu button:has-text("Nueva carpeta")');
      await create('Tres');
      for (const width of [320, 384]) {
        await page.setViewportSize({ width, height: 800 });
        const boxes = await page.locator('.plans-head .actions > .btn:visible').evaluateAll((l) => l.map((e) => e.getBoundingClientRect()).map((r) => [r.width, r.height, r.right]));
        assert.ok(boxes.length >= 2 && boxes.every(([w, h, right]) => w >= 47 && h >= 47 && right <= width - 10), JSON.stringify(boxes));
      }
    }
    assert.equal(await page.locator('.plans-head button:has-text("Carpeta")').count(), 0);
    await expectNoErrors(page, errors);
    await context.close();
  });
}
