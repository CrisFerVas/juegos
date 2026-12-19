// Modelos 3D (nº 86): subir GLB e IFC, abrir el visor (three.js / web-ifc desde node_modules), elegir un elemento,
// capas, corte, vista guardada, miniatura, enlace desde un plano y papelera.
// Ejecutar: npm run test:e2e
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gzipSync, deflateRawSync, crc32 } from 'node:zlib';
import { serveApp, launch, newPhone, openApp, loadDemo, expectNoErrors, until, settle } from './helpers.mjs';

let server;
let browser;
before(async () => {
  server = await serveApp();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

/** GLB mínimo: un cubo (8 vértices) usado por varios nodos con nombre, posición y escala. */
function makeGlb(nodes) {
  const pos = new Float32Array([-0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, -0.5, -0.5, 0.5, -0.5, -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5]);
  const idx = new Uint16Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 1, 2, 6, 1, 6, 5, 0, 4, 7, 0, 7, 3]);
  const bin = Buffer.concat([Buffer.from(pos.buffer), Buffer.from(idx.buffer)]);
  const binPadded = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes: nodes.map((n) => ({ name: n.name, mesh: 0, translation: n.t, scale: n.s })),
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ name: 'Hormigón', pbrMetallicRoughness: { baseColorFactor: [0.7, 0.72, 0.75, 1], metallicFactor: 0, roughnessFactor: 1 } }],
    buffers: [{ byteLength: binPadded.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pos.byteLength }, { buffer: 0, byteOffset: pos.byteLength, byteLength: idx.byteLength }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
      { bufferView: 1, componentType: 5123, count: idx.length, type: 'SCALAR' },
    ],
  };
  let js = Buffer.from(JSON.stringify(json));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + js.length + 8 + binPadded.length, 8);
  const chunk = (type, data) => {
    const h = Buffer.alloc(8);
    h.writeUInt32LE(data.length, 0);
    h.writeUInt32LE(type, 4);
    return Buffer.concat([h, data]);
  };
  return Buffer.concat([header, chunk(0x4e4f534a, js), chunk(0x004e4942, binPadded)]);
}

async function upload(page, files) {
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#add-model-empty, #models-fab').first().click();
  await (await chooser).setFiles(files);
}

/** Espera a que el visor tenga el modelo cargado. */
const waitViewer = (page) =>
  page.waitForFunction(() => document.querySelector('.m3d canvas') && !document.querySelector('.m3d-loading') && document.querySelector('.m3d')._m3d(), null, { timeout: 30000 });

