// Que lo que la app dice sea verdad (auditoría nº 255): medidas con valores conocidos, partes que no pierden lo escrito, fechas en la
// hora de Perú, CSV que se puede abrir en Excel sin riesgo y aviso claro cuando el teléfono se queda sin espacio.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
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
const formOf = (page) => page.evaluate(async () => (await (await import('/js/core/db.js')).db.all('forms'))[0]);

for (const desktop of [false, true]) {
  test(`medir en el plano da el valor correcto: 13 m de lado y 65 m² (${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    // El plano de ejemplo mide 2400 × 1600 px: con 24 m de ancho, 1 px = 1 cm y se mide un rectángulo de 13 × 5 m (sin llegar a la barra del teléfono)
    const sid = await page.evaluate(async (p) => {
      const { db } = await import('/js/core/db.js');
      const s = (await db.byProject('sheets', p)).find((x) => x.width === 2400);
      await db.put('sheets', { ...s, calibration: { method: 'line', metersPerWidth: 24 } });
      for (const m of await db.byProject('markups', p)) await db.del('markups', m.id);
      return s.id;
    }, pid);
    await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
    await page.waitForSelector('#stage img');
    await settle(page);
    const at = (x, y) => page.evaluate(([x, y]) => {
      const r = document.querySelector('#stage .markups').getBoundingClientRect();
      return [r.left + (x / 2400) * r.width, r.top + (y / 1600) * r.height];
    }, [x, y]);
    const pick = async (tool) => {
      if (!(await page.locator('[data-group-btn="measure"]').isVisible())) await page.click('#markup-mode');
      await page.click('[data-group-btn="measure"]');
      await page.click(`.flyout [data-tool="${tool}"]`);
      await settle(page);
    };
    await pick('measure');
    const [x1, y1] = await at(200, 200);
    const [x2, y2] = await at(1500, 200);
    await page.mouse.move(x1, y1);
    await page.mouse.down();
    await page.mouse.move((x1 + x2) / 2, y1 + 3, { steps: 4 });
    await page.mouse.move(x2, y2, { steps: 4 });
    await page.mouse.up();
    await pick('area');
    for (const [x, y] of [[200, 200], [1500, 200], [1500, 700], [200, 700]]) {
      await page.mouse.click(...(await at(x, y)));
      await page.waitForTimeout(350);
    }
    await page.locator('#markup-finish').click();
    await until(page, async () => (await (await import('/js/core/db.js')).db.all('markups')).length >= 2);
    await settle(page);
    const texts = await page.evaluate(() => document.querySelector('#stage .markups').textContent);
    const num = (re) => Number(re.exec(texts)?.[1].replace('.', '').replace(',', '.'));
    assert.ok(Math.abs(num(/([\d.]+,\d\d) m(?!²)/) - 13) < 0.25, `longitud: ${texts}`);
    assert.ok(Math.abs(num(/([\d.]+,\d\d) m²/) - 65) < 2, `área: ${texts}`);
    await expectNoErrors(page, errors);
    await context.close();
  });

  test(`parte: rellenar, marcar seguido, firmar y cerrar; lo último escrito no se pierde al recargar (${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    const id = await page.evaluate(async (p) => {
      const { db } = await import('/js/core/db.js');
      for (const f of await db.all('forms')) await db.del('forms', f.id);
      const { createForm, BUILTIN_TEMPLATES } = await import('/js/project/forms.js');
      return (await createForm(await db.get('projects', p), BUILTIN_TEMPLATES[1])).id;
    }, pid);
    await page.goto(`${server.url}#/p/${pid}/forms/${id}`);
    await page.waitForSelector('[data-field]');
    // Escribir y, sin esperar, marcar varios puntos: ningún guardado pisa a otro
    await page.locator('[data-field]').first().fill('Planta 2');
    await page.evaluate(async () => {
      for (const i of [0, 1, 2]) {
        document.querySelectorAll('[data-res="ok"]')[i].click();
        await new Promise((r) => setTimeout(r, 180));
      }
    });
    await page.waitForTimeout(900);
    let f = await formOf(page);
    assert.equal(Object.values(f.values).filter((v) => v?.result === 'ok').length, 3);
    assert.ok(Object.values(f.values).includes('Planta 2'));
    await page.locator('textarea[data-field]').last().fill('Escrito justo antes de cerrar');
    // Se cambia de app (el teléfono puede cerrarla ahí mismo): se guarda sin esperar
    await page.evaluate(async () => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((r) => setTimeout(r, 100));
    });
    await page.reload();
    await page.waitForSelector('[data-field]');
    f = await formOf(page);
    assert.ok(Object.values(f.values).includes('Escrito justo antes de cerrar'), 'se perdió lo último escrito');
    // Cerrar sin firma pregunta; con firma queda bloqueado
    await page.click('#f-sign');
    const box = await page.locator('.modal canvas').boundingBox();
    await page.mouse.move(box.x + 30, box.y + 30);
    await page.mouse.down();
    await page.mouse.move(box.x + 120, box.y + 70, { steps: 6 });
    await page.mouse.up();
    if (await page.locator('.modal input').count()) await page.locator('.modal input').first().fill('Rosa Quispe');
    await page.locator('.modal .btn-primary').last().click();
    await page.waitForSelector('.sign-view img');
    await page.click('#f-close');
    await page.waitForSelector('#f-reopen');
    assert.equal((await formOf(page)).status, 'closed');
    assert.equal(await page.locator('#f-sign').count(), 0);
    await expectNoErrors(page, errors);
    await context.close();
  });
}

