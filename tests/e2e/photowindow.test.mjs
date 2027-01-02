// Ventana de fotos y vídeos común (nº 301): tareas, partes y RFI, formas de foto distintas y teléfono en horizontal.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serveApp, newPhone, openApp, loadDemo, expectNoErrors } from './helpers.mjs';

let server, browser;
before(async () => {
  server = await serveApp();
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  server?.close();
});

/** Fotos lisas de los tamaños dados en una tarea, un parte y un RFI. */
const addPhotos = (page, pid, sizes) => page.evaluate(async ({ p, sizes }) => {
  const { db, saveFile, createTask } = await import('/js/core/db.js');
  const { createRfi } = await import('/js/project/rfis.js');
  const { createForm } = await import('/js/project/forms.js');
  const project = await db.get('projects', p);
  const mk = () => Promise.all(sizes.map(async ([w, h]) => {
    const c = new OffscreenCanvas(w, h);
    c.getContext('2d').fillRect(0, 0, w, h);
    return saveFile(p, await c.convertToBlob({ type: 'image/jpeg' }), 'f.jpg');
  }));
  const task = await createTask(project, { title: 'Con fotos', photoIds: await mk() });
  const rfi = await createRfi(project, { title: 'Duda', question: '¿?', photoIds: await mk() });
  const form = await createForm(project, { name: 'Parte diario', kind: 'daily', sections: [] });
  await db.put('forms', { ...form, photoIds: await mk() });
  return { task: task.id, number: task.number, rfi: rfi.id, form: form.id };
}, { p: pid, sizes });
const ready = (page, n) => page.waitForFunction((n) => document.querySelector('.mw-pager span')?.textContent === n && !document.querySelector('.mw-loading') && !document.querySelector('.mw-wait'), n);
const size = (page, sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, sel);

for (const desktop of [false, true]) {
  test(`ventana de fotos (${desktop ? 'PC' : 'teléfono'}): igual en tareas, partes y RFI, y no encoge al pasar de foto (nº 301)`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    const made = await addPhotos(page, pid, [[1200, 900], [900, 1200], [1200, 900]]);

    for (const [url, photo, title, annotate] of [
      [`tasks?task=${made.task}`, '.drawer [data-photo="0"]', `Tarea #${made.number}`, false],
      [`forms/${made.form}`, '[data-fphoto="0"]', /^Parte nº \d+$/, true],
      [`rfis?rfi=${made.rfi}`, '.drawer [data-photo]', /^RFI /, true],
    ]) {
      await page.goto(`${server.url}#/p/${pid}/${url}`);
      await page.locator(photo).first().click();
      await ready(page, '1 de 3');
      const head = await page.locator('.mw-title h2').innerText();
      if (typeof title === 'string') assert.equal(head, title);
      else assert.match(head, title);
      assert.match(await page.locator('.mw-facts').innerText(), /^[\d,.]+ (B|KB) · \d{2} \w+/);
      assert.equal(await page.locator('.mw-btn', { hasText: 'Anotar' }).count(), annotate ? 1 : 0, url);
      const first = await size(page, '.media-win');
      await page.click('.pv-nav.next');
      await ready(page, '2 de 3');
      const second = await size(page, '.media-win');
      await page.click('.pv-nav.next');
      await ready(page, '3 de 3');
      const third = await size(page, '.media-win');
      assert.ok(second.h > first.h + 50, `crece con la vertical ${JSON.stringify([first, second])}`);
      assert.deepEqual([third.w, third.h], [second.w, second.h], 'y ya no encoge: ‹ › siguen bajo el dedo');
      assert.ok(await page.locator('.pv-nav.next').isDisabled());
      const dl = page.waitForEvent('download');
      await page.locator('.mw-btn', { hasText: 'Descargar' }).click();
      assert.match((await dl).suggestedFilename(), /_foto_03\.jpg$/);
      if (annotate) {
        await page.locator('.mw-btn', { hasText: 'Anotar' }).click();
        const ed = await page.waitForSelector('.photo-editor');
        const r = await ed.boundingBox();
        assert.ok(r.width >= page.viewportSize().width - 1, 'el editor sigue a pantalla completa');
        await page.click('#pe-done');
        await page.waitForSelector('.photo-editor', { state: 'detached' });
        await ready(page, '3 de 3');
      }
      // Atrás cierra solo la foto
      await page.goBack();
      await page.waitForSelector('.media-win', { state: 'detached' });
      assert.ok(page.url().includes(url.split('?')[0]));
    }
    await expectNoErrors(page, errors);
    await context.close();
  });
}

test('ventana de fotos: con el teléfono en horizontal ocupa toda la pantalla, y al girarlo se ajusta (nº 301)', async () => {
  const { page, context, errors } = await newPhone(browser);
  await page.setViewportSize({ width: 832, height: 384 });
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const made = await addPhotos(page, pid, [[1200, 900], [900, 1200]]);
  await page.goto(`${server.url}#/p/${pid}/forms/${made.form}`);
  await page.locator('[data-fphoto="0"]').click();
  await ready(page, '1 de 2');
  await page.waitForTimeout(250);
  const win = await size(page, '.media-win'), stage = await size(page, '.pv-stage'), bar = await size(page, '.mw-bar');
  assert.deepEqual([win.w, win.h], [832, 384]);
  assert.ok(stage.h > 320 && bar.x >= stage.x + stage.w - 1, JSON.stringify([stage, bar]));
  await page.setViewportSize({ width: 384, height: 832 });
  // Pegada a la foto, al 90 % del ancho
  await page.waitForFunction(() => {
    const w = document.querySelector('.media-win').getBoundingClientRect(), s = document.querySelector('.pv-stage').getBoundingClientRect();
    return Math.abs(w.width - 346) < 2 && Math.abs(s.width / s.height - 4 / 3) < 0.03;
  });
  // Tocar la foto no la cierra; tocar fuera, sí
  await page.touchscreen.tap(192, 400);
  await page.waitForTimeout(450);
  assert.equal(await page.locator('.media-win').count(), 1);
  await page.touchscreen.tap(190, 20);
  await page.waitForSelector('.media-win', { state: 'detached' });
  await expectNoErrors(page, errors);
  await context.close();
});
