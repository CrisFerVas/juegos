// Modelo 3D (nº 239): buscar y aislar elementos, árbol por pisos y sistemas, y tareas ancladas en el modelo. En teléfono y en PC.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors, until, makeGlb } from './helpers.mjs';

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
const allTasks = (page, pid) => page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('tasks', p), pid);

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
  await page.goto(`${server.url}#/p/${pid}/models`);
  if (kind !== 'glb') await page.click('.model-empty [data-sample]');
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

  test(`tareas en el modelo (${where}): crear desde un elemento, pin, ficha encima, y volver al sitio desde Tareas`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    const pid = await openWith(page, 'ifc');
    await page.click('[data-act=search]');
    await page.waitForSelector('.m3d-search .m3d-group', { timeout: 30000 });
    await find(page, 'vav-1');
    await page.locator('.m3d-item').nth(1).click();
    await page.click('.m3d-info [data-info=task]');
    await page.fill('.modal [name=title]', 'Falta soporte');
    assert.equal(await page.inputValue('.modal [name=location]'), 'Planta 2');
    await page.press('.modal [name=title]', 'Enter');
    await page.waitForSelector('.drawer-body');
    await page.waitForTimeout(400); // entra deslizándose
    // La ficha queda por encima del visor
    assert.ok(await dbg(page, () => { const r = document.querySelector('.drawer').getBoundingClientRect(); return !!document.elementFromPoint(r.left + r.width / 2, r.top + 200).closest('.drawer'); }));
    assert.match(await page.locator('.drawer').innerText(), /Modelo 3D|MODELO 3D/);
    const [t] = (await allTasks(page, pid)).filter((x) => x.modelId);
    assert.equal(t.title, 'Falta soporte');
    assert.ok(t.modelPin.p.every(Number.isFinite) && t.modelPin.cam.length === 2);
    assert.match(t.modelPin.name, /VAV-1/);
    if (desktop) { // Esc cierra solo la ficha
      await page.keyboard.press('Escape');
      await page.waitForSelector('.drawer', { state: 'detached' });
      assert.ok(await page.locator('.m3d').isVisible());
    } else await page.click('.drawer [data-act=close]');
    await page.waitForSelector('.m3d-pin.active');
    await page.click('[data-pop=tasks]');
    assert.match(await page.locator('.m3d-pop').innerText(), /Falta soporte/);
    await page.click('.m3d-bar [data-act=close]');
    await page.waitForSelector('.m3d', { state: 'detached' });
    await until(page, () => /1 tarea/.test(document.querySelector('.model-card')?.innerText || ''));

    // Desde Tareas: la ficha lleva al punto exacto, aunque lo tape la fachada
    await page.goto(`${server.url}#/p/${pid}/tasks?task=${t.id}`);
    await page.click('.drawer [data-act=model]');
    await waitViewer(page);
    await page.waitForSelector('.m3d-pin.active');
    await page.waitForTimeout(900);
    assert.equal(await dbg(page, () => document.querySelector('.m3d')._m3d().selected().key), `ifc:${t.modelPin.el}`);
    const pin = await page.locator('.m3d-pin.active').boundingBox(), stage = await page.locator('.m3d-stage').boundingBox();
    assert.ok(pin.x > stage.x && pin.x + pin.width < stage.x + stage.width && pin.y > stage.y && pin.y + pin.height < stage.y + stage.height, 'el pin se ve');
    await page.locator('.m3d-pin.active').click();
    await page.waitForSelector('.drawer-body');
    await expectNoErrors(page, errors);
    await context.close();
  });
}

test('tareas y búsqueda en un GLB: colocar tocando un punto, reubicar una tarea existente y quitarla del modelo', async () => {
  const { page, context, errors } = await newPhone(browser);
  const pid = await openWith(page, 'glb');
  await page.click('[data-act=search]');
  await page.waitForSelector('.m3d-search .m3d-group');
  await find(page, 'vex03');
  await page.locator('.m3d-item').first().click();
  assert.match(await page.locator('.m3d-search-now').innerText(), /VEX-03/);
  await page.click('.m3d-search [data-s=close]');

  await page.click('[data-pop=tasks]');
  await page.click('[data-newtask]');
  await page.waitForTimeout(900); // la cámara aún volaba al elemento buscado
  const at = await dbg(page, () => {
    const d = document.querySelector('.m3d')._m3d()._debug;
    const r = document.querySelector('.m3d canvas').getBoundingClientRect();
    for (let y = 0.2; y < 0.8; y += 0.02) for (let x = 0.1; x < 0.8; x += 0.02) {
      const px = r.left + x * r.width, py = r.top + y * r.height;
      const hit = d.pickAt(px, py);
      if (hit && document.elementFromPoint(px, py)?.tagName === 'CANVAS') return { x: px, y: py, p: hit.hit.point.toArray() };
    }
    return null;
  });
  await page.touchscreen.tap(at.x, at.y);
  await page.fill('.modal [name=title]', 'En un punto');
  await page.press('.modal [name=title]', 'Enter');
  await page.waitForSelector('.drawer-body');
  const t = (await allTasks(page, pid)).find((x) => x.modelId === 'dos');
  const near = (a, b) => Math.hypot(...a.map((v, i) => v - b[i])) < 0.05;
  assert.ok(near(t.modelPin.p, at.p), 'guarda el punto tocado');
  // El panel de propiedades ha encogido el modelo: el pin sigue sobre ese mismo punto
  const under = await dbg(page, () => {
    const r = document.querySelector('.m3d-pin').getBoundingClientRect();
    return document.querySelector('.m3d')._m3d()._debug.pickAt(r.left + r.width / 2, r.top + r.height / 2)?.hit.point.toArray();
  });
  assert.ok(under && near(under, at.p), 'el pin queda sobre el punto tocado');

  // Quitar del modelo y volver a ubicarla, desde Editar, con el visor abierto debajo
  await page.click('.drawer [data-act=edit]');
  await page.click('.drawer [data-act=model-off]');
  await page.waitForSelector('.m3d-pin', { state: 'detached' });
  await page.click('.drawer [data-act=model-place]');
  await page.waitForSelector('.drawer', { state: 'detached' });
  await page.touchscreen.tap(at.x, at.y);
  await page.waitForSelector('.m3d-pin.active');
  const after = (await allTasks(page, pid)).find((x) => x.id === t.id);
  assert.equal(after.modelId, 'dos');

  // Al restaurar una copia los ids cambian: la tarea y la miniatura siguen unidas a su modelo
  const copy = await dbg(page, async (p) => {
    const { db, exportProject, importProject } = await import('/js/core/db.js');
    const n = await importProject(await exportProject(p));
    const [m] = await db.byProject('models', n.id);
    const task = (await db.byProject('tasks', n.id)).find((x) => x.modelId);
    return { model: m.id, task: task.modelId, pin: task.modelPin.p, thumb: !m.thumbId || !!(await db.get('files', m.thumbId)) };
  }, pid);
  assert.notEqual(copy.model, 'dos');
  assert.equal(copy.task, copy.model);
  assert.deepEqual(copy.pin, after.modelPin.p);
  assert.ok(copy.thumb, 'miniatura');
  await expectNoErrors(page, errors);
  await context.close();
});
