// Cámara integrada con una cámara simulada de Chromium (nº 54 y 111): varias fotos, miniaturas, vista previa y borrar;
// modo VÍDEO (grabar, portada, duración) y vídeos guardados en un punto del plano; teclado en PC.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serveApp, newPhone, openApp, loadDemo, settle, expectNoErrors } from './helpers.mjs';

let server;
let browser;
before(async () => {
  server = await serveApp();
  browser = await chromium.launch({
    ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}),
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const phoneWithCamera = async (opts) => {
  const r = await newPhone(browser, opts);
  await r.context.grantPermissions(['camera', 'microphone'], { origin: server.url.replace(/\/$/, '') });
  return r;
};
// Número de capturas: el contador de la miniatura junto al disparador (ya no hay tira de miniaturas encima, nº 137)
const shots = (n) => Number(document.querySelector('.camera-last:not([hidden]) span')?.textContent || 0) === n;

test('cámara: varias fotos con miniaturas, vista previa, borrar una y terminar', async () => {
  const { page, context, errors } = await phoneWithCamera();
  await openApp(page, server.url);
  await page.evaluate(() => {
    window.__cam = import('/js/media/camera.js').then((m) => m.openCamera());
  });
  await page.waitForSelector('.camera-shutter');
  await page.waitForTimeout(1000);
  assert.equal(await page.locator('.camera-modes').count(), 0, 'sin vídeo si no se pide');
  for (let i = 0; i < 3; i++) {
    await page.click('.camera-shutter');
    await page.waitForFunction(shots, i + 1, { timeout: 8000 });
  }
  assert.match(await page.locator('.camera-last span').innerText(), /^3$/);
  assert.match(await page.locator('[data-cam=done]').innerText(), /Listo\s*3/);
  // Sin tira de miniaturas encima del zoom: solo la última captura junto al disparador
  assert.equal(await page.locator('.camera-dock .camera-strip, .camera-dock .camera-thumb').count(), 0);

  // Vista previa desde la última captura: abre en la última; pasar, borrar y volver a la cámara
  await page.click('.camera-last');
  await page.waitForSelector('.camera-preview');
  assert.equal(await page.locator('.camera-preview-top span').innerText(), '3 / 3');
  await page.click('.camera-preview .camera-thumb >> nth=0');
  assert.equal(await page.locator('.camera-preview-top span').innerText(), '1 / 3');
  await page.click('[data-pv=next]');
  assert.equal(await page.locator('.camera-preview-top span').innerText(), '2 / 3');
  await page.click('[data-pv=del]');
  assert.equal(await page.locator('.camera-preview-top span').innerText(), '2 / 2');
  await page.goBack(); // Atrás del móvil: vuelve a la cámara, no la cierra
  await page.waitForSelector('.camera-preview', { state: 'detached' });
  assert.ok(await page.locator('.camera').isVisible());
  assert.match(await page.locator('.camera-last span').innerText(), /^2$/);

  // Cuadrícula (se recuerda) y flash (sin flash en la cámara simulada: avisa)
  await page.click('[data-cam=grid]');
  assert.ok(await page.locator('.camera.show-grid').count());
  await page.click('[data-cam=flash]');
  await page.waitForSelector('.camera-note.on');

  await page.click('[data-cam=done]');
  assert.equal(await page.evaluate(() => window.__cam.then((f) => f.length)), 2);
  assert.deepEqual(errors, []);
  await context.close();
});

test('cámara: modo vídeo graba con portada y duración, y se guarda en un punto del plano', async () => {
  const { page, context, errors } = await phoneWithCamera();
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const sid = await page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('sheets', p).then((l) => l[0].id), pid);
  await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
  await page.waitForSelector('#photo-mode');
  await settle(page);
  await page.click('#photo-mode');
  const box = await page.locator('.stage').boundingBox();
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.5);
  await page.waitForSelector('.source-btn[data-src=camera]');
  assert.match(await page.locator('.modal').innerText(), /fotos o grabar un vídeo/);
  await page.click('.source-btn[data-src=camera]');
  await page.waitForSelector('.camera-modes');
  await page.waitForTimeout(800);
  // Una foto y luego un vídeo de ~2 s
  await page.click('.camera-shutter');
  await page.waitForFunction(shots, 1, { timeout: 8000 });
  await page.click('.camera-modes [data-mode=video]');
  await page.waitForFunction(() => document.querySelector('.camera').dataset.mode === 'video' && !document.querySelector('.camera.switching'));
  await page.waitForTimeout(600);
  assert.match(await page.locator('[data-cam=res]').innerText(), /\d+p|Vídeo/);
  await page.click('.camera-shutter');
  await page.waitForSelector('.camera.recording');
  assert.ok(await page.locator('.camera-rec').isVisible(), 'contador de grabación');
  await page.waitForTimeout(2200);
  assert.match(await page.locator('.camera-rec b').innerText(), /^00:0[2-3]$/);
  await page.click('.camera-shutter');
  await page.waitForFunction(shots, 2, { timeout: 8000 });
  assert.equal(await page.locator('.camera.recording').count(), 0);
  // Vista previa del vídeo con reproductor (la última captura) y su duración en las miniaturas de la vista previa
  await page.click('.camera-last');
  await page.waitForSelector('.camera-preview video[controls]');
  assert.match(await page.locator('.camera-preview .camera-thumb.is-video small').innerText(), /00:0[2-3]/);
  await page.click('[data-pv=done]');
  // Sin ventana de descripción (nº 198): se vuelve al plano con el punto ya guardado
  await page.waitForSelector('.photo-pin', { timeout: 15000 });
  assert.equal(await page.locator('.modal .photo-previews').count(), 0);
  const pin = await page.evaluate(async (p) => {
    const { db } = await import('/js/core/db.js');
    const m = (await db.byProject('markups', p)).find((x) => x.type === 'photo');
    const files = await Promise.all(m.photoIds.map((id) => db.get('files', id)));
    return files.map((f) => ({ type: f.type, size: f.blob.size }));
  }, pid);
  assert.equal(pin.length, 2);
  assert.match(pin[1].type, /^video\/(mp4|webm)/);
  assert.ok(pin[1].size > 10000, `el vídeo tiene datos (${pin[1].size} bytes)`);
  // Visor del punto: el vídeo se ve con reproductor y sin «Anotar foto»
  await page.waitForTimeout(500);
  if (await page.locator('#photo-mode.active, #photo-mode.on').count()) await page.click('#photo-mode'); // salir del modo foto
  await page.locator('.photo-pin').click({ force: true });
  await page.waitForSelector('.pv');
  await page.click('.pv-nav.next');
  await page.waitForSelector('.pv-photo video[controls]');
  assert.match(await page.locator('.modal-head h2').innerText(), /Vídeo 2 de 2/);
  assert.equal(await page.locator('#pv-annotate').count(), 0);
  await expectNoErrors(page, errors);
  await context.close();
});

