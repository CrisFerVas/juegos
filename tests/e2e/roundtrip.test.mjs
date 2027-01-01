// Ida y vuelta de las copias (auditoría nº 255): un proyecto con un dato de CADA tipo se copia por todos los caminos (completa, con
// cambios, en un PDF, en partes), se restaura en otro navegador vacío y se compara registro por registro y archivo por archivo (sha256).
// También el paso del teléfono (modo local) a una cuenta del servidor de equipo.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../server/app.js';
import { serveApp, launch, newPhone, openApp, until } from './helpers.mjs';

let server, api, teamUrl, dataDir, browser;
before(async () => {
  server = await serveApp();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'planmark-ida-'));
  api = createApp({ dataDir, ipLimit: 1000 });
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  teamUrl = `http://127.0.0.1:${api.address().port}/`;
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
  api.closeAllConnections();
  await new Promise((r) => api.close(r));
  fs.rmSync(dataDir, { recursive: true, force: true });
});

/** Un proyecto con un registro de cada almacén y todos los campos que apuntan a otros registros. */
const seedAll = (page) => page.evaluate(async () => {
  const { db, uid, createProject, createTask, saveFile } = await import('/js/core/db.js');
  const { createForm, BUILTIN_TEMPLATES } = await import('/js/project/forms.js');
  const bytes = (n, k) => Uint8Array.from({ length: n }, (_, i) => (i * k + (i >> 8)) % 256);
  const p = await createProject({ name: 'Obra «Ñandú» & Cía. <b>', code: 'ÑC-1', address: 'Jr. Unión 1', client: "O'Higgins" });
  const file = (n, k, type, name) => saveFile(p.id, new Blob([bytes(n, k)], { type }), name);
  const [img, thumb, pdf, photo, photo2, audio, sign, attach, video, model] = await Promise.all([
    file(70000, 3, 'image/png', 'plano.png'), file(900, 5, 'image/jpeg', 'mini.jpg'), file(150000, 7, 'application/pdf', 'plano ñ.pdf'), file(4000, 11, 'image/jpeg', 'foto.jpg'),
    file(4100, 13, 'image/jpeg', 'foto2.jpg'), file(500, 17, 'audio/webm', 'voz.webm'), file(300, 19, 'image/png', 'firma.png'), file(10, 23, '', 'sin tipo.dwg'),
    file(9000, 29, 'video/mp4', 'v.mp4'), file(20000, 31, 'model/gltf-binary', 'm.glb')]);
  const base = { projectId: p.id, createdAt: 1, by: 'Yo' };
  const member = { id: uid(), ...base, name: 'Rosa', email: 'rosa@prueba.invalid', company: 'ACME', color: '#123456' };
  const s1 = { id: uid(), ...base, name: 'A-101', folder: 'Arq/Piso 1', version: 2, fileId: img, thumbId: thumb, pdfFileId: pdf, pdfPage: 3, width: 1000, height: 800,
    calibration: { mPerPx: 0.0123, manual: true }, versions: [{ version: 1, fileId: photo2, thumbId: thumb, pdfFileId: pdf, pdfPage: 1 }] };
  const s2 = { id: uid(), ...base, name: 'A-102', folder: '', fileId: img, thumbId: thumb, width: 10, height: 10, versions: [], trashedAt: 5, trashedBy: 'Yo' };
  const m3d = { id: uid(), ...base, name: 'Casa', fileId: model, thumbId: thumb, format: 'glb', layers: { a: true } };
  const item = { id: uid(), ...base, name: 'Ducto', unit: 'm', color: '#ff0000', planned: 120.5 };
  const equip = { id: uid(), ...base, tag: 'VE-01', category: 'Ventilador', status: 'ok', photoIds: [photo], photoStages: { [photo]: 'after' }, pins: [{ sheetId: s1.id, x: 0.25, y: 0.5 }], data: { Caudal: '1200 "CFM"' } };
  const tpl = { id: uid(), ...base, name: 'Mi parte', kind: 'custom', description: '', sections: [{ title: 'S', fields: [{ id: 'c1', label: 'Punto', type: 'check' }] }] };
  for (const [s, r] of [['members', member], ['sheets', s1], ['sheets', s2], ['models', m3d], ['quantities', item], ['equipment', equip], ['templates', tpl], ['folders', { id: uid(), ...base, path: 'Vacía/Dentro' }]]) await db.put(s, r);
  const t = await createTask(p, { title: 'Tarea "con comillas"', assigneeId: member.id, sheetId: s1.id, x: 0.1, y: 0.2, dueDate: '2026-12-31', photoIds: [photo, video], tags: ['a'], checklist: [{ id: 'k', text: 'uno', done: true }] });
  t.comments.push({ id: uid(), by: 'Yo', at: 5, text: 'nota de voz', audioId: audio, dur: 3 });
  t.photoStages = { [photo]: 'before' };
  await db.put('tasks', t);
  const { createRfi, answerRfi } = await import('/js/project/rfis.js');
  await answerRfi(await createRfi(p, { title: 'Nivel «ducto»', question: '¿+2,40?', assigneeId: member.id, sheetId: s1.id, x: 0.4, y: 0.6, dueDate: '2026-12-31', photoIds: [photo], fileIds: [attach] }), { text: 'Sí', from: 'Rosa', photoIds: [photo2] });
  for (const x of [{ name: 'EDI «A».pdf', folder: 'EDI', fileId: pdf }, { name: 'Norma.docx', folder: '', fileId: attach, trashedAt: 5, trashedBy: 'Yo' }]) await db.put('specs', { id: uid(), ...base, size: 9, createdById: 'local', ...x });
  Object.assign(p, { logoCompanyId: await file(800, 37, 'image/png', 'logo-empresa.png'), logoClientId: await file(810, 41, 'image/png', 'logo-cliente.png') });
  await db.put('projects', p);
  const points = Array.from({ length: 20 }, (_, i) => [i / 20, 1 / (i + 3)]);
  for (const m of [
    { type: 'pen', points, color: '#00f', width: 3 }, { type: 'measure', points: [[0, 0], [1, 1]] }, { type: 'area', points: [[0, 0], [1, 0], [1, 1]] }, { type: 'text', text: 'Hola\n<mundo>', x: 0.1, y: 0.1 },
    { type: 'photo', x: 0.3, y: 0.3, photoIds: [photo, photo2] }, { type: 'link', x: 0.4, y: 0.4, targetSheetId: s2.id, targetModelId: m3d.id }, { type: 'attach', x: 0.5, y: 0.5, fileIds: [attach] },
    { type: 'run', points: [[0, 0], [0.5, 0.5]], itemId: item.id, done: [[0, 0.4]] }, { type: 'pen', points, sheetId: `photo:${photo}` }]) await db.put('markups', { id: uid(), sheetId: s1.id, ...base, ...m });
  const form = await createForm(p, BUILTIN_TEMPLATES[1]);
  Object.assign(form, { photoIds: [photo2], linkedTaskIds: [t.id], signature: { fileId: sign, name: 'Rosa', at: 9 }, values: { x: { result: 'nc', taskId: t.id, note: 'mal' }, crew: [{ company: 'A', workers: '3' }] } });
  await db.put('forms', form);
  p.planScale = { n: 50, mPerPx: 0.01, w: 1000, h: 800, sheetId: s1.id };
  p.categories = ['Uno', 'Dos'];
  await db.put('projects', p);
  return p.id;
});

