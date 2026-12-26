// Nitidez al ampliar (nº 257): solo se dibuja la zona visible, sin huecos entre un dibujo y el siguiente.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, StandardFonts, degrees } from 'pdf-lib';
import { serveApp, launch, newPhone, openApp, expectNoErrors } from './helpers.mjs';

let server, browser, pdf;
before(async () => {
  server = await serveApp();
  browser = await launch();
  pdf = await planPdf();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

/** Plano A1 girado 270° con miles de trazos, recortes y textos (como los que salen de AutoCAD). */
async function planPdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([1684, 2384]);
  page.setRotation(degrees(270));
  const f = page.node.newFontDictionary('F1', font.ref).toString();
  let seed = 7;
  const rnd = (max) => ((seed = (seed * 16807) % 2147483647) / 2147483647) * max;
  const ops = [];
  for (let i = 0; i < 5000; i++) {
    const x = 20 + rnd(1600), y = 20 + rnd(2300);
    ops.push(`q ${x.toFixed(1)} ${y.toFixed(1)} 40 24 re W n .4 w ${rnd(1).toFixed(2)} .2 .4 RG`);
    for (let k = 0; k < 4; k++) ops.push(`${(x + k * 9).toFixed(1)} ${y.toFixed(1)} m ${(x + k * 9 + 12).toFixed(1)} ${(y + 24).toFixed(1)} l S`);
    ops.push('Q');
    if (i % 5 === 0) ops.push(`BT ${f} 6 Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (DUCTO ${i}) Tj ET`);
  }
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(ops.join('\n'))));
  return Buffer.from(await doc.save()).toString('base64');
}

async function openPlan(page) {
  const pid = await page.evaluate(async (b64) => {
    const { db, createProject, saveFile } = await import('/js/core/db.js');
    const { fileToSheets } = await import('/js/media/media.js');
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const r = await fileToSheets(new File([bytes], 'plano.pdf', { type: 'application/pdf' }));
    const p = await createProject({ name: 'Nitidez' });
    const s = r.sheets[0];
    await db.put('sheets', {
      id: 'nit', projectId: p.id, name: 'Plano', folder: '', version: 1, width: s.width, height: s.height, createdAt: 1, pdfPage: 1,
      fileId: await saveFile(p.id, s.blob, 'a.png'), thumbId: await saveFile(p.id, s.thumb, 'b.jpg'), pdfFileId: await saveFile(p.id, r.pdf, 'a.pdf'),
    });
    return p.id;
  }, pdf);
  await page.evaluate((id) => { location.hash = `#/p/${id}/plans/nit`; }, pid);
  await page.waitForSelector('#stage > img');
}

