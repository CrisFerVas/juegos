// Editor de fotos (nº 274): barra a la derecha, medida que escribe el usuario, mover, papelera y compartir.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors, until } from './helpers.mjs';

let server, browser;
before(async () => {
  server = await serveApp();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  server?.close();
});

const marks = (page) => page.evaluate(async () => {
  const { db } = await import('/js/core/db.js');
  return (await db.byProject('markups', window.__pid)).filter((m) => m.sheetId === `photo:${window.__file}`).map(({ type, text, color, points, width, fontSize }) => ({ type, text, color, points, width, fontSize }));
});
async function openEditor(page) {
  await page.evaluate(async (pid) => {
    const { saveFile } = await import('/js/core/db.js');
    const { openPhotoAnnotator } = await import('/js/media/photoeditor.js');
    const c = new OffscreenCanvas(1600, 1200), g = c.getContext('2d');
    g.fillStyle = '#c8c4bd';
    g.fillRect(0, 0, 1600, 1200);
    window.__file = await saveFile(pid, await c.convertToBlob({ type: 'image/jpeg' }), 'foto.jpg');
    window.__closed = false;
    openPhotoAnnotator({ project: { id: pid } }, window.__file).then(() => { window.__closed = true; });
  }, await page.evaluate(() => window.__pid));
  await page.waitForSelector('.photo-editor .photo-stage-img');
  await page.waitForTimeout(150);
}
/** Punto de la pantalla que corresponde a (x, y) de la foto (0-1). */
async function at(page, x, y) {
  const r = await page.locator('.photo-editor .photo-stage').boundingBox();
  return [r.x + r.width * x, r.y + r.height * y];
}
async function drag(page, from, to) {
  await page.mouse.move(...await at(page, ...from));
  await page.mouse.down();
  await page.mouse.move(...await at(page, ...to), { steps: 8 });
  await page.mouse.up();
}

