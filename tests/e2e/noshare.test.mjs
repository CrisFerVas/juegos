// Nada sale de la app por el menú «Compartir» del teléfono (nº 299): ni WhatsApp, ni correo, ni enlaces con una copia del proyecto.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors, settle } from './helpers.mjs';

const ROOT = new URL('../../', import.meta.url);
let server, browser;
before(async () => {
  server = await serveApp();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

test('el código no usa el menú «Compartir» ni se ofrece como destino de otras apps', async () => {
  const files = (await readdir(new URL('js/', ROOT), { recursive: true })).filter((f) => f.endsWith('.js'));
  assert.ok(files.length > 100);
  for (const f of files) assert.doesNotMatch(await readFile(new URL(`js/${f}`, ROOT), 'utf8'), /navigator\s*\??\.\s*(share|canShare)\b|whatsapp|wa\.me/i, f);
  assert.equal(JSON.parse(await readFile(new URL('manifest.webmanifest', ROOT), 'utf8')).share_target, undefined);
});

for (const desktop of [false, true]) {
  test(`ninguna pantalla ofrece enviar datos fuera (${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    // Un navegador que sí sabe compartir: aun así, la app no lo ofrece
    await page.addInitScript(() => {
      navigator.canShare = () => true;
      navigator.share = async () => { window.__shared = true; };
    });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    const clean = async (sel, where) => assert.doesNotMatch(await page.locator(sel).innerText(), /compartir|whatsapp|enviar copia/i, where);
    for (const [hash, ready] of [[`#/p/${pid}/team`, '#add'], ['#/config/copia', '#bk-device-restore'], ['#/config/comentarios', '#fb-text']]) {
      await page.goto(`${server.url}${hash}`);
      await page.waitForSelector(ready);
      await settle(page);
      await clean('#view', hash);
    }
    // El enlace antiguo de «Recibir un proyecto» lleva al inicio
    await page.goto(`${server.url}#/recibir?p=Obra&de=Ana`);
    await page.waitForSelector('.project-card');
    await settle(page);
    await page.click('.project-more');
    await page.waitForSelector('[data-pm=backup]');
    await clean('.modal', 'menú del proyecto');
    assert.equal(await page.locator('[data-pm=share]').count(), 0);
    assert.equal(await page.evaluate(() => window.__shared), undefined);
    await expectNoErrors(page, errors);
    await context.close();
  });
}
