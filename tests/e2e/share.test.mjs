// Compartir un proyecto sin servidor (nº 128): copia .zip + enlace/QR a «Recibir un proyecto», y recibirla en otro teléfono.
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

/** Abre «Compartir proyecto» desde el ⋮ de la tarjeta del inicio. */
async function openShare(page) {
  await page.goto(`${server.url}#/`);
  await page.waitForSelector('.project-card');
  await settle(page);
  await page.click('.project-more');
  await page.click('[data-pm=share]');
  await page.waitForSelector('.share-proj');
  await page.waitForSelector('.share-qr svg');
}

test('compartir proyecto (teléfono): copia por el menú de compartir, enlace con QR y recibirla en otro teléfono', async () => {
  const { page, context, errors } = await newPhone(browser);
  // Menú de compartir del teléfono simulado: guarda lo que se comparte
  await page.addInitScript(() => {
    // Como Chrome: solo deja compartir imágenes, audio, vídeo, texto y PDF (un .zip, no: nº 223)
    navigator.canShare = (d) => !!d?.files?.length && d.files.every((f) => /\.(pdf|jpe?g|png|txt)$/i.test(f.name));
    navigator.share = async (d) => {
      window.__shared = d;
      if (d.files?.[0]) {
        const buf = new Uint8Array(await d.files[0].arrayBuffer());
        let s = '';
        for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        window.__zip = { name: d.files[0].name, b64: btoa(s), type: d.files[0].type };
      }
    };
  });
  await openApp(page, server.url);
  await loadDemo(page);
  await page.evaluate(() => localStorage.setItem('obraplan.user', 'Fernando'));
  await openShare(page);
  const link = await page.inputValue('.share-link input');
  assert.match(link, /#\/recibir\?p=Oficinas\+Centro\+Norte&de=Fernando$/);
  // El QR es un código de verdad (cuadrícula de módulos), no el icono de espera
  assert.ok((await page.locator('.share-qr svg path, .share-qr svg rect').count()) > 0);
  await page.click('[data-sh=send]');
  await page.waitForFunction(() => window.__zip, null, { timeout: 30000 });
  const shared = await page.evaluate(() => ({ name: window.__zip.name, type: window.__zip.type, text: window.__shared.text, b64: window.__zip.b64 }));
  // La copia va dentro de un PDF (nº 223): Chrome no comparte .zip
  assert.equal(shared.name, 'PlanMark-OCN-26.pdf');
  assert.equal(shared.type, 'application/pdf');
  assert.equal(Buffer.from(shared.b64, 'base64').subarray(0, 5).toString(), '%PDF-');
  assert.match(shared.text, /#\/recibir/);
  assert.match(await page.locator('.share-status').innerText(), /Copia enviada/);
  await expectNoErrors(page, errors);
  await context.close();

  // Otro teléfono, vacío, abre el enlace y elige el archivo recibido
  const b = await newPhone(browser);
  await b.page.goto(link.replace(/^https?:\/\/[^/]+\//, server.url));
  await b.page.waitForSelector('#receive-pick');
  assert.match(await b.page.locator('.receive-hero').innerText(), /Fernando te ha compartido el proyecto «Oficinas Centro Norte»/);
  const [chooser] = await Promise.all([b.page.waitForEvent('filechooser'), b.page.click('#receive-pick')]);
  await chooser.setFiles({ name: shared.name, mimeType: 'application/pdf', buffer: Buffer.from(shared.b64, 'base64') });
  await b.page.waitForSelector('.receive-list li');
  assert.match(await b.page.locator('.receive-list').innerText(), /Oficinas Centro Norte\s*2 planos · 10 tareas/);
  await b.page.click('#receive-open');
  await b.page.waitForFunction(() => /#\/p\/[^/]+\/plans/.test(location.hash), null, { timeout: 20000 });
  await b.page.waitForFunction(() => /Arquitectura/.test(document.querySelector('#view')?.innerText || ''), null, { timeout: 20000 });
  assert.equal(await b.page.evaluate(() => import('/js/core/db.js').then((m) => m.db.all('tasks')).then((l) => l.length)), 10);
  // Volver a recibirlo: avisa de que ya lo tiene y pide confirmación antes de reemplazar
  await b.page.goto(`${server.url}#/recibir`);
  const [ch2] = await Promise.all([b.page.waitForEvent('filechooser'), b.page.click('#receive-pick')]);
  await ch2.setFiles({ name: shared.name, mimeType: 'application/pdf', buffer: Buffer.from(shared.b64, 'base64') });
  await b.page.waitForSelector('.receive-list li');
  assert.match(await b.page.locator('.receive-list').innerText(), /ya lo tienes/);
  await b.page.click('#receive-open');
  await b.page.waitForSelector('.modal', { state: 'visible' });
  assert.match(await b.page.locator('.modal').innerText(), /Reemplazar/);
  await expectNoErrors(b.page, b.errors);
  await b.context.close();
});

test('compartir proyecto (PC): sin menú de compartir archivos, la copia se descarga; Equipo tiene «Invitar a alguien»', async () => {
  const { page, context, errors } = await newPhone(browser, { desktop: true });
  await page.addInitScript(() => {
    delete Navigator.prototype.share;
    delete Navigator.prototype.canShare;
  });
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await page.goto(`${server.url}#/p/${pid}/team`);
  await page.waitForSelector('#share-project');
  await settle(page);
  await page.click('#share-project');
  await page.waitForSelector('.share-qr svg');
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('[data-sh=send]')]);
  assert.equal(download.suggestedFilename(), 'PlanMark-OCN-26.zip');
  await page.waitForFunction(() => /Descargas/.test(document.querySelector('.share-status').textContent));
  assert.equal(await page.locator('[data-sh=link]').count(), 0, 'sin «Enviar enlace» si no hay menú de compartir');
  await expectNoErrors(page, errors);
  await context.close();
});

test('recibir proyecto compartido a la app instalada (WhatsApp › Compartir › PlanMark)', async () => {
  // Copia de un proyecto hecha en un teléfono
  const a = await newPhone(browser);
  await openApp(a.page, server.url);
  const pid = await loadDemo(a.page);
  const b64 = await a.page.evaluate(async (p) => {
    const { buildBackupZip } = await import('/js/backup/devicebackup.js');
    const buf = new Uint8Array(await (await buildBackupZip(() => {}, { projectId: p })).arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
  }, pid);
  await a.context.close();
  // Otro teléfono con la app instalada (service worker activo) recibe el archivo por el «share target» del manifiesto
  const manifest = JSON.parse(await readFile(new URL('../../manifest.webmanifest', import.meta.url), 'utf8'));
  assert.equal(manifest.share_target.action, './recibir-archivo');
  const { page, context, errors } = await newPhone(browser, { serviceWorkers: 'allow' });
  await openApp(page, server.url);
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20000 });
  const url = await page.evaluate(async (data) => {
    const bin = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const form = new FormData();
    form.append('file', new File([bin], 'PlanMark-OCN-26.zip', { type: 'application/zip' }));
    const res = await fetch('./recibir-archivo', { method: 'POST', body: form, redirect: 'manual' });
    return res.type === 'opaqueredirect' ? 'redirect' : res.url;
  }, b64);
  assert.ok(url === 'redirect' || /#\/recibir\?inbox=1/.test(url), url);
  await page.goto(`${server.url}#/recibir?inbox=1`);
  await page.waitForSelector('.receive-list li');
  assert.match(await page.locator('#receive-body').innerText(), /PlanMark-OCN-26\.zip[\s\S]*Oficinas Centro Norte/);
  await page.click('#receive-open');
  await page.waitForFunction(() => /#\/p\/[^/]+\/plans/.test(location.hash), null, { timeout: 20000 });
  assert.equal(await page.evaluate(() => caches.has('obraplan-inbox')), false, 'el archivo recibido se borra al abrirlo');
  await until(page, () => import('/js/core/db.js').then((m) => m.db.all('projects')).then((l) => l.length === 1));
  await expectNoErrors(page, errors);
  await context.close();
});
