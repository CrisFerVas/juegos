// Copia de seguridad en la nube (nº 209-210): la app en modo local (como en GitHub Pages) se conecta a un servidor de PlanMark en
// OTRA dirección (CORS), sube sola la primera copia (completa), las siguientes solo llevan los cambios y otro teléfono vacío restaura.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../server/app.js';
import { totpCode } from '../../server/twofactor.js';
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
  await page.evaluate(() => localStorage.setItem('obraplan.serverBackup', '1')); // «En proceso» para los usuarios (nº 247)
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

    // Conectar creando la cuenta: la primera copia (completa) empieza sola, sin preguntar
    await openBackupCard(a.page);
    await connect(a.page, email, { create: true });
    await until(a.page, () => JSON.parse(localStorage.getItem('obraplan.cloudBackup') || '{}').lastBackup > 0, null, { timeout: 30000 });
    let list = await serverBackups(email);
    assert.equal(list.backups.length, 1);
    assert.equal(list.backups[0].files, localFiles);
    assert.equal(list.backups[0].projects, 1);
    assert.equal(list.backups[0].changes, null, 'la primera es completa');
    await a.page.waitForSelector('#bk-cloud-now');
    await settle(a.page);
    assert.match(await a.page.locator('#bk-cloud').innerText(), /Conectado · 127\.0\.0\.1:\d+ · nube-[\s\S]*completa/);

    // Sin cambios: «Subir ahora» no guarda nada nuevo
    const sent = [];
    a.page.on('request', (r) => r.method() === 'POST' && r.url().endsWith('/api/backups') && sent.push(r.postData()?.length || 0));
    await a.page.click('#bk-cloud-now');
    await a.page.waitForSelector('.toast:has-text("No hay cambios")');
    assert.equal((await serverBackups(email)).backups.length, 1);
    assert.equal(sent.length, 0);

    // Un cambio: la copia lleva solo esa tarea (unos cientos de bytes, no todo el proyecto)
    const first = await a.page.evaluate(() => JSON.parse(localStorage.getItem('obraplan.cloudBackup')).lastBackup);
    await a.page.evaluate(async () => {
      const { db } = await import('/js/core/db.js');
      const t = (await db.all('tasks'))[0];
      await db.put('tasks', { ...t, title: 'Tarea cambiada para la copia' });
    });
    await a.page.click('#bk-cloud-now');
    await until(a.page, (t) => JSON.parse(localStorage.getItem('obraplan.cloudBackup')).lastBackup > t, first, { timeout: 30000 });
    list = await serverBackups(email);
    assert.equal(list.backups.length, 2);
    assert.equal(list.backups[0].changes, 1);
    assert.equal(sent.length, 1);
    assert.ok(sent[0] < 5000, `la copia de cambios es pequeña (${sent[0]} bytes)`);
    await expectNoErrors(a.page, a.errors);
    await a.context.close();

    // Otro dispositivo vacío: conectar (no sube una copia vacía) y restaurar la última, que tiene el cambio
    const b = await newPhone(browser, { desktop });
    await openApp(b.page, web.url);
    await openBackupCard(b.page);
    await connect(b.page, email);
    await b.page.waitForSelector('#bk-cloud-list');
    await b.page.waitForSelector('.toast:has-text("Ver copias y restaurar")');
    assert.equal((await serverBackups(email)).backups.length, 2);
    // El formulario de conexión termina de cerrarse (un toque mientras se cierra no llega a lo de debajo, nº 185)
    await b.page.waitForFunction(() => !document.querySelector('#modal-root > *'));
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
    assert.ok(await b.page.evaluate(async () => (await (await import('/js/core/db.js')).db.all('tasks')).some((t) => t.title === 'Tarea cambiada para la copia')));
    // El plano restaurado se abre con su imagen
    await b.page.goto(`${web.url}#/`);
    await b.page.waitForSelector('.project-card');
    await expectNoErrors(b.page, b.errors);
    await b.context.close();
  });
}

const fromBase32 = (text) => {
  const bits = [...text.replace(/[^A-Z2-7]/g, '')].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
};

test('copia en la nube con una cuenta de dos pasos: pide el código y conecta (nº 281)', async () => {
  const email = 'nube-dos@x.test';
  const post = (p, body, token) => fetch(`${apiUrl}/api${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }).then((r) => r.json());
  const { token } = await post('/register', { name: 'Dos', email, password: 'contraseña-segura' });
  const { secret } = await post('/me/two-step/setup', { password: 'contraseña-segura' }, token);
  const step = () => Math.floor(Date.now() / 30000);
  const on = await post('/me/two-step/enable', { code: totpCode(fromBase32(secret), step() - 1) }, token);
  assert.ok(!on.error, on.error);
  const a = await newPhone(browser);
  await openApp(a.page, web.url);
  await openBackupCard(a.page);
  await connect(a.page, email);
  await a.page.waitForSelector('.cloud-code:not(.hidden)');
  await a.page.fill('.modal [name=code]', totpCode(fromBase32(secret), step()));
  await a.page.waitForTimeout(600); // la ventana ignora dos envíos seguidos
  await a.page.click('.modal [type=submit]');
  await until(a.page, () => !!JSON.parse(localStorage.getItem('obraplan.cloudBackup') || '{}').token);
  await a.page.waitForFunction(() => !document.querySelector('.modal'));
  await expectNoErrors(a.page, a.errors);
  await a.context.close();
});
