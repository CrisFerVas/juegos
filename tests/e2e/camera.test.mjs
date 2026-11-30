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
const thumbs = '.camera-dock > .camera-strip .camera-thumb';

test('cámara: varias fotos con miniaturas, vista previa, borrar una y terminar', async () => {
  const { page, context, errors } = await phoneWithCamera();
  await openApp(page, server.url);
  await page.evaluate(() => {
    window.__cam = import('/js/camera.js').then((m) => m.openCamera());
  });
  await page.waitForSelector('.camera-shutter');
  await page.waitForTimeout(1000);
  assert.equal(await page.locator('.camera-modes').count(), 0, 'sin vídeo si no se pide');
  for (let i = 0; i < 3; i++) {
    await page.click('.camera-shutter');
    await page.waitForFunction((n) => document.querySelectorAll('.camera-dock > .camera-strip .camera-thumb').length === n, i + 1, { timeout: 8000 });
  }
  assert.match(await page.locator('.camera-last span').innerText(), /^3$/);
  assert.match(await page.locator('.camera-top [data-cam=done]').innerText(), /Listo\s*3/);

  // Vista previa desde la miniatura: pasar, borrar y volver a la cámara
  await page.click(`${thumbs} >> nth=0`);
  await page.waitForSelector('.camera-preview');
  assert.equal(await page.locator('.camera-preview-top span').innerText(), '1 / 3');
  await page.click('[data-pv=next]');
  assert.equal(await page.locator('.camera-preview-top span').innerText(), '2 / 3');
  await page.click('[data-pv=del]');
  assert.equal(await page.locator('.camera-preview-top span').innerText(), '2 / 2');
  await page.goBack(); // Atrás del móvil: vuelve a la cámara, no la cierra
  await page.waitForSelector('.camera-preview', { state: 'detached' });
  assert.ok(await page.locator('.camera').isVisible());
  assert.equal(await page.locator(thumbs).count(), 2);

  // Cuadrícula (se recuerda) y flash (sin flash en la cámara simulada: avisa)
  await page.click('[data-cam=grid]');
  assert.ok(await page.locator('.camera.show-grid').count());
  await page.click('[data-cam=flash]');
  await page.waitForSelector('.camera-note.on');

  await page.click('.camera-top [data-cam=done]');
  assert.equal(await page.evaluate(() => window.__cam.then((f) => f.length)), 2);
  assert.deepEqual(errors, []);
  await context.close();
});