/** Todo el contenido, con el sha256 de cada archivo. `plain`: con los identificadores cambiados por su posición, para comparar copias con ids nuevos. */
const dump = (page, plain = false) => page.evaluate(async (plain) => {
  const { db, STORES, fileBlob } = await import('/js/core/db.js');
  const out = {};
  for (const s of STORES) {
    const rows = await db.all(s);
    for (const r of rows) {
      if (s === 'files') {
        const b = r.blob || (await fileBlob(r.id));
        r.sha = b && [...new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))].map((x) => x.toString(16).padStart(2, '0')).join('');
        if (r.type) r.mime = b?.type; // los de tipo desconocido vuelven del servidor como «octet-stream»
        delete r.blob;
      }
      delete r._rev;
    }
    out[s] = rows.sort((a, b) => a.id.localeCompare(b.id));
  }
  if (!plain) return out;
  // Cada id se nombra por el contenido del registro que lo lleva (sin ids)
  const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
  const names = new Map();
  for (const s of STORES) for (const r of out[s]) names.set(r.id, `${s}#${JSON.stringify(s === 'files' ? r.sha : { ...r, createdById: 0 }).replace(ID, '?')}`);
  const short = new Map([...new Set(names.values())].sort().map((n, i) => [n, `n${i}`]));
  for (const s of STORES) out[s] = out[s].map((r) => JSON.stringify({ ...r, createdById: 0 }).replace(ID, (id) => short.get(names.get(id)) || 'SUELTO')).sort();
  return out;
}, plain);
const b64 = (page, name) => page.evaluate(async (n) => {
  const out = [];
  for (const f of self[n]) {
    const u = new Uint8Array(await f.arrayBuffer());
    let s = '';
    for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
    out.push(btoa(s));
  }
  return out;
}, name);
const restore = (page, list) => page.evaluate(async (l) => {
  const files = l.map((s, i) => new File([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))], `copia-${i}`));
  return (await import('/js/backup/devicebackup.js')).restoreFromZips(files);
}, list);

