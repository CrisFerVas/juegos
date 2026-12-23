// Modelo 3D (nº 239): buscar y aislar elementos y árbol por pisos y sistemas. En teléfono y en PC.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors, makeGlb } from './helpers.mjs';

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

const waitViewer = (page) => page.waitForFunction(() => document.querySelector('.m3d canvas') && !document.querySelector('.m3d-loading') && document.querySelector('.m3d')._m3d(), null, { timeout: 30000 });
const dbg = (page, fn, arg) => page.evaluate(fn, arg);

/** Proyecto de ejemplo con un modelo: el edificio IFC de la app o una escena GLB de dos cajas. */
async function openWith(page, kind) {
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  if (kind === 'glb') {
    const glb = makeGlb([{ name: 'Ducto 600 x 400 VEX-03', t: [0, 0, 0], s: [1, 2, 1] }, { name: 'Columna C1', t: [4, 0, 0], s: [1, 2, 1] }]);
    await page.evaluate(async ([p, bytes]) => {
      const { db, saveFile } = await import('/js/core/db.js');
      const fileId = await saveFile(p, new Blob([new Uint8Array(bytes)]), 'dos.glb');
      await db.put('models', { id: 'dos', projectId: p, name: 'Dos cajas', format: 'glb', fileId, size: bytes.length, views: [], createdAt: Date.now() });
    }, [pid, [...glb]]);
  }
  else await page.evaluate(async (p) => (await import('/js/project/modeldemo.js')).addSampleModel(p), pid);
  await page.goto(`${server.url}#/p/${pid}/models`);
  await page.click('.model-card [data-open]');
  await waitViewer(page);
  return pid;
}
const find = async (page, q) => {
  await page.fill('.m3d-search input', q);
  await page.waitForFunction((v) => document.querySelector('.m3d-search input').value === v, q);
  await page.waitForTimeout(250);
};

for (const desktop of [false, true]) {
  const where = desktop ? 'PC' : 'teléfono';
  test(`buscar en el modelo (${where}): resalta y atenúa, recorre los resultados, árbol por pisos y sistemas, y aislar`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openWith(page, 'ifc');
    if (desktop) await page.keyboard.press('Control+f');
    else await page.click('[data-act=search]');
    await page.waitForSelector('.m3d-search .m3d-group', { timeout: 30000 });
    const floors = await page.locator('.m3d-gname span').allInnerTexts();
    assert.equal(floors[0], 'Sótano 1', 'los pisos van de abajo arriba');
    assert.equal(floors.at(-1), 'Cubierta');

    // Cada palabra cuenta; un número suelto es ese número (no «R3» ni «300»)
    await find(page, 'DUCTO planta 3');
    const items = await page.locator('.m3d-item small').allInnerTexts();
    assert.ok(items.length > 3);
    assert.ok(items.every((t) => /Planta 3/.test(t)), items.join(' | '));
    await find(page, '800x450'); // en el archivo pone «800 × 450»
    assert.ok(await page.locator('.m3d-item').count());
    await find(page, 'no existe esto');
    assert.match(await page.locator('.m3d-search-body').innerText(), /No hay ningún elemento/);

    await find(page, 'vav-1');
    await page.locator('.m3d-item').nth(1).click();
    await page.waitForSelector('.m3d-info .m3d-props dl');
    assert.ok(await dbg(page, () => document.querySelector('.m3d')._m3d()._debug.ghost()), 'lo demás se atenúa');
    assert.match(await page.locator('.m3d-search-now').innerText(), /Caja VAV-1[\s\S]*2 de 7/);
    assert.match(await page.locator('.m3d-info').innerText(), /Piso\s+Planta 2[\s\S]*Sistema\s+Climatización/);
    assert.equal(await page.locator('.m3d-search-body').isVisible(), desktop, 'en el teléfono la lista se pliega para ver el modelo');
    await page.click('.m3d-search [data-s=next]');
    assert.match(await page.locator('.m3d-search-now').innerText(), /3 de 7/);

    // Aislar un sistema entero
    if (!desktop) await page.click('.m3d-search [data-s=list]');
    await find(page, '');
    await page.click('.m3d-seg [data-mode=system]');
    await page.click('[aria-label="Aislar Agua helada"]');
    const seen = await dbg(page, () => {
      const d = document.querySelector('.m3d')._m3d()._debug;
      return { left: d.ifc.elements.size - d.hiddenIfc.size, ghost: d.ghost(), hl: d.highlighted() };
    });
    assert.equal(seen.left, 16);
    assert.equal(seen.ghost, false);
    assert.equal(seen.hl, 0, 'el grupo aislado se ve con sus colores');
    // «Ver» un piso: resaltado con lo demás atenuado; al cerrar la búsqueda todo vuelve
    if (!desktop) await page.click('.m3d-search [data-s=list]');
    await page.click('.m3d-seg [data-mode=storey]');
    await page.click('[aria-label="Ver Planta 5"]');
    assert.ok(await dbg(page, () => { const d = document.querySelector('.m3d')._m3d()._debug; return d.ghost() && d.highlighted() > 0; }));
    await page.click('.m3d-search [data-s=close]');
    assert.ok(await dbg(page, () => { const d = document.querySelector('.m3d')._m3d()._debug; return !d.ghost() && d.highlighted() === 0; }));
    await expectNoErrors(page, errors);
    await context.close();
  });
}

test('buscar en un GLB, tareas antiguas del modelo y miniatura al restaurar', async () => {
  const { page, context, errors } = await newPhone(browser);
  const pid = await openWith(page, 'glb');
  await page.click('[data-act=search]');
  await page.waitForSelector('.m3d-search .m3d-group');
  await find(page, 'vex03');
  await page.locator('.m3d-item').first().click();
  assert.match(await page.locator('.m3d-search-now').innerText(), /VEX-03/);
  await page.click('.m3d-search [data-s=close]');

  // Las tareas del modelo se quitaron (nº 241): las ya creadas quedan como tareas normales
  assert.equal(await page.locator('[data-pop=tasks], [data-info=task], .m3d-pin').count(), 0);
  const id = await dbg(page, async (p) => {
    const { db } = await import('/js/core/db.js');
    const [t] = await db.byProject('tasks', p);
    await db.put('tasks', { ...t, title: 'Antigua del 3D', modelId: 'dos', modelPin: { p: [0, 0, 0], el: 0, name: 'Ducto' } });
    return t.id;
  }, pid);
  await page.click('.m3d-bar [data-act=close]');
  await page.waitForSelector('.m3d', { state: 'detached' });
  await page.goto(`${server.url}#/p/${pid}/tasks?task=${id}`);
  await page.waitForSelector('.drawer-body');
  assert.match(await page.locator('.drawer').innerText(), /Antigua del 3D/);
  // Al restaurar una copia los ids cambian: la miniatura sigue unida a su modelo
  const thumb = await dbg(page, async (p) => {
    const { db, exportProject, importProject } = await import('/js/core/db.js');
    const [m] = await db.byProject('models', (await importProject(await exportProject(p))).id);
    return !!m.thumbId && !!(await db.get('files', m.thumbId));
  }, pid);
  assert.ok(thumb, 'miniatura');
  await expectNoErrors(page, errors);
  await context.close();
});