for (const desktop of [false, true]) {
  test(`ampliar: nítido, sin huecos y sin redibujar al mover un poco (${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    await openPlan(page);
    const box = await page.locator('#stage').evaluate((s) => {
      const r = s.parentElement.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    const zoomIn = async (n) => {
      if (desktop) {
        await page.mouse.move(box.x, box.y);
        for (let i = 0; i < n; i++) await page.mouse.wheel(0, -240);
        return;
      }
      const cdp = await context.newCDPSession(page);
      const pts = (d) => [{ x: box.x - d, y: box.y, id: 1 }, { x: box.x + d, y: box.y, id: 2 }];
      for (let j = 0; j < n / 4; j++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(40) });
        for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(40 + i * 18) });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      }
      await cdp.detach();
    };
    // Lienzo nítido con la resolución de la pantalla y que cubre todo lo visible
    const sharp = () => page.waitForFunction(() => {
      const list = document.querySelectorAll('#stage canvas.hires'), c = list[0];
      if (list.length !== 1) return false; // ya sin el anterior debajo
      const r = c.getBoundingClientRect(), v = document.querySelector('#stage').parentElement.getBoundingClientRect();
      const p = document.querySelector('#stage > img').getBoundingClientRect();
      return Math.abs(c.width / r.width / devicePixelRatio - 1) < 0.03
        && r.left <= Math.max(v.left, p.left) + 1 && r.right >= Math.min(v.right, p.right) - 1
        && r.top <= Math.max(v.top, p.top) + 1 && r.bottom >= Math.min(v.bottom, p.bottom) - 1;
    }, null, { timeout: 15000 });
    await zoomIn(12);
    await sharp();
    // El definitivo (con margen) sustituye al que se dibujó a mitad del gesto: esperar a que no cambie
    await page.evaluate(async () => {
      for (let c = null, now; ; c = now) {
        now = document.querySelector('#stage canvas.hires');
        if (now && now === c) return;
        await new Promise((r) => setTimeout(r, 700));
      }
    });

    // Mover un poco: el mismo lienzo ya lo cubre
    await page.evaluate(() => {
      document.querySelector('#stage canvas.hires').dataset.mark = '1';
      window.__gap = 0;
      const look = () => {
        if (!document.querySelector('#stage canvas.hires')) window.__gap++;
        requestAnimationFrame(look);
      };
      look();
    });
    await page.mouse.move(box.x, box.y);
    await page.mouse.down();
    for (let i = 1; i <= 4; i++) await page.mouse.move(box.x + i * 10, box.y);
    await page.mouse.up();
    await page.waitForTimeout(600);
    assert.equal(await page.locator('#stage canvas.hires[data-mark]').count(), 1, 'se redibujó sin hacer falta');

    // Ampliar más: el nuevo sustituye al anterior sin ningún fotograma sin lienzo nítido
    await zoomIn(4);
    await page.waitForFunction(() => document.querySelector('#stage canvas.hires:not([data-mark])'));
    await sharp();
    assert.equal(await page.evaluate(() => window.__gap), 0, 'hubo fotogramas sin el dibujo nítido');
    await expectNoErrors(page, errors);
    await context.close();
  });
}

test('dibujar solo la zona visible da exactamente lo mismo que dibujar la hoja entera; los PDF que ya no se usan se cierran', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const r = await page.evaluate(async (b64) => {
    const { withDoc, mapPage, regionFilter } = await import('/js/plans/hires.js');
    const { createProject, saveFile } = await import('/js/core/db.js');
    const p = await createProject({ name: 'Zonas' });
    const file = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'application/pdf' });
    const ids = [];
    for (let i = 0; i < 4; i++) ids.push(await saveFile(p.id, file, `${i}.pdf`));
    let first;
    const out = await withDoc(ids[0], async (doc) => {
      first = doc;
      const pg = await doc.getPage(1);
      await mapPage(pg);
      const vp = pg.getViewport({ scale: 4 });
      const res = [];
      for (const [x, y] of [[0, 0], [3100, 2200], [8600, 5900]]) {
        let kept = 0, total = 0;
        const draw = async (filter) => {
          const canvas = document.createElement('canvas');
          canvas.width = 900;
          canvas.height = 800;
          await pg.render({ canvas, viewport: vp, transform: [1, 0, 0, 1, -x, -y], operationsFilter: filter }).promise;
          const c = document.createElement('canvas');
          c.width = 900;
          c.height = 800;
          const g = c.getContext('2d');
          g.drawImage(canvas, 0, 0);
          return g.getImageData(0, 0, 900, 800).data;
        };
        const f = regionFilter(pg, x / vp.width, y / vp.height, (x + 900) / vp.width, (y + 800) / vp.height);
        const a = await draw((i) => {
          total++;
          return f(i) && !!++kept;
        });
        const b = await draw();
        let diff = 0, ink = 0;
        for (let i = 0; i < a.length; i += 4) {
          if (Math.abs(a[i] - b[i]) > 8 || Math.abs(a[i + 1] - b[i + 1]) > 8) diff++;
          if (b[i + 1] < 200) ink++;
        }
        res.push({ diff, ink, share: kept / total });
      }
      return res;
    });
    for (const id of ids.slice(1)) await withDoc(id, async () => {});
    await new Promise((ok) => { setTimeout(ok, 500); });
    return { out, closed: first.loadingTask.destroyed };
  }, pdf);
  for (const z of r.out) {
    assert.equal(z.diff, 0, 'la zona no coincide con la hoja entera');
    assert.ok(z.ink > 1000, 'la zona de prueba está vacía');
    assert.ok(z.share < 0.25, `se dibujó demasiado (${z.share})`);
  }
  assert.equal(r.closed, true, 'el PDF más antiguo sigue abierto');
  await expectNoErrors(page, errors);
  await context.close();
});

test('al pellizcar no se usa la imagen completa (daba tirones) y hay nitidez antes de soltar los dedos; el PDF se dibuja al soltar (nº 258 y 262)', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  await openPlan(page);
  // Con el plano entero: fondo de media resolución y la imagen completa sin pintar
  await page.waitForFunction(() => {
    const st = document.querySelector('#stage'), base = st.querySelectorAll('.sheet-base');
    return st.classList.contains('lite') && base.length === 1 && Math.abs(base[0].width - st.offsetWidth / 2) <= 1;
  });
  await page.waitForTimeout(2500); // PDF leído
  await page.evaluate(() => {
    window.__full = 0;
    new MutationObserver(() => { if (!document.querySelector('#stage').classList.contains('lite')) window.__full++; })
      .observe(document.querySelector('#stage'), { attributes: true, attributeFilter: ['class'] });
  });
  const cdp = await context.newCDPSession(page);
  const { width, height } = page.viewportSize();
  const pts = (d) => [{ x: width / 2, y: height / 2 - d, id: 1 }, { x: width / 2, y: height / 2 + d, id: 2 }];
  const pinch = async (release) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(20) });
    for (let i = 1; i <= 30; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(20 + i * 8) });
      await page.waitForTimeout(12);
    }
    if (release) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await pinch(false);
  // Aún con los dedos en la pantalla: los cuadros de la imagen completa cubren lo que se ve, cada uno en su sitio, y no se dibuja el PDF
  await page.waitForFunction(() => {
    const view = document.querySelector('#stage').parentElement.getBoundingClientRect(), st = document.querySelector('#stage').getBoundingClientRect();
    const rs = [...document.querySelectorAll('.sheet-tiles:not(.hidden) > canvas')].map((c) => c.getBoundingClientRect());
    const has = (x, y) => x < st.left || x > st.right || y < st.top || y > st.bottom || rs.some((r) => x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1);
    return rs.length && [0.05, 0.5, 0.95].every((i) => [0.05, 0.5, 0.95].every((j) => has(view.left + view.width * i, view.top + view.height * j)));
  }, null, { timeout: 8000 });
  await page.waitForTimeout(400);
  assert.equal(await page.locator('#stage canvas.hires').count(), 0, 'dibujó el PDF con los dedos encima');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForSelector('#stage canvas.hires', { timeout: 8000 });
  await pinch(true);
  await page.waitForTimeout(800);
  assert.equal(await page.evaluate(() => window.__full), 0, 'se pintó la imagen completa al ampliar');
  await expectNoErrors(page, errors);
  await context.close();
});

test('hilo propio (nº 268): mismo dibujo que antes; el mapa se guarda al subir, se rehace si está dañado y se borra con el archivo', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const r = await page.evaluate(async (b64) => {
    const { openPdf, fileToSheets } = await import('/js/media/media.js');
    const { db, createProject, saveFile, storeMap, mapKey, deleteFile } = await import('/js/core/db.js');
    const { createPdfLayer, sharpTimes } = await import('/js/plans/hires.js');
    const file = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'p.pdf', { type: 'application/pdf' });
    const { sheets: [s] } = await fileToSheets(file);
    const p = await createProject({ name: 'Hilo' });
    const pg = await (await openPdf(file, { offThread: true })).getPage(1); // como se dibujaba antes
    const pixels = (src, x = 0, y = 0, w = src.width, h = src.height) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      g.drawImage(src, -x, -y);
      return g.getImageData(0, 0, w, h).data;
    };
    let asked = null; // lo último que se pidió dibujar al hilo
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (m, ...rest) {
      if (m?.zone) asked = m;
      return post.call(this, m, ...rest);
    };
    // Una capa de verdad, ampliada ×4 en mitad del plano; `diff`: píxeles distintos de los del dibujo de antes, con la hoja entera
    const sharp = async (id) => {
      const box = document.createElement('div'), stage = document.createElement('div');
      box.style.cssText = 'position:fixed;left:0;top:0;width:300px;height:300px;overflow:hidden';
      box.append(stage);
      document.body.append(box);
      const scale = 4;
      const layer = createPdfLayer({ sheet: { pdfFileId: id, pdfPage: 1, width: s.width, height: s.height }, stage, container: box, getState: () => ({ scale, tx: -s.width * 2, ty: -s.height * 2 }) });
      await layer.ready;
      for (let i = 0; i < 100 && !stage.querySelector('.hires'); i++) await new Promise((ok) => { setTimeout(ok, 50); });
      const c = stage.querySelector('.hires');
      const full = document.createElement('canvas');
      full.width = c.width;
      full.height = c.height;
      await pg.render({ canvas: full, viewport: pg.getViewport({ scale: asked.k }), transform: [1, 0, 0, 1, -asked.x, -asked.y] }).promise;
      const a = pixels(c), b = pixels(full);
      let diff = 0, ink = 0;
      for (let i = 0; i < a.length; i += 4) {
        if (Math.abs(a[i] - b[i]) > 8 || Math.abs(a[i + 1] - b[i + 1]) > 8) diff++;
        if (b[i + 1] < 200) ink++;
      }
      box.remove();
      return { map: sharpTimes.map, diff, ink };
    };
    const up = await saveFile(p.id, file, 'subido.pdf');
    await storeMap(up, s);
    const out = [await sharp(up)];
    const old = await saveFile(p.id, file, 'antiguo.pdf'); // subido con una versión anterior: sin mapa
    out.push(await sharp(old));
    const saved = await db.metaGet(mapKey(old, 1));
    const bad = await saveFile(p.id, file, 'roto.pdf');
    await db.metaSet(mapKey(bad, 1), { ...saved, gz: saved.gz.slice(0, saved.gz.byteLength / 2) });
    out.push(await sharp(bad));
    const again = (await db.metaGet(mapKey(bad, 1))).gz.byteLength === saved.gz.byteLength;
    await deleteFile(up);
    await new Promise((ok) => { setTimeout(ok, 200); });
    return { out, again, left: (await db.metaKeys('map:v1:')).sort().join() === [mapKey(old, 1), mapKey(bad, 1)].sort().join() };
  }, pdf);
  assert.deepEqual(r.out.map((o) => o.map), ['guardado', 'nuevo', 'nuevo']);
  for (const o of r.out) {
    assert.equal(o.diff, 0, `el hilo dibuja otra cosa: ${JSON.stringify(r.out)}`);
    assert.ok(o.ink > 1000, 'zona vacía');
  }
  assert.ok(r.again, 'no se rehízo el mapa dañado');
  assert.ok(r.left, 'el mapa de un archivo borrado sigue guardado');
  await expectNoErrors(page, errors);
  await context.close();
});

for (const broken of ['sharpworker.js', 'pdf.worker.min.mjs']) {
  test(`si el hilo de dibujo no funciona (${broken}), se dibuja desde la página`, async () => {
    const { page, context } = await newPhone(browser);
    await openApp(page, server.url);
    // El lector de pdf.js solo se corta dentro del hilo nuevo
    let cut = 0;
    if (broken === 'sharpworker.js') await context.route(/sharpworker\.js/, (route) => (cut++, route.abort()));
    else {
      await page.route(/sharpworker\.js/, async (route) => {
        cut++;
        const res = await route.fetch();
        await route.fulfill({ response: res, body: (await res.text()).replace('pdf.worker.min.mjs', 'no-existe.mjs') });
      });
    }
    await openPlan(page);
    await page.waitForSelector('#stage.lite');
    await page.locator('#stage').evaluate((s) => {
      const r = s.parentElement.getBoundingClientRect();
      for (let i = 0; i < 8; i++) s.parentElement.dispatchEvent(new WheelEvent('wheel', { deltaY: -240, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, bubbles: true, cancelable: true }));
    });
    await page.waitForSelector('#stage canvas.hires', { timeout: 15000 });
    assert.ok(cut, 'no se cortó nada');
    assert.equal(await page.evaluate(async () => (await import('/js/plans/hires.js')).sharpTimes.map), 'en la página');
    await context.close();
  });
}

test('el plano se prepara aunque no se suelte la pantalla (nº 268): nítido nada más soltar', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  await openPlan(page);
  const cdp = await context.newCDPSession(page);
  const { width, height } = page.viewportSize();
  const pts = (d) => [{ x: width / 2, y: height / 2 - d, id: 1 }, { x: width / 2, y: height / 2 + d, id: 2 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(20) });
  let ready = false;
  for (let i = 0; i < 200 && !ready; i++) { // los dedos no paran
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(320 + (i % 2) * 6) });
    await page.waitForTimeout(40);
    ready = await page.evaluate(async () => (await import('/js/plans/hires.js')).sharpTimes.ready > 0);
  }
  assert.ok(ready, 'el PDF esperó a que se soltara la pantalla');
  assert.equal(await page.locator('#stage canvas.hires').count(), 0, 'dibujó con los dedos encima');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForSelector('#stage canvas.hires', { timeout: 3000 });
  await expectNoErrors(page, errors);
  await context.close();
});

test('al salir de un plano se deja de leer (nº 268): el siguiente no espera a los anteriores', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const r = await page.evaluate(async (b64) => {
    const w = new Worker('/js/plans/sharpworker.js', { type: 'module' });
    const blob = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]);
    const got = {};
    w.onmessage = ({ data }) => (got[data.req] = data);
    const until = async (n) => { for (let i = 0; i < 200 && !got[n]; i++) await new Promise((ok) => { setTimeout(ok, 25); }); return got[n]; };
    w.postMessage({ req: 1, id: 'a', page: 1, blob });
    w.postMessage({ cancel: 1 }); // antes de empezar
    const one = await until(1);
    w.postMessage({ req: 2, id: 'a', page: 1, blob }); // vuelve a ese plano: se lee como si nada
    const two = await until(2);
    w.postMessage({ req: 3, id: 'a', page: 1, k: 1, x: 0, y: 0, w: 50, h: 50, zone: [0, 0, 1, 1] });
    const three = await until(3);
    w.terminate();
    return { one: one.cancelled, two: two.map, three: three.bitmap?.width };
  }, pdf);
  assert.deepEqual(r, { one: true, two: 'nuevo', three: 50 });
  await expectNoErrors(page, errors);
  await context.close();
});

test('sin PDF legible, al ampliar se usa la imagen completa', async () => {
  const { page, context } = await newPhone(browser);
  await openApp(page, server.url);
  await openPlan(page);
  await page.evaluate(async () => {
    location.hash = '#/';
    const { db } = await import('/js/core/db.js');
    const s = await db.get('sheets', 'nit');
    const f = await db.get('files', s.pdfFileId);
    await db.put('files', { ...f, id: 'roto', blob: new Blob(['no es un PDF'], { type: 'application/pdf' }) });
    await db.put('sheets', { ...s, id: 'nit2', pdfFileId: 'roto' });
    location.hash = `#/p/${s.projectId}/plans/nit2`;
  });
  await page.waitForFunction(() => location.hash.endsWith('nit2') && document.querySelector('#stage.lite'));
  await page.locator('#stage').evaluate((s) => {
    const r = s.parentElement.getBoundingClientRect();
    for (let i = 0; i < 6; i++) s.parentElement.dispatchEvent(new WheelEvent('wheel', { deltaY: -240, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, bubbles: true, cancelable: true }));
  });
  await page.waitForFunction(() => !document.querySelector('#stage.lite, #stage.covered') || document.querySelector('.sheet-tiles:not(.hidden) > canvas'), null, { timeout: 8000 });
  // Con el zoom al máximo, cuadros pequeños: ninguno estirado a un tamaño enorme (no encajaban entre sí, nº 268) y sin huecos
  await page.locator('#stage').evaluate((s) => {
    const r = s.parentElement.getBoundingClientRect();
    for (let i = 0; i < 40; i++) s.parentElement.dispatchEvent(new WheelEvent('wheel', { deltaY: -240, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, bubbles: true, cancelable: true }));
  });
  await page.waitForFunction(() => {
    const st = document.querySelector('#stage'), view = st.parentElement.getBoundingClientRect();
    if (new DOMMatrix(getComputedStyle(st).transform).a < 15.9) return false;
    const rs = [...st.querySelectorAll('.sheet-tiles:not(.hidden) > canvas')].map((c) => c.getBoundingClientRect()).filter((b) => b.width * devicePixelRatio < 4200);
    return [0.02, 0.3, 0.6, 0.98].every((i) => [0.02, 0.3, 0.6, 0.98].every((j) => {
      const x = view.left + view.width * i, y = view.top + view.height * j;
      return rs.some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom);
    }));
  }, null, { timeout: 8000 });
  await context.close();
});

