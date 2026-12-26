// Equipos (nº 141; desde la v186, nº 181): ya no se leen del texto de los planos. Se agregan en el visor con «+ Agregar»
// eligiendo una categoría (Equipo, Tablero o una nueva), se agrupan por categoría y cada carpeta de planos tiene los suyos.
// Ficha (nombre, categoría, estado, fotos, ubicación), volver a la ficha desde el plano, Excel, fotos en .zip y visor de fotos.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors, until, settle } from './helpers.mjs';

// Desplegable de estados de la lista (nº 221)
async function openStatusMenu(page) {
  const y = await page.evaluate(() => scrollY);
  await page.click('[data-status-menu]');
  await page.waitForSelector('.eqf-wrap:not(.closing) .eqs-item');
  assert.equal(await page.evaluate(() => scrollY), y, 'abrir el menú no desplaza la página');
}
async function closeStatusMenu(page) {
  await page.keyboard.press('Escape');
  await page.waitForSelector('.eqf-wrap', { state: 'detached' });
}

let server, browser, b64;
before(async () => {
  server = await serveApp();
  browser = await launch();
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const [name, code] of [['M-01 VENTILACION', 'UMA-01'], ['M-02 VENTILACION', 'VEX-02']]) {
    const p = pdf.addPage([842, 595]);
    p.drawText(name, { x: 600, y: 40, size: 14, font });
    p.drawText(code, { x: 200, y: 400, size: 22, font }); // ya no se convierte solo en un equipo
    p.drawText('TABLERO TG-1', { x: 450, y: 250, size: 22, font });
  }
  b64 = Buffer.from(await pdf.save()).toString('base64');
});
after(async () => {
  await browser?.close();
  await server?.close();
});

/** Dos planos PDF: M-01 en «Estación 02/Ventilación» y M-02 en «Estación 03/Ventilación» (o en las carpetas que se pidan). */
async function addPlans(page, pid, folders = ['Estación 02/Ventilación', 'Estación 03/Ventilación']) {
  await page.evaluate(async ({ p, b64, folders }) => {
    const { db, saveFile } = await import('/js/core/db.js');
    const { fileToSheets } = await import('/js/media/media.js');
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const file = new File([bytes], 'clima.pdf', { type: 'application/pdf' });
    const { pdf, sheets } = await fileToSheets(file, () => {});
    const pdfFileId = await saveFile(p, pdf, file.name);
    const names = ['M-01 Ventilación', 'M-02 Ventilación'];
    for (const s of sheets) {
      await db.put('sheets', { id: `eq-${s.pdfPage}`, projectId: p, name: names[s.pdfPage - 1], folder: folders[s.pdfPage - 1], version: 1,
        fileId: await saveFile(p, s.blob, s.name), thumbId: await saveFile(p, s.thumb, s.name), width: s.width, height: s.height,
        pdfFileId, pdfPage: s.pdfPage, createdAt: Date.now() });
    }
  }, { p: pid, b64, folders });
}

const rowOf = (page, code) => page.locator('.eq-row', { has: page.locator('.eq-code', { hasText: new RegExp(`^${code.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}$`) }) });
const equipDocs = (page, pid) => page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('equipment', p), pid);
/** Títulos de los grupos de la lista (sin el contador; la letra la pone en mayúsculas el CSS). */
const groupTitles = (page) => page.locator('.eq-group h3').evaluateAll((hs) => hs.map((h) => h.firstChild.textContent.trim()));
const tap = async (page, desktop, x, y) => (desktop ? page.mouse.click(x, y) : page.touchscreen.tap(x, y));

async function openPlan(page, pid, sheetId) {
  await page.goto(`${server.url}#/p/${pid}/plans/${sheetId}`);
  await page.waitForSelector('#stage img', { timeout: 15000 });
  await settle(page);
}

/** En el visor: «+ Agregar» → categoría (o `new` = nombre de una nueva) → tocar el punto (fx, fy de la hoja) → nombre. */
async function addOnPlan(page, desktop, { cat, newCat, name, fx = 0.5, fy = 0.5 }) {
  await page.click('#equip-btn');
  await page.waitForSelector('#equip-menu .flyout-item');
  if (newCat) {
    await page.click('#equip-new-cat');
    await page.waitForSelector('.modal [name=cat]');
    await page.fill('.modal [name=cat]', newCat);
    await page.click('.modal [type=submit]');
    await page.waitForSelector('.modal', { state: 'detached' });
  } else {
    await page.locator('#equip-menu [data-equip-cat]', { hasText: cat }).click();
  }
  await page.waitForSelector('#hint:not(.hidden)');
  assert.match(await page.locator('#hint').innerText(), new RegExp(`Toca el plano donde está: ${newCat || cat}`));
  const box = await page.locator('#stage img').boundingBox();
  await tap(page, desktop, box.x + box.width * fx, box.y + box.height * fy);
  await page.waitForSelector('.modal [name=code]');
  await page.fill('.modal [name=code]', name);
  await page.click('.modal [type=submit]');
  await page.waitForSelector('.modal', { state: 'detached' });
  await page.waitForSelector(`#equip-links .equip-pin b:text-is("${name}")`);
}

