// Equipos sacados de los planos (nº 141): lista automática desde el texto de los PDF, ficha con estado y descripción,
// equipo añadido a mano, ir al plano desde la ficha, tocar el código en el visor y cambiar los prefijos que se buscan.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors, until, settle } from './helpers.mjs';

let server, browser, b64;
before(async () => {
  server = await serveApp();
  browser = await launch();
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const p1 = pdf.addPage([842, 595]);
  p1.drawText('M-01 CLIMATIZACION', { x: 600, y: 40, size: 14, font });
  p1.drawText('UMA-01', { x: 200, y: 400, size: 22, font });
  p1.drawText('VEX-02', { x: 450, y: 400, size: 22, font });
  p1.drawText('FC 3A', { x: 200, y: 250, size: 22, font });
  p1.drawText('TABLERO TG-1', { x: 450, y: 250, size: 22, font });
  p1.drawText('Planta UMA nueva y ver M-02', { x: 60, y: 520, size: 12, font }); // sin número / código de plano: nada
  // Código completo con local y unidad (nº 144): son dos equipos distintos, no «UI-3»
  p1.drawText('UI-3.11/2 SPLIT PARED', { x: 200, y: 120, size: 18, font });
  p1.drawText('UI-3.11/1 SPLIT PARED', { x: 450, y: 120, size: 18, font });
  const p2 = pdf.addPage([842, 595]);
  p2.drawText('M-02 VENTILACION', { x: 600, y: 40, size: 14, font });
  p2.drawText('UMA 01', { x: 300, y: 300, size: 22, font }); // el mismo equipo escrito de otra forma
  p2.drawText('VEX-12', { x: 300, y: 200, size: 22, font });
  p2.drawText('CRAC-4', { x: 120, y: 450, size: 18, font }); // prefijo que no está de serie: sale al añadirlo (nº 149)
  // Palabra entre el prefijo y el número, con guion largo de AutoCAD (nº 145): «VE-SAN2», dos veces en el plano
  p2.drawText('VE-SAN2', { x: 500, y: 450, size: 18, font });
  // Solo letras tras el guion (nº 152): «VI-OCU» y «VE-SAN» son equipos (distinto de «VE-SAN2»)
  p2.drawText('VI-OCU', { x: 120, y: 520, size: 18, font });
  p2.drawText('EXTRACTOR VE-SAN', { x: 120, y: 380, size: 18, font });
  // Lo que deja el OCR (nº 153): espacio antes del número, «O» en vez de cero, y código y número en dos textos sueltos
  p2.drawText('VE-PCI 01', { x: 60, y: 300, size: 16, font });
  p2.drawText('VE-PCI-O2', { x: 60, y: 260, size: 16, font });
  p2.drawText('VE-PCI', { x: 60, y: 220, size: 16, font });
  p2.drawText('03', { x: 60 + font.widthOfTextAtSize('VE-PCI', 16) + 6, y: 220, size: 16, font });
  p2.drawText('SUBE A NIVEL VE\u2013SAN2 450x250', { x: 450, y: 120, size: 18, font });
  b64 = Buffer.from(await pdf.save()).toString('base64');
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function addPlans(page, pid) {
  await page.evaluate(async ({ p, b64 }) => {
    const { db, saveFile } = await import('/js/core/db.js');
    const { fileToSheets } = await import('/js/media/media.js');
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const file = new File([bytes], 'clima.pdf', { type: 'application/pdf' });
    const { pdf, sheets } = await fileToSheets(file, () => {});
    const pdfFileId = await saveFile(p, pdf, file.name);
    const names = ['M-01 Climatización', 'M-02 Ventilación'];
    for (const s of sheets) {
      await db.put('sheets', { id: `eq-${s.pdfPage}`, projectId: p, name: names[s.pdfPage - 1], folder: 'Mecánicas', version: 1,
        fileId: await saveFile(p, s.blob, s.name), thumbId: await saveFile(p, s.thumb, s.name), width: s.width, height: s.height,
        pdfFileId, pdfPage: s.pdfPage, createdAt: Date.now() });
    }
  }, { p: pid, b64 });
}

const rowOf = (page, code) => page.locator('.eq-row', { has: page.locator('.eq-code', { hasText: new RegExp(`^${code}$`) }) });
const equipDocs = (page, pid) => page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('equipment', p), pid);

for (const desktop of [false, true]) {
  test(`equipos (${desktop ? 'PC' : 'teléfono'}): la lista sale de los planos PDF, con estado, fichas y enlace al plano`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await addPlans(page, pid);
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);

    // 8 equipos: UMA-01 (en los dos planos, escrito de dos formas), VEX-02, FC-3A, TG-1, VEX-12, las dos unidades UI-3.11/… y
    // VE-SAN2, y los de solo letras VI-OCU y VE-SAN (nº 152); nada de «M-02» ni «UMA» suelto
    const codes = await page.locator('.eq-code').allInnerTexts();
    assert.deepEqual([...codes].sort(), ['FC-3A', 'TG-1', 'UI-3.11/1', 'UI-3.11/2', 'UMA-01', 'VE-PCI-01', 'VE-PCI-02', 'VE-PCI-03', 'VE-SAN', 'VE-SAN2', 'VEX-02', 'VEX-12', 'VI-OCU'], codes.join(', '));
    assert.match(await rowOf(page, 'VE-SAN2').innerText(), /1 plano/);
    assert.match(await rowOf(page, 'UMA-01').innerText(), /2 planos/);
    assert.match(await page.locator('.eq-group h3').allInnerTexts().then((l) => l.join('|')), /unidades manejadoras de aire/i);
    assert.match(await page.locator('#eq-sub').innerText(), /13 equipos · 0 en marcha/);

    // Ficha: estado y descripción se guardan
    await rowOf(page, 'UMA-01').click();
    await page.waitForSelector('#eq-detail [data-set]');
    await page.click('#eq-detail [data-set=installed]');
    await page.fill('#eq-name', 'UMA de oficinas');
    await page.press('#eq-name', 'Tab');
    await until(page, async (p) => {
      const d = (await (await import('/js/core/db.js')).db.byProject('equipment', p))[0];
      return d?.status === 'installed' && d?.name === 'UMA de oficinas';
    }, pid);
    assert.equal(await page.locator('#eq-detail [data-set=installed]').getAttribute('aria-checked'), 'true');
    await page.keyboard.press('Escape');
    await settle(page);
    assert.match(await rowOf(page, 'UMA-01').innerText(), /Instalado/);
    assert.match(await rowOf(page, 'UMA-01').innerText(), /UMA de oficinas/);

    // Filtro por estado
    await page.click('.eq-filter[data-status=installed]');
    assert.equal(await page.locator('.eq-row').count(), 1);
    await page.click('.eq-filter[data-status=""]');

    // Equipo añadido a mano (no está en ningún plano)
    await page.click('#eq-add');
    await page.fill('[name=code]', 'uma 7');
    await page.press('[name=code]', 'Enter'); // (el clic en «Añadir» a veces no llega mientras la ventana se anima con el equipo cargado)
    await rowOf(page, 'UMA-7').waitFor();
    assert.match(await rowOf(page, 'UMA-7').innerText(), /añadido a mano/);
    // A mano también sin número (nº 152): un nombre solo con letras
    await page.waitForSelector('.modal', { state: 'detached' });
    await settle(page);
    await page.click('#eq-add');
    await page.waitForSelector('.modal [name=code]');
    await page.fill('[name=code]', 'vi ofi');
    await page.press('[name=code]', 'Enter');
    await rowOf(page, 'VI-OFI').waitFor();

    // Al volver a abrir la pantalla se conserva todo
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    assert.equal(await page.locator('.eq-row').count(), 15);
    assert.match(await rowOf(page, 'UMA-01').innerText(), /Instalado/);
    assert.equal((await equipDocs(page, pid)).length, 3);

    // Desde la ficha, «En los planos» abre el plano y busca el código
    await rowOf(page, 'UMA-01').click();
    await page.waitForSelector('.eq-place');
    assert.equal(await page.locator('.eq-place').count(), 2);
    await page.locator('.eq-place').first().click();
    await page.waitForFunction(() => /plans\/eq-\d\?find=UMA/.test(location.hash), null, { timeout: 10000 });
    await page.waitForSelector('.find-bar:not(.hidden)', { timeout: 15000 });

    // En el visor: los códigos están marcados y tocar uno abre su ficha
    await page.goto(`${server.url}#/p/${pid}/plans/eq-1`);
    await page.waitForSelector('.equip-link', { timeout: 15000 });
    await settle(page);
    // La capa se puede repintar al terminar de cargar el plano: se espera a que estén las 6
    await page.waitForFunction(() => document.querySelectorAll('.equip-link').length === 6, null, { timeout: 10000 });
    await page.click('#filters-toggle');
    assert.equal(await page.locator('#filter-equip').innerText(), 'Equipos (6)');
    await page.click('#filters-toggle');
    await page.waitForTimeout(300);
    const boxes = await page.locator('.equip-link').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
    const uma = boxes.sort((a, b) => a.y - b.y || a.x - b.x)[0]; // UMA-01 está arriba a la izquierda
    await page.mouse.click(uma.x + uma.width / 2, uma.y + uma.height / 2);
    await page.waitForSelector('.modal #eq-detail [data-set]', { timeout: 10000 });
    assert.equal(await page.locator('.modal h2').innerText(), 'UMA-01');
    assert.equal(await page.locator('#eq-detail [data-set=installed]').getAttribute('aria-checked'), 'true');
    await page.keyboard.press('Escape');

    // Prefijos: solo «VEX» → quedan los dos VEX y los equipos que ya tienen datos (UMA-01 instalado y el añadido a mano)
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    // Tipos (nº 148): una lista guardada con el formato antiguo (lista entera de la v150, sin EX/IN/UV) se convierte y los
    // prefijos que la app trajo después aparecen; cada cambio se guarda al momento, sin depender de «Guardar».
    await page.evaluate(() => {
      const v150 = ['UMA', 'UMAE', 'AHU', 'FC', 'FCU', 'UE', 'UC', 'CU', 'UI', 'VRF', 'RTU', 'VEX', 'VE', 'EXT', 'VIN', 'VI', 'INY', 'CH', 'CHL',
        'ENF', 'TR', 'BAH', 'BAC', 'BC', 'BOM', 'VAV', 'CAV', 'TG', 'TD', 'TF', 'TC'];
      localStorage.setItem('obraplan.equipPrefixes', JSON.stringify(v150));
    });
    const chips = () => page.locator('.eq-prefix').evaluateAll((els) => els.map((e) => e.firstChild.textContent.trim()));
    await page.click('#eq-types');
    await page.waitForSelector('.eq-prefix');
    for (const p of ['EX', 'IN', 'UV', 'UMA']) assert.ok((await chips()).includes(p), `aparece ${p}`);
    // Varios a la vez con el botón; un código entero cuenta por su prefijo
    await page.fill('[name=newprefix]', 'vex-9, sp');
    await page.click('[data-add]');
    await until(page, () => /SP/.test(document.querySelector('[data-msg]').textContent));
    assert.match(await page.locator('[data-msg]').innerText(), /Añadido: SP.*ya estaba: VEX/);
    // Intro añade sin cerrar la ventana
    await page.fill('[name=newprefix]', 'mux');
    await page.press('[name=newprefix]', 'Enter');
    assert.ok((await chips()).includes('MUX'));
    assert.equal(await page.locator('.modal').count(), 1);
    // Un prefijo nuevo encuentra sus equipos con el texto ya guardado de los planos, sin volver a escanear (nº 149)
    assert.ok(!(await page.locator('.eq-code').allInnerTexts()).includes('CRAC-4'), 'CRAC-4 no sale sin su prefijo');
    await page.fill('[name=newprefix]', 'crac');
    await page.click('[data-add]');
    await until(page, () => /1 equipo encontrado/.test(document.querySelector('[data-msg]').textContent));
    // Ya está guardado antes de cerrar (sin pulsar nada más)
    assert.ok((await page.evaluate(() => localStorage.getItem('obraplan.equipPrefixes'))).includes('MUX'));
    // Lo escrito sin pulsar «Añadir» también se guarda al cerrar con ✕
    await page.fill('[name=newprefix]', 'zzz');
    await page.click('.modal [data-close]');
    await page.waitForSelector('.modal', { state: 'detached' });
    // Quitar TG: TG-1 (sin datos) deja de salir al cerrar; los equipos con datos o añadidos a mano siguen (UMA-01, UMA-7)
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    assert.ok((await page.locator('.eq-code').allInnerTexts()).includes('TG-1'));
    assert.ok((await page.locator('.eq-code').allInnerTexts()).includes('CRAC-4'), 'CRAC-4 en la lista');
    await page.click('#eq-types');
    await page.waitForSelector('.eq-prefix');
    for (const p of ['SP', 'MUX', 'ZZZ', 'EX', 'VEX']) assert.ok((await chips()).includes(p), `sigue ${p} tras recargar`);
    await page.click('.eq-prefix-x[data-remove="TG"]');
    assert.ok(!(await chips()).includes('TG'));
    await page.click('.modal [type=submit]');
    await until(page, () => {
      const codes = [...document.querySelectorAll('.eq-code')].map((e) => e.textContent);
      return codes.includes('VEX-02') && codes.includes('UMA-01') && !codes.includes('TG-1');
    }, null, { timeout: 20000 });

    // Limpiar todo (nº 176): deja la lista vacía (con «Deshacer»); sin prefijos solo quedan los equipos con datos o añadidos a mano
    await page.waitForSelector('.modal', { state: 'detached' });
    await settle(page);
    await page.click('#eq-types');
    await page.waitForSelector('.eq-prefix');
    const total = (await chips()).length;
    await page.click('.modal-foot [data-clear]');
    assert.equal((await chips()).length, 0);
    assert.match(await page.locator('.eq-prefix-empty').innerText(), /no se busca ningún equipo/);
    assert.equal(await page.locator('[data-count]').innerText(), '0 prefijos');
    assert.ok(await page.locator('.modal-foot [data-clear]').isDisabled());
    await page.click('[data-undo-clear]');
    assert.equal((await chips()).length, total);
    await page.click('.modal-foot [data-clear]');
    assert.deepEqual(await page.evaluate(async () => (await import('/js/plans/equipment.js')).equipPrefixes()), []);
    await page.click('.modal [type=submit]');
    await until(page, () => {
      const codes = [...document.querySelectorAll('.eq-code')].map((e) => e.textContent);
      return !codes.includes('VEX-02') && codes.includes('UMA-01');
    }, null, { timeout: 20000 });
    // Sigue vacía tras recargar; se añade uno propio y «Volver a los de siempre» trae la lista de serie
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    await page.click('#eq-types');
    await page.waitForSelector('.eq-prefix-empty');
    await page.fill('[name=newprefix]', 'vex');
    await page.press('[name=newprefix]', 'Enter');
    assert.deepEqual(await chips(), ['VEX']);
    await page.click('[data-reset]');
    assert.ok((await chips()).includes('UMA'));
    await page.click('.modal [type=submit]');
    await until(page, () => [...document.querySelectorAll('.eq-code')].some((e) => e.textContent === 'VEX-02'), null, { timeout: 20000 });

    // Corregir el nombre de un equipo mal leído (nº 156): se ve con el nombre nuevo y recuerda cómo se leyó
    const codesNow = () => page.locator('.eq-code').allInnerTexts();
    await settle(page);
    await rowOf(page, 'VI-OCU').click();
    await page.waitForSelector('#eq-code');
    await page.fill('#eq-code', 'vi-ocx');
    await page.press('#eq-code', 'Enter');
    await page.waitForSelector('.eq-code-hint [data-code-reset]');
    assert.match(await page.locator('.eq-code-hint').innerText(), /se leyó «VI-OCU»/);
    assert.equal(await page.locator('.modal-head h2').last().innerText(), 'VI-OCX');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.modal', { state: 'detached' });
    await until(page, () => [...document.querySelectorAll('.eq-code')].some((e) => e.textContent === 'VI-OCX'));
    assert.ok(!(await codesNow()).includes('VI-OCU'));
    // Con el nombre de otro equipo de la lista se juntan en uno (mismo plano: sigue «1 plano»)
    const before = (await codesNow()).length;
    await settle(page);
    await rowOf(page, 'VE-SAN').click();
    await page.waitForSelector('#eq-code');
    await page.fill('#eq-code', 'VE-SAN2');
    await page.press('#eq-code', 'Enter');
    await page.waitForSelector('.eq-code-hint [data-code-reset]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.modal', { state: 'detached' });
    await until(page, (n) => document.querySelectorAll('.eq-code').length === n - 1, before);
    assert.ok(!(await codesNow()).includes('VE-SAN'));
    assert.match(await rowOf(page, 'VE-SAN2').innerText(), /1 plano/);
    // Se conserva al volver a abrir; «Volver al leído» lo deshace
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    assert.ok((await codesNow()).includes('VI-OCX'));
    await rowOf(page, 'VI-OCX').click();
    await page.click('[data-code-reset]');
    await until(page, () => [...document.querySelectorAll('.modal-head h2')].pop()?.textContent === 'VI-OCU');
    await page.keyboard.press('Escape');
    await until(page, () => [...document.querySelectorAll('.eq-code')].some((e) => e.textContent === 'VI-OCU'));

    // Quitar una lectura equivocada (nº 158): desaparece de la lista y del plano, sigue fuera tras recargar y se recupera
    await page.waitForSelector('.modal', { state: 'detached' });
    await settle(page);
    await rowOf(page, 'VI-OCU').click();
    await page.click('.modal [data-discard]');
    await page.locator('.modal-backdrop:not(.closing) .modal [type=submit]', { hasText: 'Quitar' }).click();
    await page.waitForSelector('.modal', { state: 'detached' });
    await until(page, () => ![...document.querySelectorAll('.eq-row .eq-code')].some((e) => e.textContent === 'VI-OCU'));
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    assert.ok(!(await page.locator('.eq-row .eq-code').allInnerTexts()).includes('VI-OCU'), 'sigue fuera tras recargar');
    assert.match(await page.locator('.eq-dismissed-hint').innerText(), /1 lectura descartada/);
    await page.click('[data-dismissed]');
    await page.waitForSelector('.eq-dis-row');
    assert.equal(await page.locator('.eq-dis-row .eq-code').innerText(), 'VI-OCU');
    await page.click('[data-restore^="VI-OCU"]');
    await page.waitForSelector('.modal', { state: 'detached' });
    await until(page, () => [...document.querySelectorAll('.eq-row .eq-code')].some((e) => e.textContent === 'VI-OCU'));
    assert.equal(await page.locator('.eq-dismissed-hint').count(), 0);
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`equipos (${desktop ? 'PC' : 'teléfono'}): alta a mano con espacios en el código y ubicarlo en un plano (nº 161)`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await addPlans(page, pid);
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    // El código de la captura del usuario: con un espacio tras el punto
    await page.click('#eq-add');
    await page.waitForSelector('.modal [name=code]');
    await page.fill('[name=code]', 'UI-2. 04/1');
    await page.press('[name=code]', 'Enter');
    await rowOf(page, 'UI-2.04/1').waitFor();
    assert.match(await rowOf(page, 'UI-2.04/1').innerText(), /añadido a mano/);

    // Ficha → Ubicar en un plano → elegir el plano → tocar el punto en el visor
    await page.waitForSelector('.modal', { state: 'detached' });
    await settle(page);
    await rowOf(page, 'UI-2.04/1').click();
    await page.click('.modal [data-pin-add]');
    await page.locator('.modal .eq-pick-item', { hasText: 'M-02' }).click();
    await page.waitForSelector('#stage img', { timeout: 15000 });
    await settle(page);
    assert.match(await page.locator('#hint').innerText(), /Toca el plano donde está UI-2\.04\/1/);
    const box = await page.locator('#stage img').boundingBox();
    const at = { x: box.x + box.width * 0.6, y: box.y + box.height * 0.4 };
    if (desktop) await page.mouse.click(at.x, at.y);
    else await page.touchscreen.tap(at.x, at.y);
    await page.waitForSelector('[data-equip-pin="UI-2.04/1"]');
    assert.equal(await page.locator('#hint').isVisible(), false);
    assert.ok(!(await page.evaluate(() => location.hash)).includes('placeEquip'), 'la dirección ya no pide ubicar');
    const doc = (await equipDocs(page, pid)).find((d) => d.key === 'UI-2.04/1');
    assert.equal(doc.pins.length, 1);
    assert.ok(Math.abs(doc.pins[0].x - 0.6) < 0.02 && Math.abs(doc.pins[0].y - 0.4) < 0.02, JSON.stringify(doc.pins));
    // Tocar la etiqueta en el plano abre la ficha, con el plano en «En los planos»
    await page.waitForSelector('.toast', { state: 'detached', timeout: 10000 }).catch(() => {});
    const tag = await page.locator('[data-equip-pin="UI-2.04/1"] b').boundingBox();
    if (desktop) await page.mouse.click(tag.x + tag.width / 2, tag.y + tag.height / 2);
    else await page.touchscreen.tap(tag.x + tag.width / 2, tag.y + tag.height / 2);
    await page.waitForSelector('.modal .eq-place');
    assert.match(await page.locator('.modal .eq-place').innerText(), /M-02[\s\S]*ubicado a mano/);
    // El enlace de la ficha abre el plano centrado en el equipo
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    assert.match(await rowOf(page, 'UI-2.04/1').innerText(), /1 plano/);
    await rowOf(page, 'UI-2.04/1').click();
    await page.click('.modal .eq-place');
    await page.waitForFunction(() => /equip=UI-2\.04%2F1|equip=UI-2.04\/1/.test(location.hash), null, { timeout: 8000 });
    await page.waitForSelector('[data-equip-pin="UI-2.04/1"].flash', { timeout: 8000 });
    // Quitar la ubicación desde la ficha
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    await rowOf(page, 'UI-2.04/1').click();
    await page.click('.modal [data-pin-del]');
    await until(page, (p) => import('/js/core/db.js').then((m) => m.db.byProject('equipment', p)).then((l) => l.find((d) => d.key === 'UI-2.04/1')?.pins?.length === 0), pid);
    await page.waitForSelector('.modal .eq-place', { state: 'detached' });
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`equipos (${desktop ? 'PC' : 'teléfono'}): al volver del plano abierto desde la ficha, se vuelve a la ficha (nº 162)`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await addPlans(page, pid);
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    await rowOf(page, 'UMA-01').click();
    await page.waitForSelector('.modal .eq-place');
    await page.locator('.modal .eq-place').first().click();
    await page.waitForSelector('#stage img', { timeout: 15000 });
    await settle(page);
    assert.match(await page.evaluate(() => location.hash), /\/plans\/.*find=UMA/);
    // Atrás: el botón del teléfono o, en PC, la ← del visor
    if (desktop) await page.click('#viewer-back');
    else await page.goBack();
    await page.waitForSelector('.modal .eq-place', { timeout: 10000 });
    assert.equal(await page.locator('.modal-head h2').last().innerText(), 'UMA-01');
    assert.equal(await page.evaluate(() => location.hash.split('?')[0]), `#/p/${pid}/equipment`);
    assert.ok(!(await page.evaluate(() => location.hash)).includes('open='), 'la dirección queda limpia');
    // Cerrar la ficha deja la lista de Equipos
    await page.keyboard.press('Escape');
    await page.waitForSelector('.modal', { state: 'detached' });
    await rowOf(page, 'UMA-01').waitFor();
    await expectNoErrors(page, errors);
    await context.close();
  });
}

