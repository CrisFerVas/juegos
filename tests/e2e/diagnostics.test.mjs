// Registro de errores, Diagnóstico, pantalla de rescate y aviso de copia de seguridad.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serveApp, launch, newPhone, openApp, loadDemo } from './helpers.mjs';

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

test('un error inesperado se registra, avisa y aparece en ⚙ › Diagnóstico con informe copiable', async () => {
  const { page, context } = await newPhone(browser);
  await openApp(page, server.url);
  await page.evaluate(() => setTimeout(() => {
    throw new Error('Fallo de prueba 123');
  }));
  await page.waitForSelector('.toast >> text=Algo ha fallado');
  await page.click('.toast >> text=Ver detalles');
  await page.waitForSelector('#diag-body .diag-list');
  assert.match(await page.locator('#diag-body .diag-list').innerText(), /Fallo de prueba 123/);

  await page.click('#diag-copy');
  const report = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(report, /Informe de PlanMark/);
  assert.match(report, /Versión: v\d+/);
  assert.match(report, /Fallo de prueba 123/);

  // Borrar el registro (confirmando)
  await page.click('#diag-clear');
  await page.click('.modal .btn-primary, .modal button[type="submit"]');
  await page.waitForSelector('#diag-body >> text=No se ha registrado ningún error');
  await context.close();
});

test('si un módulo no carga, se muestra la pantalla de rescate en vez de una página en blanco', async () => {
  const broken = await serveApp({ '/js/views/team.js': 'export const roto = ;' });
  const { page, context } = await newPhone(browser);
  await page.goto(broken.url);
  await page.waitForSelector('text=La app no ha podido arrancar', { timeout: 15000 });
  assert.match(await page.locator('#rescue-msg').innerText(), /team\.js|SyntaxError|Unexpected/i);
  await page.click('#rescue-copy');
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /La app no arrancó/);
  await context.close();
  await broken.close();
});

test('aviso de copia de seguridad en la pantalla de inicio: aparece sin copia y se pospone', async () => {
  const { page, context } = await newPhone(browser);
  await openApp(page, server.url);
  assert.equal(await page.locator('#backup-warning').count(), 0, 'sin proyectos no hay aviso');
  await loadDemo(page);
  await page.click('.appbar-home');
  await page.waitForSelector('#backup-warning');
  assert.match(await page.locator('#backup-warning').innerText(), /ninguna copia/);
  await page.click('#backup-later');
  assert.equal(await page.locator('#backup-warning').count(), 0);
  await page.reload();
  await page.waitForSelector('.project-card');
  assert.equal(await page.locator('#backup-warning').count(), 0, 'pospuesto 3 días');

  // Con una copia reciente tampoco aparece
  await page.evaluate(() => {
    localStorage.removeItem('obraplan.backupNagUntil');
    const st = JSON.parse(localStorage.getItem('obraplan.driveBackup') || '{}');
    localStorage.setItem('obraplan.driveBackup', JSON.stringify({ ...st, lastDevice: Date.now() - 86400000 }));
  });
  await page.reload();
  await page.waitForSelector('.project-card');
  assert.equal(await page.locator('#backup-warning').count(), 0);
  await context.close();
});

test('la app es instalable en Android (manifiesto, iconos PNG y service worker)', async () => {
  const { page, context } = await newPhone(browser, { serviceWorkers: 'allow' });
  await page.goto(server.url);
  await page.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker?.ready.then(() => true), null, { timeout: 15000 });
  await page.evaluate(() => navigator.serviceWorker.ready);
  const cdp = await context.newCDPSession(page);
  let errs = [];
  for (let i = 0; i < 10; i++) {
    ({ installabilityErrors: errs } = await cdp.send('Page.getInstallabilityErrors'));
    if (!errs.length) break;
    await page.waitForTimeout(500);
  }
  assert.deepEqual(errs.map((e) => e.errorId), []);
  const { url, data } = await cdp.send('Page.getAppManifest');
  assert.match(url, /manifest\.webmanifest$/);
  const man = JSON.parse(data);
  assert.ok(man.icons.some((i) => i.sizes === '512x512' && i.type === 'image/png'));
  await context.close();
});