/** Toca el centro del lienzo (táctil). */
async function tapCenter(page) {
  const box = await page.locator('.m3d canvas[data-engine]').boundingBox();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

test('modelos 3D: subir GLB e IFC, ver propiedades, capas, corte, vistas, enlace desde un plano y papelera', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const models = () => page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('models', p), pid);

  // Sección vacía con las instrucciones de exportación
  await page.goto(`${server.url}#/p/${pid}/models`);
  await page.waitForSelector('.model-empty');
  assert.match(await page.locator('.model-empty').innerText(), /Navisworks[\s\S]*FBX[\s\S]*Revit[\s\S]*IFC/);

  // Un .nwd se rechaza explicando que hay que exportarlo
  await upload(page, [{ name: 'obra.nwd', mimeType: 'application/octet-stream', buffer: Buffer.from('x') }]);
  await page.waitForSelector('.toast', { timeout: 5000 });
  assert.match(await page.locator('#toast-root').innerText(), /Exportar › FBX/);
  assert.equal((await models()).length, 0);

  // GLB con dos piezas
  const glb = makeGlb([{ name: 'Losa', t: [0, -0.1, 0], s: [6, 0.2, 4] }, { name: 'Pilar P1', t: [0, 1.5, 0], s: [0.4, 3, 0.4] }]);
  await upload(page, [{ name: 'Estructura.glb', mimeType: 'model/gltf-binary', buffer: glb }]);
  await page.waitForSelector('.model-card');
  const [m1] = await models();
  assert.equal(m1.format, 'glb');
  assert.equal(m1.name, 'Estructura');

  // Abrir: el visor carga, la primera vez el tutorial no estorba (webdriver) y se ve la ayuda de gestos
  await page.click(`[data-open="${m1.id}"]`);
  await waitViewer(page);
  assert.ok(await page.locator('.m3d-hint').isVisible(), 'pista de gestos la primera vez');
  // Se genera una miniatura
  await until(page, ([p, id]) => import('/js/core/db.js').then((m) => m.db.get('models', id)).then((d) => !!d?.thumbId), [pid, m1.id]);

  // Vista en planta y toque en el centro → el pilar (está encima de la losa) con sus datos
  await page.click('[data-pop=views]');
  await page.click('[data-view=top]');
  await page.waitForTimeout(600);
  await tapCenter(page);
  await page.waitForSelector('.m3d-info:not(.hidden) .m3d-props dl');
  // En el móvil en vertical el panel ocupa 1/4 del visor y las propiedades se desplazan dentro (nº 97)
  const dock = await page.evaluate(() => {
    const i = document.querySelector('.m3d-info').getBoundingClientRect(), w = document.querySelector('.m3d').getBoundingClientRect();
    const p = document.querySelector('.m3d-props');
    return { ratio: i.height / w.height, scroll: getComputedStyle(p).overflowY === 'auto' && p.getBoundingClientRect().bottom <= i.bottom };
  });
  assert.ok(Math.abs(dock.ratio - 0.25) < 0.01, `panel = 1/4 del visor (${dock.ratio})`);
  assert.ok(dock.scroll, 'las propiedades se desplazan dentro del panel');
  const info = await page.locator('.m3d-info').innerText();
  assert.match(info, /Pilar P1/);
  assert.match(info, /Hormigón/);
  assert.match(info, /Tamaño/);
  // Ocultar el pilar → al tocar el mismo punto sale la losa
  await page.click('[data-info=hide]');
  await page.waitForSelector('.m3d:not(.has-sel)', { state: 'attached' });
  await tapCenter(page);
  await page.waitForFunction(() => /Losa/.test(document.querySelector('.m3d-info')?.innerText || ''));
  await page.click('[data-info=close]');

  // Capas: dos; ocultar la losa y volver a mostrar todo
  await page.click('[data-pop=layers]');
  assert.equal(await page.locator('.m3d-layer').count(), 2);
  assert.match(await page.locator('.m3d-layers').innerText(), /Pilar P1/);
  await page.click('[data-showall]'); // vuelve a mostrar el pilar oculto
  await page.locator('.m3d-layer input').first().uncheck();
  assert.equal(await page.evaluate(() => document.querySelector('.m3d')._m3d()._debug.root.children.filter((c) => c.visible).length), 1);
  await page.click('[data-layers=all]');

  // Corte horizontal
  await page.click('[data-pop=section]');
  await page.check('[data-clip-on]');
  await page.locator('[data-clip-val]').fill('300');
  const clip = await page.evaluate(() => ({ ...document.querySelector('.m3d')._m3d()._debug.clip }));
  assert.equal(clip.on, true);
  assert.equal(clip.value, 0.3);

  // Guardar la vista (cámara + corte) y cambiar el eje vertical
  await page.click('[data-pop=views]');
  await page.click('[data-saveview]');
  await page.fill('.modal input[name=name]', 'Planta con corte');
  await page.click('.modal [type=submit]');
  await until(page, (id) => import('/js/core/db.js').then((m) => m.db.get('models', id)).then((d) => d?.views?.[0]?.name === 'Planta con corte' && d.views[0].clip?.on), m1.id);
  await page.click('[data-pop=views]');
  await page.click('[data-up=z]');
  await until(page, (id) => import('/js/core/db.js').then((m) => m.db.get('models', id)).then((d) => d?.upZ === true), m1.id);

  // Esc cierra el menú y luego el visor
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.m3d', { state: 'detached' });

  // IFC (como el que exporta Revit): un muro y una losa, con propiedades y tildes
  await page.reload();
  await page.waitForSelector('.model-card');
  await upload(page, [{ name: 'Muro.ifc', mimeType: 'application/octet-stream', buffer: await readFile(new URL('./fixtures/muro.ifc', import.meta.url)) }]);
  await page.waitForFunction(() => document.querySelectorAll('.model-card').length === 2);
  const m2 = (await models()).find((m) => m.format === 'ifc');
  await page.click(`[data-open="${m2.id}"]`);
  await waitViewer(page);
  await page.click('[data-pop=layers]');
  const layers = await page.locator('.m3d-layers').innerText();
  assert.match(layers, /Muros/);
  assert.match(layers, /Losas y forjados/);
  // En segundo plano se leen todas las propiedades y se cierra el lector IFC (libera su memoria)
  await page.waitForFunction(() => { const d = document.querySelector('.m3d')._m3d()._debug; return d.ifc.props?.size === 2 && !d.ifc.api; }, null, { timeout: 20000 });
  // Aislar el muro desde la selección: se busca un punto del muro con el raycaster
  await page.click('[data-pop=layers]');
  const hitWall = await page.evaluate(() => {
    const v = document.querySelector('.m3d')._m3d();
    const c = document.querySelector('.m3d canvas').getBoundingClientRect();
    for (let y = 0.1; y < 0.9; y += 0.04) for (let x = 0.1; x < 0.9; x += 0.04) {
      const h = v._debug.pickAt(c.left + c.width * x, c.top + c.height * y);
      if (h?.sel.id === 30) return { x: c.left + c.width * x, y: c.top + c.height * y };
    }
    return null;
  });
  assert.ok(hitWall, 'el muro se ve en la vista 3D');
  await page.touchscreen.tap(hitWall.x, hitWall.y);
  await page.waitForFunction(() => /EI 120/.test(document.querySelector('.m3d-info')?.innerText || ''));
  const wall = await page.locator('.m3d-info').innerText();
  assert.match(wall, /Muro de prueba M-01/);
  assert.match(wall, /Muro básico 20 cm/);
  assert.match(wall, /Pset_WallCommon/i);
  assert.match(wall, /Resistencia al fuego[\s\S]*EI 120/);
  await page.click('[data-info=isolate]');
  assert.equal(await page.evaluate(() => document.querySelector('.m3d')._m3d()._debug.hiddenIfc.size), 1, 'la losa queda oculta');
  await page.click('[data-act=close]');
  await page.waitForSelector('.m3d', { state: 'detached' });

  // Enlace desde un plano al modelo: el punto abre el visor
  const sid = await page.evaluate(async (p) => {
    const { db } = await import('/js/core/db.js');
    const sheet = (await db.byProject('sheets', p)).sort((a, b) => a.name.localeCompare(b.name))[0];
    return sheet.id;
  }, pid);
  await page.evaluate(async ([p, s, mid]) => {
    const { db } = await import('/js/core/db.js');
    await db.put('markups', { id: 'enlace-3d', projectId: p, sheetId: s, type: 'link', points: [[0.5, 0.5]], targetModelId: mid, label: 'Estructura', createdAt: Date.now() });
  }, [pid, sid, m1.id]);
  await page.goto(`${server.url}#/p/${pid}/plans/${sid}`);
  await page.waitForSelector('[data-link-pin="enlace-3d"]', { timeout: 15000 });
  await settle(page);
  assert.match(await page.locator('[data-link-pin="enlace-3d"]').textContent(), /Estructura/);
  await page.locator('[data-link-pin="enlace-3d"]').click();
  await waitViewer(page);
  assert.match(await page.locator('.m3d-title').innerText(), /Estructura/);
  await page.click('[data-act=close]');
  await page.waitForSelector('.m3d', { state: 'detached' });

  // Papelera: eliminar el IFC, aparece en «Modelos 3D» y se restaura
  await page.goto(`${server.url}#/p/${pid}/models`);
  await page.waitForSelector(`[data-more="${m2.id}"]`);
  await page.click(`[data-more="${m2.id}"]`);
  await page.locator('.modal .action-item', { hasText: 'Eliminar' }).click();
  await page.click('.modal [type=submit]');
  await until(page, (id) => import('/js/core/db.js').then((m) => m.db.get('models', id)).then((d) => !!d?.trashedAt), m2.id);
  await page.goto(`${server.url}#/p/${pid}/trash`);
  await page.waitForSelector(`[data-restore="model:${m2.id}"]`);
  assert.match(await page.locator('#view').innerText(), /Modelos 3D/i);
  await page.click(`[data-restore="model:${m2.id}"]`);
  await until(page, (id) => import('/js/core/db.js').then((m) => m.db.get('models', id)).then((d) => d && !d.trashedAt), m2.id);
  await expectNoErrors(page, errors);
  await context.close();
});

