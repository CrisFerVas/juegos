// Pantalla Fotos del proyecto (nº 279): todas juntas por carpeta y plano, dónde está cada una y descarga de todas o de algunas.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors, settle } from './helpers.mjs';

let server, browser;
before(async () => { [server, browser] = await Promise.all([serveApp(), launch()]); });
after(async () => { await browser?.close(); await server?.close(); });

/** Fotos en todos los sitios: punto del plano (2, una anotada), tarea con copia de una de ellas y otra suya, equipo, parte y tarea sin plano. */
const seed = (page) => page.evaluate(async () => {
  const { db, saveFile, uid } = await import('/js/core/db.js');
  let n = 0;
  const photo = async (color) => {
    const c = Object.assign(document.createElement('canvas'), { width: 800 + n++ * 10, height: 600 });
    const g = c.getContext('2d');
    g.fillStyle = color;
    g.fillRect(0, 0, c.width, c.height);
    return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
  };
  const sheets = (await db.all('sheets')).sort((a, b) => a.createdAt - b.createdAt);
  const pid = sheets[0].projectId;
  const [a, b] = sheets;
  await db.put('sheets', { ...a, name: 'M-01 Vestíbulo', folder: 'Estación 01/Ventilación' });
  await db.put('sheets', { ...b, name: 'M-02 Andén', folder: 'Estación 02' });
  const first = await photo('#1d4ed8');
  const ids = [await saveFile(pid, first, 'foto.jpg'), await saveFile(pid, await photo('#b45309'), 'foto.jpg')];
  await db.put('markups', { id: uid(), projectId: pid, sheetId: `photo:${ids[1]}`, type: 'rect', points: [[0.1, 0.1], [0.6, 0.6]], color: '#dc2626', width: 0.008, createdAt: Date.now() });
  const pin = { id: uid(), projectId: pid, sheetId: a.id, type: 'photo', points: [[0.3, 0.4]], photoIds: ids, caption: 'Rejilla instalada', author: 'Ana', createdAt: Date.now() };
  await db.put('markups', pin);
  const [t, u] = (await db.all('tasks')).sort((x, y) => x.number - y.number);
  await db.put('tasks', { ...t, title: 'Fuga en ducto', sheetId: a.id, x: 0.31, y: 0.4, photoPinId: pin.id, photoIds: [await saveFile(pid, first, 'foto.jpg'), await saveFile(pid, await photo('#0f766e'), 'foto.jpg')] });
  await db.put('tasks', { ...u, title: 'Pedir material', sheetId: null, x: null, y: null, photoIds: [await saveFile(pid, await photo('#7c3aed'), 'foto.jpg')] });
  await db.put('equipment', { id: uid(), projectId: pid, key: 'VE-01', display: 'VE-01', cat: 'Equipo', manual: true, status: 'pending', scope: 'Estación 02', pins: [{ id: uid(), sheetId: b.id, x: 0.5, y: 0.5 }], photoIds: [await saveFile(pid, await photo('#be123c'), 'foto.jpg')], createdAt: Date.now() });
  return { pin: pin.id, a: a.id };
});

const zipNames = async (dl) => {
  const buf = fs.readFileSync(await dl.path());
  const names = [];
  for (let at = buf.indexOf('PK\x01\x02'); at >= 0; at = buf.indexOf('PK\x01\x02', at + 4)) names.push(buf.toString('utf8', at + 46, at + 46 + buf.readUInt16LE(at + 28)));
  return names.sort();
};

