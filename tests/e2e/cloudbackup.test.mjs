// Copia de seguridad en la nube (nº 209): la app en modo local (como en GitHub Pages) se conecta a un servidor de PlanMark en
// OTRA dirección (CORS), sube la copia (solo los archivos que faltan) y otro teléfono vacío la restaura.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../server/app.js';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors, until, settle, countStore } from './helpers.mjs';

let web, api, apiUrl, dataDir, browser;
before(async () => {
  web = await serveApp(); // la app sin servidor (modo local)
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'planmark-nube-'));
  api = createApp({ dataDir, ipLimit: 1000 });
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  apiUrl = `http://127.0.0.1:${api.address().port}`;
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await web?.close();
  await new Promise((r) => api.close(r));
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function openBackupCard(page) {
  await page.goto(`${web.url}#/config/copia`);
  await page.waitForSelector('#bk-cloud');
  await settle(page);
}
async function connect(page, email, { create = false } = {}) {
  await page.click('#bk-cloud-connect');
  // La ventana pone el cursor en el primer campo al abrirse: si se escribe antes, el texto acabaría en otro campo
  await page.waitForFunction(() => document.activeElement?.name === 'url');
  await page.fill('.modal [name=url]', apiUrl);
  await page.fill('.modal [name=email]', email);
  await page.fill('.modal [name=password]', 'contraseña-segura');
  if (create) await page.check('#bk-cloud-create');
  await page.click('.modal [type=submit]');
}
const serverBackups = async (email) => {
  const login = await fetch(`${apiUrl}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'contraseña-segura' }) }).then((r) => r.json());
  return fetch(`${apiUrl}/api/backups`, { headers: { Authorization: `Bearer ${login.token}` } }).then((r) => r.json());
};

for (const desktop of [false, true]) {
  test(`copia en la nube (${desktop ? 'PC' : 'teléfono'}): conectar, subir solo lo nuevo y restaurar en otro dispositivo`, async () => {
    const email = `nube-${desktop ? 'pc' : 'movil'}@x.test`;
    const a = await newPhone(browser, { desktop });
    await openApp(a.page, web.url);
    await loadDemo(a.page);
    const localFiles = await a.page.evaluate(async () => (await (await import('/js/core/db.js')).db.all('files')).filter((f) => f.blob).length);
    assert.ok(localFiles > 0, 'el proyecto de ejemplo tiene archivos');

    // Conectar creando la cuenta: como hay proyectos, propone la copia con lo que hay que subir
    await openBackupCard(a.page);
    await connect(a.page, email, { create: true });
    await a.page.waitForSelector('.backup-prompt');
    assert.match(await a.page.locator('.backup-prompt').innerText(), new RegExp(`En la nube · .* por subir[\\s\\S]*${localFiles} archivo\\(s\\) nuevo\\(s\\)`));
    await a.page.click('.backup-prompt [data-act=now]');
    await until(a.page, () => JSON.parse(localStorage.getItem('obraplan.cloudBackup') || '{}').lastBackup > 0, null, { timeout: 30000 });
    let list = await serverBackups(email);
    assert.equal(list.backups.length, 1);
    assert.equal(list.backups[0].files, localFiles);
    assert.equal(list.backups[0].projects, 1);
    await a.page.waitForSelector('#bk-cloud-now');
    assert.match(await a.page.locator('#bk-cloud').innerText(), /Conectado · 127\.0\.0\.1:\d+ · nube-/);

    // Segunda copia: ya no hay archivos nuevos que subir
    await a.page.click('#bk-cloud-now');
    await a.page.waitForSelector('.backup-prompt');
    assert.match(await a.page.locator('.backup-prompt').innerText(), /Solo los datos del día/);
    const first = await a.page.evaluate(() => JSON.parse(localStorage.getItem('obraplan.cloudBackup')).lastBackup);
    await a.page.click('.backup-prompt [data-act=now]');
    await until(a.page, (t) => JSON.parse(localStorage.getItem('obraplan.cloudBackup')).lastBackup > t, first, { timeout: 30000 });
    list = await serverBackups(email);
    assert.equal(list.backups.length, 2);
    await expectNoErrors(a.page, a.errors);
    await a.context.close();

    // Otro dispositivo vacío: conectar (no propone subir una copia vacía) y restaurar la última
    const b = await newPhone(browser, { desktop });
    await openApp(b.page, web.url);
    await openBackupCard(b.page);
    await connect(b.page, email);
    await b.page.waitForSelector('#bk-cloud-list');
    assert.equal(await b.page.locator('.backup-prompt').count(), 0);
    await b.page.click('#bk-cloud-list');
    await b.page.waitForSelector('.cloud-item');
    assert.equal(await b.page.locator('.cloud-item').count(), 2);
    await b.page.click('.cloud-item [data-restore] >> nth=0');
    const reloaded = b.page.waitForEvent('load', { timeout: 30000 }); // recarga al terminar
    await b.page.click('#modal-root > .modal-backdrop:last-child [type=submit]'); // «Restaurar» de la confirmación
    await reloaded;
    await b.page.waitForFunction(() => window.__obraplanBooted);
    assert.equal(await countStore(b.page, 'projects'), 1);
    const restored = await b.page.evaluate(async () => (await (await import('/js/core/db.js')).db.all('files')).filter((f) => f.blob).length);
    assert.equal(restored, localFiles);
    // El plano restaurado se abre con su imagen
    await b.page.goto(`${web.url}#/`);
    await b.page.waitForSelector('.project-card');
    await expectNoErrors(b.page, b.errors);
    await b.context.close();
  });
}