/** .zip mínimo con un archivo comprimido con «deflate» (como el .ifczip de Revit). */
function makeZip(name, data) {
  const comp = deflateRawSync(data);
  const nm = Buffer.from(name);
  const crc = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
  local.writeUInt32LE(crc, 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nm.length, 26);
  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(8, 10);
  cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(comp.length, 20); cd.writeUInt32LE(data.length, 24); cd.writeUInt16LE(nm.length, 28); cd.writeUInt32LE(0, 42);
  const cdOff = 30 + nm.length + comp.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + nm.length, 12); end.writeUInt32LE(cdOff, 16);
  return Buffer.concat([local, nm, comp, cd, nm, end]);
}

test('visor 3D en PC: ratón como Navisworks (rueda, botón central, Mayús + central, punto de giro) y panel de propiedades lateral', async () => {
  const { page, context, errors } = await newPhone(browser, { desktop: true });
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await page.goto(`${server.url}#/p/${pid}/models`);
  await page.waitForSelector('.model-empty');
  await upload(page, [{ name: 'Muro.ifc', mimeType: 'application/octet-stream', buffer: await readFile(new URL('./fixtures/muro.ifc', import.meta.url)) }]);
  await page.waitForSelector('.model-card');
  await page.click('.model-card [data-open]');
  await waitViewer(page);
  const cam = () => page.evaluate(() => {
    const d = document.querySelector('.m3d')._m3d()._debug;
    return { pos: d.camera.position.toArray(), target: d.controls.target.toArray(), pivot: d.pivot()?.toArray() || null };
  });
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const box = await page.locator('.m3d canvas[data-engine]').boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;

  // Panel de propiedades encendido por defecto: columna a la derecha que estrecha el 3D (no lo tapa)
  assert.ok(await page.locator('.m3d.docked .m3d-info').isVisible());
  assert.match(await page.locator('.m3d-info').innerText(), /Haz clic en un elemento/);
  const panel = await page.locator('.m3d-info').boundingBox();
  assert.ok(box.x + box.width <= panel.x + 1, 'el lienzo acaba donde empieza el panel');

  // Rueda: acerca hacia el cursor (sin punto de giro)
  let c0 = await cam();
  await page.mouse.move(cx, cy);
  await page.mouse.wheel(0, -300);
  let c1 = await cam();
  assert.ok(dist(c1.pos, c1.target) < dist(c0.pos, c0.target) * 0.7, 'acerca');
  await page.mouse.wheel(0, 300);
  c1 = await cam();
  assert.ok(Math.abs(dist(c1.pos, c1.target) - dist(c0.pos, c0.target)) < dist(c0.pos, c0.target) * 0.02, 'alejar vuelve a la misma distancia');

  // Botón central: mueve (cámara y objetivo se desplazan igual, la dirección de la vista no cambia)
  c0 = await cam();
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(cx + 120, cy + 40, { steps: 6 });
  await page.mouse.up({ button: 'middle' });
  c1 = await cam();
  const d0 = c0.target.map((v, i) => v - c0.pos[i]), d1 = c1.target.map((v, i) => v - c1.pos[i]);
  assert.ok(dist(c0.pos, c1.pos) > 0.01, 'se ha movido');
  assert.ok(dist(d0, d1) < 1e-6, 'sin girar');

  // Clic en un elemento: se elige, sus propiedades salen en el panel y fija el punto de giro
  await page.click('[data-act=fit]');
  await page.waitForTimeout(600);
  await page.mouse.click(cx, cy);
  await page.waitForSelector('.m3d-info .m3d-props dl');
  c0 = await cam();
  assert.ok(c0.pivot, 'punto de giro elegido');
  const r0 = dist(c0.pos, c0.pivot);
  // Mayús + botón central: gira alrededor del punto (la distancia al punto no cambia) y muestra la esfera verde
  await page.keyboard.down('Shift');
  await page.mouse.move(cx, cy);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(cx + 80, cy + 30, { steps: 4 });
  assert.ok(await page.evaluate(() => document.querySelector('.m3d')._m3d()._debug.scene.children.some((o) => o.isMesh && o.visible && o.renderOrder === 999)));
  await page.mouse.move(cx + 160, cy + 60, { steps: 4 });
  await page.mouse.up({ button: 'middle' });
  await page.keyboard.up('Shift');
  c1 = await cam();
  assert.ok(dist(c0.pos, c1.pos) > 0.05, 'ha girado');
  assert.ok(Math.abs(dist(c1.pos, c1.pivot) - r0) < r0 * 1e-3, 'gira alrededor del punto elegido');
  // La rueda acerca hacia el punto elegido (aunque el cursor esté en otro sitio)
  await page.mouse.move(box.x + 40, box.y + 40);
  await page.mouse.wheel(0, -200);
  c1 = await cam();
  assert.ok(dist(c1.pos, c1.pivot) < r0 * 0.8, 'acerca hacia el punto de giro');
  // Esc quita la selección y el punto de giro
  await page.keyboard.press('Escape');
  assert.equal((await cam()).pivot, null);
  // Ctrl + Mayús + botón central (Navisworks): arrastrar hasta un punto del modelo y soltar fija el punto de giro sin elegir nada
  await page.keyboard.down('Control');
  await page.keyboard.down('Shift');
  await page.mouse.move(box.x + 30, box.y + 30);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(cx, cy, { steps: 5 });
  await page.mouse.up({ button: 'middle' });
  await page.keyboard.up('Shift');
  await page.keyboard.up('Control');
  c0 = await cam();
  assert.ok(c0.pivot, 'punto de giro fijado con Ctrl + Mayús + central');
  assert.equal(await page.evaluate(() => document.querySelector('.m3d')._m3d().selected()), null, 'sin elegir el elemento');
  const pick = await page.evaluate(([x, y]) => document.querySelector('.m3d')._m3d()._debug.pickAt(x, y).hit.point.toArray(), [cx, cy]);
  assert.ok(dist(c0.pivot, pick) < 1e-6, 'el punto es el de debajo del cursor al soltar');
  await page.keyboard.press('Escape'); // quita el punto de giro, no cierra el visor
  assert.equal((await cam()).pivot, null);
  assert.equal(await page.locator('.m3d').count(), 1);

  // Ancho del panel arrastrando su borde
  const w0 = (await page.locator('.m3d-info').boundingBox()).width;
  const grip = await page.locator('.m3d-dock-grip').boundingBox();
  await page.mouse.move(grip.x + 4, grip.y + 200);
  await page.mouse.down();
  await page.mouse.move(grip.x - 96, grip.y + 200, { steps: 5 });
  await page.mouse.up();
  assert.ok((await page.locator('.m3d-info').boundingBox()).width > w0 + 80, 'panel más ancho');

  // Apagar el panel (botón o tecla I): el 3D ocupa todo el ancho; se recuerda
  await page.keyboard.press('i');
  await page.waitForSelector('.m3d-info.hidden', { state: 'attached' });
  const full = await page.locator('.m3d canvas[data-engine]').boundingBox();
  assert.ok(full.width > box.width + 200);
  assert.equal(await page.evaluate(() => localStorage.getItem('obraplan.m3dPanel')), '0');
  await page.click('[data-act=panel]');
  assert.ok(await page.locator('.m3d-info').isVisible());
  await expectNoErrors(page, errors);
  await context.close();
});

