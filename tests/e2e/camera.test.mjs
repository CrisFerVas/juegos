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