test('dispositivo poco potente (nº 260): no se redibuja a mitad del pellizco, y al soltar queda igual de nítido', async () => {
  const { page, context, errors } = await newPhone(browser, { perf: { level: 2, fixed: true } });
  await openApp(page, server.url);
  await openPlan(page);
  await page.waitForSelector('#stage.lite', { timeout: 15000 });
  await page.waitForTimeout(1500); // PDF leído
  const box = await page.locator('#stage').evaluate((s) => {
    const r = s.parentElement.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.evaluate(() => {
    const st = document.querySelector('#stage');
    window.__w = { frames: 0, writes: 0, pause: 0 };
    let last = 0;
    new MutationObserver(() => {
      window.__w.writes++;
      const now = performance.now();
      if (last) window.__w.pause = Math.max(window.__w.pause, now - last);
      last = now;
    }).observe(st, { attributes: true, attributeFilter: ['style'] });
    const f = () => (window.__w.frames++, requestAnimationFrame(f));
    requestAnimationFrame(f);
  });
  const cdp = await context.newCDPSession(page);
  const pts = (d) => [{ x: box.x - d, y: box.y, id: 1 }, { x: box.x + d, y: box.y, id: 2 }];
  const pinch = async () => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(30) });
    for (let i = 1; i <= 30; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(30 + i * 5) });
      await page.waitForTimeout(10);
    }
  };
  await pinch(); // con uno aún basta el fondo de media resolución
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(300);
  await page.evaluate(() => Object.assign(window.__w, { frames: 0, writes: 0, pause: 0 }));
  await pinch();
  const mid = await page.evaluate(() => ({ ...window.__w, hires: document.querySelectorAll('#stage canvas.hires').length }));
  // Con el ordenador muy cargado los dedos pueden «pararse»: entonces sí se afina, y está bien
  assert.ok(mid.hires === 0 || mid.pause > 85, `dibujó a mitad del gesto: ${JSON.stringify(mid)}`);
  assert.ok(mid.writes <= mid.frames + 2, `más de un cambio por fotograma: ${JSON.stringify(mid)}`);
  // Anotaciones congeladas mientras cambia la escala (nº 261): a tamaño de pantalla y justo encima del plano; al parar, como siempre
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(150) });
  const held = await page.evaluate((x) => new Promise((done) => {
    const stage = document.querySelector('#stage'), svg = stage.querySelector('.markups');
    stage.parentElement.dispatchEvent(new WheelEvent('wheel', { deltaY: -40, clientX: x.x, clientY: x.y, bubbles: true, cancelable: true }));
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const a = svg.getBoundingClientRect(), b = stage.getBoundingClientRect();
      done({ zooming: stage.classList.contains('zooming'), layer: getComputedStyle(svg).willChange, ratio: svg.clientWidth / a.width, off: Math.max(...['x', 'y', 'width', 'height'].map((k) => Math.abs(a[k] - b[k]))) });
    }));
  }), box);
  assert.ok(held.zooming && held.layer === 'transform', JSON.stringify(held));
  assert.ok(held.off < 1.5, `anotaciones descolocadas: ${JSON.stringify(held)}`);
  assert.ok(held.ratio > 0.2 && held.ratio < 5.5, `capa de tamaño inadecuado: ${JSON.stringify(held)}`);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForFunction(() => {
    const st = document.querySelector('#stage');
    const svg = st.querySelector('.markups');
    return !st.classList.contains('zooming') && Math.abs(svg.clientWidth / svg.getBoundingClientRect().width - 1) < 0.02;
  }, null, { timeout: 5000 });
  await page.waitForFunction(() => {
    const c = document.querySelector('#stage canvas.hires');
    return c && Math.abs(c.width / c.getBoundingClientRect().width / devicePixelRatio - 1) < 0.03;
  }, null, { timeout: 15000 });
  // Los pines quedan con su tamaño exacto al terminar
  await page.waitForFunction(() => {
    const st = document.querySelector('#stage'), k = new DOMMatrix(getComputedStyle(st).transform).a;
    return Math.abs(Number(st.style.getPropertyValue('--px')) * k - 1) < 1e-3;
  }, null, { timeout: 5000 });
  await expectNoErrors(page, errors);
  await context.close();
});

