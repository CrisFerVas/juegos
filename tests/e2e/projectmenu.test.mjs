// Menú ⋮ de los proyectos en el inicio (nº 116): ajustes, copia del proyecto (.zip), eliminar para siempre y volver a cargarlo.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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

const counts = (page, pid) => page.evaluate(async (p) => {
  const { db } = await import('/js/core/db.js');
  return { project: !!(await db.get('projects', p)), tasks: (await db.byProject('tasks', p)).length, files: (await db.byProject('files', p)).length };
}, pid);

for (const desktop of [false, true]) {
  test(`proyecto desde el inicio (${desktop ? 'PC' : 'teléfono'}): copia .zip, eliminar para siempre y volver a cargarlo`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    // Otro proyecto para comprobar que la copia solo lleva el suyo
    await page.evaluate(async () => (await import('/js/core/db.js')).createProject({ name: 'Otro proyecto' }));
    const before = await counts(page, pid);
    await page.goto(`${server.url}#/`);
    await page.waitForSelector('.project-card');
    await settle(page);
    const card = page.locator('.project-card', { hasText: 'Oficinas Centro Norte' });
    // ⋮ abre el menú sin abrir el proyecto
    await card.locator('[data-pmenu]').click();
    await page.waitForSelector('.action-list [data-pm]');
    assert.match(page.url(), /#\/$/);
    assert.match(await page.locator('.action-list').innerText(), /Ajustes del proyecto[\s\S]*Descargar copia[\s\S]*Eliminar proyecto/);
    // Copia del proyecto
    const dl = page.waitForEvent('download');
    await page.click('[data-pm=backup]');
    const file = await dl;
    assert.match(file.suggestedFilename(), /^PlanMark-OCN-26-\d{4}-\d\d-\d\d\.zip$/);
    const zipPath = await file.path();
    const zip = await readFile(zipPath);
    const snap = await page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      // El directorio central del zip está al final; datos.json es la primera entrada (sin comprimir)
      const head = new TextDecoder().decode(bytes.slice(0, 200000));
      const start = head.indexOf('{"format"');
      let depth = 0, end = start;
      for (; end < head.length; end++) { if (head[end] === '{') depth++; else if (head[end] === '}' && !--depth) break; }
      return JSON.parse(head.slice(start, end + 1));
    }, zip.toString('base64'));
    assert.equal(snap.stores.projects.length, 1, 'solo este proyecto');
    assert.equal(snap.prefs, null, 'sin las preferencias de la app');
    assert.equal(snap.stores.tasks.length, before.tasks);
    // Eliminar: avisa de que no va a la papelera y pide confirmar
    // Con tres archivos de pruebas a la vez, el toque a veces no llega a la hoja que aún se está abriendo: se reintenta una vez
    const openDelete = async () => {
      await page.waitForSelector('.modal-backdrop', { state: 'detached', timeout: 5000 }).catch(() => {});
      await settle(page);
      await card.locator('[data-pmenu]').click();
      await page.click('[data-pm=delete]');
      return page.waitForSelector('.pdel', { timeout: 8000 }).then(() => true, () => false);
    };
    if (!(await openDelete())) assert.ok(await openDelete(), 'se abre la ventana de eliminar');
    assert.match(await page.locator('.pdel').innerText(), /No va a la papelera: se borra para siempre/);
    assert.ok(await page.locator('[data-pd=delete]').isDisabled(), 'hay que marcar «Entiendo…»');
    await page.check('[data-pd=sure]');
    await page.click('[data-pd=delete]');
    await until(page, (p) => import('/js/core/db.js').then((m) => m.db.get('projects', p)).then((d) => !d), pid);
    await page.waitForSelector('.toast', { hasText: /eliminado definitivamente/ });
    assert.equal(await page.locator('.project-card', { hasText: 'Oficinas Centro Norte' }).count(), 0);
    assert.deepEqual(await counts(page, pid), { project: false, tasks: 0, files: 0 });
    // Volver a cargarlo con el botón ⤓ de Proyectos
    // La lista se rehace tras borrar: con la máquina cargada el primer clic podía caer en el botón que se estaba sustituyendo
    await settle(page);
    await page.waitForTimeout(300);
    const [chooserEv] = await Promise.all([page.waitForEvent('filechooser', { timeout: 15000 }), page.locator(desktop ? '.home-side [data-side=import]' : '#import').click()]);
    await chooserEv.setFiles({ name: file.suggestedFilename(), mimeType: 'application/zip', buffer: zip });
    await page.waitForSelector('.project-card >> text=Oficinas Centro Norte', { timeout: 15000 });
    assert.deepEqual(await counts(page, pid), before, 'vuelve completo');
    assert.equal(await page.locator('.project-card').count(), 2);
    await expectNoErrors(page, errors);
    await context.close();
  });
}

test('el botón + no tapa el ⋮ del último proyecto: la lista se desliza por encima (nº 117)', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  await loadDemo(page);
  await page.evaluate(async () => {
    const { createProject } = await import('/js/core/db.js');
    for (const n of ['B', 'C', 'D']) await createProject({ name: `Proyecto ${n}` });
    localStorage.setItem('obraplan.backupNagUntil', String(Date.now() + 9e9)); // sin el aviso de copia debajo
  });
  await page.goto(`${server.url}#/`);
  await page.reload();
  await page.waitForSelector('.project-card');
  await settle(page);
  await page.evaluate(() => window.scrollTo(0, 1e6));
  await page.waitForTimeout(300);
  const { menuBottom, fabTop } = await page.evaluate(() => ({
    menuBottom: [...document.querySelectorAll('[data-pmenu]')].at(-1).getBoundingClientRect().bottom,
    fabTop: document.querySelector('.fab').getBoundingClientRect().top,
  }));
  assert.ok(menuBottom < fabTop, `el último ⋮ (${menuBottom}) queda por encima del + (${fabTop})`);
  await expectNoErrors(page, errors);
  await context.close();
});