for (const desktop of [false, true]) {
  test(`fotos del proyecto por carpeta y plano, y descargarlas (nº 279, ${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    try {
      await openApp(page, server.url);
      const id = await loadDemo(page);
      const { pin, a } = await seed(page);
      const open = async (q = '') => {
        await page.goto('about:blank');
        await openApp(page, server.url, `#/p/${id}/photos${q}`);
        await page.waitForSelector('.ph-item img');
      };
      await open();
      // Está en el menú del proyecto
      assert.equal(await page.locator(`.sidebar a[href="#/p/${id}/photos"]`).count(), 1);
      // La copia que lleva la tarea del punto de fotos no se repite
      assert.match(await page.textContent('#ph-sub'), /^5 fotos en todo el proyecto$/);
      assert.deepEqual(await page.$$eval('.ph .folder-title span', (l) => l.map((x) => x.textContent)), ['Estación 01 › Ventilación', 'Estación 02']);
      assert.deepEqual(await page.$$eval('.ph-name > :is(a, strong)', (l) => l.map((x) => x.textContent)), ['M-01 Vestíbulo', 'M-02 Andén', 'Tareas sin plano']);
      if (process.env.SHOT_PHOTOS) await page.screenshot({ path: `${process.env.SHOT_PHOTOS}-${desktop ? 'pc' : 'tel'}.png` });

      // Todas: una carpeta por carpeta y plano, y la anotada también con sus dibujos
      const get = async (act) => (await Promise.all([page.waitForEvent('download'), act()]))[0];
      let names = await zipNames(await get(() => page.click('#ph-all')));
      assert.equal(names.length, 6);
      const day = '\\d{4}-\\d\\d-\\d\\d';
      assert.equal(names.filter((n) => new RegExp(`^Estación 01/Ventilación/M-01 Vestíbulo/${day} Rejilla instalada_0[12]\\.jpg$`).test(n)).length, 2);
      assert.equal(names.filter((n) => /Rejilla instalada_0[12]_anotada\.jpg$/.test(n)).length, 1);
      assert.ok(names.some((n) => /^Estación 02\/M-02 Andén\/.*VE-01_01\.jpg$/.test(n)), names.join('\n'));
      assert.ok(names.some((n) => /^Tareas sin plano\/.*Pedir material_01\.jpg$/.test(n)), names.join('\n'));
      await page.waitForFunction(() => !document.querySelector('.toast.progress'));

      // El icono de cada miniatura baja esa foto sin abrirla; si tiene anotaciones, se elige con ellas o la original (nº 280)
      assert.equal(await page.locator('.ph-get').count(), 5);
      const icons = page.locator('.ph-cell:has(.ph-item[title="Rejilla instalada"]) .ph-get');
      const own = [];
      for (const k of [0, 1]) {
        const wait = page.waitForEvent('download');
        await icons.nth(k).click();
        const asked = await Promise.race([wait.then(() => false), page.waitForSelector('[data-dl=marked]').then(() => true, () => false)]);
        if (asked) await page.click('[data-dl=marked]');
        own.push([asked, (await wait).suggestedFilename()]);
        await page.waitForFunction(() => !document.querySelector('.modal'));
      }
      own.sort((x, y) => x[0] - y[0]);
      assert.deepEqual(own.map((x) => x[0]), [false, true]);
      assert.match(own[0][1], /Rejilla-instalada\.jpg$/);
      assert.match(own[1][1], /Rejilla-instalada_anotada\.jpg$/);
      assert.equal(await page.locator('.ph-view').count(), 0);

      // Solo una carpeta (también desde el ⋮ de la carpeta en Planos)
      await open(`?f=${encodeURIComponent('Estación 01')}`);
      assert.match(await page.textContent('#ph-sub'), /^3 fotos en Estación 01$/);
      names = await zipNames(await get(() => page.click('#ph-all')));
      assert.ok(names.length === 4 && names.every((n) => n.startsWith('Estación 01/')));
      await page.waitForFunction(() => !document.querySelector('.toast.progress'));

      // Plegar y desplegar un plano, una carpeta y todo el listado
      await page.locator('.ph-group-fold').first().click();
      assert.equal(await page.locator('.ph-group.collapsed').count(), 1);
      await page.locator('.ph-folder-head').first().click();
      assert.equal(await page.locator('.ph-folder.collapsed').count(), 1);
      // Se recuerda al volver a la pantalla
      await page.evaluate(() => (location.hash = location.hash.replace('/photos', '/tasks')));
      await page.waitForSelector('#report');
      await page.goBack();
      await page.waitForSelector('.ph-group', { state: 'attached' });
      assert.equal(await page.locator('.ph-group.collapsed').count(), 1);
      assert.equal(await page.locator('.ph-folder.collapsed').count(), 1);
      const groupsN = await page.locator('.ph-group').count();
      await page.click('#ph-fold-all'); // con todo plegado, despliega
      assert.equal(await page.locator('.ph-folder.collapsed, .ph-group.collapsed').count(), 0);
      await page.click('#ph-fold-all');
      assert.equal(await page.locator('.ph-group.collapsed').count(), groupsN);
      await page.click('#ph-fold-all'); // desplegar todo de nuevo
      assert.equal(await page.locator('.ph-folder.collapsed, .ph-group.collapsed').count(), 0);

      // Elegir algunas: una sola baja como foto; varias, en .zip. Atrás sale de la selección
      await page.click('#ph-pick');
      await page.waitForSelector('.ph-bar');
      assert.ok(await page.locator('#ph-dl').isDisabled());
      assert.ok(await page.locator('.ph-get').first().isHidden());
      const item = page.locator('.ph-item[title^="Tarea #"]');
      await item.click();
      assert.equal(await page.textContent('.ph-bar b'), '1 foto');
      const one = await get(() => page.click('#ph-dl'));
      assert.match(one.suggestedFilename(), /^\d{4}-\d\d-\d\d-Tarea-\d+-Fuga-en-ducto_?-?01\.jpg$/);
      await page.waitForSelector('.ph-bar', { state: 'detached' });
      const box = await item.boundingBox();
      await page.mouse.move(box.x + 20, box.y + 20);
      await page.mouse.down();
      await page.waitForSelector('.ph-bar');
      await page.mouse.up();
      await page.click('[data-pick-group]');
      assert.equal(await page.textContent('.ph-bar b'), '3 fotos');
      if (process.env.SHOT_PHOTOS) await page.screenshot({ path: `${process.env.SHOT_PHOTOS}-sel-${desktop ? 'pc' : 'tel'}.png` });
      await page.waitForTimeout(300);
      await page.goBack();
      await page.waitForSelector('.ph-bar', { state: 'detached' });
      assert.equal(await page.locator('.ph-item.on').count(), 0);

      // En grande: carpeta, plano y de dónde es; de ahí al punto del plano y, con Atrás, otra vez a la foto
      await page.locator('.ph-item[title="Rejilla instalada"]').first().click();
      await page.waitForSelector('.ph-view .photo-stage-img');
      const facts = await page.textContent('.ph-facts');
      for (const x of ['Estación 01 › Ventilación', 'M-01 Vestíbulo', 'Rejilla instalada', 'Ana']) assert.ok(facts.includes(x), `${x}: ${facts}`);
      if (process.env.SHOT_PHOTOS) await page.screenshot({ path: `${process.env.SHOT_PHOTOS}-ver-${desktop ? 'pc' : 'tel'}.png` });
      const title = await page.textContent('.mw-pager span');
      await page.click('[data-ph-go]');
      await page.waitForSelector(`.photo-pin.flash[data-photo-pin="${pin}"]`);
      assert.ok(page.url().includes(`/plans/${a}`));
      await settle(page);
      await page.click('#viewer-back');
      await page.waitForSelector('.ph-view .photo-stage-img');
      assert.equal(await page.textContent('.mw-pager span'), title);
      await page.click('.pv-nav.next:not(:disabled), .pv-nav.prev:not(:disabled)');
      await page.waitForFunction((t) => document.querySelector('.mw-pager span').textContent !== t, title);
      await expectNoErrors(page, errors);
    } finally {
      await context.close();
    }
  });
}