test('rendimiento (nº 260): baja de nivel si faltan fotogramas, vuelve a subir si va sobrado y lo pesado espera al dedo', async () => {
  const { page, context, errors } = await newPhone(browser, { perf: null });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 });
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 });
  });
  await openApp(page, server.url);
  const r = await page.evaluate(async () => {
    const { judge, perfLevel, whenCalm, moving } = await import('/js/core/perf.js');
    const slow = Array(20).fill(45), fine = Array(20).fill(16.7), out = [perfLevel()];
    judge(slow);
    out.push(perfLevel()); // una vez no basta
    judge(slow);
    out.push(perfLevel());
    judge(slow);
    judge(slow);
    judge(slow);
    judge(slow);
    out.push(perfLevel(), document.documentElement.dataset.perf, JSON.parse(localStorage.getItem('obraplan.perf')).level);
    for (let i = 0; i < 80; i++) judge(fine);
    out.push(perfLevel());
    moving();
    const t = performance.now();
    await whenCalm(400);
    return { out, waited: performance.now() - t };
  });
  assert.deepEqual(r.out, [0, 0, 1, 2, '2', 2, 1]);
  assert.ok(r.waited >= 380, `esperó ${r.waited} ms`);
  await expectNoErrors(page, errors);
  await context.close();
});