for (const desktop of [false, true]) {
  test(`equipos (${desktop ? 'PC' : 'teléfono'}): «+ Agregar» en el plano con categorías, nueva categoría, tableros aparte y separados por carpeta (nº 181, 200)`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await addPlans(page, pid);
    // Ya no se leen del texto: el PDF dice «UMA-01» y «TG-1», pero la lista está vacía
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.reload();
    await page.waitForSelector('.eq-empty', { timeout: 20000 });
    assert.equal(await page.locator('.eq-row').count(), 0);
    assert.equal(await page.locator('#eq-ocr, #eq-types').count(), 0, 'sin OCR ni prefijos');

    // Estación 02: un tablero y un equipo
    await openPlan(page, pid, 'eq-1');
    assert.equal(await page.locator('#equip-links .equip-link, #equip-links .equip-pin').count(), 0, 'nada marcado solo');
    await page.click('#equip-btn');
    await page.waitForSelector('#equip-menu .flyout-item');
    assert.deepEqual(await page.locator('#equip-menu [data-equip-cat]').allInnerTexts(), ['Equipo', 'Tablero']);
    assert.match(await page.locator('#equip-new-cat').innerText(), /Nueva categoría/);
    const menu = await page.locator('#equip-menu').boundingBox();
    const vp = page.viewportSize();
    assert.ok(menu.x >= 0 && menu.x + menu.width <= vp.width && menu.y >= 0 && menu.y + menu.height <= vp.height, 'el menú cabe en la pantalla');
    await page.click('#equip-btn'); // se pliega
    await addOnPlan(page, desktop, { cat: 'Tablero', name: 'TG-1', fx: 0.3, fy: 0.4 });
    await addOnPlan(page, desktop, { cat: 'Equipo', name: 'UMA-01', fx: 0.6, fy: 0.6 });
    // Una categoría nueva desde el mismo menú: queda en la lista para las siguientes veces
    await addOnPlan(page, desktop, { newCat: 'Válvula', name: 'VC-3', fx: 0.45, fy: 0.25 });
    await page.click('#equip-btn');
    await page.waitForSelector('#equip-menu .flyout-item');
    assert.deepEqual(await page.locator('#equip-menu [data-equip-cat]').allInnerTexts(), ['Equipo', 'Válvula', 'Tablero']);
    assert.deepEqual(await page.locator('#equip-menu .flyout-title').allInnerTexts(), ['Equipos', 'Tableros']);
    await page.click('#equip-btn');
    let docs = await equipDocs(page, pid);
    const tg = docs.find((d) => d.display === 'TG-1');
    assert.equal(tg.cat, 'Tablero');
    assert.equal(tg.scope, 'Estación 02/Ventilación');
    assert.equal(tg.pins.length, 1);
    assert.ok(Math.abs(tg.pins[0].x - 0.3) < 0.02 && Math.abs(tg.pins[0].y - 0.4) < 0.02, JSON.stringify(tg.pins));
    assert.equal(docs.find((d) => d.display === 'VC-3').cat, 'Válvula');
    // Tableros con etiqueta cuadrada y su propio interruptor en 👁 (nº 200)
    assert.equal(await page.locator('#equip-links .equip-pin.is-board').count(), 1);
    assert.equal(await page.locator('#equip-links .equip-pin:not(.is-board)').count(), 2);
    assert.equal(await page.locator('#filter-board').innerText(), 'Tableros (1)');
    assert.equal(await page.locator('#filter-equip').innerText(), 'Equipos (2)');
    await page.evaluate(() => document.querySelector('#filter-board').click());
    assert.ok(!(await page.locator('#equip-links .equip-pin.is-board').isVisible()), 'tableros ocultos');
    assert.ok(await page.locator('#equip-links .equip-pin:not(.is-board)').first().isVisible(), 'los equipos siguen');
    await page.evaluate(() => document.querySelector('#filter-board').click());
    assert.ok(await page.locator('#equip-links .equip-pin.is-board').isVisible());

    // Estación 03: otro TG-1 (el mismo nombre en otra carpeta es otro tablero)
    await openPlan(page, pid, 'eq-2');
    assert.equal(await page.locator('#equip-links .equip-pin').count(), 0, 'los de la otra estación no salen aquí');
    await addOnPlan(page, desktop, { cat: 'Tablero', name: 'TG-1' });
    docs = await equipDocs(page, pid);
    assert.deepEqual(docs.filter((d) => d.display === 'TG-1').map((d) => d.scope).sort(), ['Estación 02/Ventilación', 'Estación 03/Ventilación']);
    // Tocar la etiqueta abre su ficha, con la categoría y la carpeta
    await page.waitForSelector('.toast', { state: 'detached', timeout: 10000 }).catch(() => {});
    const tag = await page.locator('#equip-links .equip-pin b').boundingBox();
    await tap(page, desktop, tag.x + tag.width / 2, tag.y + tag.height / 2);
    await page.waitForSelector('.modal .eq-type');
    assert.match(await page.locator('.modal .eq-type').innerText(), /Tablero ·\s+Estación 03 › Ventilación/);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.modal', { state: 'detached' });

    // Equipos: sin los tableros
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    assert.deepEqual(await groupTitles(page), ['Equipos', 'Válvulas']);
    assert.equal(await rowOf(page, 'TG-1').count(), 0, 'los tableros no salen en Equipos');
    assert.match(await page.locator('#eq-sub').innerText(), /^2 elementos/);
    // Tableros (sección propia, nº 200): un grupo por carpeta (nº 182), cada TG-1 bajo su estación; sin «Categorías»
    await page.goto(`${server.url}#/p/${pid}/boards`);
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    assert.equal(await page.locator('#eq-cats').count(), 0);
    assert.ok(await page.locator('#eq-states').count());
    assert.deepEqual(await groupTitles(page), ['Tableros', 'Tableros']);
    assert.deepEqual(await page.locator('.eq-group-folder').allInnerTexts(), ['Estación 02 › Ventilación', 'Estación 03 › Ventilación']);
    assert.equal(await rowOf(page, 'TG-1').count(), 2);
    assert.equal(await page.locator('.eq-group[data-scope="Estación 03/Ventilación"] .eq-code').innerText(), 'TG-1');
    // Solo la Estación 03
    await page.click('[data-folder-menu]');
    await page.waitForSelector('.eqf-menu');
    await page.locator('.eqf-item', { has: page.locator('.eqf-name', { hasText: /^Estación 03$/ }) }).click();
    await page.waitForSelector('.eqf-wrap', { state: 'detached' });
    assert.deepEqual(await page.locator('.eq-code').allInnerTexts(), ['TG-1']);
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`equipos (${desktop ? 'PC' : 'teléfono'}): mover o quitar un equipo del plano con pulsación larga${desktop ? ' o clic derecho' : ''} (nº 191)`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await addPlans(page, pid);
    await openPlan(page, pid, 'eq-1');
    await addOnPlan(page, desktop, { cat: 'Equipo', name: 'UI-2.04/1', fx: 0.3, fy: 0.4 });
    await page.waitForSelector('.toast', { state: 'detached', timeout: 10000 }).catch(() => {});
    const cdp = desktop ? null : await context.newCDPSession(page);
    // Mantener pulsado (teléfono) o clic derecho (PC) sobre la etiqueta abre el menú
    const openMenu = async () => {
      const tag = await page.locator('#equip-links .equip-pin b').boundingBox();
      const x = tag.x + tag.width / 2, y = tag.y + tag.height / 2;
      if (desktop) await page.mouse.click(x, y, { button: 'right' });
      else {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await page.waitForTimeout(700);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      }
      await page.waitForSelector('.modal [data-act="move"]');
      assert.match(await page.locator('.modal').innerText(), /UI-2\.04\/1[\s\S]*Ver ficha[\s\S]*Mover[\s\S]*Quitar de este plano/);
    };
    const pinOf = async () => (await equipDocs(page, pid)).find((d) => d.display === 'UI-2.04/1').pins;
    await openMenu();
    assert.equal(await page.locator('.modal .eq-type').count(), 0, 'no abre la ficha, sino el menú');
    await page.click('.modal [data-act="move"]');
    await page.waitForSelector('.modal', { state: 'detached' });
    assert.match(await page.locator('#hint').innerText(), /Toca el nuevo punto de UI-2\.04\/1/);
    assert.equal(await page.locator('#equip-links .equip-pin.pin-moving').count(), 1);
    const box = await page.locator('#stage img').boundingBox();
    await tap(page, desktop, box.x + box.width * 0.7, box.y + box.height * 0.65);
    await until(page, async (p) => {
      const d = (await (await import('/js/core/db.js')).db.byProject('equipment', p)).find((x) => x.display === 'UI-2.04/1');
      return Math.abs(d.pins[0].x - 0.7) < 0.02;
    }, pid);
    let pins = await pinOf();
    assert.equal(pins.length, 1, 'el mismo punto, movido (no uno nuevo)');
    assert.ok(Math.abs(pins[0].x - 0.7) < 0.02 && Math.abs(pins[0].y - 0.65) < 0.02, JSON.stringify(pins));
    assert.equal(await page.locator('#equip-links .equip-pin.pin-moving').count(), 0);
    assert.equal(await page.locator('#hint').isVisible(), false);
    // La etiqueta está en su sitio nuevo
    const tag = await page.locator('#equip-links .equip-pin').boundingBox();
    assert.ok(Math.abs(tag.x + tag.width / 2 - (box.x + box.width * 0.7)) < 6, 'la etiqueta se movió');
    // Deshacer lo devuelve a su sitio
    await page.locator('.toast button', { hasText: 'Deshacer' }).click();
    await until(page, async (p) => {
      const d = (await (await import('/js/core/db.js')).db.byProject('equipment', p)).find((x) => x.display === 'UI-2.04/1');
      return Math.abs(d.pins[0].x - 0.3) < 0.02;
    }, pid);
    await page.waitForSelector('.toast', { state: 'detached', timeout: 10000 }).catch(() => {});
    // Cancelar el movimiento no cambia nada
    await openMenu();
    await page.click('.modal [data-act="move"]');
    await page.waitForSelector('.modal', { state: 'detached' });
    await page.click('#hint button');
    assert.equal(await page.locator('#equip-links .equip-pin.pin-moving').count(), 0);
    assert.ok(Math.abs((await pinOf())[0].x - 0.3) < 0.02);
    // Quitar de este plano: sigue en la lista; Deshacer lo vuelve a poner
    await openMenu();
    await page.click('.modal [data-act="remove"]');
    await page.waitForSelector('#equip-links .equip-pin', { state: 'detached' });
    assert.deepEqual(await pinOf(), []);
    await page.locator('.toast button', { hasText: 'Deshacer' }).click();
    await page.waitForSelector('#equip-links .equip-pin');
    assert.equal((await pinOf()).length, 1);
    // «Ver ficha» abre la ficha
    await page.waitForSelector('.toast', { state: 'detached', timeout: 10000 }).catch(() => {});
    await openMenu();
    await page.click('.modal [data-act="view"]');
    await page.waitForSelector('.modal .eq-type');
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`equipos (${desktop ? 'PC' : 'teléfono'}): un elemento sin punto en el plano avisa en la lista y se ubica desde allí (nº 192)`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await addPlans(page, pid);
    await openPlan(page, pid, 'eq-1');
    await addOnPlan(page, desktop, { cat: 'Equipo', name: 'UMA-07', fx: 0.3, fy: 0.4 });
    await page.waitForSelector('.toast', { state: 'detached', timeout: 10000 }).catch(() => {});
    // Quitar la etiqueta del plano (menú de la etiqueta)
    const tag = await page.locator('#equip-links .equip-pin b').boundingBox();
    const x = tag.x + tag.width / 2, y = tag.y + tag.height / 2;
    if (desktop) await page.mouse.click(x, y, { button: 'right' });
    else {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await page.waitForTimeout(700);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await page.click('.modal [data-act="remove"]');
    await page.waitForSelector('#equip-links .equip-pin', { state: 'detached' });
    // En la lista: aviso en la fila, filtro «Sin ubicar» y botón «Ubicar»
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await settle(page);
    const row = page.locator('.eq-row', { hasText: 'UMA-07' });
    await row.waitFor();
    assert.match(await row.locator('.eq-alert').innerText(), /Sin ubicar en el plano/);
    assert.match(await page.locator('[data-unplaced]').innerText(), /Sin ubicar\s*1/);
    await page.click('[data-unplaced]');
    assert.deepEqual(await page.locator('.eq-row .eq-code').allInnerTexts(), ['UMA-07'], 'el filtro deja solo los sin ubicar');
    const btn = page.locator('.eq-row-wrap', { hasText: 'UMA-07' }).locator('[data-place]');
    const bb = await btn.boundingBox(), vw = page.viewportSize().width;
    assert.ok(bb.x + bb.width <= vw, 'el botón cabe en la pantalla');
    // La ficha también lo avisa
    await row.click();
    await page.waitForSelector('.modal .eq-unplaced-box');
    await page.locator('.modal .modal-close, .modal [data-close]').first().click();
    await page.waitForSelector('.modal', { state: 'detached' });
    // Ubicar desde la lista: elegir el plano y tocar el punto
    await btn.click();
    await page.click('.modal [data-sheet="eq-1"]');
    await page.waitForSelector('#stage img', { timeout: 15000 });
    await settle(page);
    assert.match(await page.locator('#hint').innerText(), /Toca el plano donde está UMA-07/);
    const box = await page.locator('#stage img').boundingBox();
    await tap(page, desktop, box.x + box.width * 0.6, box.y + box.height * 0.5);
    await page.waitForSelector('#equip-links .equip-pin');
    assert.equal((await equipDocs(page, pid)).find((d) => d.display === 'UMA-07').pins.length, 1);
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await settle(page);
    await page.locator('.eq-row', { hasText: 'UMA-07' }).waitFor();
    assert.equal(await page.locator('.eq-alert').count(), 0, 'ya no avisa');
    assert.equal(await page.locator('[data-unplaced]').count(), 0);
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`equipos (${desktop ? 'PC' : 'teléfono'}): ficha con nombre, categoría y estado; añadir sin plano, ubicarlo y eliminar con deshacer`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await addPlans(page, pid);
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.reload();
    await page.waitForSelector('.eq-empty', { timeout: 20000 });
    await settle(page);
    // Añadir sin plano: queda «sin ubicar» en «Sin carpeta»; el código con espacios se normaliza
    await page.click('#eq-add');
    await page.waitForSelector('.modal [name=code]');
    // El espacio que el teclado pone tras el punto se quita mientras se escribe (nº 183)
    await page.locator('.modal [name=code]').pressSequentially('UI-2. 04/ 1');
    assert.equal(await page.inputValue('.modal [name=code]'), 'UI-2.04/1');
    await page.selectOption('.modal [name=cat]', 'Equipo');
    await page.click('.modal [type=submit]');
    await rowOf(page, 'UI-2.04/1').waitFor();
    assert.match(await rowOf(page, 'UI-2.04/1').innerText(), /sin ubicar en el plano/i);
    assert.equal((await equipDocs(page, pid))[0].key, 'UI-2.04/1');
    // Otro con el mismo código en la misma carpeta no se puede
    await page.waitForSelector('.modal', { state: 'detached' });
    await settle(page);
    await page.click('#eq-add');
    await page.waitForSelector('.modal [name=code]');
    await page.fill('.modal [name=code]', 'ui-2.04/1');
    await page.click('.modal [type=submit]');
    await page.waitForSelector('.modal [name=code].invalid');
    await page.click('.modal [data-close]');
    await page.waitForSelector('.modal', { state: 'detached' });

    // Ficha: cambiar nombre, categoría (nueva) y estado
    await rowOf(page, 'UI-2.04/1').click();
    await page.waitForSelector('.modal #eq-code');
    await page.fill('#eq-code', 'UI-2.05/1');
    await page.press('#eq-code', 'Enter');
    await page.selectOption('#eq-cat', '__new');
    await page.waitForSelector('.modal [name=cat]');
    await page.fill('.modal [name=cat]', 'unidad interior');
    await page.locator('.modal [type=submit]').last().click();
    await until(page, (p) => import('/js/core/db.js').then((m) => m.db.byProject('equipment', p)).then((l) => l[0]?.cat === 'Unidad interior' && l[0]?.display === 'UI-2.05/1' && l[0]?.key === 'UI-2.05/1'), pid);
    await page.click('.modal [data-set=installed]');
    await until(page, (p) => import('/js/core/db.js').then((m) => m.db.byProject('equipment', p)).then((l) => l[0]?.status === 'installed'), pid);

    // Ubicar en un plano de la Estación 02: pasa a esa carpeta
    await page.click('.modal [data-pin-add]');
    await page.locator('.modal .eq-pick-item', { hasText: 'M-01' }).click();
    await page.waitForSelector('#stage img', { timeout: 15000 });
    await settle(page);
    assert.match(await page.locator('#hint').innerText(), /Toca el plano donde está UI-2\.05\/1/);
    const box = await page.locator('#stage img').boundingBox();
    await tap(page, desktop, box.x + box.width * 0.6, box.y + box.height * 0.4);
    await page.waitForSelector('#equip-links .equip-pin b:text-is("UI-2.05/1")');
    assert.ok(!(await page.evaluate(() => location.hash)).includes('placeEquip'), 'la dirección ya no pide ubicar');
    const doc = (await equipDocs(page, pid))[0];
    assert.equal(doc.scope, 'Estación 02/Ventilación');
    assert.ok(Math.abs(doc.pins[0].x - 0.6) < 0.02 && Math.abs(doc.pins[0].y - 0.4) < 0.02, JSON.stringify(doc.pins));

    // Desde la ficha al plano y Atrás vuelve a la ficha (nº 162); el plano se centra en el elemento
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    assert.match(await rowOf(page, 'UI-2.05/1').innerText(), /1 plano/);
    assert.deepEqual(await groupTitles(page), ['Unidades interior']);
    await rowOf(page, 'UI-2.05/1').click();
    await page.click('.modal .eq-place');
    await page.waitForSelector('#equip-links .equip-pin.flash', { timeout: 8000 });
    await settle(page);
    if (desktop) await page.click('#viewer-back');
    else await page.goBack();
    await page.waitForSelector('.modal .eq-place', { timeout: 10000 });
    assert.equal(await page.locator('.modal-head h2').last().innerText(), 'UI-2.05/1');
    assert.ok(!(await page.evaluate(() => location.hash)).includes('open='), 'la dirección queda limpia');

    // Eliminar y deshacer
    await page.click('.modal [data-remove]');
    await page.locator('.modal [type=submit]').last().click();
    await page.waitForSelector('.eq-empty', { timeout: 10000 });
    await page.locator('.toast button', { hasText: 'Deshacer' }).click();
    await rowOf(page, 'UI-2.05/1').waitFor({ timeout: 10000 });
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`equipos (${desktop ? 'PC' : 'teléfono'}): categorías (añadir y quitar) y los equipos de antes conservan sus datos`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await addPlans(page, pid);
    // Documentos de la versión anterior (leídos del plano): sin categoría; los TG son tableros. Uno descartado no sale.
    await page.evaluate(async (p) => {
      const { saveEquip } = await import('/js/plans/equipment.js');
      await saveEquip(p, 'UMA-1', { display: 'UMA-01', scope: 'Estación 02/Ventilación', status: 'running', pins: [{ sheetId: 'eq-1', x: 0.5, y: 0.5 }] });
      await saveEquip(p, 'TG-1', { display: 'TG-1', scope: 'Estación 03/Ventilación', status: 'installed' });
      await saveEquip(p, 'UI-1', { display: 'UI-1', scope: 'Estación 03/Ventilación', dismissed: Date.now() });
    }, pid);
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    // Los TG antiguos pasan a Tableros (nº 200)
    assert.deepEqual(await page.locator('.eq-code').allInnerTexts(), ['UMA-01']);
    assert.deepEqual(await groupTitles(page), ['Equipos']);
    // Categorías: «Tablero» ya no está (va aparte); añadir «Sensor»
    await page.click('#eq-cats');
    await page.waitForSelector('.modal [name=newcat]');
    assert.equal(await page.locator('.modal [data-remove="Tablero"]').count(), 0);
    await page.fill('.modal [name=newcat]', 'sensor');
    await page.press('.modal [name=newcat]', 'Enter');
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('obraplan.equipCats'))), ['Equipo', 'Sensor']);
    await page.click('.modal [type=submit]');
    await page.waitForSelector('.modal', { state: 'detached' });
    await page.goto(`${server.url}#/p/${pid}/boards`);
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    assert.deepEqual(await page.locator('.eq-code').allInnerTexts(), ['TG-1']);
    assert.match(await rowOf(page, 'TG-1').innerText(), /Instalado/);
    // En el plano, el menú ofrece las categorías nuevas
    await openPlan(page, pid, 'eq-1');
    await page.waitForSelector('#equip-links .equip-pin b:text-is("UMA-01")');
    await page.click('#equip-btn');
    await page.waitForSelector('#equip-menu .flyout-item');
    assert.deepEqual(await page.locator('#equip-menu [data-equip-cat]').allInnerTexts(), ['Equipo', 'Sensor', 'Tablero']);
    await expectNoErrors(page, errors);
    await context.close();
  });
}

