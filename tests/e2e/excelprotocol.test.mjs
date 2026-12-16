// Protocolos desde Excel (nº 213): importar un formato .xlsx, revisar los datos detectados, llenarlo y descargar el mismo
// Excel con los datos escritos en sus celdas. El formato de prueba (fixtures/protocolo-prueba.xlsx) imita uno real: casillas
// con borde, SI / NO / N/A, casillas de Wingdings 2, una tabla, comentarios en varias filas y un bloque de firmas.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { serveApp, newPhone, launch, openApp, loadDemo, expectNoErrors, until, settle } from './helpers.mjs';

const FIXTURE = fs.readFileSync(new URL('./fixtures/protocolo-prueba.xlsx', import.meta.url));
let web, browser, tmp;
before(async () => {
  web = await serveApp();
  browser = await launch();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'planmark-protocolo-'));
});
after(async () => {
  await browser?.close();
  await web?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** Contenido de un .zip: Map nombre → Buffer. */
function unzip(buf) {
  const out = new Map();
  let eocd = buf.length - 22;
  while (eocd > 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = buf.readUInt16LE(eocd + 10); i > 0; i--) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extra = buf.readUInt16LE(p + 30), comment = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    out.set(name, method === 8 ? zlib.inflateRawSync(data) : data);
    p += 46 + nameLen + extra + comment;
  }
  return out;
}
/** Texto de una celda de la hoja (escrito por la app como texto en línea o número). */
const cellText = (xml, ref) => {
  const m = new RegExp(`<c r="${ref}"[^>]*?(?:/>|>([\\s\\S]*?)</c>)`).exec(xml);
  return m?.[1] ? m[1].replace(/<[^>]+>/g, '') : '';
};

for (const desktop of [false, true]) {
  test(`protocolo desde Excel: importar, revisar, llenar y descargar (${desktop ? 'PC' : 'teléfono'})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    const field = (label) => page.locator(`label.field:has(> span:text-is("${label}")) input, label.field:has(> span:text-is("${label}")) textarea`);
    const shot = (name) => process.env.SHOT_DIR && page.screenshot({ path: path.join(process.env.SHOT_DIR, `protocolo-${name}-${desktop ? 'pc' : 'tel'}.png`) });
    await openApp(page, web.url);
    const pid = await loadDemo(page);
    await page.goto(`${web.url}#/p/${pid}/forms`);
    await page.waitForSelector('[data-tab=templates]');
    await settle(page);
    await page.click('[data-tab=templates]');

    // 1. Importar el formato
    const chooser = page.waitForEvent('filechooser');
    await page.click('#import-xlsx');
    await (await chooser).setFiles({ name: 'protocolo-prueba.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: FIXTURE });
    await page.waitForSelector('.xl-intro', { timeout: 15000 });
    await settle(page);
    await shot('revisar');
    const tpl = await until(page, async (p) => (await (await import('/js/core/db.js')).db.byProject('templates', p)).find((t) => t.kind === 'excel'), pid);
    assert.equal(tpl.name, 'Protocolo de prueba de climatizadora');
    const fields = tpl.sections.flatMap((s) => s.fields);
    const byLabel = Object.fromEntries(fields.map((f) => [f.label, f]));
    assert.deepEqual(byLabel['Marca y modelo'].x, { sheet: 0, mode: 'set', ref: 'G8' });
    assert.equal(byLabel['Caudal (m3/h)'].type, 'number');
    assert.deepEqual(byLabel['Equipo nivelado y anclado'].x.refs, { ok: 'H12', nc: 'I12', na: 'J12' });
    assert.deepEqual(byLabel['Resultado de la prueba'].options, ['Aceptable', 'No aceptable']);
    assert.equal(byLabel['Resultado de la prueba'].x.mark, 'R'); // casilla marcada de Wingdings 2
    assert.deepEqual(byLabel['Datos del equipo (tabla)'].x.cols, ['N°', 'Referencia', 'Medida', 'Resultado']);
    assert.deepEqual(byLabel['Comentarios'].x.refs, ['A22', 'A23', 'A24']);
    assert.equal(byLabel['Responsable · Firma'].type, 'sign');
    assert.equal(byLabel['Supervisor · Fecha'].type, 'date');
    assert.equal(byLabel['Proyecto'].default, 'Obra de prueba');
    assert.equal(fields.length, 15);

    // 2. Revisar en la hoja: tocar una celda resaltada dice qué dato es
    await page.click('#tpl-sheet');
    await page.waitForSelector('.xs-table td.xs-field');
    await page.click('.xs-table td[data-ref=G8]');
    await page.waitForFunction(() => /Marca y modelo/.test(document.querySelector('.xs-info')?.textContent || ''));
    await shot('hoja');
    await page.click('.modal [data-close]');
    await page.waitForFunction(() => !document.querySelector('.modal-backdrop')); // hasta que termine de cerrarse

    // 3. Añadir un dato que no se detectó tocando su celda (fila 10, vacía)
    await page.locator('[data-fadd]').nth(1).click();
    await page.waitForSelector('.xs-table td[data-ref=G10]');
    await page.click('.xs-table td[data-ref=G10]');
    await page.waitForSelector('.modal input[name=label]');
    await page.fill('.modal input[name=label]', 'Temperatura de impulsión');
    await page.$eval('.modal select[name=type]', (s) => { s.value = 'number'; s.dispatchEvent(new Event('change')); });
    await page.click('.modal [type=submit]');
    await page.waitForSelector('input[value="Temperatura de impulsión"]');
    await until(page, async (id) => (await (await import('/js/core/db.js')).db.get('templates', id)).sections[1].fields.some((f) => f.x?.ref === 'G10'), tpl.id);

    // 4. Llenar un protocolo con esa plantilla
    await page.goto(`${web.url}#/p/${pid}/forms`);
    await page.waitForSelector('#new-form');
    await settle(page);
    await page.click('#new-form');
    await page.click(`.modal [data-tpl="${tpl.id}"]`);
    await page.waitForSelector('#f-xlsx');
    await settle(page);
    await page.locator('.check-item').nth(0).locator('[data-res=ok]').click();
    await page.waitForSelector('.check-item.is-ok');
    await page.locator('.check-item').nth(1).locator('[data-res=nc]').click();
    await page.waitForSelector('.check-item.is-nc .check-note');
    await page.fill('.check-item.is-nc .check-note', 'Filtro sucio');
    await page.$eval(`select[data-field="${byLabel['Resultado de la prueba'].id}"]`, (s) => { s.value = 'No aceptable'; s.dispatchEvent(new Event('change')); });
    // Firma del responsable dibujada con el dedo o el ratón
    await page.click(`[data-sign="${byLabel['Responsable · Firma'].id}"]`);
    await page.waitForSelector('#sig-canvas');
    await page.fill('#sig-name', 'Ana Torres');
    await page.waitForTimeout(100);
    const box = await page.locator('#sig-canvas').boundingBox();
    await page.mouse.move(box.x + 20, box.y + box.height * 0.7);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + 20 + i * 18, box.y + box.height * (0.7 - Math.sin(i / 2) * 0.3));
    await page.mouse.up();
    await page.click('.modal [type=submit]');
    await page.waitForSelector('.xl-sign .sign-view img');
    assert.equal(await field('Responsable · Nombre').inputValue(), 'Ana Torres'); // el nombre se llena solo al firmar
    await settle(page);
    await shot('parte');
    await field('Marca y modelo').fill('Carrier 40RBQ');
    await field('Caudal (m3/h)').fill('4500');
    await field('Temperatura de impulsión').fill('14.5');
    await field('Comentarios').fill('Prueba realizada con el equipo a plena carga.');
    await page.locator('.xl-grid input[data-r="0"][data-c="0"]').fill('1');
    await page.locator('.xl-grid input[data-r="0"][data-c="1"]').fill('Rejilla R-01');
    await page.locator('.xl-grid input[data-r="1"][data-c="3"]').fill('OK');

    // 5. Descargar el Excel lleno
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('#f-xlsx')]);
    assert.match(dl.suggestedFilename(), /^Protocolo-de-prueba-de-climatizadora_\d+\.xlsx$/);
    const file = path.join(tmp, `${desktop ? 'pc' : 'tel'}.xlsx`);
    await dl.saveAs(file);
    const buf = fs.readFileSync(file);
    if (process.env.SHOT_DIR) fs.writeFileSync(path.join(process.env.SHOT_DIR, `protocolo-${desktop ? 'pc' : 'tel'}.xlsx`), buf);
    const zip = unzip(buf);
    const xml = zip.get('xl/worksheets/sheet1.xml').toString('utf8');
    assert.equal(cellText(xml, 'G8'), 'Carrier 40RBQ');
    assert.equal(cellText(xml, 'G9'), '4500'); // como número
    assert.match(xml, /<c r="G9"[^>]*><v>4500<\/v>/);
    assert.equal(cellText(xml, 'G10'), '14.5');
    assert.equal(cellText(xml, 'H12'), 'X');
    assert.equal(cellText(xml, 'I13'), 'X');
    assert.equal(cellText(xml, 'J15'), 'R'); // casilla «No aceptable» marcada
    assert.equal(cellText(xml, 'A5'), 'PROYECTO: Obra de prueba'); // se conserva lo que ya traía el formato
    assert.equal(cellText(xml, 'A27'), 'Nombre: Ana Torres');
    assert.match(cellText(xml, 'A29'), /^Fecha: \d\d\/\d\d\/\d{4}$/); // al firmar se pone la fecha de esa persona
    assert.equal(cellText(xml, 'F29'), 'Fecha:'); // la del supervisor (sin firmar) queda como estaba
    assert.equal(cellText(xml, 'B18'), 'Rejilla R-01');
    assert.equal(cellText(xml, 'H19'), 'OK');
    assert.equal(cellText(xml, 'A22'), 'Prueba realizada con el equipo a plena carga.');
    assert.match(cellText(xml, 'A23') + cellText(xml, 'A24'), /No conformidades.*Filtros instalados y limpios: Filtro sucio/s);
    // La firma va como imagen en el dibujo de la hoja
    assert.ok([...zip.keys()].some((n) => /^xl\/media\/firma\d\.png$/.test(n)), 'imagen de la firma');
    assert.match(xml, /<drawing r:id="rId\d+"\/>/);
    const drawing = [...zip.keys()].find((n) => /^xl\/drawings\/drawing\d\.xml$/.test(n));
    assert.match(zip.get(drawing).toString(), /<xdr:row>27<\/xdr:row>/); // fila 28 (Firma:)
    assert.match(zip.get('[Content_Types].xml').toString(), /Extension="png"/);
    assert.match(zip.get('xl/workbook.xml').toString(), /fullCalcOnLoad="1"/);
    // El resto del formato no cambia (celdas combinadas y área de impresión)
    const orig = unzip(FIXTURE).get('xl/worksheets/sheet1.xml').toString();
    assert.equal((xml.match(/<mergeCell /g) || []).length, (orig.match(/<mergeCell /g) || []).length);
    await expectNoErrors(page, errors);
    await context.close();
  });
}
