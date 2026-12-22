// Restaurar una copia en otro teléfono (nº 238): desde la pantalla de inicio y con el archivo tal como llega de verdad: PDF para
// compartir, en varias partes, renombrado, vuelto a comprimir por otra app, cortado a medias o que no es una copia.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors, countStore, settle } from './helpers.mjs';

let web, browser, tmp;
const copy = {};
/** .zip con compresión «deflate», como los que crean el gestor de archivos del teléfono o Windows. */
function deflatedZip(entries) {
  const parts = [], central = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const n = Buffer.from(name), z = zlib.deflateRawSync(data), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8);
    h.writeUInt32LE(zlib.crc32(data), 14); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(z.length, 20); c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(n.length, 28); c.writeUInt32LE(offset, 42);
    parts.push(h, n, z); central.push(c, n);
    offset += 30 + n.length + z.length;
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(entries.length, 8); e.writeUInt16LE(entries.length, 10);
  e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, e]);
}
const save = (name, data) => {
  const f = path.join(tmp, name);
  fs.writeFileSync(f, data);
  return f;
};

before(async () => {
  web = await serveApp();
  browser = await launch();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'planmark-restaurar-'));
  // El teléfono de origen: un proyecto y su copia en todos los formatos
  const { page, context } = await newPhone(browser);
  await openApp(page, web.url);
  await loadDemo(page);
  copy.files = await countStore(page, 'files');
  const r = await page.evaluate(async () => {
    const [{ buildBackupZip }, { backupPdfParts }, { db }] = await Promise.all([import('/js/backup/devicebackup.js'), import('/js/backup/backuppdf.js'), import('/js/core/db.js')]);
    const b64 = (blob) => new Promise((ok) => {
      const fr = new FileReader();
      fr.onload = () => ok(fr.result.split(',')[1]);
      fr.readAsDataURL(blob);
    });
    const zip = await buildBackupZip();
    const opts = { title: 'Copia', lines: ['Texto'] };
    const parts = backupPdfParts(zip, opts, Math.ceil(zip.size / 3) + 80000);
    const { snapshot } = await import('/js/backup/devicebackup.js');
    return {
      zip: await b64(zip), pdf: await b64(backupPdfParts(zip, opts)[0]), parts: await Promise.all(parts.map(b64)), json: JSON.stringify(await snapshot()),
      blobs: await Promise.all((await db.all('files')).map(async (f) => [f.id, await b64(f.blob)])),
    };
  });
  await context.close();
  const bin = (s) => Buffer.from(s, 'base64');
  copy.zip = save('copia.zip', bin(r.zip));
  copy.pdf = save('PlanMark-copia.pdf', bin(r.pdf));
  assert.ok(r.parts.length > 1, 'la copia se parte');
  copy.parts = r.parts.map((p, i) => save(`PlanMark-parte${i + 1}de${r.parts.length}.pdf`, bin(p)));
  copy.unnamed = save('document_8213', bin(r.zip));
  const inner = [['datos.json', Buffer.from(r.json)], ...r.blobs.map(([id, b]) => [`archivos/${id}`, bin(b)])];
  copy.rezipped = save('recomprimida.zip', deflatedZip(inner.map(([n, d]) => [`PlanMark-copia/${n}`, d])));
  copy.zipOfParts = save('partes.zip', deflatedZip(copy.parts.map((f) => [path.basename(f), fs.readFileSync(f)])));
  copy.cut = save('cortada.zip', bin(r.zip).subarray(0, Math.floor(bin(r.zip).length * 0.6)));
  copy.other = save('foto.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]));
});
after(async () => {
  await browser?.close();
  await web?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function choose(page, files) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#import')]);
  assert.equal(await chooser.element().getAttribute('accept'), '*/*', 'sin filtro: Android no pone ningún archivo en gris');
  await chooser.setFiles(files);
}
async function fresh(desktop) {
  const p = await newPhone(browser, { desktop });
  await openApp(p.page, web.url);
  await p.page.evaluate(() => document.querySelector('#modal-root .modal-backdrop [data-close], #modal-root .modal-close')?.click());
  await settle(p.page);
  await p.page.waitForFunction(() => !document.querySelector('#modal-root > *'));
  return p;
}

for (const desktop of [false, true]) {
  test(`teléfono nuevo, «Importar» de la pantalla de inicio: la copia se lee llegue como llegue (${desktop ? 'PC' : 'teléfono'})`, async () => {
    const cases = { zip: copy.zip, 'PDF de compartir': copy.pdf, 'PDF en varias partes': copy.parts, 'sin nombre ni extensión': copy.unnamed, 'recomprimida en una carpeta': copy.rezipped, 'partes dentro de un .zip': copy.zipOfParts };
    for (const [name, files] of Object.entries(cases)) {
      const { page, context, errors } = await fresh(desktop);
      await choose(page, files);
      await page.waitForSelector('.project-card', { timeout: 15000 }).catch(() => assert.fail(`no se restauró: ${name}`));
      assert.equal(await countStore(page, 'files'), copy.files, name);
      await expectNoErrors(page, errors);
      await context.close();
    }
  });
}

test('si la copia no se puede leer, el mensaje dice qué pasa', async () => {
  const { page, context, errors } = await fresh(false);
  for (const [files, msg] of [[copy.cut, 'está incompleto'], [copy.parts[0], 'elige las'], [copy.other, 'no es una copia de PlanMark']]) {
    await choose(page, files);
    await page.waitForSelector(`.toast:has-text("${msg}")`, { timeout: 8000 });
  }
  assert.equal(await countStore(page, 'projects'), 0);
  await expectNoErrors(page, errors);
  await context.close();
});

test('«Recibir un proyecto» acepta todas las partes a la vez', async () => {
  const { page, context, errors } = await fresh(false);
  await page.goto(`${web.url}#/recibir`);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#receive-pick')]);
  await chooser.setFiles(copy.parts);
  await page.click('#receive-open');
  await page.waitForURL(/#\/p\/[^/]+\/plans/, { timeout: 15000 });
  assert.equal(await countStore(page, 'files'), copy.files);
  await expectNoErrors(page, errors);
  await context.close();
});