for (const desktop of [false, true]) {
  const where = desktop ? 'PC' : 'teléfono';
  test(`fotos: medida con doble flecha que escribe el usuario, cambiarla, moverla y borrarla (nº 274, ${where})`, async () => {
    const phone = await newPhone(browser, { desktop });
    const { page, errors } = phone;
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await page.evaluate((id) => { window.__pid = id; }, pid);
    await openEditor(page);

    // La barra va a la derecha, entera dentro de la pantalla, y se pliega
    const vp = page.viewportSize();
    const rail = await page.locator('#pe-tools').boundingBox();
    const head = await page.locator('.pe-head').boundingBox();
    assert.ok(rail.x > vp.width * 0.75 && rail.x + rail.width <= vp.width && rail.y >= head.y + head.height && rail.y + rail.height <= vp.height, JSON.stringify(rail));
    await page.click('#pe-toggle');
    await page.waitForSelector('[data-tool=dim]', { state: 'hidden' });
    await page.click('#pe-toggle');

    // Medida: se marca de un punto a otro y después se escribe cuánto mide
    await page.click('.pe-rail [data-tool=dim]');
    await drag(page, [0.3, 0.2], [0.31, 0.8]);
    await page.waitForSelector('#dim-value');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'dim-value', 'lista para escribir');
    if (!desktop) {
      const box = await page.locator('.modal:has(#dim-value)').boundingBox();
      assert.ok(box.y + box.height < vp.height * 0.55, 'el teclado no tapa los botones');
    }
    await page.fill('#dim-value', '4.8 m');
    await page.press('#dim-value', 'Enter');
    await page.waitForSelector('#dim-value', { state: 'detached' });
    await until(page, async () => (await (await import('/js/core/db.js')).db.byProject('markups', window.__pid)).some((m) => m.type === 'dim' && m.text === '4.8 m'));
    const drawn = await page.evaluate(() => {
      const g = document.querySelector('.photo-editor .markups-saved [data-markup]');
      return { text: g.querySelector('text').textContent, turn: Number(g.querySelector('text').getAttribute('transform').match(/rotate\((-?[\d.]+)/)[1]), heads: g.querySelectorAll('path[fill]').length };
    });
    assert.equal(drawn.text, '4.8 m');
    assert.equal(drawn.heads, 2, 'punta en los dos extremos');
    assert.ok(drawn.turn < -80 && drawn.turn > -100, `el texto sigue a la flecha (${drawn.turn})`);

    // Tocarla con «Medida» puesta la cambia, sin dibujar otra; admite cualquier texto (nº 276)
    await page.mouse.click(...await at(page, 0.305, 0.65));
    await page.waitForSelector('#dim-value');
    assert.equal(await page.inputValue('#dim-value'), '4.8 m');
    await page.fill('#dim-value', 'Tubería 2" a 480 cm del piso');
    await page.click('.modal [type=submit]');
    await page.waitForSelector('#dim-value', { state: 'detached' });
    assert.deepEqual((await marks(page)).map((m) => m.text), ['Tubería 2" a 480 cm del piso']);

    // Mover: se arrastra sin mantener pulsado; el color elegido se le aplica
    await page.click('.pe-rail [data-tool=hand]');
    await drag(page, [0.305, 0.65], [0.505, 0.65]);
    await page.waitForSelector('#pe-edit:not(.hidden)');
    let [m] = await marks(page);
    assert.ok(Math.abs(m.points[0][0] - 0.5) < 0.02 && Math.abs(m.points[1][1] - 0.8) < 0.02, JSON.stringify(m.points));
    await page.click('[data-group-btn=style]');
    await page.click('.pe-rail [data-color="#16a34a"]');
    await until(page, async () => (await (await import('/js/core/db.js')).db.byProject('markups', window.__pid)).some((x) => x.type === 'dim' && x.color === '#16a34a'));

    // Con la medida elegida, los deslizadores cambian su grosor y su letra (nº 297)
    [m] = await marks(page);
    await page.click('[data-group-btn=style]');
    assert.deepEqual(await page.locator('.pe-rail [data-style]').evaluateAll((l) => l.map((i) => i.dataset.style)), ['width', 'letter']);
    for (const key of ['width', 'letter']) await page.locator(`.pe-rail [data-style=${key}]`).fill('190');
    await until(page, async ([w, fs]) => (await (await import('/js/core/db.js')).db.byProject('markups', window.__pid)).some((x) => x.type === 'dim' && x.width > w * 1.5 && x.fontSize > fs * 1.5), [m.width, m.fontSize]);
    await page.click('[data-group-btn=style]');

    // Papelera con algo elegido lo borra; deshacer lo devuelve; sin nada elegido, borra lo que se toque
    await page.click('#pe-del');
    await page.waitForFunction(() => !document.querySelector('.photo-editor .markups-saved [data-markup]'));
    await page.click('#pe-undo');
    await page.waitForSelector('.photo-editor .markups-saved [data-markup]', { state: 'attached' });
    await page.waitForTimeout(400);
    await page.click('#pe-del');
    await page.mouse.click(...await at(page, 0.505, 0.65));
    await page.waitForFunction(() => !document.querySelector('.photo-editor .markups-saved [data-markup]'));
    assert.equal((await marks(page)).length, 0);

    // Sin escribir nada queda solo la flecha, y se deshace de una vez
    await page.click('.pe-rail [data-tool=dim]');
    await drag(page, [0.2, 0.5], [0.6, 0.5]);
    await page.waitForSelector('#dim-value');
    await page.locator('.modal:has(#dim-value) .modal-foot [data-close]').click();
    await page.waitForSelector('#dim-value', { state: 'detached' });
    assert.deepEqual((await marks(page)).map((x) => [x.type, x.text || '']), [['dim', '']]);
    await page.waitForTimeout(400);
    await page.click('#pe-undo');
    await page.waitForFunction(() => !document.querySelector('.photo-editor .markups-saved [data-markup]'));

    // Grupos: la flecha despliega las formas; la elegida queda en el botón
    await page.click('[data-group-btn=shapes]');
    await page.click('.pe-rail .flyout [data-tool=rect]');
    await drag(page, [0.2, 0.3], [0.5, 0.6]);
    await until(page, async () => (await (await import('/js/core/db.js')).db.byProject('markups', window.__pid)).some((x) => x.type === 'rect' && x.sheetId === `photo:${window.__file}`));

    // Compartir: la foto con lo dibujado, como imagen
    await page.evaluate(() => {
      navigator.canShare = () => true;
      navigator.share = async (d) => { window.__shared = { type: d.files[0].type, name: d.files[0].name, size: d.files[0].size }; };
    });
    await page.click('#pe-share');
    await page.waitForFunction(() => window.__shared);
    const shared = await page.evaluate(() => window.__shared);
    assert.equal(shared.type, 'image/jpeg');
    assert.match(shared.name, /^[\w-]+\.jpg$/);
    assert.ok(shared.size > 5000);

    // La herramienta de las fotos no cambia la de los planos
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('obraplan.markup') || '{}').tool ?? null), null);
    await page.click('#pe-done');
    await page.waitForFunction(() => window.__closed);
    await page.waitForSelector('.photo-editor', { state: 'detached' });
    await expectNoErrors(page, errors);
  });
}