for (const desktop of [false, true]) {
  test(`plano de corte desde una cara del modelo (${desktop ? 'PC, clic' : 'teléfono, toque'})`, async () => {
    const { page, context, errors } = await newPhone(browser, { desktop });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await page.goto(`${server.url}#/p/${pid}/models`);
    await page.waitForSelector('.model-empty');
    await upload(page, [{ name: 'Muro.ifc', mimeType: 'application/octet-stream', buffer: await readFile(new URL('./fixtures/muro.ifc', import.meta.url)) }]);
    await page.waitForSelector('.model-card');
    await page.click('.model-card [data-open]');
    await waitViewer(page);
    await page.click('[data-pop=views]');
    await page.click('[data-view=top]');
    await page.waitForTimeout(600);
    await page.click('[data-pop=section]');
    await page.click('[data-face-pick]');
    assert.ok(await page.locator('.m3d-pop').isHidden(), 'el menú se cierra para elegir la cara');
    // Esc cancela sin cerrar el visor; se vuelve a empezar
    if (desktop) {
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.m3d').count(), 1);
      await page.click('[data-pop=section]');
      await page.click('[data-face-pick]');
    }
    const box = await page.locator('.m3d canvas[data-engine]').boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    if (desktop) await page.mouse.click(x, y);
    else await page.touchscreen.tap(x, y);
    await page.waitForSelector('.m3d-pop:not(.hidden) [data-face-pick].active');
    const st = await page.evaluate(() => {
      const d = document.querySelector('.m3d')._m3d()._debug;
      return { clip: { ...d.clip }, planes: d.scene && document.querySelector('.m3d')._m3d()._debug.clip.on };
    });
    assert.equal(st.clip.axis, 'face');
    assert.ok(st.clip.on);
    assert.ok(st.clip.n[1] > 0.99, `la cara de arriba en planta: normal vertical (${st.clip.n})`);
    assert.match(await page.locator('.m3d-pop').innerText(), /Elegir otra cara/);
    // La barra desplaza el corte en paralelo
    const v0 = st.clip.value;
    await page.locator('[data-clip-val]').fill('100');
    const v1 = await page.evaluate(() => document.querySelector('.m3d')._m3d()._debug.clip.value);
    assert.ok(Math.abs(v1 - 0.1) < 1e-6 && v1 !== v0);
    assert.equal(await page.evaluate(() => document.querySelector('.m3d')._m3d()._debug.clip.axis), 'face');
    // Volver a un corte normal
    await page.click('[data-axis=x]');
    assert.equal(await page.evaluate(() => document.querySelector('.m3d')._m3d()._debug.clip.axis), 'x');
    await expectNoErrors(page, errors);
    await context.close();
  });
}

