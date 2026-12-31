// Informe fotográfico en PDF o Word (nº 212) y notas de voz en las tareas (nº 212).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { serveApp, newPhone, openApp, loadDemo, expectNoErrors, until, settle } from './helpers.mjs';

let web, browser, tmp;
before(async () => {
  web = await serveApp();
  // Micrófono simulado de Chromium (pitido) para grabar notas de voz
  browser = await chromium.launch({
    ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}),
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  });
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'planmark-informe-'));
});
after(async () => {
  await browser?.close();
  await web?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** Añade 3 fotos a la primera tarea con plano (una anotada) y un punto de fotos en un plano. Devuelve el número de la tarea. */
const addPhotos = (page) => page.evaluate(async () => {
  const { db, saveFile, uid } = await import('/js/core/db.js');
  const photo = async (color, w = 1200, h = 900) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = color;
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff';
    g.font = 'bold 120px sans-serif';
    g.fillText('OBRA', 80, 300);
    return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
  };
  const tasks = await db.all('tasks');
  const t = tasks.find((x) => x.sheetId && x.x != null);
  const pid = t.projectId;
  const ids = [];
  for (const col of ['#b45309', '#0f766e', '#7c3aed']) ids.push(await saveFile(pid, await photo(col), 'foto.jpg'));
  await db.put('tasks', { ...t, photoIds: ids, description: 'Ducto con fuga en la unión → revisar sellado' });
  // Anotación roja sobre la primera foto
  await db.put('markups', { id: uid(), projectId: pid, sheetId: `photo:${ids[0]}`, type: 'rect', points: [[0.1, 0.1], [0.6, 0.6]], color: '#dc2626', width: 0.008, createdAt: Date.now() });
  const pinPhoto = await saveFile(pid, await photo('#1d4ed8', 900, 1200), 'foto.jpg');
  await db.put('markups', { id: uid(), projectId: pid, sheetId: t.sheetId, type: 'photo', points: [[0.3, 0.4]], photoIds: [pinPhoto], caption: 'Rejilla instalada', author: 'Ana', createdAt: Date.now() });
  return t.number;
});

async function makeReport(page, format) {
  await page.click('#report');
  await page.waitForSelector('.modal .report-format');
  await page.locator(`.report-format input[value=${format}] + span`).click();
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('.modal button[type=submit]')]);
  const file = path.join(tmp, `${Date.now()}-${dl.suggestedFilename()}`);
  await dl.saveAs(file);
  return { name: dl.suggestedFilename(), buf: fs.readFileSync(file) };
}