test('fotos: la barra de herramientas cabe en teléfonos pequeños y en horizontal, y no se queda con la papelera puesta (nº 274)', async () => {
  const phone = await newPhone(browser);
  const { page, errors } = phone;
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await page.evaluate((id) => { window.__pid = id; }, pid);
  await openEditor(page);
  for (const [width, height] of [[360, 640], [740, 360], [412, 839]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(200);
    for (const group of ['shapes', 'style']) {
      await page.click(`[data-group-btn=${group}]`);
      await page.waitForTimeout(200);
      for (const s of ['#pe-tools', `[data-group=${group}] .flyout`, '#pe-done', '#pe-share']) {
        const b = await page.locator(`.photo-editor ${s}`).boundingBox();
        assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= width && b.y + b.height <= height, `${s} en ${width}×${height}: ${JSON.stringify(b)}`);
      }
      await page.click(`[data-group-btn=${group}]`);
    }
  }
  await page.click('#pe-del');
  assert.equal(await page.locator('#pe-area').getAttribute('data-tool'), 'eraser');
  await page.click('#pe-done');
  await page.waitForSelector('.photo-editor', { state: 'detached' });
  await openEditor(page);
  assert.equal(await page.locator('#pe-area').getAttribute('data-tool'), 'pen');
  await expectNoErrors(page, errors);
});

