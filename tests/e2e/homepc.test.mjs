// Inicio en PC (nº 282): menú lateral, cifras, «Para atender» y listas de tareas y fotos de todos los proyectos.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serveApp, launch, newPhone, openApp, settle, expectNoErrors } from './helpers.mjs';

let web, browser;
before(async () => {
  web = await serveApp();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await web?.close();
});

/** Dos proyectos con tareas (una vencida, una por verificar y una en la papelera) y una foto. */
const seed = (page) => page.evaluate(async () => {
  const { db, createProject, createTask, dayISO, saveFile } = await import('/js/core/db.js');
  const a = await createProject({ name: 'Obra <b>Norte</b> con un nombre larguísimo para el menú lateral' });
  const b = await createProject({ name: 'Obra Sur' });
  const canvas = Object.assign(document.createElement('canvas'), { width: 40, height: 30 });
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  const file = await saveFile(a.id, blob, 'foto.png');
  await createTask(a, { title: 'Sin fecha', status: 'p1' });
  const late = await createTask(b, { title: 'Sellar <i>pase</i>', status: 'p3', dueDate: dayISO(Date.now() - 864e5) });
  await createTask(a, { title: 'Vence luego', status: 'p2', dueDate: dayISO() });
  await createTask(a, { title: 'Lista para revisar', status: 'done' });
  const gone = await createTask(a, { title: 'En la papelera', status: 'p1' });
  await db.put('tasks', { ...gone, trashedAt: Date.now() });
  const withPhoto = (await db.byProject('tasks', a.id)).find((t) => t.title === 'Sin fecha');
  await db.put('tasks', { ...withPhoto, photoIds: [file.id || file] });
  location.hash = '#/config';
  return { a: a.id, b: b.id, late: late.id };
});
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test('PC: el inicio usa todo el ancho, con menú, cifras y lo que hay que atender', async () => {
  const { context, page, errors } = await newPhone(browser, { desktop: true });
  try {
    await openApp(page, web.url);
    const ids = await seed(page);
    await page.waitForSelector('.config-index, .config-nav');
    await page.evaluate(() => (location.hash = '#/'));
    await page.waitForSelector('.home-attend');
    await settle(page);
    assert.deepEqual(await page.locator('.home-kpis .kpi-value').allTextContents(), ['3', '1', '1', '0'], 'lo de la papelera no cuenta');
    assert.deepEqual(await page.locator('.home-attend .home-task strong').allTextContents(), ['Sellar <i>pase</i>', 'Vence luego', 'Sin fecha'], 'primero lo vencido');
    assert.match(await page.locator('.home-attend .home-task').first().textContent(), /Venció ayer/);
    assert.equal(await page.locator('.home-side a[href$="/plans"]').count(), 2);
    assert.ok(await noOverflow(page));
    for (const sel of ['#new', '#import', '.home-more .home-tut']) assert.equal(await page.locator(sel).isVisible(), false, `${sel} ya está en el menú`);

    // Los botones del menú funcionan aquí y en las listas
    await page.click('.home-side [data-side=new]');
    await page.waitForSelector('.modal input[name=name]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.modal', { state: 'detached' });
    await page.click('.home-side a[href="#/tareas/vencidas"]');
    await page.waitForSelector('.home-row');
    assert.equal(await page.locator('.home-row').count(), 1);
    assert.equal(await page.locator('.home-side [aria-current=page] .nav-text').textContent(), 'Vencidas');
    await page.click('.home-filters a[href="#/tareas/verificar"]');
    await page.waitForFunction(() => document.querySelector('#view h1')?.textContent === 'Por verificar');
    assert.match(await page.locator('.home-row').textContent(), /Lista para revisar/);
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.home-side [data-side=import]')]);
    assert.ok(chooser.isMultiple());

    // La foto se abre en grande en su proyecto
    await page.click('.home-side a[href="#/fotos"]');
    await page.waitForSelector('.home-photo img');
    assert.equal(await page.locator('.home-photo').count(), 1);
    await page.click('.home-photo');
    await page.waitForSelector('.ph-view');
    assert.ok(page.url().includes(`/p/${ids.a}/photos`));

    // Una tarea de «Para atender» abre su ficha
    await page.evaluate(() => (location.hash = '#/'));
    await page.click('.home-attend .home-task');
    await page.waitForSelector('.drawer');
    assert.ok(page.url().includes(`/p/${ids.b}/tasks`));
    await expectNoErrors(page, errors);
  } finally {
    await context.close();
  }
});

test('teléfono: el inicio sigue siendo la lista de proyectos, también en horizontal', async () => {
  const { context, page, errors } = await newPhone(browser);
  try {
    await openApp(page, web.url);
    await seed(page);
    await page.waitForSelector('.config-index, .config-nav');
    await page.evaluate(() => (location.hash = '#/'));
    await page.waitForSelector('.project-card');
    for (const size of [{ width: 412, height: 839 }, { width: 960, height: 412 }]) {
      await page.setViewportSize(size);
      await settle(page);
      for (const sel of ['.home-side', '.home-kpis', '.home-attend']) assert.equal(await page.locator(sel).isVisible(), false, `${sel} a ${size.width}`);
      assert.equal(await page.locator('#import').isVisible(), true);
      assert.ok(await noOverflow(page));
    }
    await page.setViewportSize({ width: 360, height: 740 });
    for (const h of ['#/tareas/abiertas', '#/fotos']) {
      await page.evaluate((x) => (location.hash = x), h);
      await page.waitForSelector(h === '#/fotos' ? '.home-photo' : '.home-row');
      assert.ok(await noOverflow(page), h);
    }
    await expectNoErrors(page, errors);
  } finally {
    await context.close();
  }
});
