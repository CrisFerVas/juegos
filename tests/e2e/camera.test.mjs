// Cámara integrada con una cámara simulada de Chromium: varias fotos, miniaturas, vista previa y borrar.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serveApp, newPhone, openApp } from './helpers.mjs';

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

test('cámara: varias fotos con miniaturas, vista previa, borrar una y terminar', async () => {
  const { page, context, errors } = await newPhone(browser);
  await context.grantPermissions(['camera'], { origin: server.url.replace(/\/$/, '') });
  await openApp(page, server.url);
  await page.evaluate(() => {
    window.__cam = import('/js/camera.js').then((m) => m.openCamera());
  });
  await page.waitForSelector('.camera-shutter');
  await page.waitForTimeout(1000);
  for (let i = 0; i < 3; i++) {
    await page.click('.camera-shutter');
    await page.waitForFunction((n) => document.querySelectorAll('.camera > .camera-strip .camera-thumb').length === n, i + 1, { timeout: 8000 });
  }
  assert.match(await page.locator('.camera-last span').innerText(), /^3$/);
  assert.match(await page.locator('.camera-bottom [data-cam=done]').innerText(), /Listo \(3\)/);

  // Vista previa desde la miniatura: pasar, borrar y volver a la cámara
  await page.click('.camera > .camera-strip .camera-thumb >> nth=0');
  await page.waitForSelector('.camera-preview');
  assert.equal(await page.locator('.camera-preview-top span').innerText(), '1 / 3');
  await page.click('[data-pv=next]');
  assert.equal(await page.locator('.camera-preview-top span').innerText(), '2 / 3');
  await page.click('[data-pv=del]');
  assert.equal(await page.locator('.camera-preview-top span').innerText(), '2 / 2');
  await page.goBack(); // Atrás del móvil: vuelve a la cámara, no la cierra
  await page.waitForSelector('.camera-preview', { state: 'detached' });
  assert.ok(await page.locator('.camera').isVisible());
  assert.equal(await page.locator('.camera > .camera-strip .camera-thumb').count(), 2);

  await page.click('.camera-bottom [data-cam=done]');
  assert.equal(await page.evaluate(() => window.__cam.then((f) => f.length)), 2);
  assert.deepEqual(errors, []);
  await context.close();
});