test('cámara en PC: Espacio dispara, Esc cierra', async () => {
  const { page, context, errors } = await phoneWithCamera({ desktop: true });
  await openApp(page, server.url);
  await page.evaluate(() => {
    window.__cam = import('/js/media/camera.js').then((m) => m.openCamera({ video: true }));
  });
  await page.waitForSelector('.camera-shutter');
  await page.waitForTimeout(1000);
  await page.keyboard.press('Space');
  await page.waitForFunction(shots, 1, { timeout: 8000 });
  await page.keyboard.press('Escape');
  await page.waitForSelector('.camera', { state: 'detached' });
  assert.equal(await page.evaluate(() => window.__cam.then((f) => f.length)), 0, 'Esc = cancelar');
  assert.deepEqual(errors, []);
  await context.close();
});

for (const desktop of [false, true]) {
  test(`fecha y hora en las fotos: automática abajo a la izquierda, sin vista previa ni menú en la cámara; botón para quitarla (nº 136, ${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await phoneWithCamera(desktop ? { desktop: true } : {});
    await openApp(page, server.url);
    // Brillo medio de una zona de la foto (0-1 del ancho y alto)
    const shoot = async () => {
      await page.evaluate(() => { window.__cam = import('/js/media/camera.js').then((m) => m.openCamera()); });
      await page.waitForSelector('.camera-shutter');
      await page.waitForTimeout(1000);
      // Sin vista previa del sello ni menú de ajustes; la imagen ocupa toda la pantalla
      assert.equal(await page.locator('.camera-stamp, .camera-settings, [data-cam=settings]').count(), 0);
      const v = await page.locator('.camera-video').boundingBox();
      assert.equal(Math.round(v.height), page.viewportSize().height);
      await page.click('.camera-shutter');
      await page.waitForFunction(shots, 1, { timeout: 8000 });
      await page.click('[data-cam=done]');
      return page.evaluate(async () => {
        const [shot] = await window.__cam;
        const bmp = await createImageBitmap(shot);
        const c = new OffscreenCanvas(bmp.width, bmp.height);
        const g = c.getContext('2d');
        g.drawImage(bmp, 0, 0);
        const lum = (x0, y0, x1, y1) => {
          const d = g.getImageData(Math.round(bmp.width * x0), Math.round(bmp.height * y0), Math.round(bmp.width * (x1 - x0)), Math.round(bmp.height * (y1 - y0))).data;
          let s = 0, n = 0, white = 0;
          for (let i = 0; i < d.length; i += 4 * 7) {
            const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
            s += l; n++;
            if (d[i] > 235 && d[i + 1] > 235 && d[i + 2] > 235) white++;
          }
          return { avg: s / n, white: white / n };
        };
        return { w: bmp.width, corner: lum(0.02, 0.88, 0.3, 0.98), right: lum(0.7, 0.88, 0.98, 0.98) };
      });
    };
    // Por defecto: activada (el botón del sello en amarillo) y la foto lleva texto blanco abajo a la izquierda
    const on = await shoot();
    assert.ok(on.corner.white > 0.02, `sin texto abajo a la izquierda: ${JSON.stringify(on)}`);
    assert.ok(on.right.white < 0.005, `texto fuera de la esquina: ${JSON.stringify(on)}`);
    assert.ok(on.w >= 1280, 'mantiene la resolución');
    // Quitarla con el botón de la cámara (en PC, tecla S): la siguiente foto sale limpia
    await page.evaluate(() => { window.__cam = import('/js/media/camera.js').then((m) => m.openCamera()); });
    await page.waitForSelector('.camera-shutter');
    assert.equal(await page.getAttribute('[data-cam=stamp]', 'aria-pressed'), 'true');
    if (desktop) await page.keyboard.press('s');
    else await page.click('[data-cam=stamp]');
    assert.equal(await page.getAttribute('[data-cam=stamp]', 'aria-pressed'), 'false');
    await page.click('[data-cam=close]');
    await page.waitForSelector('.camera', { state: 'detached' });
    const off = await shoot();
    assert.ok(off.corner.white < 0.005, `con texto aunque está quitada: ${JSON.stringify(off)}`);
    // Configuración › Fotos y cámara: la casilla refleja el estado y muestra un ejemplo
    await page.goto(`${server.url}#/config/fotos`);
    await page.waitForSelector('#stamp-on');
    assert.equal(await page.isChecked('#stamp-on'), false);
    await page.check('#stamp-on');
    assert.match(await page.locator('#stamp-preview').innerText(), /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('obraplan.photoStamp')).on), true);
    // El texto exacto
    assert.equal(await page.evaluate(() => import('/js/media/photostamp.js').then((m) => m.stampText(new Date(2026, 10, 30, 18, 5)))), '30/11/2026 18:05');
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`cámara: tocar la imagen enfoca en ese punto (nº 159, ${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await phoneWithCamera({ desktop });
    // La cámara simulada no tiene enfoque: se simula una que lo admite y se apuntan las órdenes que recibe
    await context.addInitScript(() => {
      window.__focus = [];
      const caps = MediaStreamTrack.prototype.getCapabilities;
      MediaStreamTrack.prototype.getCapabilities = function () {
        const c = caps.call(this);
        return this.kind === 'video' ? { ...c, focusMode: ['manual', 'single-shot', 'continuous'], exposureMode: ['continuous'] } : c;
      };
      const sup = navigator.mediaDevices.getSupportedConstraints.bind(navigator.mediaDevices);
      navigator.mediaDevices.getSupportedConstraints = () => ({ ...sup(), pointsOfInterest: true });
      const apply = MediaStreamTrack.prototype.applyConstraints;
      MediaStreamTrack.prototype.applyConstraints = function (c) {
        const a = c?.advanced?.[0];
        if (a && ('focusMode' in a || 'pointsOfInterest' in a)) {
          window.__focus.push(a);
          return Promise.resolve();
        }
        return apply.call(this, c);
      };
    });
    await openApp(page, server.url);
    await page.evaluate(() => { window.__cam = import('/js/media/camera.js').then((m) => m.openCamera()); });
    await page.waitForSelector('.camera-shutter');
    await page.waitForFunction(() => document.querySelector('.camera-video').videoWidth > 0);
    await page.waitForTimeout(400);
    // Al abrir, enfoque automático continuo
    assert.ok(await page.evaluate(() => window.__focus.some((a) => a.focusMode === 'continuous')), 'enfoque continuo al abrir');
    const r = await page.locator('.camera-grid').boundingBox();
    const at = { x: r.x + r.width * 0.25, y: r.y + r.height * 0.3 };
    if (desktop) await page.mouse.click(at.x, at.y);
    else await page.touchscreen.tap(at.x, at.y);
    await page.waitForSelector('.camera-focus.on');
    const last = await page.evaluate(() => window.__focus.at(-1));
    assert.equal(last.focusMode, 'single-shot');
    assert.ok(Math.abs(last.pointsOfInterest[0].x - 0.25) < 0.03 && Math.abs(last.pointsOfInterest[0].y - 0.3) < 0.03, JSON.stringify(last));
    const ring = await page.locator('.camera-focus').boundingBox();
    assert.ok(Math.abs(ring.x + ring.width / 2 - at.x) < 3 && Math.abs(ring.y + ring.height / 2 - at.y) < 3, 'el cuadro sale donde se tocó');
    // Tocar un botón no enfoca y la cámara sigue funcionando
    const n = await page.evaluate(() => window.__focus.length);
    await page.click('[data-cam=grid]');
    assert.equal(await page.evaluate(() => window.__focus.length), n);
    await page.click('[data-cam=shot]');
    await page.waitForFunction(shots, 1, { timeout: 8000 });
    await page.click('[data-cam=done]');
    assert.equal(await page.evaluate(() => window.__cam.then((f) => f.length)), 1);
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`casilla «Original» de la cámara y peso en el visor (nº 300, ${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await phoneWithCamera({ desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    const sid = await page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('sheets', p).then((l) => l[0].id), pid);
    await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
    await page.waitForSelector('#photo-mode');
    await settle(page);
    await page.click('#photo-mode');
    const box = await page.locator('.stage').boundingBox();
    await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.5);
    await page.click('.source-btn[data-src=camera]');
    await page.waitForSelector('.camera-modes');
    await page.waitForTimeout(800);
    const q = page.locator('[data-cam=quality]');
    // Marcada de serie; otra foto con la casilla sin marcar
    assert.equal(await q.getAttribute('aria-checked'), 'true');
    await page.click('.camera-shutter');
    await page.waitForFunction(shots, 1, { timeout: 8000 });
    await q.click();
    assert.equal(await q.getAttribute('aria-checked'), 'false');
    await page.click('.camera-shutter');
    await page.waitForFunction(shots, 2, { timeout: 8000 });
    // Todo cabe en la barra de arriba
    const fits = await page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      return r('[data-cam=res]').left >= r('[data-cam=close]').right && r('[data-cam=quality]').right <= innerWidth - 50 && r('[data-cam=res]').right <= r('[data-cam=quality]').left;
    });
    assert.ok(fits, 'los botones de arriba no se pisan');
    // En vídeo no hay casilla: siempre a 720p
    await page.click('.camera-modes [data-mode=video]');
    await page.waitForFunction(() => document.querySelector('.camera').dataset.mode === 'video' && !document.querySelector('.camera.switching'));
    assert.equal(await q.isVisible(), false);
    await page.waitForTimeout(400);
    await page.click('.camera-shutter');
    await page.waitForSelector('.camera.recording');
    await page.waitForTimeout(1300);
    await page.click('.camera-shutter');
    await page.waitForFunction(shots, 3, { timeout: 8000 });
    await page.click('[data-cam=done]');
    await page.waitForSelector('.photo-pin', { timeout: 15000 });
    const saved = await page.evaluate(async (p) => {
      const { db } = await import('/js/core/db.js');
      const { fmtSize } = await import('/js/core/ui.js');
      const m = (await db.byProject('markups', p)).find((x) => x.type === 'photo');
      const out = [];
      for (const id of m.photoIds) {
        const { blob } = await db.get('files', id);
        const video = blob.type.startsWith('video/');
        const el = document.createElement(video ? 'video' : 'img');
        el.src = URL.createObjectURL(blob);
        await new Promise((r, j) => { el.onerror = j; el[video ? 'onloadedmetadata' : 'onload'] = r; });
        out.push({ w: el.videoWidth || el.naturalWidth, h: el.videoHeight || el.naturalHeight, text: fmtSize(blob.size) });
      }
      return out;
    }, pid);
    assert.ok(saved[0].w > 2560, `original: ${saved[0].w}`);
    assert.equal(Math.max(saved[1].w, saved[1].h), 2560, 'optimizada');
    assert.ok(saved[2].h <= 720, 'el vídeo, a 720p');
    // El visor dice lo que pesa cada uno
    if (await page.locator('#photo-mode.active, #photo-mode.on').count()) await page.click('#photo-mode');
    await page.locator('.photo-pin').click({ force: true });
    for (const [i, s] of saved.entries()) {
      if (i) await page.click('.pv-nav.next');
      await page.waitForFunction((t) => document.querySelector('.photo-weight')?.textContent === t, s.text);
      assert.match(s.text, /^[\d,.]+ (KB|MB|GB)$/);
    }
    const apart = await page.evaluate(() => document.querySelector('.photo-weight').getBoundingClientRect().right < document.querySelector('.pv-top').getBoundingClientRect().left);
    assert.ok(apart, 'el peso no pisa los botones');
    // Lo elegido en la cámara se ve en ⚙ › Fotos y cámara
    await page.goto(`${server.url}#/config/fotos`);
    await page.waitForSelector('[data-q].on');
    assert.equal(await page.locator('[data-q].on').getAttribute('data-q'), 'optimized');
    await expectNoErrors(page, errors);
    await context.close();
  });
}