test('visor 3D en el teléfono: barra plegada abajo a la derecha, crece hacia arriba y no choca con el panel de detalles', async () => {
  const { page, context, errors } = await newPhone(browser);
  await context.addInitScript(() => localStorage.setItem('obraplan.railPhoneOpen', '0'));
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await page.goto(`${server.url}#/p/${pid}/models`);
  await page.waitForSelector('.model-empty');
  await upload(page, [{ name: 'Muro.ifc', mimeType: 'application/octet-stream', buffer: await readFile(new URL('./fixtures/muro.ifc', import.meta.url)) }]);
  await page.waitForSelector('.model-card');
  await page.click('.model-card [data-open]');
  await waitViewer(page);
  assert.ok(await page.locator('.m3d-rail.collapsed').count(), 'empieza plegada');
  assert.ok(!(await page.locator('[data-pop=views]').isVisible()));
  const vp = page.viewportSize();
  const t0 = await page.locator('[data-act=rail-toggle]').boundingBox();
  assert.ok(vp.height - (t0.y + t0.height) < 40 && vp.width - (t0.x + t0.width) < 30, 'en la esquina inferior derecha');
  await page.click('[data-act=rail-toggle]');
  assert.ok(await page.locator('[data-pop=views]').isVisible());
  const t1 = await page.locator('[data-act=rail-toggle]').boundingBox();
  assert.ok(Math.abs(t1.y - t0.y) < 2, 'crece hacia arriba');
  assert.ok((await page.locator('[data-act=fit]').boundingBox()).y < t0.y);
  // Con un elemento elegido, el panel de detalles va abajo y la barra queda encima de él
  await tapCenter(page);
  await page.waitForSelector('.m3d-info .m3d-props dl');
  await page.waitForTimeout(400);
  // nº 102: el panel ocupa la parte izquierda y la barra sigue en la esquina inferior derecha, al lado
  const info = await page.locator('.m3d-info').boundingBox();
  const rail = await page.locator('.m3d-rail').boundingBox();
  assert.ok(info.x + info.width <= rail.x - 2, 'el panel no llega a la barra');
  const t2 = await page.locator('[data-act=rail-toggle]').boundingBox();
  assert.ok(Math.abs(t2.y - t0.y) < 2, 'la barra no sube al abrir el panel');
  assert.ok(info.y + info.height > vp.height - 20, 'panel abajo');
  // nº 103: todos los botones caben enteros en la fila del panel
  const fit = await page.evaluate(() => {
    const row = document.querySelector('.m3d-info-actions');
    return row.scrollWidth <= row.clientWidth + 1 && [...row.querySelectorAll('.btn')].every((b) => b.scrollWidth <= b.clientWidth + 1);
  });
  assert.ok(fit, 'los botones del panel caben completos');
  // nº 104: sin botón «Quitar»; el ✕ del panel cierra los detalles (quita la selección)
  assert.equal(await page.locator('.m3d-info-actions .btn').count(), 3);
  await page.click('.m3d-info-x');
  await page.waitForSelector('.m3d:not(.has-sel)', { state: 'attached' });
  assert.equal(await page.evaluate(() => document.querySelector('.m3d')._m3d().selected()), null);
  await expectNoErrors(page, errors);
  await context.close();
});