test('cámara: modo vídeo graba con portada y duración, y se guarda en un punto del plano', async () => {
  const { page, context, errors } = await phoneWithCamera();
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const sid = await page.evaluate(async (p) => (await import('/js/db.js')).db.byProject('sheets', p).then((l) => l[0].id), pid);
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
  await page.waitForFunction(() => document.querySelectorAll('.camera-dock > .camera-strip .camera-thumb').length === 1, null, { timeout: 8000 });
  await page.click('.camera-modes [data-mode=video]');
  await page.waitForFunction(() => document.querySelector('.camera').dataset.mode === 'video' && !document.querySelector('.camera.switching'));
  await page.waitForTimeout(600);
  assert.match(await page.locator('.camera-chip').innerText(), /fps|Vídeo/);
  await page.click('.camera-shutter');
  await page.waitForSelector('.camera.recording');
  assert.ok(await page.locator('.camera-rec').isVisible(), 'contador de grabación');
  await page.waitForTimeout(2200);
  assert.match(await page.locator('.camera-rec b').innerText(), /^00:0[2-3]$/);
  await page.click('.camera-shutter');
  await page.waitForFunction(() => document.querySelectorAll('.camera-dock > .camera-strip .camera-thumb').length === 2, null, { timeout: 8000 });
  assert.equal(await page.locator('.camera.recording').count(), 0);
  assert.match(await page.locator(`${thumbs}.is-video small`).innerText(), /00:0[2-3]/);
  // Vista previa del vídeo con reproductor
  await page.click(`${thumbs}.is-video`);
  await page.waitForSelector('.camera-preview video[controls]');
  await page.click('[data-pv=done]');
  // Diálogo del punto: «1 foto y 1 vídeo»
  await page.waitForSelector('.modal .photo-previews');
  assert.match(await page.locator('.modal-head h2').innerText(), /1 foto y 1 vídeo/);
  assert.equal(await page.locator('.modal .pp-video video').count(), 1);
  await page.click('.modal [type=submit]');
  await page.waitForSelector('.photo-pin', { timeout: 15000 });
  const pin = await page.evaluate(async (p) => {
    const { db } = await import('/js/db.js');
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
  assert.equal(await page.locator('[data-pv=annotate]').count(), 0);
  await expectNoErrors(page, errors);
  await context.close();
});

test('cámara en PC: Espacio dispara, Esc cierra', async () => {
  const { page, context, errors } = await phoneWithCamera({ desktop: true });
  await openApp(page, server.url);
  await page.evaluate(() => {
    window.__cam = import('/js/camera.js').then((m) => m.openCamera({ video: true }));
  });
  await page.waitForSelector('.camera-shutter');
  await page.waitForTimeout(1000);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => document.querySelectorAll('.camera-dock > .camera-strip .camera-thumb').length === 1, null, { timeout: 8000 });
  await page.keyboard.press('Escape');
  await page.waitForSelector('.camera', { state: 'detached' });
  assert.equal(await page.evaluate(() => window.__cam.then((f) => f.length)), 0, 'Esc = cancelar');
  assert.deepEqual(errors, []);
  await context.close();
});

test('sello en las fotos: fecha, proyecto, autor y GPS impresos en la foto de la cámara (nº 134)', async () => {
  const { page, context, errors } = await phoneWithCamera();
  await context.grantPermissions(['camera', 'microphone', 'geolocation'], { origin: server.url.replace(/\/$/, '') });
  await context.setGeolocation({ latitude: -12.12195, longitude: -77.03031, accuracy: 8 });
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await page.evaluate(() => localStorage.setItem('obraplan.user', 'Fernando'));
  // Configuración › Fotos y cámara: activarlo; la vista previa muestra lo que se imprimirá
  await page.goto(`${server.url}#/config/fotos`);
  await page.waitForSelector('#stamp-on');
  await settle(page);
  assert.equal(await page.isChecked('#stamp-on'), false, 'apagado por defecto');
  assert.ok(await page.locator('#stamp-sub.off').count());
  await page.check('#stamp-on');
  assert.match(await page.locator('#stamp-preview').innerText(), /\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}[\s\S]*Nombre del proyecto · Fernando[\s\S]*12\.12195° S, 77\.03031° O \(±8 m\)/);
  // Foto con la cámara dentro de un proyecto: la parte de abajo queda oscura (franja del sello) y la de arriba no
  await page.goto(`${server.url}#/p/${pid}/plans`);
  await page.waitForSelector('#q');
  await page.evaluate(() => { window.__cam = import('/js/camera.js').then((m) => m.openCamera()); });
  await page.waitForSelector('.camera-shutter');
  await page.waitForTimeout(1200);
  await page.click('.camera-shutter');
  await page.waitForSelector('.camera-dock > .camera-strip .camera-thumb');
  await page.click('.camera-top [data-cam=done]');
  const lum = await page.evaluate(async () => {
    const [shot] = await window.__cam;
    const bmp = await createImageBitmap(shot);
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const g = c.getContext('2d');
    g.drawImage(bmp, 0, 0);
    const avg = (y0, y1) => {
      const d = g.getImageData(0, Math.round(bmp.height * y0), bmp.width, Math.round(bmp.height * (y1 - y0))).data;
      let s = 0;
      for (let i = 0; i < d.length; i += 4 * 37) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      return s / (d.length / (4 * 37));
    };
    return { top: avg(0.05, 0.25), bottom: avg(0.93, 0.99) };
  });
  assert.ok(lum.bottom < lum.top * 0.75, JSON.stringify(lum));
  // Directamente: las líneas del sello y la franja en una imagen blanca
  const r = await page.evaluate(async () => {
    const { stampPhoto, stampLines } = await import('/js/photostamp.js');
    const c = document.createElement('canvas'); c.width = 1200; c.height = 900;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1200, 900);
    const out = await stampPhoto(await new Promise((res) => c.toBlob(res, 'image/jpeg')), { at: new Date(2026, 10, 30, 14, 5, 9), project: 'Torre Miraflores', author: 'Fernando' });
    const bmp = await createImageBitmap(out);
    const k = new OffscreenCanvas(1200, 900).getContext('2d'); k.drawImage(bmp, 0, 0);
    const px = (x, y) => [...k.getImageData(x, y, 1, 1).data].slice(0, 3);
    return { lines: stampLines({ at: new Date(2026, 10, 30, 14, 5, 9), project: 'Torre Miraflores', author: 'Fernando' }), corner: px(1190, 895), top: px(600, 50), w: bmp.width };
  });
  assert.deepEqual(r.lines, ['30/11/2026 14:05:09', 'Torre Miraflores · Fernando']);
  assert.equal(r.w, 1200, 'mantiene la resolución');
  assert.ok(r.corner.every((v) => v < 120) && r.top.every((v) => v > 240), JSON.stringify(r));
  await expectNoErrors(page, errors);
  await context.close();
});

