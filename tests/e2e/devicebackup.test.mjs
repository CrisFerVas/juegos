// Copia en el dispositivo automática y acumulativa (nº 210): la primera es completa y las siguientes solo traen los cambios.
// - Descargas (Chrome de Android): PlanMark-copia-completa-….zip y luego PlanMark-cambios-….zip; se restauran eligiéndolos juntos.
// - Carpeta elegida (PC): espejo «PlanMark-copia» donde solo se escriben los archivos nuevos (aquí, el almacenamiento privado del
//   navegador hace de carpeta).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors, until, settle, countStore } from './helpers.mjs';

let web, browser, tmp;
before(async () => {
  web = await serveApp();
  browser = await launch();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'planmark-copias-'));
});
after(async () => {
  await browser?.close();
  await web?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function openBackupCard(page) {
  await page.goto(`${web.url}#/config/copia`);
  await page.waitForSelector('#bk-device-now');
  await settle(page);
}
/** Pulsa «Guardar copia» (siempre completa, en un solo archivo) y devuelve el .zip descargado ({ name, file, size }). */
async function saveNow(page) {
  return keep(...(await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.click('#bk-device-now')])));
}
/** La copia automática del día: solo los cambios. */
const auto = (page) => page.evaluate(async () => (await import('/js/backup/backupui.js')).doDeviceBackup({ auto: true }));
async function saveAuto(page) {
  return keep(...(await Promise.all([page.waitForEvent('download', { timeout: 20000 }), auto(page)])));
}
async function keep(dl) {
  const file = path.join(tmp, `${Date.now()}-${dl.suggestedFilename()}`);
  await dl.saveAs(file);
  return { name: dl.suggestedFilename(), file, size: fs.statSync(file).size };
}
const editTask = (page, title) => page.evaluate(async (title) => {
  const { db } = await import('/js/core/db.js');
  const t = (await db.all('tasks'))[0];
  await db.put('tasks', { ...t, title });
}, title);
const blobFiles = (page) => page.evaluate(async () => (await (await import('/js/core/db.js')).db.all('files')).filter((f) => f.blob).length);

for (const desktop of [false, true]) {
  test(`copia en Descargas (${desktop ? 'PC' : 'teléfono'}): completa, luego solo los cambios, y se restaura eligiendo todas`, async () => {
    const a = await newPhone(browser, { desktop });
    await a.context.addInitScript(() => {
      window.showDirectoryPicker = undefined; // como Chrome de Android: sin elegir carpeta
    });
    await openApp(a.page, web.url);
    await loadDemo(a.page);
    const files = await blobFiles(a.page);
    await openBackupCard(a.page);
    // Solo dos opciones, y la del servidor aún no se puede tocar (nº 247)
    assert.deepEqual(await a.page.locator('.bk-option h4').allInnerTexts().then((l) => l.map((x) => x.replace(/\s+/g, ' ').trim())), ['En este dispositivo', 'En el servidor En proceso']);
    assert.equal(await a.page.locator('.bk-option').nth(1).locator('button, input, a').count(), 0);

    const full = await saveNow(a.page);
    assert.match(full.name, /^PlanMark-copia-completa-\d{4}-\d\d-\d\d\.zip$/);
    await a.page.waitForSelector('.bk-last:has-text("Última copia")');

    // Sin cambios: no se descarga nada
    let downloads = 0;
    a.page.on('download', () => downloads++);
    assert.equal(await auto(a.page), true);
    assert.equal(downloads, 0);

    // Un cambio: un .zip pequeño con solo ese cambio
    await editTask(a.page, 'Cambio uno');
    const d1 = await saveAuto(a.page);
    assert.match(d1.name, /^PlanMark-cambios-\d{4}-\d\d-\d\d-01\.zip$/);
    assert.ok(d1.size < 5000 && d1.size < full.size / 20, `la copia de cambios es pequeña (${d1.size} de ${full.size} bytes)`);

    // Otro cambio con una foto nueva: solo lleva esa foto
    await editTask(a.page, 'Cambio dos');
    await a.page.evaluate(async () => {
      const { db } = await import('/js/core/db.js');
      const p = (await db.all('projects'))[0];
      await db.put('files', { id: 'foto-copia', projectId: p.id, name: 'foto.jpg', type: 'image/jpeg', size: 6000, blob: new Blob([new Uint8Array(6000).fill(7)], { type: 'image/jpeg' }) });
    });
    const d2 = await saveAuto(a.page);
    assert.match(d2.name, /-02\.zip$/);
    assert.ok(d2.size > 6000 && d2.size < 12000, `lleva solo la foto nueva (${d2.size} bytes)`);
    await expectNoErrors(a.page, a.errors);
    await a.context.close();

    // Otro teléfono vacío: solo las de cambios no bastan; con todas se recupera todo
    const b = await newPhone(browser, { desktop });
    await openApp(b.page, web.url);
    await openBackupCard(b.page);
    const restore = async (list) => {
      const [chooser] = await Promise.all([b.page.waitForEvent('filechooser'), b.page.click('#bk-device-restore')]);
      await chooser.setFiles(list);
      await b.page.click('#modal-root > .modal-backdrop:last-child [type=submit]');
    };
    await restore([d1.file, d2.file]);
    await b.page.waitForSelector('.toast:has-text("Falta la copia completa")');
    assert.equal(await countStore(b.page, 'projects'), 0);
    await b.page.waitForFunction(() => !document.querySelector('#modal-root > *'));
    const reloaded = b.page.waitForEvent('load', { timeout: 30000 });
    await restore([d2.file, full.file, d1.file]); // en cualquier orden
    await reloaded;
    await b.page.waitForFunction(() => window.__obraplanBooted);
    assert.equal(await countStore(b.page, 'projects'), 1);
    assert.equal(await blobFiles(b.page), files + 1);
    const titles = await b.page.evaluate(async () => (await (await import('/js/core/db.js')).db.all('tasks')).map((t) => t.title));
    assert.ok(titles.includes('Cambio dos') && !titles.includes('Cambio uno'));
    await expectNoErrors(b.page, b.errors);
    await b.context.close();
  });
}