test('de noche en Perú las fechas son las de hoy, no las de mañana (Panel, CSV y nombres de archivo)', async () => {
  const ctx = await browser.newContext({ timezoneId: 'America/Lima', locale: 'es-ES', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date('2026-12-11T02:30:00Z')); // 10 de diciembre, 21:30 en Lima
  await openApp(page, server.url);
  const r = await page.evaluate(async () => {
    const { db, createProject, createTask, dayISO, todayISO } = await import('/js/core/db.js');
    const p = await createProject({ name: 'Noche' });
    const t = await createTask(p, { title: '=HYPERLINK("http://malo";"x")', dueDate: '2026-12-10' });
    await db.put('tasks', { ...t, status: 'done', completedAt: Date.now() });
    return { pid: p.id, day: dayISO(Date.now()), today: todayISO() };
  });
  assert.deepEqual([r.day, r.today], ['2026-12-10', '2026-12-10']);
  await page.goto(`${server.url}#/p/${r.pid}/dashboard`);
  await page.click('[data-kpi=closed]');
  assert.match(await page.locator('#kpi-detail').innerText(), /10 dic/);
  await page.goto(`${server.url}#/p/${r.pid}/tasks?status=all`);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#csv')]);
  const csv = await (await import('node:fs/promises')).readFile(await dl.path(), 'utf8');
  assert.match(csv, /"'=HYPERLINK\(""http/);
  assert.match(csv, /"2026-12-10 21:30"/);
  await ctx.close();
});

test('teléfono sin espacio: las fotos que no caben se avisan y las demás quedan guardadas', async () => {
  const { page, context } = await newPhone(browser);
  await openApp(page, server.url);
  const saved = await page.evaluate(async () => {
    const { db } = await import('/js/core/db.js');
    const { savePhotos } = await import('/js/media/media.js');
    const c = Object.assign(document.createElement('canvas'), { width: 40, height: 30 });
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg'));
    const real = db.put;
    let n = 0;
    db.put = (s, o, ...x) => (s === 'files' && ++n > 1 ? Promise.reject(new DOMException('lleno', 'QuotaExceededError')) : real(s, o, ...x));
    return (await savePhotos('p', [1, 2, 3].map((i) => new File([blob], `${i}.jpg`, { type: 'image/jpeg' })))).length;
  });
  assert.equal(saved, 1);
  await page.waitForSelector('text=No hay espacio en este dispositivo: 2 de 3 no se guardaron');
  await context.close();
});

test('descargar un plano cuyo PDF está protegido: sale el dibujo, no una hoja en blanco con las anotaciones', async () => {
  const pdf = await (await import('node:fs/promises')).readFile(new URL('./fixtures/plano-protegido.pdf', import.meta.url));
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const out = await page.evaluate(async (b64) => {
    const { saveFile, createProject } = await import('/js/core/db.js');
    const { fileToSheets } = await import('/js/media/media.js');
    const { buildSheetsPdf } = await import('/js/plans/exportplan.js');
    const p = await createProject({ name: 'Protegido' });
    const { pdf, sheets: [s] } = await fileToSheets(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'e.pdf', { type: 'application/pdf' }), () => {});
    const sheet = { id: 's1', projectId: p.id, name: 'Plano', fileId: await saveFile(p.id, s.blob, 'a'), pdfFileId: await saveFile(p.id, pdf, 'b'), pdfPage: 1, width: s.width, height: s.height };
    const { db } = await import('/js/core/db.js');
    await db.put('markups', { id: 'z1', projectId: p.id, sheetId: 's1', type: 'zone', color: '#db2777', opacity: 0.11, width: 0.004, createdAt: 1, points: [[0.3, 0.3], [0.5, 0.3], [0.5, 0.5]] });
    const u = new Uint8Array(await (await buildSheetsPdf({ project: p, tasks: [], rfis: [] }, [sheet])).arrayBuffer());
    let r = '';
    for (let i = 0; i < u.length; i += 8192) r += String.fromCharCode(...u.subarray(i, i + 8192));
    return btoa(r);
  }, pdf.toString('base64'));
  const { PDFDocument, PDFName } = await import('pdf-lib');
  const doc = await PDFDocument.load(Buffer.from(out, 'base64'));
  const images = doc.getPage(0).node.Resources().lookup(PDFName.of('XObject'))?.keys().length || 0;
  assert.equal(images, 1, 'la hoja debe llevar la imagen del plano');
  const states = doc.getPage(0).node.Resources().lookup(PDFName.of('ExtGState'));
  const alphas = states.keys().map((k) => states.lookup(k).lookup(PDFName.of('ca'))?.asNumber());
  assert.ok(alphas.some((a) => Math.abs(a - 0.11) < 0.001), `la atenuación elegida sale en el PDF (nº 297): ${alphas}`);
  await expectNoErrors(page, errors);
  await context.close();
});
