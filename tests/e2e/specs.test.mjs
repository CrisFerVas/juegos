// Especificaciones del proyecto (nº 289): subir documentos, leerlos (también escaneados) y preguntar sin conexión. En teléfono y en PC.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serveApp, launch, newPhone, openApp, loadDemo, settle, until, expectNoErrors, countStore } from './helpers.mjs';
import { specFiles } from './fixtures/specdocs.mjs';

let server, browser;
before(async () => {
  server = await serveApp();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const question = async (page, q) => {
  const n = await page.locator('.spec-a').count();
  await page.fill('.spec-form input', q);
  await page.press('.spec-form input', 'Enter');
  await page.waitForFunction((k) => document.querySelectorAll('.spec-a').length > k, n);
  return page.evaluate(() => {
    const a = [...document.querySelectorAll('.spec-a')].at(-1);
    return { text: a.innerText, first: a.querySelector('.spec-hit')?.innerText || '' };
  });
};

for (const desktop of [false, true]) {
  const where = desktop ? 'PC' : 'teléfono';
  test(`Especificaciones: subir, leer, preguntar sin conexión y abrir la cita (${where})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    if (!desktop) await page.click('[data-drawer]');
    await page.locator('.sidebar .nav-item').filter({ hasText: 'Especificaciones del proyecto' }).click();
    await page.waitForSelector('.empty');
    const files = (await page.evaluate(specFiles)).map((f) => ({ name: f.name, mimeType: '', buffer: Buffer.from(f.data, 'base64') }));
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#spec-add')]);
    await chooser.setFiles(files);
    await page.selectOption('.modal [name=folder]', '+');
    await page.fill('.modal [name=newFolder]', 'Contratación');
    await page.click('.modal button[type=submit]');
    await page.waitForSelector('.spec-row');
    assert.equal(await page.locator('.spec-folder summary strong').innerText(), 'Contratación');
    assert.equal(await page.locator('.spec-row').count(), 4);
    // Todo leído, también la página escaneada del EDI
    await until(page, async () => {
      const { db } = await import('/js/core/db.js');
      const all = await Promise.all((await db.metaKeys('spectext:')).map((k) => db.metaGet(k)));
      return all.length === 3 && all.every((d) => !d.pending.length && d.passages.length && !d.error);
    });
    await page.waitForFunction(() => !/Ley|sin leer/.test(document.querySelector('.spec-docs').textContent));
    assert.match(await page.locator('.spec-row', { hasText: 'Detalle' }).innerText(), /no se puede leer/);
    if (!desktop) await page.click('[data-tab=chat]');

    await context.setOffline(true);
    for (const [q, place, answer] of [
      ['¿Qué espesor lleva el aislante de los conductos?', /EDI Línea 2 · pág\. 3 · 5\.3 Aislamiento/, /25 mm/], // familia de palabras y sinónimo
      ['¿Y los soportes?', /pág\. 3 · 5\.4 Soportes/, /2,4 m/], // sigue con la pregunta anterior
      ['¿A qué presión se prueban los ductos?', /pág\. 4/, /1,5 veces/],
      ['ruido máximo en el andén', /pág\. 5/, /65/], // la página escaneada
      ['¿Cuál es la garantía de los ventiladores?', /Memoria de ventilación · Garantías/, /24 meses/],
      ['color de las tuberías contra incendio', /Pintura/, /Rojo RAL 3000/], // tabla de Word
      ['caudal del VE-02', /Hoja «Ventiladores»/, /VE-02 · 9800 · 1\/4\/2027/], // Excel, con su fecha
      ['espezor', /5\.3/, /25 mm/], // errata
    ]) {
      const a = await question(page, q);
      assert.match(a.text, /^Esto dicen los documentos/, q);
      assert.match(a.first, place, q);
      assert.match(a.first, answer, q);
    }
    assert.doesNotMatch((await question(page, 'caudal del VE-02')).first, /VE-01/, 'de una tabla, solo la fila que responde');
    const none = await question(page, '¿Cuántos ascensores hidráulicos hay?');
    assert.match(none.text, /No lo encontré/);
    assert.equal(none.first, '', 'sin respuesta no se inventa ninguna');
    assert.match((await question(page, 'ductos hidráulicos')).text, /«hidraulicos» no aparece/);

    // La cita abre su página con el párrafo marcado, en su sitio
    await page.locator('.spec-a').first().locator('.spec-hit').first().click();
    await page.waitForSelector('.spec-mark');
    await page.waitForSelector('.spec-page canvas');
    assert.equal(await page.inputValue('.spec-nav input'), '3');
    const at = await page.evaluate(() => {
      const [m, p] = ['.spec-mark', '.spec-page canvas'].map((s) => document.querySelector(s).getBoundingClientRect());
      return [(m.top - p.top) / p.height, (m.bottom - p.top) / p.height];
    });
    assert.ok(at[0] > 0.06 && at[0] < 0.1 && at[1] > 0.11 && at[1] < 0.16, `marca en ${at}`);
    await page.click('.spec-nav [data-go="1"]');
    await page.waitForFunction(() => !document.querySelector('.spec-mark') && document.querySelector('.spec-page canvas'));
    assert.equal(await page.inputValue('.spec-nav input'), '4');
    await page.goBack(); // Atrás cierra el documento, no la pantalla
    await page.waitForSelector('.spec-reader', { state: 'detached' });
    await page.locator('.spec-a').nth(5).locator('.spec-hit').first().click();
    await page.waitForSelector('.spec-target mark');
    await page.click('.modal [data-close]');
    await page.waitForSelector('.spec-reader', { state: 'detached' });
    await context.setOffline(false);

    // Lo leído con una versión anterior se vuelve a leer solo, sin reconocer otra vez las páginas escaneadas (nº 290)
    await page.evaluate(async () => {
      const { db } = await import('/js/core/db.js');
      for (const k of await db.metaKeys('spectext:')) {
        const { v, ...old } = await db.metaGet(k);
        await db.metaSet(k, { ...old, passages: old.passages.map((x) => (x.p === 5 ? { ...x, t: `${x.t} (ya reconocida)` } : x)) });
      }
    });
    // Las preguntas se recuerdan al volver, y se pueden borrar
    await page.reload();
    await page.waitForSelector('.spec-row', { state: 'attached' });
    await page.waitForFunction(() => document.querySelectorAll('.spec-a').length === 11);
    await until(page, async () => {
      const { db } = await import('/js/core/db.js');
      const all = await Promise.all((await db.metaKeys('spectext:')).map((k) => db.metaGet(k)));
      return all.every((d) => d.v === 2 && !d.pending.length) && all.flatMap((d) => d.passages).some((x) => x.t.includes('(ya reconocida)'));
    });
    // Y las respuestas recordadas se rehacen con lo nuevo
    await page.waitForFunction(() => /ya reconocida/.test(document.querySelectorAll('.spec-a')[3]?.textContent));
    if (!desktop) await page.click('[data-tab=chat]');
    await page.evaluate(() => document.querySelector('.spec-clear').click());
    await page.waitForSelector('.spec-intro');
    // Una pregunta de ejemplo sale de un apartado real
    await page.locator('.spec-tips .chip').first().click();
    await page.waitForSelector('.spec-hit');

    // Cambiar el nombre, eliminar y restaurar desde la papelera
    if (!desktop) await page.click('[data-tab=docs]');
    const more = (name) => page.locator('.spec-row', { hasText: name }).locator('[data-more]').click();
    await more('Equipos');
    await page.click('.action-item[data-act=edit]');
    await page.waitForFunction(() => document.activeElement?.name === 'name');
    await page.fill('.modal [name=name]', 'Lista de equipos');
    await page.click('.modal button[type=submit]');
    await page.waitForFunction(() => /Lista de equipos/.test(document.querySelector('.spec-docs')?.textContent));
    await page.waitForSelector('.modal', { state: 'detached' });
    await more('Lista de equipos');
    await page.click('.action-item[data-act=remove]');
    await page.locator('.modal button', { hasText: 'Eliminar' }).last().click();
    await page.waitForFunction(() => document.querySelectorAll('.spec-row').length === 3);
    await page.evaluate((p) => (location.hash = `#/p/${p}/trash`), pid);
    await page.waitForSelector('[data-restore]');
    await page.click('[data-restore]');
    await page.waitForFunction(() => !document.querySelector('[data-restore]'));
    assert.equal(await page.evaluate(async () => (await (await import('/js/core/db.js')).db.all('specs')).filter((s) => !s.trashedAt).length), 4);
    assert.equal(await countStore(page, 'specs'), 4);
    // Al eliminar el proyecto no quedan en el dispositivo ni las preguntas ni el texto leído (nº 291)
    assert.deepEqual(await page.evaluate(async (p) => {
      const { db, deleteProject } = await import('/js/core/db.js');
      const keys = async () => (await Promise.all(['specchat:', 'spectext:'].map((k) => db.metaKeys(k)))).map((l) => l.length > 0);
      const before = await keys();
      location.hash = '#/config';
      await new Promise((r) => setTimeout(r, 400));
      await deleteProject(p);
      await new Promise((r) => setTimeout(r, 200));
      return [before, await keys()];
    }, pid), [[true, true], [false, false]]);
    await settle(page);
    await expectNoErrors(page, errors);
    await context.close();
  });
}