test('copia completa, por cambios, en PDF y en partes: todo vuelve idéntico en otro teléfono', async () => {
  const a = await newPhone(browser);
  await openApp(a.page, server.url);
  const pid = await seedAll(a.page);
  // Completa + cambios (con altas, cambios y borrados), capturando lo que se descarga
  await a.page.evaluate(async () => {
    self.__down = [];
    const real = URL.createObjectURL;
    URL.createObjectURL = (b) => (b.type === 'application/zip' || b.name?.endsWith('.zip') || !b.type.startsWith('image') ? self.__down.push(b) : 0, real(b));
    HTMLAnchorElement.prototype.click = () => {};
    const { saveToDevice } = await import('/js/backup/devicebackup.js');
    const { db, saveFile } = await import('/js/core/db.js');
    await saveToDevice();
    const [p] = await db.all('projects');
    const [s] = await db.all('sheets');
    await db.put('sheets', { ...s, name: 'Renombrado' });
    await saveFile(p.id, new Blob(['nuevo'], { type: 'text/plain' }), 'nuevo.txt');
    await saveToDevice();
    const [m] = await db.all('markups');
    await db.del('markups', m.id);
    await saveToDevice();
  });
  const chain = await b64(a.page, '__down');
  assert.equal(chain.length, 3);
  await a.page.evaluate(async (pid) => {
    const { buildBackupZip } = await import('/js/backup/devicebackup.js');
    const { wrapBackupPdf, backupPdfParts } = await import('/js/backup/backuppdf.js');
    const zip = await buildBackupZip();
    self.__one = [wrapBackupPdf(zip, { title: 'Copia' })];
    self.__parts = backupPdfParts(zip, { title: 'Copia' }, 120000);
    self.__proj = [await buildBackupZip(() => {}, { projectId: pid })];
  }, pid);
  const want = await dump(a.page);
  for (const s of Object.keys(want)) assert.ok(want[s].length, `falta un dato de ${s}`);
  const copies = { 'completa + cambios (desordenadas)': [chain[2], chain[0], chain[1]], 'un PDF': await b64(a.page, '__one'), partes: (await b64(a.page, '__parts')).reverse(), 'compartir proyecto': await b64(a.page, '__proj') };
  assert.ok(copies.partes.length > 1);
  for (const [name, list] of Object.entries(copies)) {
    const b = await newPhone(browser);
    await openApp(b.page, server.url);
    await restore(b.page, list);
    assert.deepEqual(await dump(b.page), want, name);
    await b.context.close();
  }
  await a.context.close();
});