for (const desktop of [false, true]) {
  test(`informe fotográfico en PDF y en Word (${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, web.url);
    const pid = await loadDemo(page);
    const number = await addPhotos(page);
    await page.goto(`${web.url}#/p/${pid}/tasks`);
    await page.waitForSelector('#report');
    await settle(page);
    await page.$eval('#f-status', (s) => {
      s.value = 'all'; // en el teléfono los filtros van plegados
      s.dispatchEvent(new Event('change'));
    });
    await page.waitForSelector('#report');

    const pdf = await makeReport(page, 'pdf');
    assert.match(pdf.name, /^Informe-fotografico_.+_\d{4}-\d\d-\d\d\.pdf$/);
    assert.equal(pdf.buf.subarray(0, 5).toString(), '%PDF-');
    const raw = pdf.buf.toString('latin1');
    // 4 fotos + 2 recortes del plano (tarea y punto de fotos)
    assert.equal((raw.match(/\/Subtype \/Image/g) || []).length, 6);
    const pages = await page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      return (await window.PDFLib.PDFDocument.load(bytes)).getPageCount();
    }, pdf.buf.toString('base64'));
    assert.ok(pages >= 2 && pages <= 4, `páginas: ${pages}`);
    if (process.env.SHOT_DIR) fs.writeFileSync(path.join(process.env.SHOT_DIR, `informe-${desktop ? 'pc' : 'tel'}.pdf`), pdf.buf);

    const docx = await makeReport(page, 'docx');
    assert.match(docx.name, /\.docx$/);
    if (process.env.SHOT_DIR) fs.writeFileSync(path.join(process.env.SHOT_DIR, 'informe.docx'), docx.buf);
    assert.equal(docx.buf.subarray(0, 2).toString(), 'PK');
    const text = docx.buf.toString('utf8');
    assert.match(text, new RegExp(`#${number} · `));
    assert.match(text, /Fotos en los planos/);
    assert.match(text, /Rejilla instalada/);
    assert.equal((text.match(/word\/media\/foto\d+\.jpg/g) || []).length / 2, 6); // en el contenido y en el índice del zip

    // La opción elegida se recuerda
    await page.click('#report');
    await page.waitForSelector('.modal .report-format');
    assert.equal(await page.locator('.report-dates').isVisible(), false, 'Desde/Hasta solo al elegir las fechas (nº 283)');
    assert.equal(await page.locator('.report-format input[value=docx]').isChecked(), true);
    await page.click('.modal [data-close]');

    // Logos de empresa y cliente + fotos Antes / Después en 2 columnas
    await page.evaluate(async (projectId) => {
      const { db, saveFile } = await import('/js/core/db.js');
      const png = async (bg) => {
        const c = document.createElement('canvas');
        c.width = 240; c.height = 80;
        const g = c.getContext('2d');
        g.fillStyle = bg; g.fillRect(0, 0, 240, 80);
        return new Promise((r) => c.toBlob(r, 'image/png'));
      };
      const proj = await db.get('projects', projectId);
      proj.logoCompanyId = await saveFile(projectId, await png('#1d4ed8'), 'logo-empresa.png');
      proj.logoClientId = await saveFile(projectId, await png('#0f766e'), 'logo-cliente.png');
      await db.put('projects', proj);
      const task = (await db.byProject('tasks', projectId)).find((t) => (t.photoIds || []).length >= 2);
      task.photoStages = { [task.photoIds[0]]: 'before', [task.photoIds[1]]: 'after' };
      await db.put('tasks', task);
    }, pid);
    await page.goto(`${web.url}#/p/${pid}/settings`);
    await page.waitForSelector('#logo-slots .logo-preview img');
    assert.equal(await page.locator('#logo-slots .logo-preview img').count(), 2);
    await page.goto(`${web.url}#/p/${pid}/tasks`);
    await page.waitForSelector('#report');
    const pdf2 = await makeReport(page, 'pdf');
    assert.equal((pdf2.buf.toString('latin1').match(/\/Subtype \/Image/g) || []).length, 8);
    const docx2 = await makeReport(page, 'docx');
    const text2 = docx2.buf.toString('utf8');
    assert.equal((text2.match(/word\/media\/foto\d+\.jpg/g) || []).length / 2, 8);
    assert.match(text2, /ANTES · Observación/);
    assert.match(text2, /DESPUÉS · Levantamiento/);

    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`nota de voz en una tarea: grabar, enviar y reproducir (${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await context.grantPermissions(['microphone']);
    await openApp(page, web.url);
    const pid = await loadDemo(page);
    await page.goto(`${web.url}#/p/${pid}/tasks`);
    await page.waitForSelector('[data-open]');
    await settle(page);
    await page.locator('[data-open]').first().click();
    await page.waitForSelector('.drawer [data-act=voice]');
    const before = await page.locator('.drawer .comments .voice-note').count();
    await page.click('.drawer [data-act=voice]');
    await page.waitForSelector('.voice-rec .voice-dot');
    await page.waitForFunction(() => document.querySelector('.voice-time')?.textContent >= '0:02', null, { timeout: 8000 });
    await page.click('.voice-rec .voice-send');
    await page.waitForFunction((n) => document.querySelectorAll('.drawer .comments .voice-note').length === n + 1, before, { timeout: 8000 });
    const saved = await until(page, async () => {
      const { db } = await import('/js/core/db.js');
      for (const t of await db.all('tasks')) {
        const c = t.comments.find((x) => x.audioId);
        if (c) {
          const f = await db.get('files', c.audioId);
          return { dur: c.dur, size: f?.blob?.size || 0, type: f?.type };
        }
      }
      return null;
    });
    assert.ok(saved.dur >= 1.5, `duración ${saved.dur}`);
    assert.ok(saved.size > 1000, `tamaño ${saved.size}`);
    assert.match(saved.type, /^audio\//);
    // Reproducir
    await page.click('.drawer .voice-note .voice-play');
    await page.waitForSelector('.drawer .voice-note.playing', { timeout: 5000 });
    await page.click('.drawer .voice-note .voice-play');
    await page.waitForSelector('.drawer .voice-note:not(.playing)');
    // Descartar con la papelera no guarda nada
    await page.click('.drawer [data-act=voice]');
    await page.waitForSelector('.voice-rec');
    await page.click('.voice-rec .voice-cancel');
    await page.waitForSelector('.voice-rec', { state: 'detached' });
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.drawer .comments .voice-note').count(), before + 1);
    if (!desktop) await page.screenshot({ path: path.join(process.env.SHOT_DIR || tmp, 'voz.png') });
    await expectNoErrors(page, errors);
    await context.close();
  });
}