test('modelos 3D comprimidos: .ifc.gz y .ifczip se guardan comprimidos y se abren', async () => {
  const { page, context, errors } = await newPhone(browser);
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  const ifc = await readFile(new URL('./fixtures/muro.ifc', import.meta.url));
  await page.goto(`${server.url}#/p/${pid}/models`);
  await page.waitForSelector('.model-empty');
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#models-fab').click();
  await (await chooser).setFiles([
    { name: 'Muro.ifc.gz', mimeType: 'application/gzip', buffer: gzipSync(ifc) },
    { name: 'Muro Revit.ifczip', mimeType: 'application/zip', buffer: makeZip('Muro Revit.ifc', ifc) },
  ]);
  await page.waitForFunction(() => document.querySelectorAll('.model-card').length === 2);
  const docs = (await page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('models', p), pid)).filter((m) => m.pack);
  assert.deepEqual(docs.map((m) => [m.name, m.format, m.pack]).sort(), [['Muro Revit', 'ifc', 'zip'], ['Muro', 'ifc', 'gz']]);
  for (const d of docs) assert.ok(d.size < ifc.length, 'se guarda comprimido');
  for (const d of docs) {
    await page.click(`[data-open="${d.id}"]`);
    await page.waitForFunction(() => document.querySelector('.m3d canvas') && !document.querySelector('.m3d-loading') && document.querySelector('.m3d')._m3d(), null, { timeout: 30000 });
    assert.match(await page.locator('.m3d-title').innerText(), /comprimido/);
    await page.click('[data-pop=layers]');
    assert.match(await page.locator('.m3d-layers').innerText(), /Muros/);
    await page.click('[data-act=close]');
    await page.waitForSelector('.m3d', { state: 'detached' });
  }
  await expectNoErrors(page, errors);
  await context.close();
});

test('lector IFC: usa el wasm de la propia app y, si no se puede descargar, lo explica sin registrar un error', async () => {
  const { page, context, errors } = await newPhone(browser);
  // El lector va con la app (vendor/web-ifc): no se pide nada a ningún CDN
  const wasm = [];
  await context.route('**/*.wasm', (route) => {
    wasm.push(route.request().url());
    return route.fallback();
  });
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await page.goto(`${server.url}#/p/${pid}/models`);
  await page.waitForSelector('.model-empty');
  await upload(page, [{ name: 'Muro.ifc', mimeType: 'application/octet-stream', buffer: await readFile(new URL('./fixtures/muro.ifc', import.meta.url)) }]);
  await page.waitForSelector('.model-card');
  await page.click('.model-card [data-open]');
  await page.waitForFunction(() => document.querySelector('.m3d canvas') && !document.querySelector('.m3d-loading') && document.querySelector('.m3d')._m3d(), null, { timeout: 30000 });
  assert.ok(wasm.some((u) => u.includes('/vendor/web-ifc/web-ifc.wasm')), 'el wasm sale de la propia app');
  assert.ok(!wasm.some((u) => u.includes('jsdelivr')), 'no hace falta el CDN');
  // Espera a que se lean las propiedades y se suelte el lector (si no, al volver a abrir se usaría el que sigue en memoria)
  await page.waitForFunction(() => !document.querySelector('.m3d')._m3d()._debug.ifc.api, null, { timeout: 20000 });
  await page.click('[data-act=close]');
  await page.waitForSelector('.m3d', { state: 'detached' });
  // Ahora no se puede descargar ningún wasm (y el lector ya se soltó al terminar de leer las propiedades).
  await context.unroute('**/*.wasm');
  await context.route('**/*.wasm', (route) => route.abort());
  await page.evaluate(() => caches.keys().then((ks) => Promise.all(ks.map((k) => caches.delete(k)))));
  await page.click('.model-card [data-open]');
  await page.waitForFunction(() => /No se pudo descargar el lector de IFC/.test(document.querySelector('.m3d-msg')?.textContent || ''), null, { timeout: 30000 });
  assert.equal(await page.locator('.m3d-spin').count(), 0);
  await page.click('[data-act=close]');
  // web-ifc escribe en la consola sus intentos fallidos de descarga: son de la prueba, no de la app.
  const own = errors.filter((e) => !/wasm|ArrayBuffer instantiation/.test(e));
  errors.length = 0;
  errors.push(...own);
  await expectNoErrors(page, errors); // ni «Algo ha fallado» ni entradas en el registro
  await context.close();
});

