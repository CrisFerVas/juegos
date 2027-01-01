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

test('alejar: solo un poco menos que el plano entero, centrado y fijo, y sin montarse con el vecino al deslizar (nº 263)', async () => {
  const { page, context, errors, touch, mid, box } = await open();
  try {
    const at = () => page.evaluate(() => {
      const s = document.querySelector('#stage').getBoundingClientRect(), c = document.querySelector('#canvas').getBoundingClientRect();
      const peeks = [...document.querySelectorAll('.sheet-peek')].map((p) => p.getBoundingClientRect());
      return {
        fill: Math.max(s.width / c.width, s.height / c.height),
        offX: Math.abs(s.x + s.width / 2 - c.x - c.width / 2), offY: Math.abs(s.y + s.height / 2 - c.y - c.height / 2),
        overlap: peeks.some((p) => p.left < s.right && p.right > s.left),
      };
    });
    // Pellizco muy cerrado que además arrastra el plano hacia arriba y a un lado
    await touch('touchStart', [mid.x - 140, mid.y], [mid.x + 140, mid.y]);
    for (let i = 1; i <= 12; i++) await touch('touchMove', [mid.x - 140 + i * 11 - i * 4, mid.y - i * 12], [mid.x + 140 - i * 11 - i * 4, mid.y - i * 12]);
    await touch('touchEnd');
    await page.waitForTimeout(250);
    let r = await at();
    assert.ok(r.fill > 0.79 && r.fill < 0.83, `tamaño al alejar: ${JSON.stringify(r)}`);
    assert.ok(r.offX < 1 && r.offY < 1, `descolocado: ${JSON.stringify(r)}`);
    // Arrastrar en vertical no lo mueve
    await touch('touchStart', [mid.x, mid.y]);
    for (let i = 1; i <= 8; i++) await touch('touchMove', [mid.x, mid.y + i * 20]);
    await page.waitForTimeout(60);
    assert.ok((await at()).offY < 1, 'se movió en vertical');
    await touch('touchEnd');
    await page.waitForTimeout(400);
    // A medio deslizar, el vecino asoma al lado, no encima
    await touch('touchStart', [mid.x + 100, mid.y]);
    for (let i = 1; i <= 8; i++) await touch('touchMove', [mid.x + 100 - i * 20, mid.y + i * 2]);
    await page.waitForTimeout(60);
    r = await at();
    assert.ok(!r.overlap && r.offX > 100 && r.offY < 1, `al deslizar: ${JSON.stringify(r)}`);
    await touch('touchMove', [mid.x + 95, mid.y]);
    await touch('touchCancel');
    await page.waitForTimeout(600);
    // Ampliado se mueve en los dos ejes, sin poder perderlo de vista
    await touch('touchStart', [mid.x - 20, mid.y], [mid.x + 20, mid.y]);
    for (let i = 1; i <= 15; i++) await touch('touchMove', [mid.x - 20 - i * 10, mid.y], [mid.x + 20 + i * 10, mid.y]);
    await touch('touchEnd');
    for (let n = 0; n < 6; n++) {
      await touch('touchStart', [mid.x - 100, mid.y - 200]);
      for (let i = 1; i <= 8; i++) await touch('touchMove', [mid.x - 100 + i * 30, mid.y - 200 + i * 50]);
      await touch('touchEnd');
    }
    await page.waitForTimeout(100);
    const s = await page.locator('#stage').boundingBox();
    assert.ok(s.x > box.x + 50 && s.x <= box.x + box.width / 2 + 1, `borde izquierdo en ${s.x}`);
    assert.ok(s.y > box.y + 50 && s.y <= box.y + box.height / 2 + 1, `borde superior en ${s.y}`);
    await expectNoErrors(page, errors);
  } finally {
    await context.close();
  }
});

test('girar el teléfono con el plano entero: se ajusta al nuevo tamaño (nº 263); en PC la rueda y los botones respetan el mínimo', async () => {
  const phone = await open();
  const pc = await open({ desktop: true });
  const fill = (page) => page.evaluate(() => {
    const s = document.querySelector('#stage').getBoundingClientRect(), c = document.querySelector('#canvas').getBoundingClientRect();
    return Math.max(s.width / c.width, s.height / c.height);
  });
  try {
    const { width, height } = phone.page.viewportSize();
    await phone.page.setViewportSize({ width: height, height: width });
    await phone.page.waitForTimeout(400);
    const turned = await fill(phone.page);
    assert.ok(Math.abs(turned - 0.95) < 0.01, `al girar ocupa ${turned}`);
    await pc.page.mouse.move(pc.mid.x + 200, pc.mid.y + 100);
    for (let i = 0; i < 10; i++) await pc.page.mouse.wheel(0, 300);
    await pc.page.waitForTimeout(250);
    const small = await fill(pc.page);
    assert.ok(Math.abs(small - 0.95 * 0.85) < 0.01, `con la rueda ocupa ${small}`);
    await expectNoErrors(phone.page, phone.errors);
    await expectNoErrors(pc.page, pc.errors);
  } finally {
    await phone.context.close();
    await pc.context.close();
  }
});