test('copia automática: pasada la hora, se guarda sola al abrir la app (sin preguntar)', async () => {
  const a = await newPhone(browser);
  await a.context.addInitScript(() => {
    window.showDirectoryPicker = undefined;
  });
  await openApp(a.page, web.url);
  await loadDemo(a.page);
  await a.page.evaluate(() => localStorage.setItem('obraplan.driveBackup', JSON.stringify({ enabled: true, device: true, hour: 0, minute: 0 })));
  const dl = a.page.waitForEvent('download', { timeout: 20000 });
  await a.page.reload();
  assert.match((await dl).suggestedFilename(), /^PlanMark-copia-completa-/);
  await until(a.page, () => JSON.parse(localStorage.getItem('obraplan.driveBackup')).lastDevice > 0);
  assert.equal(await a.page.locator('#modal-root > *').count(), 0, 'no abre ninguna ventana');
  await expectNoErrors(a.page, a.errors);
  await a.context.close();
});

test('copia en una carpeta (PC): espejo que solo escribe lo nuevo, quita lo borrado y se restaura', async () => {
  const a = await newPhone(browser, { desktop: true });
  // La carpeta elegida: el almacenamiento privado del navegador (mismos métodos que una carpeta real)
  await a.context.addInitScript(() => {
    window.showDirectoryPicker = () => navigator.storage.getDirectory();
  });
  // Diagnóstico: en la CI de GitHub esta prueba acaba con «Target page, context or browser has been closed» al restaurar
  const trace = [];
  a.page.on('crash', () => trace.push('page crash'));
  a.page.on('close', () => trace.push('page close'));
  a.page.on('framenavigated', (f) => f === a.page.mainFrame() && trace.push(`nav ${f.url()}`));
  a.page.on('console', (m) => trace.push(`console.${m.type()}: ${m.text().slice(0, 200)}`));
  browser.once('disconnected', () => trace.push('browser disconnected'));
  try {
    await openApp(a.page, web.url);
    await loadDemo(a.page);
    const files = await blobFiles(a.page);
    // Elegida en una versión anterior: desde el nº 247 no se ofrece, pero se sigue usando
    // Sin pasar por IndexedDB: leer de ahí la carpeta privada del navegador tumba el Chromium de la CI (nº 215 y 248)
    await a.page.evaluate(async () => {
      const { db } = await import('/js/core/db.js');
      const [dir, metaGet] = [await navigator.storage.getDirectory(), db.metaGet];
      db.metaGet = (k) => (k === 'backupFolder' ? Promise.resolve(dir) : metaGet(k));
    });
    await openBackupCard(a.page);
    await a.page.waitForSelector('text=PlanMark-copia');
    const mirror = () => a.page.evaluate(async () => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('PlanMark-copia');
      const out = {};
      for await (const [name, h] of (await root.getDirectoryHandle('archivos')).entries()) out[name] = (await h.getFile()).lastModified;
      const data = await (await root.getFileHandle('datos.json')).getFile();
      return { files: out, data: JSON.parse(await data.text()), dataAt: data.lastModified };
    });

    await a.page.click('#bk-device-now');
    await until(a.page, () => JSON.parse(localStorage.getItem('obraplan.driveBackup')).lastDevice > 0, null, { timeout: 20000 });
    const first = await mirror();
    assert.equal(Object.keys(first.files).length, files);

    // Sin cambios: no se reescribe nada
    await a.page.click('#bk-device-now');
    await a.page.waitForSelector('.toast:has-text("No hay cambios")');
    assert.equal((await mirror()).dataAt, first.dataAt);

    // Un cambio y un archivo borrado: los demás archivos no se tocan
    await editTask(a.page, 'Cambio en carpeta');
    const gone = await a.page.evaluate(async () => {
      const { db } = await import('/js/core/db.js');
      const f = (await db.all('files')).find((x) => x.blob);
      await db.del('files', f.id);
      return f.id;
    });
    const before = JSON.parse(await a.page.evaluate(() => localStorage.getItem('obraplan.driveBackup'))).lastDevice;
    await a.page.click('#bk-device-now');
    await until(a.page, (t) => JSON.parse(localStorage.getItem('obraplan.driveBackup')).lastDevice > t, before, { timeout: 20000 });
    const second = await mirror();
    assert.equal(Object.keys(second.files).length, files - 1);
    assert.ok(!(gone in second.files));
    for (const [id, at] of Object.entries(second.files)) assert.equal(at, first.files[id], `no se reescribe ${id}`);
    assert.ok(second.data.stores.tasks.some((t) => t.title === 'Cambio en carpeta'));

    // Restaurar desde la carpeta
    await a.page.evaluate(async () => {
      const { db } = await import('/js/core/db.js');
      const t = (await db.all('tasks'))[0];
      await db.put('tasks', { ...t, title: 'Perdido' });
    });
    // Se comprueba antes de la recarga que hace la app 1,5 s después: en la CI de GitHub, recargar tras leer del almacenamiento
    // privado (la «carpeta» de esta prueba) tumba el navegador entero (nº 215); las demás restauraciones sí prueban la recarga.
    await a.page.click('#bk-folder-restore');
    await a.page.click('#modal-root > .modal-backdrop:last-child [type=submit]');
    await a.page.waitForSelector('text=Copia restaurada', { timeout: 20000 });
    const titles = await a.page.evaluate(async () => (await (await import('/js/core/db.js')).db.all('tasks')).map((t) => t.title));
    assert.ok(titles.includes('Cambio en carpeta') && !titles.includes('Perdido'));
    await expectNoErrors(a.page, a.errors);
  } catch (err) {
    throw new Error(`${err.message.split('\n')[0]}\nRastro:\n${trace.slice(-25).join('\n')}`);
  }
  await a.context.close();
});