test('modelo de ejemplo: el edificio de oficinas se crea sin descargar nada, comprimido, con instalaciones; la casa antigua se quita', async () => {
  const { page, context, errors } = await newPhone(browser);
  const external = [];
  page.on('request', (r) => { if (!r.url().startsWith(server.url) && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) external.push(r.url()); });
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  // Una casa de ejemplo de una versión anterior (v91-v96) guardada en el teléfono
  await page.evaluate(async (p) => {
    const { db, saveFile } = await import('/js/core/db.js');
    const fileId = await saveFile(p, new Blob(['x']), 'casa-ejemplo.ifc');
    await db.put('models', { id: 'casa-vieja', projectId: p, name: 'Casa de ejemplo (IFC)', format: 'ifc', fileId, size: 1, views: [], sample: true, createdAt: Date.now() });
  }, pid);
  await page.goto(`${server.url}#/p/${pid}/models`);
  await page.waitForSelector('.model-empty');
  await until(page, () => import('/js/core/db.js').then((m) => m.db.get('models', 'casa-vieja')).then((d) => !d)); // la casa antigua se quitó
  assert.match(await page.locator('.model-empty').innerText(), /edificio de oficinas de 7 plantas/);
  assert.doesNotMatch(await page.locator('.model-empty').innerText(), /Snowdon/);

  await page.click('.model-empty [data-sample]');
  await page.waitForSelector('.model-card', { timeout: 15000 });
  const [doc] = await page.evaluate(async (p) => (await import('/js/core/db.js')).db.byProject('models', p), pid);
  assert.equal(doc.name, 'Torre Mirador (ejemplo)');
  assert.equal(doc.format, 'ifc');
  assert.equal(doc.sample, 'torre');
  assert.equal(doc.pack, 'gz', 'se guarda comprimido');
  assert.ok(doc.size > 200_000 && doc.size < 1_500_000, `tamaño comprimido: ${doc.size}`);
  assert.equal(await page.locator('[data-sample]').count(), 0, 'ya no se ofrece otra vez');
  await page.click(`[data-open="${doc.id}"]`);
  await page.waitForFunction(() => document.querySelector('.m3d canvas') && !document.querySelector('.m3d-loading') && document.querySelector('.m3d')._m3d(), null, { timeout: 30000 });
  await page.click('[data-pop=layers]');
  const layers = await page.locator('.m3d-layers').innerText();
  for (const l of ['Pilares', 'Vigas', 'Muros cortina', 'Conductos', 'Rejillas y difusores', 'Rociadores', 'Tuberías', 'Bandejas de cables', 'Luminarias', 'Enfriadoras', 'Ascensores', 'Vegetación y entorno'])
    assert.match(layers, new RegExp(l), `capa ${l}`);
  // Más de 2.000 elementos con geometría
  const total = (layers.match(/\n\s*(\d+)\s*(\n|$)/g) || []).map((m) => Number(m.trim())).reduce((a, b) => a + b, 0);
  assert.ok(total > 2000, `elementos: ${total}`);
  assert.deepEqual(external, [], 'nada se pide fuera de la app');
  await expectNoErrors(page, errors);
  await context.close();
});

test('visor 3D en horizontal (teléfono): panel estrecho a la derecha, barra en columna pegada a él y «solo el modelo»', async () => {
  const { page, context, errors } = await newPhone(browser);
  await context.addInitScript(() => localStorage.setItem('obraplan.railPhoneOpen', '0'));
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await page.evaluate(async (p) => (await import('/js/views/models.js')).addSampleModel(p), pid);
  await page.setViewportSize({ width: 832, height: 384 });
  await page.goto(`${server.url}#/p/${pid}/models`);
  await page.click('.model-card [data-open]');
  await waitViewer(page);
  const box = (sel) => page.locator(sel).first().boundingBox();
  // Panel de detalles estrecho y pegado a la derecha
  const panel = await box('.m3d-info');
  assert.ok(panel.width <= 240, `panel estrecho (${panel.width}px)`);
  assert.ok(Math.abs(panel.x + panel.width - 832) < 2, 'pegado al borde derecho');
  // Barra plegada: el botón del panel sigue a mano, junto al panel
  assert.ok(await page.locator('.m3d-rail [data-act=panel]').isVisible());
  assert.equal(await page.locator('.m3d-rail [data-act=fit]').isVisible(), false);
  let rail = await box('.m3d-rail');
  assert.ok(panel.x - (rail.x + rail.width) < 16 && rail.x + rail.width <= panel.x + 1, 'la barra está pegada al panel');
  // Desplegada crece hacia arriba (en columna) y sigue dentro de la pantalla
  await page.click('[data-act=rail-toggle]');
  await page.waitForTimeout(400);
  const fit = await box('.m3d-rail [data-act=fit]'), toggle = await box('[data-act=rail-toggle]');
  assert.ok(fit.y < toggle.y && Math.abs(fit.x - toggle.x) < 2, 'columna que crece hacia arriba');
  rail = await box('.m3d-rail');
  assert.ok(rail.y >= 0 && rail.y + rail.height <= 384);
  // Los menús se abren hacia arriba junto a la barra
  await page.click('[data-pop=views]');
  const pop = await box('.m3d-pop');
  assert.ok(pop.x + pop.width <= rail.x + 1 && Math.abs(pop.y + pop.height - (rail.y + rail.height)) < 12, 'menú abajo, al lado de la barra');
  await page.click('[data-pop=views]');
  // Ocultar y mostrar el panel con su botón
  await page.click('.m3d-rail [data-act=panel]');
  await page.waitForSelector('.m3d-info', { state: 'hidden' });
  await page.click('.m3d-rail [data-act=panel]');
  await page.waitForSelector('.m3d-info', { state: 'visible' });
  // Solo el modelo: sin barra de título; el botón de la esquina la devuelve
  await page.click('[data-act=immersive]');
  await page.waitForSelector('.m3d-bar', { state: 'hidden' });
  assert.ok(await page.locator('[data-act=immersive-off]').isVisible());
  await page.click('[data-act=immersive-off]');
  await page.waitForSelector('.m3d-bar', { state: 'visible' });
  await expectNoErrors(page, errors);
  await context.close();
});