for (const desktop of [false, true]) {
  test(`fotos: con la barra plegada no se anota, se mueve y amplía la foto (nº 275, ${desktop ? 'PC' : 'teléfono'})`, async () => {
    const phone = await newPhone(browser, { desktop });
    const { page, errors } = phone;
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await page.evaluate((id) => { window.__pid = id; }, pid);
    await openEditor(page);
    const count = async () => (await marks(page)).length;
    await page.click('.pe-rail [data-tool=dim]');
    await drag(page, [0.3, 0.3], [0.3, 0.7]);
    await page.waitForSelector('#dim-value');
    await page.press('#dim-value', 'Enter');
    await page.waitForSelector('#dim-value', { state: 'detached' });
    assert.equal(await count(), 1);
    const before = await marks(page);

    await page.click('#pe-toggle');
    assert.equal(await page.locator('#pe-tip').isVisible(), false, 'sin la ayuda de la medida');
    // Ni dibujar, ni volver a pedir la medida al tocarla, ni seleccionarla al mantener pulsado
    await drag(page, [0.5, 0.3], [0.7, 0.6]);
    await page.mouse.move(...await at(page, 0.3, 0.6));
    await page.mouse.down();
    await page.waitForTimeout(600);
    await page.mouse.up();
    assert.equal(await page.locator('#dim-value').count(), 0);
    assert.equal(await page.locator('.photo-editor .markups-sel > *').count(), 0);
    // Doble toque: amplía; después se arrastra la foto y otro doble toque la muestra entera
    await page.waitForTimeout(400);
    const p = await at(page, 0.5, 0.5);
    await page.mouse.dblclick(...p);
    await page.waitForFunction(() => document.querySelector('.photo-editor').classList.contains('zoomed'));
    const a = await page.locator('.photo-editor .photo-stage').boundingBox();
    await page.mouse.move(...p);
    await page.mouse.down();
    await page.mouse.move(p[0] - 60, p[1], { steps: 6 });
    await page.mouse.up();
    const b = await page.locator('.photo-editor .photo-stage').boundingBox();
    assert.ok(Math.abs(b.x - (a.x - 60)) < 3, `la foto sigue al dedo ${a.x} → ${b.x}`);
    await page.waitForTimeout(400);
    await page.mouse.dblclick(...p);
    await page.waitForFunction(() => !document.querySelector('.photo-editor').classList.contains('zoomed'));
    if (!desktop) {
      // Pellizco: al levantar un dedo, el otro sigue moviendo la foto
      const cdp = await page.context().newCDPSession(page);
      const touch = (type, ...pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
      const [x, y] = p;
      await touch('touchStart', [x - 30, y]);
      await touch('touchStart', [x - 30, y], [x + 30, y]);
      for (let i = 1; i <= 6; i++) await touch('touchMove', [x - 30 - i * 10, y], [x + 30 + i * 10, y]);
      await touch('touchEnd', [x - 90, y]);
      const c = await page.locator('.photo-editor .photo-stage').boundingBox();
      // (en CDP, «touchEnd» levanta el punto que se le da: queda el dedo 1)
      for (let i = 1; i <= 5; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 90 - i * 8, y, id: 1 }] });
      await touch('touchEnd');
      const d = await page.locator('.photo-editor .photo-stage').boundingBox();
      assert.ok(Math.abs(d.x - c.x + 40) < 3, `sigue con un dedo ${c.x} → ${d.x}`);
      await page.click('#pe-zfit');
    }
    assert.deepEqual(await marks(page), before, 'nada cambió');

    // Al desplegarla vuelve la herramienta que había
    await page.click('#pe-toggle');
    assert.equal(await page.locator('#pe-area').getAttribute('data-tool'), 'dim');
    await drag(page, [0.6, 0.3], [0.6, 0.7]);
    await page.waitForSelector('#dim-value');
    assert.equal(await count(), 2);
    await expectNoErrors(page, errors);
  });
}

test('fotos: una descripción larga va en varios renglones y no se sale de la foto (nº 276)', async () => {
  const { page, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await page.evaluate((id) => { window.__pid = id; }, pid);
  await openEditor(page);
  await page.click('.pe-rail [data-tool=dim]');
  const text = 'Distancia entre el tablero eléctrico y el ducto de extracción, falta colocar soporte y pintar <b>';
  const spots = [[[0.05, 0.3], [0.05, 0.7]], [[0.25, 0.97], [0.6, 0.97]], [[0.3, 0.3], [0.6, 0.6]]];
  for (const [i, [a, b]] of spots.entries()) {
    await drag(page, a, b);
    await page.waitForSelector('#dim-value');
    await page.fill('#dim-value', text);
    await page.press('#dim-value', 'Enter');
    await page.waitForSelector('#dim-value', { state: 'detached' });
    await page.waitForFunction((n) => document.querySelectorAll('.photo-editor .markups-saved text').length === n, i + 1);
  }
  const out = await page.evaluate(() => {
    const s = document.querySelector('.photo-editor .photo-stage').getBoundingClientRect();
    return [...document.querySelectorAll('.photo-editor .markups-saved text')].map((t) => {
      const r = t.getBoundingClientRect();
      return { lines: t.children.length, over: Math.max(s.left - r.left, r.right - s.right, s.top - r.top, r.bottom - s.bottom), words: [...t.children].map((x) => x.textContent).join(' ') };
    });
  });
  assert.equal(out[0].words, text);
  for (const o of out) assert.ok(o.lines > 1 && o.over < 4, JSON.stringify(out));
  await expectNoErrors(page, errors);
});
