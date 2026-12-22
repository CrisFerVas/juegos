// Metrados (nº 201): partida nueva desde el plano, trazar un recorrido, pintar (y quitar) el avance, deshacer, resumen por
// semana y por mes en la pantalla «Metrados» y Excel. En teléfono (toques y arrastres táctiles) y en PC (ratón y teclado).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors, until, settle } from './helpers.mjs';

let server, browser;
before(async () => {
  server = await serveApp();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

/** Plano en blanco de 1200 × 600 px con escala: el ancho son 100 m. Sin tareas encima. */
async function addPlan(page, pid, { scale = true, id = 'mt-1', name = 'M-10 Ductos' } = {}) {
  await page.evaluate(async ({ p, scale, id, name }) => {
    const { db, saveFile } = await import('/js/core/db.js');
    const c = document.createElement('canvas');
    c.width = 1200;
    c.height = 600;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 1200, 600);
    g.strokeStyle = '#bbb';
    for (let x = 0; x <= 1200; x += 100) g.strokeRect(x, 0, 0, 600);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const fileId = await saveFile(p, blob, 'plano.png');
    await db.put('sheets', { id, projectId: p, name, folder: 'Clima', version: 1, fileId, thumbId: fileId, width: 1200, height: 600, createdAt: Date.now(),
      ...(scale ? { calibration: { method: 'scale', metersPerWidth: 100 } } : {}) });
  }, { p: pid, scale, id, name });
}

async function openPlan(page, pid, sheetId) {
  const url = `${server.url}#/p/${pid}/plans/${sheetId}`;
  if (page.url() === url) await page.reload(); // ya estaba en ese plano: se vuelve a abrir
  else await page.goto(url);
  await page.waitForSelector('#stage img', { timeout: 15000 });
  await settle(page);
}

/** Arrastre de (fx0, fy) a (fx1, fy) de la hoja: ratón en PC, dedo (CDP) en el teléfono. */
async function drag(page, desktop, cdp, f0, f1, fy = 0.5) {
  const box = await page.locator('#stage img').boundingBox();
  const pt = (f) => ({ x: Math.round(box.x + box.width * f), y: Math.round(box.y + box.height * fy) });
  const a = pt(f0), b = pt(f1);
  const steps = 8;
  if (desktop) {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let i = 1; i <= steps; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps);
    await page.mouse.up();
  } else {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] });
    for (let i = 1; i <= steps; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + ((b.x - a.x) * i) / steps, y: a.y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await page.waitForTimeout(150);
}
const tapAt = async (page, desktop, fx, fy = 0.5) => {
  const box = await page.locator('#stage img').boundingBox();
  const [x, y] = [box.x + box.width * fx, box.y + box.height * fy];
  return desktop ? page.mouse.click(x, y) : page.touchscreen.tap(x, y);
};
/** Primera vez que se abre el menú de metrados: aviso de función beta. */
async function betaNotice(page) {
  await page.click('#run-btn');
  await page.waitForSelector('.tut-wrap');
  assert.match(await page.locator('.tut-wrap').innerText(), /beta[\s\S]*en pruebas/i);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.tut-wrap', { state: 'detached' });
  if (!(await page.locator('#run-menu').isVisible())) await page.click('#run-btn');
}
const runsOf = (page, pid) => page.evaluate(async (p) => (await import('/js/plans/runs.js')).runDocs(p), pid);
const metersDone = (run) => run.done.reduce((s, d) => s + (d.b - d.a), 0);

function readStoreZip(buf) {
  const out = new Map();
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    const size = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28), off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    out.set(name, buf.toString('utf8', start, start + size));
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return out;
}