test('visor 3D en PC: «solo el modelo» y Esc para salir', async () => {
  const { page, context, errors } = await newPhone(browser, { desktop: true });
  await openApp(page, server.url);
  const pid = await loadDemo(page);
  await page.evaluate(async (p) => (await import('/js/views/models.js')).addSampleModel(p), pid);
  await page.goto(`${server.url}#/p/${pid}/models`);
  await page.click('.model-card [data-open]');
  await waitViewer(page);
  await page.click('[data-act=immersive]');
  await page.waitForSelector('.m3d-bar', { state: 'hidden' });
  const rail = await page.locator('.m3d-rail').boundingBox();
  assert.ok(rail.y < 30, 'la barra sube al quitar el título');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.m3d-bar', { state: 'visible' });
  assert.ok(await page.locator('.m3d').isVisible(), 'Esc primero sale de «solo el modelo», no cierra');
  await expectNoErrors(page, errors);
  await context.close();
});

test('modelos 3D sin límite de peso: solo se rechaza si no cabe en el espacio libre del dispositivo', async () => {
  for (const desktop of [false, true]) {
    const { page, context, errors } = await newPhone(browser, desktop ? { desktop: true } : {});
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    const ifc = await readFile(new URL('./fixtures/muro.ifc', import.meta.url));
    await page.goto(`${server.url}#/p/${pid}/models`);
    await page.waitForSelector('.model-empty');
    const src = await readFile(new URL('../../js/views/models.js', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /MAX_SIZE|el máximo es/, 'ya no hay tope de tamaño');
    // Espacio libre simulado menor que el archivo → «No hay espacio»
    await page.evaluate((n) => { navigator.storage.estimate = async () => ({ quota: 1000 + n, usage: 1000 }); }, ifc.length - 1);
    let chooser = page.waitForEvent('filechooser');
    await page.locator(desktop ? '#add-model-empty' : '#models-fab').click();
    await (await chooser).setFiles([{ name: 'Muro.ifc', mimeType: 'application/octet-stream', buffer: ifc }]);
    await page.locator('.toast', { hasText: 'No hay espacio' }).waitFor();
    assert.equal(await page.locator('.model-card').count(), 0);
    // Con espacio, se sube
    await page.evaluate(() => { navigator.storage.estimate = async () => ({ quota: 1e12, usage: 0 }); });
    chooser = page.waitForEvent('filechooser');
    await page.locator(desktop ? '#add-model-empty' : '#models-fab').click();
    await (await chooser).setFiles([{ name: 'Muro.ifc', mimeType: 'application/octet-stream', buffer: ifc }]);
    await page.waitForFunction(() => document.querySelectorAll('.model-card').length === 1);
    await expectNoErrors(page, errors);
    await context.close();
  }
});

test('sin WebGL (aceleración gráfica desactivada): el visor 3D explica qué hacer sin registrar un error (nº 220), teléfono y PC', async () => {
  for (const desktop of [false, true]) {
    const { page, context, errors } = await newPhone(browser, { desktop });
    // Como Edge con la aceleración gráfica desactivada: el lienzo no da contexto WebGL
    await context.addInitScript(() => {
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        return /webgl/i.test(type) ? null : orig.call(this, type, ...rest);
      };
    });
    await openApp(page, server.url);
    const pid = await loadDemo(page);
    await page.goto(`${server.url}#/p/${pid}/models`);
    await page.waitForSelector('.model-empty');
    await upload(page, [{ name: 'Cubo.glb', mimeType: 'model/gltf-binary', buffer: makeGlb([{ name: 'Cubo', t: [0, 0, 0], s: [1, 1, 1] }]) }]);
    await page.waitForSelector('.model-card');
    await page.click('.model-card [data-open]');
    await page.waitForFunction(() => /no puede mostrar gráficos 3D/.test(document.querySelector('.m3d-msg')?.textContent || ''), null, { timeout: 30000 });
    const text = await page.locator('.m3d-msg').innerText();
    assert.match(text, desktop ? /aceleración de gráficos/ : /vuelve a abrir el navegador/);
    assert.equal(await page.locator('.m3d-spin').count(), 0);
    await page.click('[data-act=close]');
    await page.waitForSelector('.m3d', { state: 'detached' });
    // three.js escribe en la consola su propio aviso de que no pudo crear el contexto: es de la prueba, no de la app
    const own = errors.filter((e) => !/WebGL/.test(e));
    errors.length = 0;
    errors.push(...own);
    await expectNoErrors(page, errors);
    await context.close();
  }
});
