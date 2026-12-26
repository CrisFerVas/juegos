// Verificación en dos pasos (nº 267) con el servidor de equipo: activarla con el QR, entrar con código o con uno de recuperación,
// desactivarla, y descargar mis datos. En teléfono y en PC.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../server/app.js';
import { totpCode } from '../../server/twofactor.js';
import { launch, newPhone, expectNoErrors } from './helpers.mjs';

const PW = 'tres-palabras-al-azar';
const SHOTS = process.env.SHOTS;
let api, url, dataDir, browser;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'planmark-dos-'));
  api = createApp({ dataDir, ipLimit: 1000 });
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${api.address().port}/`;
  browser = await launch();
});
after(async () => {
  await browser?.close();
  api.closeAllConnections();
  await new Promise((r) => api.close(r));
  fs.rmSync(dataDir, { recursive: true, force: true });
});
const shot = (page, name) => (SHOTS ? page.waitForTimeout(250).then(() => page.screenshot({ path: path.join(SHOTS, `${name}.png`) })) : null);
const bytes = (s) => Buffer.from([...s].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('').match(/.{8}/g).map((b) => parseInt(b, 2)));

for (const desktop of [false, true]) {
  test(`dos pasos: activar, entrar y desactivar (${desktop ? 'PC' : 'teléfono'})`, async () => {
    const t = desktop ? 'pc' : 'tel';
    const email = `rosa-${t}@x.test`;
    const { page, context, errors } = await newPhone(browser, { desktop });
    const submit = () => page.click('.modal [type=submit]');
    const enter = async () => {
      await page.waitForSelector('#auth-form');
      await page.fill('[name=email]', email);
      await page.fill('[name=password]', PW);
      await page.click('#auth-form [type=submit]');
    };
    await page.goto(url);
    await page.click('[data-mode=register]');
    await page.fill('[name=name]', 'Rosa Quispe');
    await page.fill('[name=email]', email);
    await page.fill('[name=password]', '12345678');
    await page.click('#auth-form [type=submit]');
    await page.waitForSelector('text=muy fácil de adivinar');
    await page.fill('[name=password]', PW);
    await page.click('#auth-form [type=submit]');
    await page.waitForFunction(() => document.querySelector('#view')?.children.length > 0);

    await page.evaluate(() => (location.hash = '#/account'));
    await page.click('#two-step');
    await page.fill('.modal [name=password]', PW);
    await submit();
    await page.waitForSelector('.two-step-qr svg');
    await shot(page, `${t}-qr`);
    const secret = bytes((await page.textContent('.two-step-key code')).replace(/\s/g, ''));
    assert.match(await page.getAttribute('.modal a.btn', 'href'), /^otpauth:/);
    await page.fill('.modal [name=code]', '000000');
    await submit();
    await page.waitForSelector('.modal .auth-error:not([hidden])');
    await page.waitForTimeout(550); // un segundo envío en menos de medio segundo se toma por un doble toque
    await page.fill('.modal [name=code]', totpCode(secret, Math.floor(Date.now() / 30000) - 1));
    await submit();
    await page.waitForSelector('.codes-list'); // no tenía códigos de recuperación: se crean aquí
    const codes = await page.locator('.codes-list code').allTextContents();
    await submit();
    await page.waitForFunction(() => /Activada/.test(document.querySelector('#two-step-status').textContent) && /8/.test(document.querySelector('#recovery-status').textContent));
    await shot(page, `${t}-cuenta`);

    await page.waitForSelector('.modal', { state: 'detached' }); // mientras se cierra una ventana, la app descarta los toques
    await page.waitForTimeout(400);
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('#my-data')]);
    const data = JSON.parse(fs.readFileSync(await file.path(), 'utf8'));
    assert.deepEqual([data.cuenta.email, data.cuenta.dosPasos], [email, true]);

    // Entrar: contraseña y código
    await page.click('#logout');
    await enter();
    await page.waitForSelector('text=Segundo paso');
    await shot(page, `${t}-segundo`);
    await page.fill('[name=code]', '111111');
    await page.click('#auth-form [type=submit]');
    await page.waitForSelector('.auth-error');
    await page.fill('[name=code]', totpCode(secret, Math.floor(Date.now() / 30000)));
    await page.click('#auth-form [type=submit]');
    await page.waitForFunction(() => document.querySelector('#view')?.children.length > 0);

    // Contraseña olvidada: un código de recuperación y, como segundo paso, otro
    await page.evaluate(() => (location.hash = '#/account'));
    await page.click('#logout');
    await page.waitForSelector('#auth-form');
    await page.click('[data-mode=recover]');
    await page.fill('[name=email]', email);
    await page.fill('[name=code]', codes[0]);
    await page.fill('[name=password]', 'otra-frase-distinta');
    await page.click('#auth-form [type=submit]');
    await page.waitForSelector('text=Segundo paso');
    await page.fill('[name=code]', codes[1]);
    await page.click('#auth-form [type=submit]');
    await page.waitForFunction(() => document.querySelector('#view')?.children.length > 0);

    await page.evaluate(() => (location.hash = '#/account'));
    await page.waitForFunction(() => /Activada/.test(document.querySelector('#two-step-status')?.textContent));
    await page.click('#two-step');
    // La ventana pone el cursor en su primer campo a los 30 ms: si cae a mitad del segundo `fill`, el código acaba en la contraseña
    await page.waitForFunction(() => document.activeElement?.matches('.modal [name=password]'));
    await page.fill('.modal [name=password]', 'otra-frase-distinta');
    await page.fill('.modal [name=code]', codes[2]);
    await submit();
    await page.waitForFunction(() => /Desactivada/.test(document.querySelector('#two-step-status').textContent));
    await expectNoErrors(page, errors);
    await context.close();
  });
}