for (const desktop of [false, true]) {
  test(`cámara: vista previa del sello en directo, botón para activarlo y ajustes dentro de la cámara (nº 135, ${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await phoneWithCamera(desktop ? { desktop: true } : {});
    await context.grantPermissions(['camera', 'microphone', 'geolocation'], { origin: server.url.replace(/\/$/, '') });
    await context.setGeolocation({ latitude: -12.12195, longitude: -77.03031, accuracy: 8 });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await page.evaluate(() => localStorage.setItem('obraplan.user', 'Fernando'));
    await page.goto(`${server.url}#/p/${pid}/plans`);
    await page.waitForSelector('#q');
    await page.evaluate(() => { window.__cam = import('/js/camera.js').then((m) => m.openCamera()); });
    await page.waitForSelector('.camera-shutter');
    await page.waitForTimeout(800);
    // Apagado: sin sello en la imagen
    assert.equal(await page.locator('.camera-stamp').isVisible(), false);
    // Activarlo con su botón (en PC, con la tecla S): se ve en directo con la fecha, el proyecto, el autor y el GPS
    if (desktop) await page.keyboard.press('s');
    else await page.click('[data-cam=stamp]');
    await page.waitForSelector('.camera-stamp', { state: 'visible' });
    assert.equal(await page.getAttribute('[data-cam=stamp]', 'aria-pressed'), 'true');
    await page.waitForFunction(() => /° S/.test(document.querySelector('.camera-stamp-band').textContent), null, { timeout: 10000 });
    const txt = await page.locator('.camera-stamp-band').innerText();
    assert.match(txt, /\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}\s+Oficinas Centro Norte · Fernando\s+12\.12195° S, 77\.03031° O/);
    // El sello se ve entero, dentro de la pantalla y encima de los controles de abajo
    const band = await page.locator('.camera-stamp-band').boundingBox();
    const vp = page.viewportSize();
    assert.ok(band.y + band.height <= vp.height && band.y > 0, JSON.stringify(band));
    // …justo al pie de la imagen (donde saldrá en la foto), no a media imagen, y por encima de los botones de abajo
    const img = await page.locator('.camera-stamp').boundingBox();
    assert.ok(Math.abs(band.y + band.height - (img.y + img.height)) < 2, `el sello no está al pie de la imagen: ${JSON.stringify({ band, img })}`);
    const zooms = await page.locator('.camera-zooms').boundingBox();
    assert.ok(band.y + band.height <= zooms.y, `tapado por los controles: ${JSON.stringify({ band, zooms })}`);
    // Al desactivarlo, la imagen vuelve a ocupar toda la pantalla
    await page.click('[data-cam=stamp]');
    await page.waitForFunction(() => document.querySelector('.camera-video').style.top === '0px');
    await page.click('[data-cam=stamp]');
    await page.waitForSelector('.camera-stamp', { state: 'visible' });
    // Ajustes dentro de la cámara: quitar el GPS se ve al momento en la vista previa
    await page.click('[data-cam=settings]');
    await page.waitForSelector('.camera-settings');
    assert.equal(await page.isChecked('.camera-settings [data-cs=on]'), true);
    await page.click('.camera-settings .cs-row:has([data-cs=gps])');
    await page.waitForFunction(() => !/° S/.test(document.querySelector('.camera-stamp-band').textContent));
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('obraplan.photoStamp')).gps), false);
    await page.click('.camera-settings [data-q=optimized]');
    assert.equal(await page.evaluate(() => localStorage.getItem('obraplan.photoQuality')), 'optimized');
    // Atrás (teléfono) o ✕ (PC) cierra solo los ajustes, no la cámara
    if (desktop) await page.click('.camera-settings [data-cs=close]');
    else await page.goBack();
    await page.waitForSelector('.camera-settings', { state: 'detached' });
    assert.ok(await page.locator('.camera').isVisible());
    // Foto y después «Todos los ajustes»: la cámara se cierra con la foto y se abre ⚙ › Fotos y cámara
    await page.click('.camera-shutter');
    await page.waitForSelector('.camera-dock > .camera-strip .camera-thumb');
    await page.click('[data-cam=settings]');
    await page.click('.camera-settings [data-cs=more]');
    const shots = await page.evaluate(() => window.__cam.then((l) => l.length));
    assert.equal(shots, 1, 'lo hecho se conserva');
    await page.waitForFunction(() => location.hash === '#/config/fotos');
    await page.waitForSelector('#stamp-on');
    assert.equal(await page.isChecked('#stamp-on'), true);
    await expectNoErrors(page, errors);
    await context.close();
  });
}