for (const desktop of [false, true]) {
  test(`cambiar de plano: equipos y metrados llegan con el plano y no desaparecen ni un fotograma (nº 265, ${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors, sheets, waitAt, flick } = await open({ desktop });
    try {
      await page.evaluate(async (ids) => {
        const { db } = await import('/js/core/db.js');
        const { scopeOf } = await import('/js/plans/equipment.js');
        const list = await Promise.all(ids.map((id) => db.get('sheets', id)));
        const pid = list[0].projectId;
        await db.put('quantities', { id: 'q1', projectId: pid, name: 'Ducto', color: '#7c3aed', createdAt: 1 });
        for (const [i, s] of list.entries()) {
          await db.put('equipment', { id: `e${i}`, projectId: pid, key: `UMA-${i}`, display: `UMA-${i}`, cat: 'Equipo', scope: scopeOf(s), status: 'pending', photoIds: [], pins: [{ sheetId: s.id, x: 0.4, y: 0.4 }], createdAt: 1 });
          await db.put('markups', { id: `r${i}`, projectId: pid, sheetId: s.id, type: 'run', itemId: 'q1', points: [[0.3, 0.6], [0.7, 0.6]], done: [], createdAt: 1 });
        }
        location.hash = `#/p/${pid}/plans`;
      }, sheets);
      await page.waitForFunction(() => !document.querySelector('#stage'));
      await page.evaluate((id) => (location.hash = `${location.hash}/${id}`), sheets[2]);
      await page.waitForSelector('#equip-links .equip-pin');
      await page.waitForFunction(() => document.querySelectorAll('.sheet-peek .markups-saved > *').length >= 2, null, { timeout: 20000 });
      // Teléfono con el almacenamiento lento
      await page.evaluate(async () => {
        const { db } = await import('/js/core/db.js');
        const read = db.byProject;
        db.byProject = async (...a) => {
          const r = await read(...a);
          await new Promise((ok) => setTimeout(ok, 1500));
          return r;
        };
        window.__look = (i) => {
          const w = (window.__w = { seen: 0, gone: 0, run: 0, runGone: 0, on: true });
          const c = document.querySelector('#canvas').getBoundingClientRect();
          const shown = (el) => { const r = el.getBoundingClientRect(); return getComputedStyle(el).visibility === 'visible' && r.right > c.left && r.left < c.right; };
          const tick = () => {
            if ([...document.querySelectorAll('.equip-pin')].some((e) => e.textContent === `UMA-${i}` && shown(e))) w.seen++;
            else if (w.seen) {
              w.gone++; // qué había en ese fotograma, por si falla (nº 291)
              w.why = [w.seen, document.querySelector('#stage')?.className, document.querySelector('#stage')?.style.transform, ...[...document.querySelectorAll('.equip-pin')].map((e) => `${e.textContent} ${getComputedStyle(e).visibility} ${Math.round(e.getBoundingClientRect().left)}`)].join(' | ');
            }
            if (document.querySelector(`[data-run="r${i}"]`) && [...document.querySelectorAll(`[data-run="r${i}"]`)].some(shown)) w.run++;
            else if (w.run) w.runGone++;
            if (w.on) requestAnimationFrame(tick);
          };
          tick();
        };
      });
      const go = () => (desktop ? page.keyboard.press('ArrowRight') : flick(1));
      await page.evaluate(() => window.__look(3));
      await go();
      await page.waitForFunction(() => window.__w.seen && window.__w.run, null, { timeout: 1200 }); // asoman con el plano, sin esperar a leer
      await waitAt(3);
      await page.waitForTimeout(2200);
      const w = await page.evaluate(() => Object.assign(window.__w, { on: false }));
      assert.deepEqual([w.gone, w.runGone], [0, 0], JSON.stringify(w));
      // Otro enseguida, sin dar tiempo a preparar el vecino: las etiquetas salen con el plano nuevo
      await go();
      await waitAt(4);
      assert.equal(await page.evaluate(() => document.querySelector('#equip-links').textContent), 'UMA-4');
      await expectNoErrors(page, errors);
    } finally {
      await context.close();
    }
  });
}