/** Lee un .xlsx sin comprimir (los que genera la app): Map ruta → texto. */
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
  test(`equipos (${desktop ? 'PC' : 'teléfono'}): exportar a Excel (.xlsx) con hoja de equipos y resumen (nº 164)`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await addPlans(page, pid);
    await page.evaluate(async (p) => {
      const { saveEquip } = await import('/js/plans/equipment.js');
      await saveEquip(p, 'UMA-1', { display: 'UMA-01', status: 'installed', name: 'UMA oficinas & sala <1>', notes: 'Línea 1\nLínea 2 "ñ"' });
    }, pid);
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    const n = await page.locator('.eq-row').count();
    const dl = page.waitForEvent('download');
    await page.click('#eq-xlsx');
    const file = await dl;
    assert.match(file.suggestedFilename(), /^Equipos-.+-\d{4}-\d\d-\d\d\.xlsx$/);
    const zip = readStoreZip(await readFile(await file.path()));
    for (const part of ['[Content_Types].xml', 'xl/workbook.xml', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']) assert.ok(zip.has(part), part);
    assert.match(zip.get('xl/workbook.xml'), /name="Equipos"[\s\S]*name="Resumen"/);
    const s1 = zip.get('xl/worksheets/sheet1.xml');
    assert.equal((s1.match(/<row /g) || []).length, n + 1, 'una fila por equipo más la cabecera');
    assert.ok(s1.includes('UMA oficinas &amp; sala &lt;1&gt;') && s1.includes('Línea 1\nLínea 2 &quot;ñ&quot;'), 'textos escapados');
    assert.ok(s1.includes('Instalado') && s1.includes('VEX-02') && s1.includes('M-01 Climatización'));
    assert.match(s1, /<pane ySplit="1"[^>]*state="frozen"/);
    assert.match(zip.get('xl/worksheets/sheet2.xml'), /TOTAL[\s\S]*<v>1<\/v>/);
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`equipos (${desktop ? 'PC' : 'teléfono'}): desplegable de carpetas y subcarpetas y lista general del proyecto (nº 169-170)`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await addPlans(page, pid);
    // M-01 en una subcarpeta de «Mecánicas» (cuenta como Mecánicas) y M-02 en «Ventilación»; un equipo añadido a mano sin plano
    await page.evaluate(async (p) => {
      const { db } = await import('/js/core/db.js');
      const { saveEquip } = await import('/js/plans/equipment.js');
      await db.put('sheets', { ...(await db.get('sheets', 'eq-1')), folder: 'Mecánicas/Planta 1' });
      await db.put('sheets', { ...(await db.get('sheets', 'eq-2')), folder: 'Ventilación' });
      await saveEquip(p, 'CHL-9', { display: 'CHL-9', manual: true });
    }, pid);
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    const pick = async (name) => {
      await page.click('[data-folder-menu]');
      await page.waitForSelector('.eqf-menu');
      await page.locator('.eqf-item', { has: page.locator('.eqf-name', { hasText: new RegExp(`^${name}$`) }) }).click();
      await page.waitForSelector('.eqf-wrap', { state: 'detached' });
    };
    assert.match(await page.locator('[data-folder-menu]').innerText(), /Todo el proyecto/);
    await page.click('[data-folder-menu]');
    await page.waitForSelector('.eqf-menu');
    const names = await page.locator('.eqf-item .eqf-name').allInnerTexts();
    assert.deepEqual(names, ['Todo el proyecto', 'Mecánicas', 'Planta 1', 'Ventilación'], 'carpetas y subcarpetas en orden');
    const depth = await page.locator('.eqf-item').evaluateAll((els) => els.map((e) => e.style.getPropertyValue('--d')));
    assert.deepEqual(depth, ['0', '0', '1', '0']);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.eqf-wrap', { state: 'detached' });
    const total = await page.locator('.eq-row').count();
    assert.ok(await rowOf(page, 'CHL-9').count(), 'el añadido a mano está en la lista general');
    // UMA-01 está en planos de dos carpetas: son dos equipos (nº 172), cada uno con su carpeta
    assert.equal(await rowOf(page, 'UMA-01').count(), 2);
    assert.deepEqual((await rowOf(page, 'UMA-01').allInnerTexts()).map((t) => /Mecánicas/.test(t) ? 'M' : /Ventilación/.test(t) ? 'V' : '?').sort(), ['M', 'V']);
    // Ventilación: solo lo de M-02
    await pick('Ventilación');
    assert.match(await page.locator('[data-folder-menu]').innerText(), /Ventilación/);
    assert.ok(await rowOf(page, 'VEX-12').count() && await rowOf(page, 'UMA-01').count());
    assert.equal(await rowOf(page, 'VEX-02').count(), 0);
    assert.equal(await rowOf(page, 'CHL-9').count(), 0);
    assert.match(await rowOf(page, 'UMA-01').innerText(), /1 plano/);
    const vent = await page.locator('.eq-row').count();
    assert.ok(vent < total);
    assert.match(await page.locator('#eq-sub').innerText(), /^Ventilación · /);
    // Se recuerda al volver a la pantalla
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    assert.match(await page.locator('[data-folder-menu]').innerText(), /Ventilación/);
    // Excel de la carpeta: solo sus equipos y su nombre en el archivo
    const dl = page.waitForEvent('download');
    await page.click('#eq-xlsx');
    const file = await dl;
    assert.match(file.suggestedFilename(), /^Equipos-.+-Ventilacion-\d{4}-\d\d-\d\d\.xlsx$/);
    const zip = readStoreZip(await readFile(await file.path()));
    assert.equal((zip.get('xl/worksheets/sheet1.xml').match(/<row /g) || []).length, vent + 1);
    // La subcarpeta «Planta 1» y su carpeta «Mecánicas» (que la incluye) muestran lo de M-01
    await pick('Planta 1');
    assert.match(await page.locator('#eq-sub').innerText(), /^Mecánicas › Planta 1 · /);
    assert.ok(await rowOf(page, 'VEX-02').count());
    assert.equal(await rowOf(page, 'VEX-12').count(), 0);
    const planta = await page.locator('.eq-row').count();
    await pick('Mecánicas');
    assert.equal(await page.locator('.eq-row').count(), planta);
    // La ficha muestra los planos de su carpeta (el UMA-01 de Ventilación es otro equipo, nº 172)
    await rowOf(page, 'UMA-01').click();
    await page.waitForSelector('.eq-places');
    assert.equal(await page.locator('.eq-places [data-go-plan]').count(), 1);
    assert.match(await page.locator('.eq-type').innerText(), /Mecánicas › Planta 1/);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.eq-places', { state: 'detached' });
    // Vuelta a la lista general: el Excel trae la hoja «Por carpeta»
    await pick('Todo el proyecto');
    assert.equal(await page.locator('.eq-row').count(), total);
    const dl2 = page.waitForEvent('download');
    await page.click('#eq-xlsx');
    const zip2 = readStoreZip(await readFile(await (await dl2).path()));
    assert.match(zip2.get('xl/workbook.xml'), /name="Por carpeta"/);
    // Carpeta y subcarpeta en columnas separadas (nº 171)
    const colNum = (ref) => [...ref.replace(/\d+/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
    const cells = (xml) => [...xml.matchAll(/<row [^>]*>([\s\S]*?)<\/row>/g)].map((r) => {
      const out = [];
      for (const c of r[1].matchAll(/<c r="([A-Z]+\d+)"[^>]*?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        out[colNum(c[1])] = c[2]?.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? c[2]?.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? '';
      }
      return Array.from(out, (v) => v ?? '');
    });
    const eq = cells(zip2.get('xl/worksheets/sheet1.xml'));
    const col = (name) => eq[0].indexOf(name);
    assert.ok(col('Carpeta') > 0 && col('Subcarpeta') === col('Carpeta') + 1, 'columnas Carpeta y Subcarpeta');
    const vex02 = eq.find((r) => r[0] === 'VEX-02');
    assert.equal(vex02[col('Carpeta')], 'Mecánicas');
    assert.equal(vex02[col('Subcarpeta')], 'Planta 1');
    const vex12 = eq.find((r) => r[0] === 'VEX-12');
    assert.deepEqual([vex12[col('Carpeta')], vex12[col('Subcarpeta')]], ['Ventilación', '']);
    const umas = eq.filter((r) => r[0] === 'UMA-01').map((r) => [r[col('Carpeta')], r[col('Subcarpeta')]]);
    assert.deepEqual(umas, [['Mecánicas', 'Planta 1'], ['Ventilación', '']], 'una fila por carpeta');
    const pc = cells(zip2.get(`xl/worksheets/sheet3.xml`));
    assert.deepEqual(pc[0].slice(0, 2), ['Carpeta', 'Subcarpeta']);
    assert.ok(pc.some((r) => r[0] === 'Mecánicas' && r[1] === 'Planta 1'));
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`equipos (${desktop ? 'PC' : 'teléfono'}): el mismo código en carpetas distintas son equipos distintos (nº 172)`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await addPlans(page, pid);
    // UMA-01 sale en M-01 («Estación 02/Ventilación») y en M-02 («Estación 03/Ventilación»). Un documento antiguo, sin carpeta,
    // guardado cuando solo estaba subida la Estación 03, la marcaba «Instalado»: antes valía también para la Estación 02 (nº 173)
    await page.evaluate(async (p) => {
      const { db } = await import('/js/core/db.js');
      const { saveEquip } = await import('/js/plans/equipment.js');
      const t = Date.now();
      await db.put('sheets', { ...(await db.get('sheets', 'eq-2')), folder: 'Estación 03/Ventilación', uploadedAt: t - 86400e3 });
      await saveEquip(p, 'UMA-1', { display: 'UMA-01', status: 'installed', notes: 'Nota de antes' });
      await db.put('sheets', { ...(await db.get('sheets', 'eq-1')), folder: 'Estación 02/Ventilación', uploadedAt: t + 5000 });
    }, pid);
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    const rows = rowOf(page, 'UMA-01');
    assert.equal(await rows.count(), 2, 'un UMA-01 por carpeta');
    const pill = (folder) => rowOf(page, 'UMA-01').filter({ hasText: folder }).locator('.eq-pill').innerText();
    assert.equal(await pill('Estación 03'), 'Instalado', 'el dato antiguo es de la carpeta que ya estaba subida');
    assert.equal(await pill('Estación 02'), 'Pendiente', 'y no pasa a la otra carpeta con el mismo nombre');
    // Copia que hizo la v177 al repartir el documento (con el estado de la Estación 03): se descarta y se borra
    await page.evaluate(async (p) => {
      const { db } = await import('/js/core/db.js');
      const old = (await db.byProject('equipment', p)).find((d) => d.key === 'UMA-1');
      const t = Date.now();
      await db.put('equipment', { id: 'copia-v177', projectId: p, key: 'UMA-1', display: 'UMA-01', status: 'installed', notes: 'Nota de antes', photoIds: [], scope: 'Estación 02/Ventilación', createdAt: t, updatedAt: t });
      await db.put('equipment', { ...old, scope: 'Estación 03/Ventilación', updatedAt: t + 400 });
    }, pid);
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    assert.equal(await pill('Estación 03'), 'Instalado');
    assert.equal(await pill('Estación 02'), 'Pendiente', 'la copia repartida no cuenta');
    await until(page, (p) => import('/js/core/db.js').then((m) => m.db.get('equipment', 'copia-v177')).then((d) => !d), pid);
    // Se cambia el de la Estación 03: el de la Estación 02 sigue pendiente
    await rowOf(page, 'UMA-01').filter({ hasText: 'Estación 03' }).click();
    await page.waitForSelector('.eq-status');
    assert.match(await page.locator('.eq-type').innerText(), /Estación 03 › Ventilación/);
    assert.equal(await page.locator('#eq-notes').inputValue(), 'Nota de antes', 'conserva lo que tenía');
    await page.click('.eq-status [data-set=tested]');
    await page.fill('#eq-notes', 'Falta el soporte');
    await page.locator('#eq-notes').blur();
    await until(page, (p) => import('/js/core/db.js').then((m) => m.db.byProject('equipment', p)).then((l) => l.some((d) => d.scope === 'Estación 03/Ventilación' && d.notes === 'Falta el soporte')), pid);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.eq-status', { state: 'detached' });
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    assert.equal(await pill('Estación 03'), 'Probado');
    assert.equal(await pill('Estación 02'), 'Pendiente', 'el de la otra carpeta no cambia');
    // Y al revés: marcar el de la Estación 02 «En marcha» no toca el de la Estación 03
    await rowOf(page, 'UMA-01').filter({ hasText: 'Estación 02' }).click();
    await page.waitForSelector('.eq-status');
    await page.click('.eq-status [data-set=running]');
    await until(page, (p) => import('/js/core/db.js').then((m) => m.db.byProject('equipment', p)).then((l) => l.some((d) => d.scope === 'Estación 02/Ventilación' && d.status === 'running')), pid);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.eq-status', { state: 'detached' });
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    assert.equal(await pill('Estación 03'), 'Probado');
    assert.equal(await pill('Estación 02'), 'En marcha');
    const docs = (await equipDocs(page, pid)).filter((d) => d.key === 'UMA-1');
    assert.deepEqual(docs.map((d) => d.scope).sort(), ['Estación 02/Ventilación', 'Estación 03/Ventilación'], 'un documento por carpeta');
    // En el plano de la Estación 03, tocar el código abre la ficha del equipo de esa carpeta
    await page.goto(`${server.url}#/p/${pid}/plans/eq-2`);
    await page.waitForSelector('.equip-link[title^="Ver la ficha de UMA"]', { timeout: 20000 });
    await settle(page);
    await page.waitForTimeout(500);
    const b = await page.locator('.equip-link[title^="Ver la ficha de UMA"]').boundingBox();
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForSelector('.modal #eq-detail [data-set]', { timeout: 10000 });
    assert.match(await page.locator('.eq-type').innerText(), /Estación 03/);
    assert.equal(await page.locator('#eq-detail [data-set=tested]').getAttribute('aria-checked'), 'true');
    await expectNoErrors(page, errors);
    await context.close();
  });
}

// Lee un .zip «store» con los bytes de cada archivo (las fotos no son texto)
function zipBytes(buf) {
  const out = new Map();
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    const crc = buf.readUInt32LE(p + 16), size = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28), off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    out.set(name, { data: buf.subarray(start, start + size), crc });
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return out;
}

for (const desktop of [false, true]) {
  test(`equipos (${desktop ? 'PC' : 'teléfono'}): descargar las fotos en carpetas por carpeta, subcarpeta y equipo (nº 174)`, async () => {
    const { crc32 } = await import('node:zlib');
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await addPlans(page, pid);
    // UMA-01 en la Estación 02 y en la Estación 03 (dos equipos); uno añadido a mano con «/» en el código y sin plano
    await page.evaluate(async (p) => {
      const { db, saveFile } = await import('/js/core/db.js');
      const { saveEquip } = await import('/js/plans/equipment.js');
      await db.put('sheets', { ...(await db.get('sheets', 'eq-1')), folder: 'Estación 02/Ventilación' });
      await db.put('sheets', { ...(await db.get('sheets', 'eq-2')), folder: 'Estación 03/Ventilación' });
      const img = (t) => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new TextEncoder().encode(t)])], { type: 'image/jpeg' });
      const a = await saveFile(p, img('foto A'), 'a.jpg');
      const b = await saveFile(p, img('foto B'), 'b.jpg');
      const v = await saveFile(p, new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 7])], { type: 'video/webm' }), 'v.webm');
      const c = await saveFile(p, img('foto C'), 'c.jpg');
      const d = await saveFile(p, img('foto D'), 'd.jpg');
      await saveEquip(p, 'UMA-1', { display: 'UMA-01', scope: 'Estación 02/Ventilación', photoIds: [a.id ?? a, b.id ?? b, v.id ?? v] });
      await saveEquip(p, 'UMA-1', { display: 'UMA-01', scope: 'Estación 03/Ventilación', photoIds: [c.id ?? c] });
      await saveEquip(p, 'CHL-9/A', { display: 'CHL-9/A', manual: true, photoIds: [d.id ?? d] });
    }, pid);
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    // El botón cabe en la pantalla
    const box = await page.locator('#eq-photos').boundingBox();
    const vw = page.viewportSize().width;
    assert.ok(box && box.x >= 0 && box.x + box.width <= vw, 'botón Fotos visible');
    const dl = page.waitForEvent('download');
    await page.click('#eq-photos');
    const file = await dl;
    assert.match(file.suggestedFilename(), /^Fotos-equipos-.+-\d{4}-\d\d-\d\d\.zip$/);
    const zip = zipBytes(await readFile(await file.path()));
    assert.deepEqual([...zip.keys()].sort(), [
      'Estación 02/Ventilación/UMA-01/UMA-01_01.jpg',
      'Estación 02/Ventilación/UMA-01/UMA-01_02.jpg',
      'Estación 02/Ventilación/UMA-01/UMA-01_03.webm',
      'Estación 03/Ventilación/UMA-01/UMA-01_01.jpg',
      'Sin carpeta/CHL-9-A/CHL-9-A_01.jpg',
    ]);
    const c = zip.get('Estación 03/Ventilación/UMA-01/UMA-01_01.jpg');
    assert.equal(c.data.subarray(4).toString(), 'foto C', 'cada equipo con sus fotos');
    for (const [name, e] of zip) assert.equal(crc32(e.data), e.crc, `CRC de ${name}`);
    // Con una carpeta elegida, solo las de esa carpeta
    await page.click('[data-folder-menu]');
    await page.waitForSelector('.eqf-menu');
    await page.locator('.eqf-item', { has: page.locator('.eqf-name', { hasText: /^Estación 03$/ }) }).click();
    await page.waitForSelector('.eqf-wrap', { state: 'detached' });
    const dl2 = page.waitForEvent('download');
    await page.click('#eq-photos');
    const file2 = await dl2;
    assert.match(file2.suggestedFilename(), /^Fotos-equipos-.+-Estacion-03-\d{4}-\d\d-\d\d\.zip$/);
    assert.deepEqual([...zipBytes(await readFile(await file2.path())).keys()], ['Estación 03/Ventilación/UMA-01/UMA-01_01.jpg']);
    await expectNoErrors(page, errors);
    await context.close();
  });
}

