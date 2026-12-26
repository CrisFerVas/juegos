// Graba los vídeos de ⚙ › Tutoriales (nº 248) usando la app de verdad, como un teléfono y con el dedo dibujado en la pantalla.
// Uso: npm run tutoriales            (todos)   ·   npm run tutoriales -- medir copias   (solo esos)
// Necesita ffmpeg. Deja en tutoriales/ <id>.webm y <id>.webp (portada) y, en js/core/tutcues.js, los textos con su segundo.
// Hay que volver a grabarlos cuando cambie el aspecto de lo que sale en ellos.
import { mkdirSync, mkdtempSync, writeFileSync, rmSync, readFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices } from 'playwright';
import { ROOT } from './project.mjs';
import { serveApp, quietBackupPrompt } from '../tests/e2e/helpers.mjs';

const W = 360, H = 720, SCALE = 2, FPS = 25;
const OUT = join(ROOT, 'tutoriales');
const CUES_JS = join(ROOT, 'js/core/tutcues.js');
const tmp = mkdtempSync(join(tmpdir(), 'tutoriales-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (args) => {
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr || r.error}`);
};

/** Lo que se graba en cada vídeo. `say` cambia el texto de debajo; `go` prepara la pantalla antes de grabar. */
const SCENES = {
  planos: {
    cover: 0.42,
    before: (t) => t.go(`#/p/${t.id}/plans`),
    async play(t) {
      t.say('Abre la carpeta y toca un plano');
      await sleep(900);
      await t.tap('.folder-card');
      await sleep(900);
      await t.tap('.sheet-card >> nth=1');
      await t.page.waitForSelector('#stage img');
      await sleep(1300);
      t.say('Separa dos dedos para acercarte');
      await t.pinch(150, 330, 40, 150);
      await sleep(700);
      await t.drag([[230, 420], [120, 340]]);
      await sleep(700);
      await t.pinch(150, 330, 150, 30);
      await sleep(900);
      t.say('Desliza para ver el siguiente plano');
      await t.drag([[290, 340], [50, 335]], 260);
      await sleep(1300);
      await t.drag([[290, 340], [50, 335]], 260);
      await sleep(1500);
    },
  },
  tareas: {
    cover: 0.96,
    before: (t) => t.sheet(3, true),
    async play(t) {
      t.say('Toca el pin de la barra');
      await sleep(900);
      await t.tap('#add-mode');
      await sleep(800);
      t.say('Toca el punto del problema');
      await t.press(150, 400, 260);
      await t.page.waitForSelector('.modal [name=title]');
      await sleep(700);
      t.say('Escribe qué pasa y guarda');
      await t.type('.modal [name=title]', 'Falta soporte en el ducto');
      await sleep(400);
      await t.tap('.modal button:text-is("Alta"), .modal label:has-text("Alta")');
      await sleep(500);
      await t.tap('.modal [type=submit]');
      await sleep(1600);
      t.say('Queda como un pin en el plano');
      await t.tap('.drawer-head button >> nth=-1');
      await sleep(2000);
    },
  },
  anotar: {
    before: (t) => t.sheet(3, true),
    async play(t) {
      t.say('Toca el lápiz para dibujar');
      await sleep(900);
      await t.tap('#markup-mode');
      await sleep(800);
      t.say('Dibuja con un dedo');
      await t.drag(Array.from({ length: 27 }, (_, i) => [150 + Math.cos(i / 4) * 62, 400 + Math.sin(i / 4) * 42]), 1300);
      await sleep(800);
      t.say('Cambia el color o la herramienta');
      await t.tap('[data-group-btn="style"]');
      await sleep(700);
      await t.tap('.flyout-colors [data-color] >> nth=3');
      await sleep(600);
      await t.tap('[data-group-btn="draw"]');
      await sleep(600);
      await t.tap('.flyout [data-tool="marker"]');
      await sleep(500);
      await t.drag([[50, 500], [250, 500]], 900);
      await sleep(800);
      t.say('Toca ✓ para terminar');
      await t.tap('#markup-done');
      await sleep(1700);
    },
  },
  medir: {
    cover: 0.96,
    before: (t) => t.sheet(3, true),
    async play(t) {
      t.say('Toca el lápiz y luego la regla');
      await sleep(900);
      await t.tap('#markup-mode');
      await sleep(700);
      await t.tap('[data-group-btn="measure"]');
      await sleep(700);
      await t.tap('.flyout [data-tool="measure"]');
      await sleep(800);
      t.say('Comprueba la escala del plano');
      await t.tap('#scale-chip');
      await sleep(1500);
      await t.tap('.modal [type=submit]');
      await sleep(900);
      t.say('Arrastra de un punto a otro');
      await t.drag([[70, 300], [250, 300]], 1100);
      await sleep(900);
      await t.drag([[70, 300], [70, 480]], 1100);
      await sleep(700);
      t.say('La medida sale en metros');
      await t.tap('#markup-done');
      await sleep(1800);
    },
  },
  fotos: {
    before: (t) => t.sheet(3, true),
    async play(t) {
      t.say('Toca la cámara de la barra');
      await sleep(900);
      await t.tap('#photo-mode');
      await sleep(700);
      t.say('Toca dónde estás en el plano');
      await t.press(150, 400, 260);
      await sleep(900);
      await t.tap('.source-btn[data-src=camera]');
      await t.page.waitForSelector('.camera-shutter');
      await sleep(1700);
      t.say('Haz la foto y pulsa Listo');
      await t.tap('.camera-shutter');
      await t.page.waitForSelector('[data-cam=done]:not([disabled])');
      await sleep(900);
      await t.tap('[data-cam=done]');
      await sleep(1800);
      t.say('Toca el icono para verla');
      await t.tap('.photo-pin');
      await sleep(2200);
    },
  },
  equipos: {
    cover: 0.62,
    before: (t) => t.sheet(3, true),
    async play(t) {
      t.say('Toca + y elige qué agregar');
      await sleep(900);
      await t.tap('#equip-btn');
      await sleep(900);
      await t.tap('#equip-menu [data-equip-cat] >> nth=0');
      await sleep(800);
      t.say('Toca su sitio y escribe el nombre');
      await t.press(130, 380, 260);
      await t.page.waitForSelector('.modal [type=submit]');
      await sleep(600);
      await t.type('.modal input:not([type=hidden]) >> nth=0', 'UMA-01');
      await sleep(500);
      await t.tap('.modal [type=submit]');
      await sleep(1700);
      t.say('Tócalo para cambiar su estado');
      await t.page.addStyleTag({ content: '.toast { visibility: hidden !important; pointer-events: none !important; }' }); // tapa la ficha
      await t.tap('#equip-links .equip-pin');
      await sleep(1300);
      await t.tap('.modal [data-set=installed]');
      await sleep(1100);
      await t.tap('.modal-head button >> nth=-1');
      await sleep(1700);
    },
  },
  modelos3d: {
    cover: 0.25,
    before: (t) => t.go(`#/p/${t.id}/models`),
    async play(t) {
      t.say('Toca el modelo para abrirlo');
      await sleep(900);
      await t.tap('.model-card');
      await t.page.waitForSelector('[data-act=search]');
      await sleep(2500);
      t.say('Un dedo gira, dos dedos acercan');
      await t.drag([[90, 400], [250, 370]], 1300);
      await sleep(500);
      await t.pinch(150, 400, 40, 90, 1000);
      await sleep(700);
      t.say('Con la lupa buscas un elemento');
      await t.tap('[data-act=search]');
      await sleep(800);
      await t.type('.m3d-search input', 'ducto');
      await sleep(1200);
      await t.tap('.m3d-item >> nth=1');
      await sleep(2300);
    },
  },
  metrar: {
    cover: 0.96,
    before: (t) => t.sheet(3, true),
    async play(t) {
      t.say('Toca la wincha y crea una partida');
      await sleep(900);
      await t.tap('#run-btn');
      await sleep(900);
      await t.tap('#run-menu [data-run-act=new]');
      await t.page.waitForSelector('.modal [name=name]');
      await sleep(500);
      await t.type('.modal [name=name]', 'Ducto de aire');
      await sleep(400);
      await t.tap('.modal [type=submit]');
      await sleep(1000);
      t.say('Traza el recorrido con el dedo');
      await t.drag([[60, 330], [300, 330]], 1100);
      await sleep(500);
      await t.drag([[300, 330], [300, 480]], 900);
      await sleep(700);
      await t.tap('#run-finish');
      await sleep(1200);
      await t.tap('#run-close');
      await sleep(600);
      t.say('Elige Pintar avance');
      await t.tap('#run-btn');
      await sleep(900);
      await t.tap('#run-menu [data-run-act=paint]');
      await sleep(900);
      t.say('Repasa lo que ya está instalado');
      await t.drag([[60, 330], [220, 330]], 1300);
      await sleep(2200);
    },
  },
  recortar: {
    before: (t) => t.sheet(3, true),
    async play(t) {
      t.say('Con un resaltado ya hecho…');
      await t.tap('#markup-mode');
      await sleep(400);
      await t.tap('[data-group-btn="draw"]');
      await sleep(400);
      await t.tap('.flyout [data-tool="marker"]');
      await sleep(400);
      await t.drag([[30, 390], [285, 390]], 900);
      await sleep(900);
      t.say('Elige Recortar resaltado');
      await t.tap('[data-group-btn="draw"]');
      await sleep(700);
      await t.tap('.flyout [data-tool="clip"]');
      await sleep(1300);
      t.say('Pon el recuadro sobre lo que sobra');
      await t.drag([[150, 390], [200, 390]], 800);
      await sleep(1100);
      t.say('Pulsa Borrar dentro');
      await t.tap('#clip-cut');
      await sleep(2300);
    },
  },
  copias: {
    cover: 0.1,
    before: (t) => t.go('#/config/copia'),
    async play(t) {
      t.say('Entra en ⚙ › Copia de seguridad');
      await sleep(1700);
      t.say('Pulsa Guardar copia');
      await t.tap('#bk-device-now');
      await t.page.waitForSelector('.toast');
      await sleep(1700);
      t.say('El archivo queda en Descargas');
      await sleep(3000);
      t.say('En otro teléfono: Restaurar copia');
      await t.tap('#bk-device-restore');
      await sleep(1600);
    },
  },
};

