// Ningún texto se sale de su tarjeta ni ensancha la pantalla (nº 246): cada pantalla con nombres muy largos, en teléfono y en PC.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors } from './helpers.mjs';

let server, browser;
before(async () => { [server, browser] = await Promise.all([serveApp(), launch()]); });
after(async () => { await browser?.close(); await server?.close(); });

/** Textos que sobresalen de su caja (borde o fondo) o de la pantalla, sin contar lo que se desplaza o se recorta con «…». */
function spills() {
  const out = [], width = innerWidth, range = document.createRange();
  if (document.documentElement.scrollWidth > width + 1) out.push(`la página mide ${document.documentElement.scrollWidth} px de ancho`);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.data.trim() || !n.parentElement.checkVisibility({ visibilityProperty: true }) || n.parentElement.closest('.stage, select, svg')) continue;
    range.selectNodeContents(n);
    const t = range.getBoundingClientRect();
    if (t.width < 2) continue;
    for (let box = n.parentElement; box && box !== document.body; box = box.parentElement) {
      const s = getComputedStyle(box);
      if (s.display === 'inline') continue;
      if (s.overflowX !== 'visible') break;
      if (s.borderRightWidth === '0px' && s.backgroundColor === 'rgba(0, 0, 0, 0)') continue;
      const b = box.getBoundingClientRect();
      if (t.right > b.right + 1.5 || t.left < b.left - 1.5) out.push(`«${n.data.trim().slice(0, 60)}» en .${box.className}`);
      break;
    }
  }
  return out;
}

for (const desktop of [false, true]) {
  test(`los textos largos no se salen (${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    try {
      if (!desktop) await page.setViewportSize({ width: 360, height: 780 });
      await openApp(page, server.url);
      const id = await loadDemo(page);
      await page.evaluate(async (pid) => {
        const { db } = await import('/js/core/db.js');
        const long = ' de ventilación mecánica ANDEN_ESTACION_CENTRAL_SECTOR_NORTE_REVISION-04';
        const p = await db.get('projects', pid);
        await db.put('projects', { ...p, name: p.name + long });
        const { createRfi } = await import('/js/project/rfis.js');
        const { addSpec } = await import('/js/project/specs.js');
        await addSpec(p, new File([`5.3 Aislamiento${long}\nEl espesor${long} será de 25 mm.`], `EDI${long}.txt`), `Memorias${long}`);
        const [sheet] = await db.byProject('sheets', pid);
        await createRfi(p, { title: 'Altura' + long, question: 'Nivel' + long, dueDate: '2020-01-01', sheetId: sheet.id, x: 0.5, y: 0.5, assigneeId: (await db.byProject('members', pid))[0].id });
        for (const [store, keys] of [['sheets', ['name']], ['tasks', ['title']], ['members', ['name', 'company', 'email']]]) {
          for (const x of await db.byProject(store, pid)) {
            for (const k of keys) if (x[k]) x[k] += k === 'email' ? '.departamento.de.instalaciones.example.com' : long;
            await db.put(store, x);
          }
        }
      }, id);
      const go = async (hash) => {
        await page.goto('about:blank');
        await openApp(page, server.url, hash);
        // Letra más ancha: la de cada dispositivo es distinta (en la CI, el Panel se ensanchaba y aquí no)
        await page.addStyleTag({ content: 'body, body * { letter-spacing: .05em !important; }' });
        await page.waitForTimeout(250);
      };
      const bad = [];
      const look = async (where) => bad.push(...(await page.evaluate(spills)).map((x) => `${where}: ${x}`));
      const config = ['perfil', 'apariencia', 'fotos', 'avisos', 'copia', 'tutoriales', 'comentarios', 'almacenamiento', 'diagnostico', 'acerca', 'restablecer'];
      const sections = ['dashboard', 'plans', 'tasks', 'rfis', 'specs', 'photos', 'equipment', 'boards', 'metrados', 'models', 'forms', 'team', 'settings', 'trash'];
      for (const hash of ['#/', '#/tareas/abiertas', '#/fotos', ...config.map((s) => `#/config/${s}`), ...sections.map((s) => `#/p/${id}/${s}`)]) {
        await go(hash);
        await look(hash);
      }
      await go('#/config/fotos');
      assert.ok(await page.locator('.stamp-opt').isVisible());
      await go(`#/p/${id}/tasks`);
      await page.evaluate(() => document.querySelector('#f-more').click());
      await look('filtros de tareas');
      await go(`#/p/${id}/rfis`);
      await page.click('.rfi-item');
      await page.waitForSelector('.rfi-card');
      await look('ficha de un RFI');
      await go(`#/p/${id}/specs`);
      if (!desktop) await page.click('[data-tab=chat]');
      await page.fill('.spec-form input', `espesor ANDEN_ESTACION_CENTRAL_SECTOR_NORTE_REVISION-04`);
      await page.click('.spec-form button');
      await page.waitForSelector('.spec-hit');
      await look('respuesta del chat');
      await page.click('.spec-hit');
      await page.waitForSelector('.spec-target');
      await look('documento citado');
      assert.deepEqual(bad, []);
      await expectNoErrors(page, errors);
    } finally {
      await context.close();
    }
  });
}