for (const desktop of [false, true]) {
  test(`equipos (${desktop ? 'PC' : 'teléfono'}): el visor de fotos permite descargar y anotar la foto (nº 178)`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await page.evaluate(async (p) => {
      const { saveFile } = await import('/js/core/db.js');
      const { saveEquip } = await import('/js/plans/equipment.js');
      const c = new OffscreenCanvas(400, 300);
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, 400, 300);
      const f = await saveFile(p, await c.convertToBlob({ type: 'image/jpeg' }), 'foto.jpg');
      await saveEquip(p, 'UI-2.02/1', { display: 'UI-2.02/1', manual: true, photoIds: [f.id ?? f] });
    }, pid);
    await page.goto(`${server.url}#/p/${pid}/equipment`);
    await page.reload();
    await page.waitForSelector('.eq-row', { timeout: 20000 });
    await settle(page);
    await rowOf(page, 'UI-2.02/1').click();
    await page.click('#eq-detail [data-photo]');
    // Sin anotaciones: «Descargar» (original) y «Anotar foto»
    await page.waitForSelector('[data-pv-dl=original]');
    assert.equal(await page.locator('[data-pv-dl=marked]').count(), 0);
    let dl = page.waitForEvent('download');
    await page.click('[data-pv-dl=original]');
    assert.equal((await dl).suggestedFilename(), 'UI-2-02-1_01.jpg');
    // Anotar: un trazo y «Listo» → el visor vuelve con la foto anotada
    await page.click('[data-pv-annotate]');
    await page.waitForSelector('.photo-editor #pe-area .photo-stage-img');
    await settle(page);
    const r = await page.locator('#pe-area').boundingBox();
    await page.mouse.move(r.x + r.width * 0.3, r.y + r.height * 0.4);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(r.x + r.width * (0.3 + i * 0.04), r.y + r.height * 0.5, { steps: 2 });
    await page.mouse.up();
    await page.click('#pe-done');
    await page.waitForSelector('.photo-editor', { state: 'detached' });
    await page.waitForSelector('[data-pv-dl=marked]');
    const ann = await page.evaluate(async (p) => {
      const { db } = await import('/js/core/db.js');
      return (await db.byProject('markups', p)).filter((m) => String(m.sheetId).startsWith('photo:')).length;
    }, pid);
    assert.ok(ann >= 1, 'anotación guardada');
    // Descargar con anotaciones: JPEG del mismo tamaño con el trazo encima (ya no es todo blanco)
    dl = page.waitForEvent('download');
    await page.click('[data-pv-dl=marked]');
    const file = await dl;
    assert.equal(file.suggestedFilename(), 'UI-2-02-1_01_anotada.jpg');
    const bytes = await readFile(await file.path());
    const info = await page.evaluate(async (b64) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob());
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      const g = c.getContext('2d');
      g.drawImage(bmp, 0, 0);
      const d = g.getImageData(0, 0, bmp.width, bmp.height).data;
      let dark = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 600) dark++;
      return { w: bmp.width, h: bmp.height, dark };
    }, bytes.toString('base64'));
    assert.deepEqual([info.w, info.h], [400, 300]);
    assert.ok(info.dark > 50, `trazo dibujado en la foto (${info.dark} px)`);
    // El original sigue sin anotaciones
    dl = page.waitForEvent('download');
    await page.click('[data-pv-dl=original]');
    assert.equal((await dl).suggestedFilename(), 'UI-2-02-1_01.jpg');
    await expectNoErrors(page, errors);
    await context.close();
  });
}
