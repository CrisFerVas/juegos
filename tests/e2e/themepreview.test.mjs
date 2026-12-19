// MODO PRUEBA DE PALETAS (nº 218) · prueba aislada: se borra junto con css/theme-preview.css y js/core/theme-preview.js.
// El selector flotante cambia data-theme en <html>, lo recuerda en localStorage «preview_theme», devuelve el claro/oscuro
// original de la app al volver a «Original» y no tapa el botón «+» de la app.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serveApp, launch, newPhone, openApp, loadDemo, settle, expectNoErrors } from './helpers.mjs';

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

const state = (page) => page.evaluate(() => ({
  theme: document.documentElement.getAttribute('data-theme'),
  saved: localStorage.getItem('preview_theme'),
  bg: getComputedStyle(document.body).backgroundColor,
  pressed: document.querySelector('.tpv [aria-pressed="true"]')?.dataset.id,
}));

for (const desktop of [false, true]) {
  test(`prueba de paletas: cambiar, recordar y volver al original (${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    // El usuario tiene elegido el modo oscuro en la app: «Original» debe devolverlo tal cual
    await context.addInitScript(() => localStorage.getItem('preview_seeded') || (localStorage.setItem('obraplan.theme', 'dark'), localStorage.setItem('preview_seeded', '1')));
    await openApp(page, server.url);
    await loadDemo(page);
    await openApp(page, server.url, '#/');
    await settle(page).catch(() => {});

    // Por defecto: Original, sin tocar nada, barra plegada
    let s = await state(page);
    assert.equal(s.theme, 'dark');
    assert.equal(s.saved, null);
    assert.equal(await page.isVisible('.tpv-opt[data-id="obsidian"]'), false);
    if (!desktop) {
      // Plegada no tapa el botón «+» de la app
      const [chip, fab] = [await page.locator('.tpv').boundingBox(), await page.locator('.fab').first().boundingBox()];
      const r = fab.width / 2, cx = fab.x + r, cy = fab.y + r;
      const nx = Math.max(chip.x, Math.min(cx, chip.x + chip.width)), ny = Math.max(chip.y, Math.min(cy, chip.y + chip.height));
      assert.ok(Math.hypot(cx - nx, cy - ny) >= r, 'el selector plegado toca el botón +');
    }

    // Abrir y elegir Obsidian
    await page.click('.tpv-toggle');
    await page.click('.tpv-opt[data-id="obsidian"]');
    s = await state(page);
    assert.deepEqual([s.theme, s.saved, s.pressed, s.bg], ['obsidian', 'obsidian', 'obsidian', 'rgb(14, 17, 22)']);

    // Se mantiene al recargar
    await page.reload();
    await page.waitForFunction(() => window.__obraplanBooted);
    s = await state(page);
    assert.deepEqual([s.theme, s.pressed, s.bg], ['obsidian', 'obsidian', 'rgb(14, 17, 22)']);

    // Nordic y Emerald
    await page.click('.tpv-opt[data-id="nordic"]');
    assert.equal((await state(page)).bg, 'rgb(246, 248, 250)');
    await page.click('.tpv-opt[data-id="emerald"]');
    assert.equal((await state(page)).bg, 'rgb(17, 20, 19)');

    // Si la app cambia su claro/oscuro mientras tanto (⚙ › Apariencia), la paleta sigue y ese pasa a ser el original
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'emerald');

    // Volver a Original: el atributo de la app vuelve y la clave se borra
    await page.click('.tpv-opt[data-id="original"]');
    s = await state(page);
    assert.deepEqual([s.theme, s.saved, s.pressed], ['light', null, 'original']);
    await expectNoErrors(page, errors);
    await context.close();
  });
}