for (const desktop of [false, true]) {
  test(`metrados (${desktop ? 'PC' : 'teléfono'}): partida, recorrido, pintar avance, semana/mes y Excel (nº 201)`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    const cdp = desktop ? null : await context.newCDPSession(page);
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await addPlan(page, pid);

    // Pantalla vacía con los pasos
    await page.goto(`${server.url}#/p/${pid}/metrados`);
    await page.waitForSelector('.mt-empty');
    assert.match(await page.locator('.mt-empty').innerText(), /Escala de los planos/);
    assert.match(await page.locator('.page-head').innerText(), /Función beta, en pruebas/);
    assert.equal(await page.locator('.nav-item .beta-tag').count(), 1, 'también en el menú');

    // En el plano: regla › Nueva partida
    await openPlan(page, pid, 'mt-1');
    await betaNotice(page);
    await page.waitForSelector('#run-menu [data-run-act="new"]');
    assert.equal(await page.locator('#run-menu [data-run-act="paint"]').count(), 0, 'sin recorridos no hay «Pintar avance»');
    await page.click('#run-menu [data-run-act="new"]');
    await page.waitForSelector('.modal [name=name]');
    await page.fill('.modal [name=name]', 'Ducto de impulsión');
    await page.click('.modal [type=submit]');
    await page.waitForSelector('.modal', { state: 'detached' });
    await page.waitForSelector('#run-bar:not(.hidden)');
    assert.equal(await page.locator('#run-title').innerText(), 'Ducto de impulsión');
    assert.ok(!(await page.locator('#view-rail').isVisible()), 'la barra lateral se oculta');
    const vp = page.viewportSize();
    const bar = await page.locator('#run-bar').boundingBox();
    assert.ok(bar.x >= 0 && bar.x + bar.width <= vp.width && bar.y + bar.height <= vp.height, 'la barra cabe');

    // Dos tramos: de 0,2 a 0,4 y de 0,4 a 0,6 (40 m en total con 0,1 m/px)
    await drag(page, desktop, cdp, 0.2, 0.4);
    await drag(page, desktop, cdp, 0.3, 0.6); // empiece donde empiece, sigue desde el final del anterior
    assert.match(await page.locator('#run-info').innerText(), /2 tramos · (39,[5-9]\d|40,[0-4]\d) m/);
    if (desktop) await page.keyboard.press('Enter');
    else await page.click('#run-finish');
    await until(page, async (p) => (await (await import('/js/plans/runs.js')).runDocs(p)).length === 1, pid);
    let [run] = await runsOf(page, pid);
    assert.equal(run.points.length, 3);
    // Puntos exactos para comprobar las cuentas (el arrastre de la prueba redondea a píxeles de pantalla)
    await page.evaluate(async (r) => {
      const { db } = await import('/js/core/db.js');
      await db.put('markups', { ...r, points: [[0.2, 0.5], [0.4, 0.5], [0.6, 0.5]] });
    }, run);
    await openPlan(page, pid, 'mt-1');
    assert.ok(await page.locator('#view-rail').isVisible(), 'la barra lateral vuelve');
    assert.equal(await page.locator('svg.runs .run').count(), 1);
    // 👁 › Metrados (1)
    assert.equal(await page.locator('#filter-runs').innerText(), 'Metrados (1)');

    // Pintar avance: de 0,2 a 0,4 (la mitad: 20 m)
    await page.click('#run-btn');
    await page.click('#run-menu [data-run-act="paint"]');
    await page.waitForSelector('#run-bar:not(.hidden)');
    assert.equal(await page.locator('#run-title').innerText(), 'Pintar avance');
    await drag(page, desktop, cdp, 0.2, 0.4);
    await until(page, async (p) => (await (await import('/js/plans/runs.js')).runDocs(p))[0]?.done?.length > 0, pid);
    [run] = await runsOf(page, pid);
    assert.ok(Math.abs(metersDone(run) - 0.5) < 0.02, `mitad pintada: ${metersDone(run)}`);
    assert.equal(await page.locator('svg.runs .run-done').count(), 1);
    await page.evaluate(async () => {
      const { db } = await import('/js/core/db.js');
      const { runDocs } = await import('/js/plans/runs.js');
      const [r] = await runDocs(location.hash.split('/')[2]);
      r.done = [{ a: 0, b: 0.5, at: Date.now(), by: 'Yo' }];
      await db.put('markups', r);
    });
    await openPlan(page, pid, 'mt-1');
    await page.click('#run-btn');
    await page.click('#run-menu [data-run-act="paint"]');
    await page.waitForSelector('#run-bar:not(.hidden)');
    // Tocar un tramo sin arrastrar lo marca entero (el segundo tramo, de 0,4 a 0,6)
    await tapAt(page, desktop, 0.5);
    await until(page, async (p) => {
      const [r] = await (await import('/js/plans/runs.js')).runDocs(p);
      return r.done.reduce((s, d) => s + d.b - d.a, 0) > 0.98;
    }, pid);
    // Deshacer el toque: vuelve a la mitad
    if (desktop) await page.keyboard.press('Backspace');
    else await page.click('#run-undo');
    await until(page, async (p) => {
      const [r] = await (await import('/js/plans/runs.js')).runDocs(p);
      return Math.abs(r.done.reduce((s, d) => s + d.b - d.a, 0) - 0.5) < 0.02;
    }, pid);
    if (desktop) await page.keyboard.press('Escape'); // Esc sale del modo
    else await page.click('#run-finish'); // «Listo»
    await page.waitForSelector('#run-bar.hidden', { state: 'attached' });

    // Tocar el recorrido en modo normal: su resumen con metros y %
    await tapAt(page, desktop, 0.5);
    await page.waitForSelector('.modal .run-sum');
    await page.waitForTimeout(350); // el mismo toque no pulsa el botón que aparece bajo el dedo: la ficha sigue abierta
    assert.ok(await page.locator('.modal .run-sum').isVisible());
    const sum = await page.locator('.modal .run-sum').innerText();
    assert.match(sum, /40,00 m/);
    assert.match(sum, /20,00 m \(50 %\)/);
    await page.click('.modal [data-close]');
    await page.waitForSelector('.modal', { state: 'detached' });

    // Un avance de hace 40 días (otro mes y otra semana) para el resumen por periodos
    await page.evaluate(async () => {
      const { db } = await import('/js/core/db.js');
      const { runDocs } = await import('/js/plans/runs.js');
      const [r] = await runDocs(location.hash.split('/')[2]);
      r.done.push({ a: 0.75, b: 1, at: Date.now() - 40 * 864e5, by: 'Ana' });
      await db.put('markups', r);
    });

    // Pantalla Metrados: totales, semana y mes
    await page.goto(`${server.url}#/p/${pid}/metrados`);
    await page.waitForSelector('.mt-item');
    const total = await page.locator('.mt-total').innerText();
    assert.match(total, /40,00 m/);
    assert.match(total, /30,00 m/); // 20 + 10
    assert.match(total, /75,0 %/);
    assert.equal(await page.locator('.mt-table tbody tr').count(), 2, 'dos semanas con avance');
    assert.match(await page.locator('.mt-table tbody tr').first().innerText(), /Semana del .*20,00 m.*75,0 %/s);
    await page.click('[data-period="month"]');
    assert.equal(await page.locator('.mt-table tbody tr').count(), 2, 'dos meses');
    assert.match(await page.locator('.mt-card-head h3').innerText(), /mes/);
    assert.match(await page.locator('.mt-sheets').innerText(), /M-10 Ductos/);

    // Excel
    const dl = page.waitForEvent('download');
    await page.click('#mt-xlsx');
    const file = await dl;
    assert.match(file.suggestedFilename(), /^Metrados-.+-\d{4}-\d\d-\d\d\.xlsx$/);
    const zip = readStoreZip(await readFile(await file.path()));
    assert.match(zip.get('xl/workbook.xml'), /name="Resumen"[\s\S]*name="Por semana"[\s\S]*name="Por mes"[\s\S]*name="Por plano"[\s\S]*name="Detalle avance"/);
    const s1 = zip.get('xl/worksheets/sheet1.xml');
    assert.ok(s1.includes('Ducto de impulsión') && s1.includes('TOTAL'));
    assert.match(s1, /<v>40(\.0+\d*)?<\/v>/, 'proyectado 40 m');
    assert.equal((zip.get('xl/worksheets/sheet2.xml').match(/<row /g) || []).length, 3, 'cabecera + 2 semanas');
    assert.ok(zip.get('xl/worksheets/sheet5.xml').includes('Ana'));

    // Partidas: eliminar una partida borra sus recorridos
    await page.click('#mt-items');
    await page.waitForSelector('#mt-item-list [data-del]');
    await page.click('#mt-item-list [data-del]');
    await page.waitForSelector('.modal .btn-danger');
    await page.locator('.modal .btn-danger').last().click();
    await until(page, async (p) => (await (await import('/js/plans/runs.js')).runDocs(p)).length === 0, pid);
    await expectNoErrors(page, errors);
    await context.close();
  });
}