/** Se ejecuta en la página: dibuja un círculo donde hay un dedo. */
function showFingers() {
  const dots = new Map();
  const paint = (e) => {
    for (const p of e.changedTouches) {
      let d = dots.get(p.identifier);
      if (e.type === 'touchend' || e.type === 'touchcancel') {
        if (d) {
          d.style.opacity = '0';
          setTimeout(() => d.remove(), 260);
        }
        dots.delete(p.identifier);
        continue;
      }
      if (!d) {
        d = document.createElement('div');
        d.style.cssText = 'position:fixed;z-index:2147483647;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;pointer-events:none;background:rgba(245,158,11,.45);border:3px solid #f59e0b;box-sizing:border-box;transition:opacity .25s';
        document.documentElement.append(d);
        dots.set(p.identifier, d);
      }
      d.style.left = `${p.clientX}px`;
      d.style.top = `${p.clientY}px`;
    }
  };
  for (const n of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) addEventListener(n, paint, { capture: true, passive: true });
}

async function record(id, server, browser) {
  const scene = SCENES[id];
  const context = await browser.newContext({ ...devices['Pixel 7'], viewport: { width: W, height: H }, deviceScaleFactor: SCALE, serviceWorkers: 'block', locale: 'es-ES', timezoneId: 'America/Lima' });
  await context.grantPermissions(['camera', 'microphone']);
  await quietBackupPrompt(context);
  await context.addInitScript(() => {
    if (location.protocol === 'about:') return;
    localStorage.setItem('obraplan.railPhoneOpen', '1');
    navigator.canShare = () => true; // para que salga «Compartir copia»
    navigator.share = async () => {};
    window.showDirectoryPicker = undefined;
    localStorage.setItem('obraplan.tutorialsSeen', '["metrar","recortar"]');
    localStorage.setItem('obraplan.apariencia', 'light');
  });
  await context.addInitScript(showFingers);
  const page = await context.newPage();
  page.on('filechooser', () => {}); // el selector de archivos del sistema no se puede grabar
  page.on('pageerror', (e) => console.error(`  ${id}: ${e.message}`));
  await page.goto(server.url);
  await page.waitForFunction(() => window.__obraplanBooted);
  const demo = await page.evaluate(async () => {
    const p = await (await import('/js/project/modeldemo.js')).createDemoProject();
    const { db } = await import('/js/core/db.js');
    const sheets = (await db.byProject('sheets', p.id)).sort((a, b) => a.name.localeCompare(b.name));
    return { id: p.id, sheets: sheets.map((s) => s.id) };
  });
  const cdp = await context.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) });
  const frames = [];
  const cues = [];
  let t0 = 0;
  const t = {
    page, id: demo.id,
    say: (text) => cues.push([Math.max(0, (Date.now() - t0) / 1000), text]),
    async go(hash) {
      await page.goto('about:blank');
      await page.goto(server.url + hash);
      await page.waitForFunction(() => window.__obraplanBooted && document.querySelector('#view')?.children.length);
      await sleep(1200);
    },
    async sheet(n, near) {
      await t.go(`#/p/${demo.id}/plans/${demo.sheets[n]}`);
      await page.waitForSelector('#stage img');
      await sleep(1200);
      if (near) await t.pinch(120, 330, 40, 88, 400); // el plano entero se ve muy pequeño en el vídeo
      await sleep(1800);
    },
    async press(x, y, ms = 170) {
      await touch('touchStart', [[x, y]]);
      await sleep(ms);
      await touch('touchEnd', []);
    },
    async tap(sel) {
      const l = page.locator(sel).first();
      await l.waitFor({ timeout: 8000 });
      await l.scrollIntoViewIfNeeded();
      const b = await l.boundingBox();
      await t.press(b.x + b.width / 2, b.y + b.height / 2);
    },
    async tapPlan(fx, fy) {
      const b = await page.locator('#stage img').boundingBox();
      await t.press(b.x + b.width * fx, b.y + b.height * fy, 260);
    },
    async type(sel, text) {
      await t.tap(sel);
      await sleep(250);
      await page.keyboard.type(text, { delay: 55 });
    },
    async drag(pts, ms = 500) {
      const steps = Math.max(8, Math.round(ms / 20));
      const at = (f) => {
        const k = f * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(k)), u = k - i;
        return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u];
      };
      await touch('touchStart', [pts[0]]);
      await sleep(120);
      for (let i = 1; i <= steps; i++) {
        await touch('touchMove', [at(i / steps)]);
        await sleep(ms / steps);
      }
      await touch('touchEnd', []);
    },
    async pinch(x, y, from, to, ms = 900) {
      const pair = (d) => [[x - d * 0.75, y + d * 0.5], [x + d * 0.75, y - d * 0.5]];
      await touch('touchStart', pair(from));
      await sleep(150);
      for (let i = 1; i <= 36; i++) {
        await touch('touchMove', pair(from + (to - from) * (i / 36)));
        await sleep(ms / 36);
      }
      await touch('touchEnd', []);
    },
  };
  await scene.before(t);
  cdp.on('Page.screencastFrame', (f) => {
    frames.push([f.metadata.timestamp, f.data]);
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95 });
  await sleep(250);
  t0 = Date.now();
  let failed = null;
  await scene.play(t).catch((e) => (failed = e));
  const end = Date.now() / 1000;
  await cdp.send('Page.stopScreencast');
  await context.close();
  return { id, scene, frames, cues, start: t0 / 1000, end, failed };
}