for (const desktop of [false, true]) {
  test(`copia en un solo archivo (${desktop ? 'PC' : 'teléfono'}): compartir por WhatsApp dentro de un PDF o guardar el .zip, y restaurarla (nº 223)`, async () => {
    const a = await newPhone(browser, { desktop });
    await a.context.addInitScript(() => {
      // Menú «Compartir» como el de Chrome: solo imágenes, audio, vídeo, texto y PDF
      navigator.canShare = (d) => !!d?.files?.length && d.files.every((f) => /\.(pdf|jpe?g|png|txt)$/i.test(f.name));
      navigator.share = async (d) => {
        const f = d.files[0];
        const buf = new Uint8Array(await f.arrayBuffer());
        let s = '';
        for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        window.__shared = { name: f.name, type: f.type, text: d.text, b64: btoa(s) };
      };
    });
    await openApp(a.page, web.url);
    await loadDemo(a.page);
    const files = await blobFiles(a.page);
    await openBackupCard(a.page);
    // Compartir: un PDF con la copia dentro
    await a.page.click('#bk-share');
    await a.page.waitForFunction(() => window.__shared, null, { timeout: 30000 });
    const shared = await a.page.evaluate(() => window.__shared);
    assert.match(shared.name, /^PlanMark-copia-\d{4}-\d\d-\d\d-\d{4}\.pdf$/);
    assert.equal(shared.type, 'application/pdf');
    assert.match(shared.text, /Restaurar copia/);
    const pdfFile = path.join(tmp, `${desktop}-${shared.name}`);
    fs.writeFileSync(pdfFile, Buffer.from(shared.b64, 'base64'));
    assert.equal(fs.readFileSync(pdfFile).subarray(0, 5).toString(), '%PDF-');
    await a.page.waitForSelector('.toast:has-text("Copia enviada")');
    // Guardar: el .zip en un solo archivo
    const { file: zipFile } = await saveNow(a.page);
    await expectNoErrors(a.page, a.errors);
    await a.context.close();

    // Otro dispositivo vacío: un PDF cualquiera no vale; el PDF de la copia (o el .zip) lo recupera todo
    const b = await newPhone(browser, { desktop });
    await openApp(b.page, web.url);
    await openBackupCard(b.page);
    const restore = async (list) => {
      const [chooser] = await Promise.all([b.page.waitForEvent('filechooser'), b.page.click('#bk-device-restore')]);
      await chooser.setFiles(list);
      await b.page.click('#modal-root > .modal-backdrop:last-child [type=submit]');
    };
    await restore([{ name: 'plano.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%plano\n') }]);
    await b.page.waitForSelector('.toast:has-text("es un PDF normal")');
    await b.page.waitForFunction(() => !document.querySelector('#modal-root > *'));
    const reloaded = b.page.waitForEvent('load', { timeout: 30000 });
    await restore([desktop ? zipFile : pdfFile]);
    await reloaded;
    await b.page.waitForFunction(() => window.__obraplanBooted);
    assert.equal(await countStore(b.page, 'projects'), 1);
    assert.equal(await blobFiles(b.page), files);
    await expectNoErrors(b.page, b.errors);
    await b.context.close();
  });
}