test('metrados: plano sin escala avisa y no cuenta metros (nº 201)', async () => {
  const { page, context, errors } = await newPhone(browser);
  const cdp = await context.newCDPSession(page);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await addPlan(page, pid, { scale: false, id: 'mt-2', name: 'M-11 Sin escala' });
  await openPlan(page, pid, 'mt-2');
  await betaNotice(page);
  await page.click('#run-menu [data-run-act="new"]');
  await page.fill('.modal [name=name]', 'Tubería AH');
  await page.click('.modal [type=submit]');
  await page.waitForSelector('.modal', { state: 'detached' });
  await page.waitForSelector('#run-bar:not(.hidden)');
  assert.ok(await page.locator('#run-scale').isVisible(), 'sin escala: se ofrece ponerla');
  await drag(page, false, cdp, 0.2, 0.5);
  await page.click('#run-close'); // al salir se guarda lo trazado
  await until(page, async (p) => (await (await import('/js/plans/runs.js')).runDocs(p)).length === 1, pid);
  await page.goto(`${server.url}#/p/${pid}/metrados`);
  await page.waitForSelector('.mt-warn');
  assert.match(await page.locator('.mt-warn').first().innerText(), /sin escala/);
  assert.match(await page.locator('.mt-sheets').innerText(), /Sin escala/);
  // Con la escala general del proyecto (nº 233) ya cuenta, sin tocar el plano: 0,3 del ancho × 100 m
  await page.evaluate(async (p) => {
    const { db } = await import('/js/core/db.js');
    await db.put('projects', { ...(await db.get('projects', p)), planScale: { mPerPx: 100 / 1200, w: 1200, h: 600 } });
  }, pid);
  await page.reload();
  await page.waitForSelector('.mt-total');
  assert.equal(await page.locator('.mt-warn').count(), 0);
  assert.match(await page.locator('.mt-total').innerText(), /(29,[5-9]|30,[0-4])\d m/);
  await openPlan(page, pid, 'mt-2');
  await tapAt(page, false, 0.35);
  await page.waitForSelector('.modal .run-sum');
  assert.match(await page.locator('.modal .run-sum').innerText(), /(29,[5-9]|30,[0-4])\d m/);
  await expectNoErrors(page, errors);
  await context.close();
});

test('metrados: en horizontal el menú cabe aunque haya muchas partidas (nº 234)', async () => {
  const { page, context, errors } = await newPhone(browser);
  await page.setViewportSize({ width: 832, height: 384 });
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await addPlan(page, pid);
  await page.evaluate(async (p) => {
    const { db } = await import('/js/core/db.js');
    for (let i = 1; i <= 9; i++) await db.put('quantities', { id: `p${i}`, projectId: p, name: `Partida ${i}`, color: '#2563eb', unit: 'm', createdAt: i });
  }, pid);
  await openPlan(page, pid, 'mt-1');
  await betaNotice(page);
  const box = await page.locator('#run-menu').boundingBox();
  const top = await page.locator('.viewer-toolbar').boundingBox();
  assert.ok(box.y >= top.y + top.height && box.y + box.height <= 384 && box.x >= 0, JSON.stringify(box));
  await page.click('[data-run-item="p9"]');
  await page.waitForSelector('#run-bar:not(.hidden)');
  assert.equal(await page.locator('#run-title').innerText(), 'Partida 9');
  await expectNoErrors(page, errors);
  await context.close();
});