/** Fotogramas → vídeo y portada. Aparte de la grabación: codificar a la vez hace que la app vaya a saltos. */
function encode({ id, scene, frames, cues, start, end, failed }) {
  // Fotogramas con su duración real → vídeo a FPS constantes
  const dir = join(tmp, id);
  mkdirSync(dir);
  let list = '';
  const firstK = Math.max(0, frames.findLastIndex((f) => f[0] <= start));
  const used = frames.slice(firstK);
  used.forEach((f, i) => {
    writeFileSync(join(dir, `${i}.jpg`), Buffer.from(f[1], 'base64'));
    const from = i ? f[0] : start;
    list += `file '${i}.jpg'\nduration ${Math.max(0.001, (used[i + 1]?.[0] ?? end) - from).toFixed(4)}\n`;
  });
  list += `file '${used.length - 1}.jpg'\n`;
  writeFileSync(join(dir, 'l.txt'), list);
  const webm = join(OUT, `${id}.webm`);
  run(['-f', 'concat', '-safe', '0', '-i', join(dir, 'l.txt'), '-vf', `fps=${FPS},scale=${W * SCALE}:${H * SCALE}:flags=lanczos,format=yuv420p`,
    '-c:v', 'libvpx-vp9', '-crf', '36', '-b:v', '0', '-row-mt', '1', '-cpu-used', '3', '-an', webm]);
  run(['-ss', String(Math.max(0, (end - start) * (scene.cover ?? 0.8))), '-i', webm, '-frames:v', '1', '-vf', 'scale=240:-1', '-quality', '70', join(OUT, `${id}.webp`)]);
  console.log(`${failed ? '✗' : '✓'} ${id}: ${(end - start).toFixed(1)} s · ${used.length} fotogramas · ${Math.round(statSync(webm).size / 1024)} KB${failed ? ` · ${failed.message.split('\n')[0]}` : ''}`);
  if (failed) process.exitCode = 1;
  return { secs: Math.round(end - start), cues: cues.map(([s, x]) => [Math.round(s * 10) / 10, x]) };
}

