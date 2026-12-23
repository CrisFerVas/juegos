// Pasar de un plano a otro deslizando, sin paradas (nº 243).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serveApp, launch, newPhone, openApp, settle, expectNoErrors } from './helpers.mjs';

let server, browser;
before(async () => {
  server = await serveApp();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

/** Abre el tercer plano del proyecto de ejemplo; `at()` = nombre del plano en pantalla con su visor ya montado. */
async function open({ desktop = false } = {}) {
  const { page, context, errors } = await newPhone(browser, { desktop });
  await openApp(page, server.url);
  const { pid, sheets } = await page.evaluate(async () => {
    const { createDemoProject } = await import('/js/project/modeldemo.js');
    const { db } = await import('/js/core/db.js');
    const p = await createDemoProject();
    const list = (await db.byProject('sheets', p.id)).sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
    for (const s of list) {
      await db.put('markups', { id: `m-${s.id}`, projectId: p.id, sheetId: s.id, type: 'line', color: '#e11d48', width: 0.004, points: [[0.2, 0.5], [0.8, 0.5]], createdAt: 1, author: 'x' });
    }
    return { pid: p.id, sheets: list.map((s) => s.id) };
  });
  await page.goto(`${server.url}#/p/${pid}/plans/${sheets[2]}`);
  await page.waitForSelector('#stage img');
  await settle(page);
  // Los vecinos quedan preparados solos: vista ligera y anotaciones
  await page.waitForFunction(() => document.querySelectorAll('.sheet-peek > canvas').length === 2 && document.querySelectorAll('.sheet-peek .markups-saved > *').length >= 2, null, { timeout: 20000 });
  await page.evaluate(() => document.querySelectorAll('.tut-wrap').forEach((t) => t.remove()));
  const waitAt = (i) => page.waitForFunction((id) => location.hash.endsWith(id) && !document.documentElement.dataset.nav &&
    !document.querySelector('.stage.arriving') && !document.querySelector('#stage').style.translate, sheets[i], { timeout: 8000 });
  const cdp = desktop ? null : await context.newCDPSession(page);
  const touch = (type, ...pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const box = await page.locator('#canvas').boundingBox();
  const mid = { x: box.x + box.width / 2 - 20, y: box.y + box.height / 2 };
  const flick = async (dir) => {
    const x0 = mid.x + dir * 90;
    await touch('touchStart', [x0, mid.y]);
    for (let i = 1; i <= 5; i++) await touch('touchMove', [x0 - dir * i * 32, mid.y]);
    await touch('touchEnd');
  };
  return { page, context, errors, sheets, waitAt, touch, flick, mid, box };
}

test('deslizar planos: varios seguidos sin esperar cuentan todos, y lo que asoma pasa tal cual al visor', async () => {
  const { page, context, errors, waitAt, flick } = await open();
  try {
    // Se apunta si en algún momento el visor se queda sin plano a la vista (pantalla vacía entre uno y otro)
    await page.evaluate(() => {
      window.__blank = 0;
      window.__covered = 0;
      new MutationObserver(() => {
        const st = document.querySelector('#stage');
        if (!st) window.__blank++;
        else if (st.classList.contains('covered') && st.querySelector('.sheet-base')) window.__covered++;
      }).observe(document.getElementById('app'), { childList: true, subtree: true });
    });
    // El nombre es la misma pieza todo el rato y no se mueve: solo cambian las letras distintas (nº 244)
    await page.evaluate(() => {
      const chip = document.querySelector('#sheet-title-chip'), text = document.querySelector('#stc-name').firstChild;
      const left = chip.getBoundingClientRect().left;
      window.__plate = { moved: 0, same: () => chip.isConnected && document.querySelector('#stc-name').firstChild === text };
      const look = () => {
        if (chip.getBoundingClientRect().left !== left || chip.getAnimations().length) window.__plate.moved++;
        requestAnimationFrame(look);
      };
      look();
    });
    for (let i = 0; i < 3; i++) await flick(1); // antes, el segundo y el tercero se perdían
    await waitAt(5);
    for (let i = 0; i < 4; i++) await flick(-1);
    await waitAt(1);
    assert.deepEqual(await page.evaluate(() => [window.__plate.same(), window.__plate.moved]), [true, 0], 'el nombre se rehízo o se movió');
    assert.equal(await page.evaluate(() => window.__blank), 0, 'la pantalla se quedó vacía al cambiar de plano');
    assert.ok(await page.evaluate(() => window.__covered) > 0, 'el visor nuevo no empezó con la vista del carrusel');
    // Con el plano quieto queda la imagen completa y nada de lo provisional
    await page.waitForFunction(() => !document.querySelector('.stage > .stage-ghost, .stage.covered'), null, { timeout: 8000 });
    assert.equal(await page.locator('#stage > .markups .markups-saved > *').count(), 1);
    await expectNoErrors(page, errors);
  } finally {
    await context.close();
  }
});

test('deslizar planos: se coge en marcha, y un segundo dedo o girar el teléfono no lo dejan a medias', async () => {
  const { page, context, errors, waitAt, touch, flick, mid, box } = await open();
  try {
    // En marcha hacia el siguiente, se coge y se devuelve
    await flick(1);
    await touch('touchStart', [mid.x - 80, mid.y]);
    for (let i = 1; i <= 6; i++) await touch('touchMove', [mid.x - 80 + i * 30, mid.y]);
    await touch('touchEnd');
    await waitAt(2);
    assert.match(await page.locator('#stc-name').innerText(), /02/);
    // Con el dedo puesto no se cambia de visor aunque la fila ya haya llegado
    await flick(1);
    await touch('touchStart', [mid.x, mid.y]);
    await page.waitForTimeout(700);
    assert.equal(await page.evaluate(() => !!document.querySelector('#stage').style.translate), true, 'cambió de plano con el dedo puesto');
    await touch('touchEnd');
    await waitAt(3);
    // Segundo dedo a medio deslizar: vuelve a su sitio y se amplía
    await touch('touchStart', [mid.x, mid.y]);
    for (let i = 1; i <= 3; i++) await touch('touchMove', [mid.x - i * 15, mid.y]);
    await touch('touchStart', [mid.x - 45, mid.y], [mid.x + 60, mid.y]);
    await touch('touchMove', [mid.x - 90, mid.y], [mid.x + 110, mid.y]);
    await touch('touchEnd');
    await waitAt(3);
    const scale = () => page.locator('#stage').evaluate((el) => +/scale\(([\d.]+)/.exec(el.style.transform)[1]);
    const zoomed = await scale();
    await page.waitForFunction(() => !document.querySelector('.stage.covered'));
    assert.equal(await page.locator('#stage').evaluate((el) => el.classList.contains('still')), false, 'ampliado, la capa guardada se vería borrosa');
    assert.ok(zoomed * (await page.locator('#stage').evaluate((el) => el.offsetWidth)) > box.width, 'el pellizco no amplió');
    // Los vecinos de los lados no hacen desplazable el lienzo (los toques caerían en otro punto)
    assert.equal(await page.locator('#canvas').evaluate((c) => { c.scrollLeft = 200; return c.scrollLeft; }), 0);
    // Girar el teléfono: los vecinos se recolocan fuera de la pantalla
    await page.setViewportSize({ width: 839, height: 412 });
    await page.waitForFunction(() => {
      const c = document.querySelector('#canvas').getBoundingClientRect();
      return c.width > 600 && [...document.querySelectorAll('.sheet-peek')].every((el) => { const q = el.getBoundingClientRect(); return q.left >= c.right || q.right <= c.left; });
    });
    await expectNoErrors(page, errors);
  } finally {
    await context.close();
  }
});

test('deslizar planos en PC: las flechas se pueden repetir sin esperar', async () => {
  const { page, context, errors, waitAt } = await open({ desktop: true });
  try {
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
    await waitAt(6);
    for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowLeft');
    await waitAt(4);
    await page.click('#stc-next');
    await waitAt(5);
    await expectNoErrors(page, errors);
  } finally {
    await context.close();
  }
});

test('ampliar un plano: debajo de la imagen completa siempre hay otra ligera, sin huecos en blanco (nº 245)', async () => {
  const { page, context, errors, waitAt, touch, flick, mid } = await open();
  // Lo que se vería si el navegador soltara la imagen completa: ¿hay plano o un hueco blanco?
  const base = () => page.evaluate(() => {
    const img = document.querySelector('#stage > img'), c = img.previousElementSibling;
    if (!c?.matches('canvas.sheet-base') || getComputedStyle(c).visibility !== 'visible' || Math.abs(c.offsetWidth - img.offsetWidth) > 1) return 0;
    const t = Object.assign(document.createElement('canvas'), { width: 200, height: 140 }), g = t.getContext('2d');
    g.drawImage(c, 0, 0, 200, 140);
    const d = g.getImageData(0, 0, 200, 140).data;
    let ink = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] < 235) ink++;
    return ink;
  });
  const pinch = async () => {
    await touch('touchStart', [mid.x - 40, mid.y], [mid.x + 40, mid.y]);
    for (let i = 1; i <= 5; i++) await touch('touchMove', [mid.x - 40 - i * 20, mid.y], [mid.x + 40 + i * 20, mid.y]);
  };
  try {
    await page.waitForSelector('#stage > .sheet-base', { state: 'attached' });
    assert.ok(await base() > 100, 'abierto desde la lista');
    // Recién llegado deslizando y ampliando enseguida, con los dedos aún puestos
    await flick(1);
    await waitAt(3);
    await pinch();
    assert.ok(await base() > 100, 'durante el pellizco');
    assert.equal(await page.locator('#stage.covered').count(), 0, 'al ampliar hace falta la imagen completa');
    await touch('touchEnd');
    await page.waitForTimeout(500);
    assert.ok(await base() > 100, 'después de ampliar');
    await expectNoErrors(page, errors);
  } finally {
    await context.close();
  }
});