test('restauración cortada a la mitad: repetirla deja todo completo y sin duplicados', async () => {
  const a = await newPhone(browser);
  await openApp(a.page, server.url);
  await seedAll(a.page);
  await a.page.evaluate(async () => (self.__zip = [await (await import('/js/backup/devicebackup.js')).buildBackupZip()]));
  const zip = await b64(a.page, '__zip');
  const want = await dump(a.page);
  const b = await newPhone(browser);
  await openApp(b.page, server.url);
  await b.page.evaluate(async (l) => {
    const { restoreFromZips } = await import('/js/backup/devicebackup.js');
    const { db } = await import('/js/core/db.js');
    const real = db.put;
    let n = 0;
    db.put = (...x) => (++n > 14 ? new Promise(() => {}) : real(...x)); // se «cierra» en el registro 15
    restoreFromZips([new File([Uint8Array.from(atob(l), (c) => c.charCodeAt(0))], 'c.zip')]);
    await new Promise((r) => setTimeout(r, 800));
  }, zip[0]);
  await b.page.reload();
  await openApp(b.page, server.url);
  await restore(b.page, zip);
  assert.deepEqual(await dump(b.page), want);
  // Un archivo recortado avisa en español y no toca nada
  const err = await restore(b.page, [Buffer.from(zip[0], 'base64').subarray(0, 90000).toString('base64')]).catch((e) => e.message);
  assert.match(err, /incompleto/);
  assert.deepEqual(await dump(b.page), want);
  await a.context.close();
  await b.context.close();
});

test('del teléfono (modo local) al servidor: la copia restaurada en la cuenta sube entera y la recibe otro dispositivo', async () => {
  const a = await newPhone(browser);
  await openApp(a.page, server.url);
  await seedAll(a.page);
  await a.page.evaluate(async () => (self.__zip = [await (await import('/js/backup/devicebackup.js')).buildBackupZip()]));
  const zip = await b64(a.page, '__zip');
  const want = await dump(a.page, true);
  const r = await fetch(`${teamUrl}api/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Ana', email: 'ana@prueba.invalid', password: 'contraseña-segura' }) });
  const acc = await r.json();
  const open = async () => {
    const d = await newPhone(browser);
    await d.context.addInitScript((x) => localStorage.setItem('obraplan.session', JSON.stringify({ token: x.token, user: x.user, roles: {}, owned: [] })), acc);
    await openApp(d.page, teamUrl);
    return d;
  };
  const synced = (page) => until(page, async () => {
    const { syncNow, session } = await import('/js/core/sync.js');
    await syncNow();
    return session.status === 'ok' && !(await (await import('/js/core/db.js')).db.outboxCount()) && Object.keys(session.roles).length > 0;
  });
  const b = await open();
  await restore(b.page, zip);
  await synced(b.page);
  const c = await open();
  await synced(c.page);
  for (const d of [b, c]) assert.deepEqual(await dump(d.page, true), want);
  for (const d of [a, b, c]) await d.context.close();
});

test('exportar e importar un proyecto (.json): copia nueva con todas sus referencias', async () => {
  const a = await newPhone(browser);
  await openApp(a.page, server.url);
  const pid = await seedAll(a.page);
  const clean = (d) => ({ ...d, files: d.files.map((x) => { const f = JSON.parse(x); return [f.id, f.projectId, f.name, f.type, f.size, f.createdAt, f.sha].join('|'); }).sort(), projects: d.projects.map((x) => JSON.stringify({ ...JSON.parse(x), updatedAt: 0 })) });
  const want = clean(await dump(a.page, true));
  await a.page.evaluate(async (id) => {
    const { exportProject, importProject, removeProjectLocal } = await import('/js/core/db.js');
    const json = JSON.stringify(await exportProject(id));
    await removeProjectLocal(id);
    await importProject(JSON.parse(json));
  }, pid);
  const got = await dump(a.page, true);
  assert.deepEqual(clean(got), want);
  await a.context.close();
});