/** Lee un .xlsx sin comprimir (los que genera la app): Map ruta → texto. */
function readStoreZip(buf) {
  const out = new Map();
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    const size = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28), off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    out.set(name, buf.toString('utf8', start, start + size));
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return out;
}

for (const desktop of [false, true]) {
  test(`equipos (${desktop ? 'PC' : 'teléfono'}): exportar a Excel (.xlsx) con categoría, carpeta y resumen (nº 164)`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await addPlans(page, pid);
    await page.evaluate(async (p) => {
      const { saveEquip } = await import('/js/plans/equipment.js');
      await saveEquip(p, 'UMA-1', { display: 'UMA-01', cat: 'Equipo', scope: 'Estación 02/Ventilación', status: 'installed', name: 'UMA oficinas & sala <1>', notes: 'Línea 1\nLínea 2 "ñ"', pins: [{ sheetId: 'eq-1', x: 0.5, y: 0.5 }] });
      await saveEquip(p, 'VE-1', { display: 'VE-1', cat: 'Equipo', scope: 'Estación 03/Ventilación' });
      await saveEquip(p, 'TG-1', { display: 'TG-1', cat: 'Tablero', scope: 'Estación 03/Ventilación' });
    }, pid);
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    const dl = page.waitForEvent('download');
    await page.click('#eq-xlsx');
    const file = await dl;
    assert.match(file.suggestedFilename(), /^Equipos-.+-\d{4}-\d\d-\d\d\.xlsx$/);
    const zip = readStoreZip(await readFile(await file.path()));
    for (const part of ['[Content_Types].xml', 'xl/workbook.xml', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']) assert.ok(zip.has(part), part);
    assert.match(zip.get('xl/workbook.xml'), /name="Equipos"[\s\S]*name="Resumen"[\s\S]*name="Por carpeta"/);
    const s1 = zip.get('xl/worksheets/sheet1.xml');
    assert.equal((s1.match(/<row /g) || []).length, 3, 'una fila por elemento más la cabecera');
    assert.ok(!s1.includes('TG-1'), 'los tableros van en su propio Excel');
    for (const t of ['Categoría', 'Subcarpeta', 'Estación 03', 'Estación 02', 'Ventilación', 'Instalado', 'M-01 Ventilación']) assert.ok(s1.includes(t), t);
    // Una columna por estado con Sí/No (nº 197): UMA-01 instalado, VE-1 pendiente
    const cellsOf = (row) => [...s1.matchAll(new RegExp(`<c r="[A-Z]+${row}"[^>]*>([\\s\\S]*?)</c>`, 'g'))].map((m) => m[1].replace(/<[^>]+>/g, ''));
    const head = cellsOf(1);
    const col = (label) => head.indexOf(label);
    for (const l of ['Pendiente', 'Instalado', 'Probado', 'En marcha']) assert.ok(col(l) > 2, `columna ${l}`);
    const rows = [cellsOf(2), cellsOf(3)];
    const uma = rows.find((r) => r[0] === 'UMA-01');
    const tg = rows.find((r) => r[0] === 'VE-1');
    assert.deepEqual([uma[col('Pendiente')], uma[col('Instalado')], uma[col('Probado')]], ['No', 'Sí', 'No']);
    assert.deepEqual([tg[col('Pendiente')], tg[col('Instalado')]], ['Sí', 'No']);
    assert.ok(s1.includes('UMA oficinas &amp; sala &lt;1&gt;') && s1.includes('Línea 1\nLínea 2 &quot;ñ&quot;'), 'textos escapados');
    assert.match(s1, /<pane ySplit="1"[^>]*state="frozen"/);
    assert.match(zip.get('xl/worksheets/sheet2.xml'), /Equipo[\s\S]*TOTAL[\s\S]*<v>2<\/v>/);
    // Excel de Tableros (nº 200): archivo y hoja propios
    await page.goto(`${server.url}#/p/${pid}/boards`);
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    const dl2 = page.waitForEvent('download');
    await page.click('#eq-xlsx');
    const file2 = await dl2;
    assert.match(file2.suggestedFilename(), /^Tableros-.+\.xlsx$/);
    const zip2 = readStoreZip(await readFile(await file2.path()));
    assert.match(zip2.get('xl/workbook.xml'), /name="Tableros"/);
    assert.ok(zip2.get('xl/worksheets/sheet1.xml').includes('TG-1') && !zip2.get('xl/worksheets/sheet1.xml').includes('UMA-01'));
    await expectNoErrors(page, errors);
    await context.close();
  });
}

function zipBytes(buf) {
  const out = new Map();
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    const crc = buf.readUInt32LE(p + 16), size = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28), off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    out.set(name, { data: buf.subarray(start, start + size), crc });
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return out;
}