/** Lo que «ve» la cámara: una imagen del modelo 3D del ejemplo (la cubierta con sus máquinas), como vídeo para Chromium. */
async function cameraScene(server) {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 720, height: 1280 } });
  await page.goto(server.url);
  await page.waitForFunction(() => window.__obraplanBooted);
  const id = await page.evaluate(async () => (await (await import('/js/project/modeldemo.js')).createDemoProject()).id);
  await page.goto(`${server.url}#/p/${id}/models`);
  await page.click('.model-card [data-open]');
  await page.waitForSelector('[data-act=search]');
  await sleep(2500);
  await page.mouse.move(330, 560);
  for (let i = 0; i < 7; i++) {
    await page.mouse.wheel(0, -240);
    await sleep(250);
  }
  await sleep(1200);
  await page.addStyleTag({ content: '.m3d > *:not(:has(canvas)):not(canvas), .toast { visibility: hidden !important; }' });
  await sleep(300);
  const png = join(tmp, 'camara.png');
  await page.screenshot({ path: png });
  await b.close();
  run(['-loop', '1', '-i', png, '-t', '1', '-r', '15', '-pix_fmt', 'yuvj420p', '-q:v', '3', join(tmp, 'camara.mjpeg')]);
  return join(tmp, 'camara.mjpeg');
}