for (const desktop of [false, true]) {
  test(`copia mayor de 50 MB (${desktop ? 'PC' : 'teléfono'}): se comparte en varias partes y se restaura eligiéndolas juntas (nº 224)`, async () => {
    const a = await newPhone(browser, { desktop });
    await a.context.addInitScript(() => {
      // Límite pequeño para no crear 50 MB en la prueba; Chrome rechaza más de eso con «Permission denied»
      self.__PLANMARK_SHARE_MAX = 150 * 1024;
      navigator.canShare = (d) => !!d?.files?.length && d.files.every((f) => /\.(pdf|jpe?g|png|txt)$/i.test(f.name));
      window.__shared = [];
      navigator.share = async (d) => {
        const total = d.files.reduce((n, f) => n + f.size, 0);
        if (total > self.__PLANMARK_SHARE_MAX) throw new DOMException('Permission denied', 'NotAllowedError');
        const f = d.files[0];
        const buf = new Uint8Array(await f.arrayBuffer());
        let s = '';
        for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        window.__shared.push({ name: f.name, b64: btoa(s) });
      };
    });
    await openApp(a.page, web.url);
    await loadDemo(a.page);
    const files = await blobFiles(a.page);
    await openBackupCard(a.page);
    await a.page.click('#bk-share');
    await a.page.waitForSelector('.bk-part', { timeout: 30000 });
    const n = await a.page.locator('.bk-part').count();
    assert.ok(n >= 2, `partes: ${n}`);
    for (let i = 0; i < n; i++) {
      await a.page.click(`.bk-part[data-part="${i}"]`);
      await a.page.waitForSelector(`.bk-part[data-part="${i}"].sent`);
    }
    await a.page.waitForSelector('.toast:has-text("partes de la copia, enviadas")');
    const shared = await a.page.evaluate(() => window.__shared);
    assert.equal(shared.length, n);
    const paths = shared.map((f, i) => {
      assert.match(f.name, new RegExp(`^PlanMark-copia-\\d{4}-\\d\\d-\\d\\d-\\d{4}-parte${i + 1}de${n}\\.pdf$`));
      const buf = Buffer.from(f.b64, 'base64');
      assert.ok(buf.length <= 150 * 1024, `parte ${i + 1}: ${buf.length} bytes`);
      const p = path.join(tmp, `partes-${desktop}-${f.name}`);
      fs.writeFileSync(p, buf);
      return p;
    });
    await expectNoErrors(a.page, a.errors);
    await a.context.close();

    const b = await newPhone(browser, { desktop });
    await openApp(b.page, web.url);
    await openBackupCard(b.page);
    const restore = async (list) => {
      const [chooser] = await Promise.all([b.page.waitForEvent('filechooser'), b.page.click('#bk-device-restore')]);
      await chooser.setFiles(list);
      await b.page.click('#modal-root > .modal-backdrop:last-child [type=submit]');
    };
    // Sin una de las partes: dice cuál falta
    await restore(paths.slice(1));
    await b.page.waitForSelector('.toast:has-text("falta la parte 1")');
    await b.page.waitForFunction(() => !document.querySelector('#modal-root > *'));
    const reloaded = b.page.waitForEvent('load', { timeout: 30000 });
    await restore([...paths].reverse());
    await reloaded;
    await b.page.waitForFunction(() => window.__obraplanBooted);
    assert.equal(await countStore(b.page, 'projects'), 1);
    assert.equal(await blobFiles(b.page), files);
    await expectNoErrors(b.page, b.errors);
    await b.context.close();
  });
}