for (const desktop of [false, true]) {
  test(`equipos (${desktop ? 'PC' : 'teléfono'}): descargar las fotos en carpetas por carpeta, categoría y elemento (nº 174)`, async () => {
    const { crc32 } = await import('node:zlib');
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await addPlans(page, pid);
    // UMA-01 en la Estación 02 y en la Estación 03 (dos equipos); uno añadido a mano con «/» en el código y sin plano
    await page.evaluate(async (p) => {
      const { db, saveFile } = await import('/js/core/db.js');
      const { saveEquip } = await import('/js/plans/equipment.js');
      await db.put('sheets', { ...(await db.get('sheets', 'eq-1')), folder: 'Estación 02/Ventilación' });
      await db.put('sheets', { ...(await db.get('sheets', 'eq-2')), folder: 'Estación 03/Ventilación' });
      const img = (t) => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new TextEncoder().encode(t)])], { type: 'image/jpeg' });
      const a = await saveFile(p, img('foto A'), 'a.jpg');
      const b = await saveFile(p, img('foto B'), 'b.jpg');
      const v = await saveFile(p, new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 7])], { type: 'video/webm' }), 'v.webm');
      const c = await saveFile(p, img('foto C'), 'c.jpg');
      const d = await saveFile(p, img('foto D'), 'd.jpg');
      await saveEquip(p, 'UMA-1', { display: 'UMA-01', cat: 'Equipo', scope: 'Estación 02/Ventilación', photoIds: [a.id ?? a, b.id ?? b, v.id ?? v] });
      await saveEquip(p, 'UMA-1', { display: 'UMA-01', cat: 'Equipo', scope: 'Estación 03/Ventilación', photoIds: [c.id ?? c] });
      await saveEquip(p, 'CHL-9/A', { display: 'CHL-9/A', cat: 'Equipo', manual: true, photoIds: [d.id ?? d] });
    }, pid);
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    // El botón cabe en la pantalla
    const box = await page.locator('#eq-photos').boundingBox();
    const vw = page.viewportSize().width;
    assert.ok(box && box.x >= 0 && box.x + box.width <= vw, 'botón Fotos visible');
    const dl = page.waitForEvent('download');
    await page.click('#eq-photos');
    const file = await dl;
    assert.match(file.suggestedFilename(), /^Fotos-equipos-.+-\d{4}-\d\d-\d\d\.zip$/);
    const zip = zipBytes(await readFile(await file.path()));
    assert.deepEqual([...zip.keys()].sort(), [
      'Estación 02/Ventilación/Equipos/UMA-01/UMA-01_01.jpg',
      'Estación 02/Ventilación/Equipos/UMA-01/UMA-01_02.jpg',
      'Estación 02/Ventilación/Equipos/UMA-01/UMA-01_03.webm',
      'Estación 03/Ventilación/Equipos/UMA-01/UMA-01_01.jpg',
      'Sin carpeta/Equipos/CHL-9-A/CHL-9-A_01.jpg',
    ]);
    const c = zip.get('Estación 03/Ventilación/Equipos/UMA-01/UMA-01_01.jpg');
    assert.equal(c.data.subarray(4).toString(), 'foto C', 'cada equipo con sus fotos');
    for (const [name, e] of zip) assert.equal(crc32(e.data), e.crc, `CRC de ${name}`);
    // Con una carpeta elegida, solo las de esa carpeta
    await page.click('[data-folder-menu]');
    await page.waitForSelector('.eqf-menu');
    await page.locator('.eqf-item', { has: page.locator('.eqf-name', { hasText: /^Estación 03$/ }) }).click();
    await page.waitForSelector('.eqf-wrap', { state: 'detached' });
    const dl2 = page.waitForEvent('download');
    await page.click('#eq-photos');
    const file2 = await dl2;
    assert.match(file2.suggestedFilename(), /^Fotos-equipos-.+-Estacion-03-\d{4}-\d\d-\d\d\.zip$/);
    assert.deepEqual([...zipBytes(await readFile(await file2.path())).keys()], ['Estación 03/Ventilación/Equipos/UMA-01/UMA-01_01.jpg']);
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`equipos (${desktop ? 'PC' : 'teléfono'}): el visor de fotos permite descargar y anotar la foto (nº 178)`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await page.evaluate(async (p) => {
      const { saveFile } = await import('/js/core/db.js');
      const { saveEquip } = await import('/js/plans/equipment.js');
      const c = new OffscreenCanvas(400, 300);
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, 400, 300);
      const f = await saveFile(p, await c.convertToBlob({ type: 'image/jpeg' }), 'foto.jpg');
      await saveEquip(p, 'UI-2.02/1', { display: 'UI-2.02/1', manual: true, photoIds: [f.id ?? f] });
    }, pid);
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    await rowOf(page, 'UI-2.02/1').click();
    await page.click('#eq-detail [data-photo]');
    // Sin anotaciones: «Descargar» (original) y «Anotar foto»
    await page.waitForSelector('[data-pv-dl=original]');
    assert.equal(await page.locator('[data-pv-dl=marked]').count(), 0);
    let dl = page.waitForEvent('download');
    await page.click('[data-pv-dl=original]');
    assert.equal((await dl).suggestedFilename(), 'UI-2-02-1_01.jpg');
    // Anotar: un trazo y «Listo» → el visor vuelve con la foto anotada
    await page.click('[data-pv-annotate]');
    await page.waitForSelector('.photo-editor #pe-area .photo-stage-img');
    await settle(page);
    const r = await page.locator('#pe-area').boundingBox();
    await page.mouse.move(r.x + r.width * 0.3, r.y + r.height * 0.4);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(r.x + r.width * (0.3 + i * 0.04), r.y + r.height * 0.5, { steps: 2 });
    await page.mouse.up();
    await page.click('#pe-done');
    await page.waitForSelector('.photo-editor', { state: 'detached' });
    await page.waitForSelector('[data-pv-dl=marked]');
    const ann = await page.evaluate(async (p) => {
      const { db } = await import('/js/core/db.js');
      return (await db.byProject('markups', p)).filter((m) => String(m.sheetId).startsWith('photo:')).length;
    }, pid);
    assert.ok(ann >= 1, 'anotación guardada');
    // Descargar con anotaciones: JPEG del mismo tamaño con el trazo encima (ya no es todo blanco)
    dl = page.waitForEvent('download');
    await page.click('[data-pv-dl=marked]');
    const file = await dl;
    assert.equal(file.suggestedFilename(), 'UI-2-02-1_01_anotada.jpg');
    const bytes = await readFile(await file.path());
    const info = await page.evaluate(async (b64) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob());
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      const g = c.getContext('2d');
      g.drawImage(bmp, 0, 0);
      const d = g.getImageData(0, 0, bmp.width, bmp.height).data;
      let dark = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 600) dark++;
      return { w: bmp.width, h: bmp.height, dark };
    }, bytes.toString('base64'));
    assert.deepEqual([info.w, info.h], [400, 300]);
    assert.ok(info.dark > 50, `trazo dibujado en la foto (${info.dark} px)`);
    // El original sigue sin anotaciones
    dl = page.waitForEvent('download');
    await page.click('[data-pv-dl=original]');
    assert.equal((await dl).suggestedFilename(), 'UI-2-02-1_01.jpg');
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`equipos (${desktop ? 'PC' : 'teléfono'}): en el visor de fotos se pasa de foto deslizando${desktop ? ', con las flechas y con el teclado' : ''} (nº 193)`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await page.evaluate(async (p) => {
      const { saveFile } = await import('/js/core/db.js');
      const { saveEquip } = await import('/js/plans/equipment.js');
      const ids = [];
      for (const color of ['#ff0000', '#00ff00', '#0000ff']) {
        const c = new OffscreenCanvas(400, 300);
        const g = c.getContext('2d');
        g.fillStyle = color;
        g.fillRect(0, 0, 400, 300);
        const f = await saveFile(p, await c.convertToBlob({ type: 'image/jpeg' }), 'foto.jpg');
        ids.push(f.id ?? f);
      }
      await saveEquip(p, 'UMA-03', { display: 'UMA-03', manual: true, photoIds: ids });
    }, pid);
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    await rowOf(page, 'UMA-03').click();
    await page.locator('#eq-detail [data-photo]').first().click();
    const title = () => page.locator('.modal-head h2').last().innerText();
    const at = async (n) => {
      await page.waitForFunction((n) => /foto \d+ de 3/.test(document.querySelector('#modal-root > :last-child .modal-head h2')?.textContent || '')
        && document.querySelector('#modal-root > :last-child .modal-head h2').textContent.includes(`foto ${n} de 3`), n);
      await page.waitForSelector('#eq-pv .photo-stage-img');
      assert.equal(await page.locator('.pv-dots span.on').count(), 1);
      assert.equal(await page.locator('.pv-dots span').nth(n - 1).getAttribute('class'), 'on');
    };
    await at(1);
    assert.match(await title(), /UMA-03 · foto 1 de 3/);
    assert.ok(await page.locator('.pv-nav.prev').isDisabled(), 'en la primera, ‹ apagada');
    const box = await page.locator('#eq-pv').boundingBox();
    const y = box.y + box.height / 2;
    const swipe = async (fromX, toX) => {
      if (desktop) {
        await page.mouse.move(fromX, y);
        await page.mouse.down();
        for (let k = 1; k <= 6; k++) await page.mouse.move(fromX + ((toX - fromX) * k) / 6, y);
        await page.mouse.up();
      } else {
        const cdp = await context.newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: fromX, y }] });
        for (let k = 1; k <= 6; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: fromX + ((toX - fromX) * k) / 6, y }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.detach();
      }
    };
    // Deslizar hacia la izquierda = siguiente; hacia la derecha = anterior
    await swipe(box.x + box.width * 0.8, box.x + box.width * 0.2);
    await at(2);
    await swipe(box.x + box.width * 0.8, box.x + box.width * 0.2);
    await at(3);
    assert.ok(await page.locator('.pv-nav.next').isDisabled(), 'en la última, › apagada');
    await swipe(box.x + box.width * 0.8, box.x + box.width * 0.2);
    await page.waitForTimeout(300);
    await at(3);
    await swipe(box.x + box.width * 0.2, box.x + box.width * 0.8);
    await at(2);
    if (desktop) {
      await page.click('.pv-nav.prev');
      await at(1);
      await page.keyboard.press('ArrowRight');
      await at(2);
      await page.keyboard.press('ArrowLeft');
      await at(1);
      await page.click('.pv-nav.next');
      await at(2);
    }
    // La descarga es la de la foto que se ve
    const dl = page.waitForEvent('download');
    await page.click('[data-pv-dl=original]');
    assert.equal((await dl).suggestedFilename(), 'UMA-03_02.jpg');
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`equipos (${desktop ? 'PC' : 'teléfono'}): el mismo nombre en dos estaciones nunca se mezcla (nº 182)`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await addPlans(page, pid);
    // Un documento de antes, mezclado: UMA-01 de la Estación 02 con un punto también en un plano de la Estación 03
    await page.evaluate(async (p) => {
      const { saveEquip } = await import('/js/plans/equipment.js');
      await saveEquip(p, 'UMA-1', { display: 'UMA-01', cat: 'Equipo', scope: 'Estación 02/Ventilación', status: 'running', notes: 'Serie 123',
        pins: [{ sheetId: 'eq-1', x: 0.5, y: 0.5 }, { sheetId: 'eq-2', x: 0.4, y: 0.4 }] });
    }, pid);
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    // Se separa: cada estación con su UMA-01; la de la Estación 03 empieza pendiente y sin notas
    await until(page, (p) => import('/js/core/db.js').then((m) => m.db.byProject('equipment', p)).then((l) => l.length === 2), pid);
    const docs = await equipDocs(page, pid);
    const e2 = docs.find((d) => d.scope === 'Estación 02/Ventilación');
    const e3 = docs.find((d) => d.scope === 'Estación 03/Ventilación');
    assert.deepEqual(e2.pins.map((x) => x.sheetId), ['eq-1']);
    assert.equal(e2.status, 'running');
    assert.equal(e2.notes, 'Serie 123');
    assert.deepEqual(e3.pins.map((x) => x.sheetId), ['eq-2']);
    assert.equal(e3.status, 'pending');
    assert.equal(e3.notes, '');
    assert.equal(e3.display, 'UMA-01');
    assert.equal(await rowOf(page, 'UMA-01').count(), 2);
    assert.deepEqual(await page.locator('.eq-group-folder').allInnerTexts(), ['Estación 02 › Ventilación', 'Estación 03 › Ventilación']);

    // «Ubicar en un plano» solo ofrece los planos de su carpeta
    await page.locator('.eq-group[data-scope="Estación 02/Ventilación"] .eq-row').click();
    await page.waitForSelector('.modal [data-pin-add]');
    await page.click('.modal [data-pin-add]');
    await page.waitForSelector('.modal .eq-pick-item');
    assert.deepEqual(await page.locator('.modal .eq-pick-item').allInnerTexts(), ['M-01 Ventilación']);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.modal', { state: 'detached' });
    await settle(page);

    // «Añadir» desde la lista: se elige la carpeta. UMA-01 en la Estación 03 ya existe; UMA-02 se crea en ella
    await page.click('#eq-add');
    await page.waitForSelector('.modal [name=folder]');
    await page.selectOption('.modal [name=folder]', 'Estación 03/Ventilación');
    await page.fill('.modal [name=code]', 'uma 01');
    await page.click('.modal [type=submit]');
    await page.waitForSelector('.modal [name=code].invalid');
    await page.fill('.modal [name=code]', 'UMA-02');
    await page.waitForTimeout(600); // las ventanas ignoran un segundo envío en < 0,5 s (doble toque)
    await page.click('.modal [type=submit]');
    await page.waitForSelector('.modal', { state: 'detached' });
    await until(page, (p) => import('/js/core/db.js').then((m) => m.db.byProject('equipment', p)).then((l) => l.some((d) => d.display === 'UMA-02' && d.scope === 'Estación 03/Ventilación')), pid);

    // En el plano de la Estación 03 solo salen los suyos; repetir un nombre de la misma carpeta avisa antes de juntarlos
    await openPlan(page, pid, 'eq-2');
    await page.waitForSelector('#equip-links .equip-pin b:text-is("UMA-01")');
    assert.equal(await page.locator('#equip-links .equip-pin').count(), 1);
    await page.click('#equip-btn');
    await page.locator('#equip-menu [data-equip-cat]', { hasText: 'Equipo' }).click();
    await page.waitForSelector('#hint:not(.hidden)');
    const box = await page.locator('#stage img').boundingBox();
    await tap(page, desktop, box.x + box.width * 0.7, box.y + box.height * 0.7);
    await page.waitForSelector('.modal [name=code]');
    await page.fill('.modal [name=code]', 'UMA-02');
    await page.click('.modal [type=submit]');
    await page.waitForSelector('.modal .eq-same:not(.hidden)');
    assert.match(await page.locator('.modal .eq-same').innerText(), /Ya hay «UMA-02» en Estación 03 › Ventilación/);
    assert.equal((await page.locator('.modal [type=submit]').innerText()).trim(), 'Ubicar aquí');
    await page.waitForTimeout(600);
    await page.click('.modal [type=submit]');
    await page.waitForSelector('.modal', { state: 'detached' });
    await page.waitForSelector('#equip-links .equip-pin b:text-is("UMA-02")');
    const all = await equipDocs(page, pid);
    assert.equal(all.length, 3, 'no se creó otro');
    assert.deepEqual(all.find((d) => d.display === 'UMA-02').pins.map((x) => x.sheetId), ['eq-2']);
    // El de la Estación 02 sigue igual
    assert.equal(all.find((d) => d.scope === 'Estación 02/Ventilación').status, 'running');
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`equipos (${desktop ? 'PC' : 'teléfono'}): la etiqueta del plano tiene el color de su estado y los estados se configuran (nº 194)`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await addPlans(page, pid);
    await openPlan(page, pid, 'eq-1');
    await addOnPlan(page, desktop, { cat: 'Equipo', name: 'VE-TOP', fx: 0.4, fy: 0.5 });
    const pinColor = () => page.locator('#equip-links .equip-pin b').evaluate((b) => getComputedStyle(b).backgroundColor);
    assert.equal(await pinColor(), 'rgb(148, 163, 184)', 'Pendiente = gris');
    // Cambiar el estado desde la ficha (tocando la etiqueta): la etiqueta cambia de color
    await page.waitForSelector('.toast', { state: 'detached', timeout: 10000 }).catch(() => {});
    const tag = await page.locator('#equip-links .equip-pin b').boundingBox();
    await tap(page, desktop, tag.x + tag.width / 2, tag.y + tag.height / 2);
    await page.waitForSelector('.modal [data-set="tested"]');
    await page.click('.modal [data-set="tested"]');
    await until(page, async () => (await import('/js/core/db.js')).db.all('equipment').then((d) => d.some((x) => x.status === 'tested')));
    await page.keyboard.press('Escape');
    await page.waitForSelector('.modal', { state: 'detached' });
    await until(page, () => getComputedStyle(document.querySelector('#equip-links .equip-pin b')).backgroundColor === 'rgb(245, 158, 11)');

    // Equipos › Estados: renombrar «Probado» y cambiarle el color; añadir uno
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await page.click('#eq-states');
    await page.waitForSelector('.modal .eq-status-row');
    assert.equal(await page.locator('.modal .eq-status-row').count(), 4);
    const row = page.locator('.modal .eq-status-row').nth(2);
    await row.locator('[data-label]').fill('Probado OK');
    await row.locator('[data-label]').press('Enter');
    await row.locator('[data-color]').evaluate((i) => {
      i.value = '#7c3aed';
      i.dispatchEvent(new Event('input', { bubbles: true }));
      i.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.click('.modal [data-add]');
    assert.equal(await page.locator('.modal .eq-status-row').count(), 5);
    await page.locator('.modal .eq-status-row').nth(4).locator('[data-label]').fill('Observado');
    await page.click('.modal [type=submit]');
    await page.waitForSelector('.modal', { state: 'detached' });
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('obraplan.equipStatus')));
    assert.deepEqual(saved.map((s) => s.label), ['Pendiente', 'Instalado', 'Probado OK', 'En marcha', 'Observado']);
    assert.equal(saved[2].color, '#7c3aed');
    // Desplegable de estados con los nombres nuevos (nº 221; antes una fila de botones)
    await openStatusMenu(page);
    assert.match(await page.locator('.eqf-menu').innerText(), /Probado OK[\s\S]*Observado/);
    // Porcentaje de los elementos en cada estado (nº 195): 1 de 1 → 100 %, el resto 0 %
    assert.equal(await page.locator('.eqs-item[data-status]:not([data-status=""]) .eq-pct').count(), 5);
    assert.equal((await page.locator('.eqs-item', { hasText: 'Probado OK' }).locator('.eq-pct').innerText()).replace(/\s/g, ''), '(100%)');
    assert.equal((await page.locator('.eqs-item', { hasText: 'Pendiente' }).locator('.eq-pct').innerText()).replace(/\s/g, ''), '(0%)');
    const [fs, ps] = await page.locator('.eqs-item', { hasText: 'Probado OK' }).evaluate((b) => [b, b.querySelector('.eq-pct')].map((e) => parseFloat(getComputedStyle(e).fontSize)));
    assert.ok(ps < fs, `más pequeño: ${ps} < ${fs}`);
    // Cada estado lleva su color
    assert.equal(await page.locator('.eqs-item', { hasText: 'Probado OK' }).locator('.eq-dot').evaluate((d) => getComputedStyle(d).backgroundColor), 'rgb(124, 58, 237)');
    await closeStatusMenu(page);
    assert.match(await rowOf(page, 'VE-TOP').innerText(), /Probado OK/);

    // En el plano la etiqueta toma el color nuevo (texto blanco sobre violeta)
    await openPlan(page, pid, 'eq-1');
    await until(page, () => getComputedStyle(document.querySelector('#equip-links .equip-pin b')).backgroundColor === 'rgb(124, 58, 237)');
    assert.equal(await page.locator('#equip-links .equip-pin b').evaluate((b) => getComputedStyle(b).color), 'rgb(255, 255, 255)');

    // Quitar el estado en uso: pide confirmación y el elemento se ve como el primero (Pendiente), sin borrar su estado
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await page.click('#eq-states');
    await page.waitForSelector('.modal .eq-status-row');
    await page.locator('.modal .eq-status-row').nth(2).locator('[data-remove]').click();
    await page.waitForSelector('.modal:has-text("¿Quitar el estado «Probado OK»?")');
    await page.locator('.modal-backdrop:last-of-type .modal-foot .btn-primary, .modal-backdrop:last-of-type .modal-foot .btn-danger').last().click();
    await until(page, () => document.querySelectorAll('.modal .eq-status-row').length === 4);
    await page.click('.modal [type=submit]');
    await page.waitForSelector('.modal', { state: 'detached' });
    assert.match(await rowOf(page, 'VE-TOP').innerText(), /Pendiente/);
    assert.equal((await equipDocs(page, pid))[0].status, 'tested', 'el dato se conserva');
    // «Volver a los de siempre» lo recupera
    await page.click('#eq-states');
    await page.click('.modal [data-reset]');
    await page.click('.modal [type=submit]');
    await page.waitForSelector('.modal', { state: 'detached' });
    assert.match(await rowOf(page, 'VE-TOP').innerText(), /Probado/);
    // Viaja con las preferencias (copias y cuenta)
    assert.ok(await page.evaluate(async () => 'equipStatus' in ((await (await import('/js/core/prefs.js')).exportPrefs()).local || {})));
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`equipos (${desktop ? 'PC' : 'teléfono'}): cada estado se marca por separado (nº 196)`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await addPlans(page, pid);
    await page.evaluate(async (p) => {
      const m = await import('/js/plans/equipment.js');
      m.setEquipStatuses([...m.DEFAULT_STATUS.slice(0, 2), { id: 'released', label: 'Liberado', color: '#0ea5e9' }, ...m.DEFAULT_STATUS.slice(2), { id: 'sat', label: 'Comisionado (SAT)', color: '#7c3aed' }]);
      await m.saveEquip(p, 'UMA-1', { display: 'UMA-01', cat: 'Equipo', scope: 'Estación 02/Ventilación', pins: [{ sheetId: 'eq-1', x: 0.5, y: 0.5 }] });
      await m.saveEquip(p, 'UMA-2', { display: 'UMA-02', cat: 'Equipo', scope: 'Estación 02/Ventilación', status: 'installed', pins: [{ sheetId: 'eq-1', x: 0.3, y: 0.3 }] });
    }, pid);
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    // Un documento antiguo con un solo estado sigue contando en ese estado
    const filter = async (t) => {
      await openStatusMenu(page);
      const n = await page.locator('.eqs-item', { hasText: t }).locator('b').innerText();
      await closeStatusMenu(page);
      return n;
    };
    assert.equal(await filter('Instalado'), '1');
    assert.equal(await filter('Pendiente'), '1');

    await rowOf(page, 'UMA-01').click();
    await page.waitForSelector('.modal [data-set="tested"]');
    assert.equal(await page.locator('.modal [data-set="pending"]').getAttribute('aria-pressed'), 'true');
    await page.click('.modal [data-set="tested"]');
    await page.click('.modal [data-set="sat"]');
    const pressed = () => page.locator('.modal [data-set][aria-pressed=true]').evaluateAll((l) => l.map((b) => b.dataset.set));
    assert.deepEqual(await pressed(), ['tested', 'sat'], 'Probado y Comisionado sin Liberado ni Instalado');
    await until(page, (p) => import('/js/core/db.js').then((m) => m.db.byProject('equipment', p)).then((l) => {
      const d = l.find((x) => x.key === 'UMA-1');
      return d && JSON.stringify(d.marks) === '["tested","sat"]' && d.status === 'sat';
    }), pid);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.modal', { state: 'detached' });
    // Cada filtro cuenta lo marcado; la fila muestra los dos estados
    assert.equal(await filter('Probado'), '1');
    assert.equal(await filter('Comisionado'), '1');
    assert.equal(await filter('Liberado'), '0');
    assert.equal(await filter('Pendiente'), '0');
    assert.deepEqual(await rowOf(page, 'UMA-01').locator('.eq-pill').allInnerTexts(), ['Probado', 'Comisionado (SAT)']);
    await openStatusMenu(page);
    await page.click('.eqs-item[data-status="tested"]');
    await page.waitForSelector('.eqf-wrap', { state: 'detached' });
    assert.equal(await page.locator('.eq-row').count(), 1);
    assert.match(await page.locator('[data-status-menu]').innerText(), /Probado\s*1/, 'el botón muestra el estado elegido');
    await openStatusMenu(page);
    await page.click('.eqs-item[data-status=""]');
    await page.waitForSelector('.eqf-wrap', { state: 'detached' });

    // La etiqueta del plano usa el último estado marcado (Comisionado, violeta)
    await openPlan(page, pid, 'eq-1');
    await until(page, () => [...document.querySelectorAll('#equip-links .equip-pin b')].some((b) => getComputedStyle(b).backgroundColor === 'rgb(124, 58, 237)'));

    // «Pendiente» quita todas las marcas
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    await rowOf(page, 'UMA-01').click();
    await page.waitForSelector('.modal [data-set="pending"]');
    await page.click('.modal [data-set="pending"]');
    assert.deepEqual(await pressed(), ['pending']);
    await until(page, (p) => import('/js/core/db.js').then((m) => m.db.byProject('equipment', p)).then((l) => {
      const d = l.find((x) => x.key === 'UMA-1');
      return d && d.marks.length === 0 && d.status === 'pending';
    }), pid);
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`desplegables (${desktop ? 'PC' : 'teléfono'}): la categoría se elige en un menú de la app, no en el del sistema (nº 198)`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await addPlans(page, pid);
    await page.evaluate(async (p) => {
      const m = await import('/js/plans/equipment.js');
      m.setEquipCats(['Equipo', 'Válvula']);
      await m.saveEquip(p, 'VE-SER', { display: 'VE-SER', cat: 'Equipo', scope: 'Estación 02/Ventilación', pins: [{ sheetId: 'eq-1', x: 0.5, y: 0.5 }] });
    }, pid);
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    await rowOf(page, 'VE-SER').click();
    await page.waitForSelector('.modal #eq-cat');
    await page.waitForTimeout(400);
    // El <select> no recibe el puntero: el toque abre el menú propio
    assert.equal(await page.locator('#eq-cat').evaluate((s) => getComputedStyle(s).pointerEvents), 'none');
    const box = await page.locator('#eq-cat').boundingBox();
    await tap(page, desktop, box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForSelector('.sel-menu .sel-item');
    assert.deepEqual(await page.locator('.sel-menu .sel-name').allInnerTexts(), ['Equipo', 'Válvula', '＋ Nueva categoría…']);
    assert.match(await page.locator('.sel-menu .sel-item.current').innerText(), /Equipo/);
    const menu = await page.locator('.sel-menu').boundingBox();
    const vp = page.viewportSize();
    assert.ok(menu.x >= 0 && menu.x + menu.width <= vp.width && menu.y >= 0 && menu.y + menu.height <= vp.height, 'el menú cabe en la pantalla');
    await page.locator('.sel-menu .sel-item', { hasText: 'Válvula' }).click();
    await page.waitForSelector('.sel-wrap', { state: 'detached' });
    assert.equal(await page.locator('#eq-cat').inputValue(), 'Válvula');
    await until(page, (p) => import('/js/core/db.js').then((m) => m.db.byProject('equipment', p)).then((l) => l[0]?.cat === 'Válvula'), pid);
    assert.equal(await page.locator('.modal').count(), 1, 'la ficha sigue abierta');
    if (desktop) {
      // Teclado: Intro abre el menú, flechas y otra vez Intro eligen; Esc lo cierra sin cerrar la ficha
      await page.focus('#eq-cat');
      await page.keyboard.press('Enter');
      await page.waitForSelector('.sel-menu .sel-item');
      await page.waitForTimeout(100);
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('Enter');
      await page.waitForSelector('.sel-wrap', { state: 'detached' });
      assert.equal(await page.locator('#eq-cat').inputValue(), 'Equipo');
      await page.keyboard.press('Enter');
      await page.waitForSelector('.sel-menu .sel-item');
      await page.keyboard.press('Escape');
      await page.waitForSelector('.sel-wrap', { state: 'detached' });
      assert.equal(await page.locator('.modal').count(), 1);
    } else {
      // Atrás cierra el menú sin cerrar la ficha
      await tap(page, desktop, box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForSelector('.sel-menu .sel-item');
      await page.goBack();
      await page.waitForSelector('.sel-wrap', { state: 'detached' });
      assert.equal(await page.locator('.modal').count(), 1);
    }
    await expectNoErrors(page, errors);
    await context.close();
  });
}