mkdirSync(OUT, { recursive: true });
const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SCENES);
let all = {};
try {
  all = JSON.parse(readFileSync(CUES_JS, 'utf8').match(/= (\{[\s\S]*\});/)[1]);
} catch {
  /* primera vez */
}
const server = await serveApp();
const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'];
if (ids.includes('fotos')) args.push(`--use-file-for-fake-video-capture=${await cameraScene(server)}`);
const browser = await chromium.launch({ args });
try {
  // De dos en dos: con más a la vez, los movimientos salen a saltos
  const queue = [...ids];
  const takes = [];
  await Promise.all([0, 1].map(async () => {
    while (queue.length) {
      const id = queue.shift();
      takes.push(await record(id, server, browser));
    }
  }));
  for (const take of takes) all[take.id] = encode(take);
} finally {
  await browser.close();
  await server.close();
  if (process.env.KEEP) console.log(tmp); else rmSync(tmp, { recursive: true, force: true });
}
const ordered = Object.fromEntries(Object.keys(SCENES).filter((k) => all[k]).map((k) => [k, all[k]]));
writeFileSync(CUES_JS, `// Generado por scripts/tutoriales.mjs: duración de cada vídeo y sus textos con el segundo en que salen. No editar a mano.
export const TUT_CUES = ${JSON.stringify(ordered, null, 2).replace(/\[\n\s+([\d.]+),\n\s+("[^\n]*")\n\s+\]/g, '[$1, $2]')};\n`);
