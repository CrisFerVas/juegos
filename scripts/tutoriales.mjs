// Graba los vídeos de ⚙ › Tutoriales (nº 248) usando la app de verdad, como un teléfono y con el dedo dibujado en la pantalla.
// Uso: npm run tutoriales            (todos)   ·   npm run tutoriales -- medir copias   (solo esos)
// Necesita ffmpeg. Deja en tutoriales/ <id>.webm y <id>.webp (portada) y, en js/core/tutcues.js, los textos con su segundo.
// Hay que volver a grabarlos cuando cambie el aspecto de lo que sale en ellos.
import { mkdirSync, mkdtempSync, writeFileSync, rmSync, readFileSync, statSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices } from 'playwright';
import { PDFDocument } from 'pdf-lib';
import { slowClock, handPose, HAND_SCALE, showHand, showMouse } from './tutmano.mjs';
import { ROOT } from './project.mjs';
import { serveApp, quietBackupPrompt } from '../tests/e2e/helpers.mjs';

const W = 360, H = 720, SCALE = 3, FPS = 50;
/** La app se graba a cámara lenta y el vídeo se acelera lo mismo: movimientos seguidos aunque capturar cada imagen cueste. */
const SLOW = Number(process.env.SLOW) || 5;
const PC = { width: 1200, height: 675 }; // escenas con `pc: true`: ventana de PC, con el ratón dibujado
const OUT = join(ROOT, 'tutoriales');
const CUES_JS = join(ROOT, 'js/core/tutcues.js');
const tmp = mkdtempSync(join(tmpdir(), 'tutoriales-'));
const real = (ms) => new Promise((r) => setTimeout(r, ms));
const sleep = (ms) => real(ms * SLOW); // tiempo del vídeo
const run = (args) => {
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr || r.error}`);
};

/** Lo que se graba en cada vídeo. `say` cambia el texto de debajo; `go` prepara la pantalla antes de grabar. */
const SCENES = {
  proyecto: {
    cover: 0.97,
    before: (t) => t.go('#/'),
    async play(t) {
      t.say('Toca + para crear un proyecto');
      await sleep(1100);
      await t.tap('#new-fab');
      await t.page.waitForSelector('.modal [name=name]');
      await sleep(600);
      t.say('Ponle nombre y créalo');
      await t.type('.modal [name=name]', 'Clínica Norte');
      await sleep(500);
      await t.tap('.modal [type=submit]');
      await t.page.waitForSelector('#upload2');
      await sleep(900);
      t.say('Elige los planos en PDF o imagen');
      const chooser = t.page.waitForEvent('filechooser');
      await t.tap('#upload2');
      await (await chooser).setFiles({ name: 'Planta 3.pdf', mimeType: 'application/pdf', buffer: t.planPdf });
      await t.page.waitForSelector('.modal .upload-files');
      await sleep(1300);
      await t.tap('.modal [type=submit]');
      await t.page.waitForSelector('.sheet-card');
      await sleep(900);
      await t.page.addStyleTag({ content: '.toast { visibility: hidden !important; pointer-events: none !important; }' }); // tapan el plano
      t.say('Listo: tócalo para abrirlo');
      await sleep(1000);
      await t.tap('.sheet-card');
      await t.page.waitForSelector('#stage img');
      await sleep(2200);
    },
  },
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
      await t.pinch(130, 330, true);
      await sleep(700);
      await t.drag([[230, 420], [120, 340]]);
      await sleep(700);
      await t.pinch(130, 330, false);
      await sleep(900);
      t.say('Desliza para ver el siguiente plano');
      await t.drag([[290, 340], [50, 335]], 260);
      await sleep(1300);
      await t.drag([[290, 340], [50, 335]], 260);
      await sleep(1500);
    },
  },
  tareas: {
    cover: 0.62,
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
  seguimiento: {
    cover: 0.55,
    before: (t) => t.go(`#/p/${t.id}/tasks`),
    async play(t) {
      t.say('En Tareas, toca la que quieras ver');
      await sleep(1300);
      await t.tap('tr[data-open]:has-text("VAV-3")');
      await t.page.waitForSelector('.drawer [data-form=comment]');
      await sleep(1400);
      t.say('Escribe un comentario');
      await t.type('.drawer [data-form=comment] input', 'Soporte colocado');
      await sleep(400);
      await t.tap('.drawer [data-form=comment] button.btn');
      await sleep(1300);
      t.say('Al acabar: Editar › Completada');
      await t.tap('.drawer [data-act=edit]');
      await t.page.waitForSelector('.drawer .status-picker');
      await sleep(700);
      await t.tap('.drawer .status-picker [data-status=done]');
      await sleep(800);
      await t.tap('.drawer [data-act=done]');
      await sleep(1200);
      t.say('Quien la revisa la verifica');
      await t.tap('.drawer [data-verify=ok]');
      await sleep(2300);
    },
  },
  rfi: {
    cover: 0.93,
    before: (t) => t.sheet(3, true),
    async play(t) {
      t.say('Toca el globo con «?» de la barra');
      await sleep(900);
      await t.tap('#rfi-mode');
      await sleep(800);
      t.say('Toca el punto de tu duda');
      await t.press(150, 400, 260);
      await t.page.waitForSelector('.modal [name=title]');
      await sleep(700);
      t.say('Escribe la pregunta');
      await t.type('.modal [name=title]', 'Nivel del ducto');
      await sleep(250);
      await t.type('.modal [name=question]', '¿Va a 2,40 o a 2,60 m?');
      await sleep(500);
      t.say('Elige quién debe responder');
      await t.tap('.modal [name=assigneeId]');
      await t.page.waitForSelector('.sel-item:has-text("Carlos")');
      await sleep(600);
      await t.tap('.sel-item:has-text("Carlos")');
      await sleep(600);
      await t.tap('.modal [type=submit]');
      await t.page.waitForSelector('.rfi-card');
      await sleep(900);
      t.say('Desde aquí se envía en PDF');
      await sleep(1900);
      t.say('Queda marcado en el plano');
      await t.tap('.drawer [data-act=close]');
      await sleep(2300);
    },
  },
  responder: {
    cover: 0.69,
    async before(t) {
      await t.page.evaluate(async (pid) => {
        const { db } = await import('/js/core/db.js');
        const { createRfi, answerRfi, closeRfi } = await import('/js/project/rfis.js');
        const project = await db.get('projects', pid);
        const members = await db.byProject('members', pid);
        const sheet = (await db.byProject('sheets', pid)).sort((a, b) => a.name.localeCompare(b.name))[3];
        const who = (name) => members.find((m) => m.name.startsWith(name))?.id || members[0].id;
        const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
        const old = await createRfi(project, { title: 'Color de las rejillas', question: '¿Blanco o gris?', assigneeId: who('Laura') });
        await answerRfi(old, { text: 'Blanco', from: 'Laura Gómez' });
        await closeRfi(old);
        await createRfi(project, { title: 'Paso de tubería en la viga', question: '¿Se puede perforar la viga del eje 3?', assigneeId: who('Laura'), dueDate: day(6) });
        await createRfi(project, { title: 'Nivel del ducto', question: '¿Va a 2,40 o a 2,60 m?', assigneeId: who('Carlos'), dueDate: day(3), sheetId: sheet.id, x: 0.45, y: 0.5 });
      }, t.id);
      await t.go(`#/p/${t.id}/plans`);
    },
    async play(t) {
      t.say('Abre el menú y toca RFI');
      await sleep(900);
      await t.tap('[data-drawer]');
      await sleep(900);
      await t.tap('.sidebar .nav-group .nav-item:has-text("RFI")');
      await t.page.waitForSelector('.rfi-item');
      await sleep(1100);
      t.say('Toca la pregunta');
      await t.tap('.rfi-item:has-text("Nivel del ducto")');
      await t.page.waitForSelector('.rfi-answer');
      await sleep(1100);
      await t.drag([[180, 600], [180, 140]], 420);
      await sleep(700);
      t.say('Escribe la respuesta y guárdala');
      await t.type('.rfi-answer [name=text]', 'A 2,60 m');
      await sleep(500);
      await t.tap('.rfi-answer button:not([type])');
      await t.page.waitForSelector('.drawer [data-act=finish]');
      await sleep(1200);
      t.say('¿Resuelta? Pulsa Cerrar RFI');
      await sleep(500);
      await t.tap('.drawer [data-act=finish]');
      await sleep(2400);
    },
  },
  informe: {
    cover: 0.45,
    photos: true,
    before: (t) => t.go(`#/p/${t.id}/tasks`),
    async play(t) {
      t.say('En Tareas, pulsa Informe');
      await sleep(1300);
      await t.tap('#report');
      await t.page.waitForSelector('.modal .report-format');
      await sleep(1100);
      t.say('Elige PDF o Word');
      await t.tap('.modal .report-format label:has-text("Word")');
      await sleep(900);
      await t.tap('.modal .report-format label:has-text("PDF")');
      await sleep(900);
      t.say('Pulsa Crear informe');
      const saved = t.page.waitForEvent('download');
      await t.tap('.modal [type=submit]');
      await saved;
      await sleep(500);
      t.say('El archivo queda en Descargas');
      await sleep(2600);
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
      await t.tap('[data-group-btn="style"]');
      await sleep(600);
      t.say('Desliza para el grosor y la atenuación');
      for (const [key, to] of [['width', 0.8], ['fade', 0.3]]) {
        const b = await t.page.locator(`#markup-bar [data-style="${key}"]`).boundingBox();
        const from = Number(await t.page.locator(`#markup-bar [data-style="${key}"]`).inputValue()) / 200;
        const at = (f) => [b.x + 12 + (b.width - 24) * f, b.y + b.height / 2];
        await t.drag([at(from), at(to)], 900);
        await sleep(600);
      }
      await t.tap('[data-group-btn="style"]');
      await sleep(400);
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
      t.say('Toca la regla de la barra');
      await sleep(900);
      await t.tap('#scale-rail-btn');
      await sleep(1000);
      t.say('Elige Medir distancia');
      await t.tap('[data-quick-measure=measure]');
      await sleep(1000);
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
  editarfoto: {
    cover: 0.9,
    photos: true,
    before: (t) => t.sheet(3, true),
    async play(t) {
      t.say('Abre una foto y toca el lápiz');
      await sleep(900);
      await t.tap('.photo-pin');
      await t.page.waitForSelector('#pv-annotate');
      await sleep(1300);
      await t.tap('#pv-annotate');
      await t.page.waitForSelector('.photo-editor .photo-stage-img');
      await sleep(1000);
      t.say('Con la medida, arrastra la flecha');
      await t.tap('#pe-tools [data-tool=dim]');
      await sleep(700);
      await t.drag([[70, 440], [250, 440]], 1100);
      await sleep(900);
      t.say('Escribe la medida que tomaste');
      await t.type('#dim-value', '2,40 m');
      await sleep(400);
      await t.tap('.modal [type=submit]');
      await sleep(1000);
      t.say('También puedes señalar con una nube');
      await t.tap('#pe-tools [data-group-btn=shapes]');
      await sleep(600);
      await t.tap('#pe-tools [data-tool=cloud]');
      await sleep(500);
      await t.drag([[90, 270], [230, 360]], 900);
      await sleep(1900);
    },
  },
  album: {
    cover: 0.2,
    photos: true,
    before: (t) => t.go(`#/p/${t.id}/photos`),
    async play(t) {
      t.say('Fotos reúne las de todo el proyecto');
      await sleep(1700);
      await t.drag([[180, 560], [180, 330]], 600);
      await sleep(1300);
      t.say('Toca una para ver dónde se hizo');
      await t.tap('.ph-item >> nth=1');
      await t.page.waitForSelector('.ph-view .ph-facts');
      await sleep(2300);
      await t.tap('.modal-head button >> nth=-1');
      await sleep(900);
      t.say('Con la flecha descargas esa foto');
      await t.tap('.ph-get >> nth=1');
      await sleep(1700);
      t.say('O elige varias y descárgalas juntas');
      await t.tap('#ph-pick');
      await sleep(700);
      await t.tap('.ph-item >> nth=0');
      await sleep(400);
      await t.tap('.ph-item >> nth=1');
      await sleep(700);
      await t.tap('#ph-dl');
      await sleep(2000);
    },
  },
  equipos: {
    cover: 0.84,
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
  partes: {
    cover: 0.45,
    before: (t) => t.go(`#/p/${t.id}/forms`),
    async play(t) {
      t.say('Pulsa Nuevo parte y elige el tipo');
      await sleep(1100);
      await t.tap('#new-form');
      await sleep(900);
      await t.tap('.source-btn:has-text("Checklist de seguridad")');
      await t.page.waitForSelector('.check-btn');
      await sleep(1100);
      t.say('Marca cada punto');
      for (const i of [0, 3, 7]) {
        await t.tap(`.check-btn >> nth=${i}`);
        await sleep(650);
      }
      await sleep(500);
      t.say('Firma con el dedo');
      await t.tap('#f-sign');
      await t.page.waitForSelector('#sig-canvas');
      await sleep(700);
      if (!(await t.page.inputValue('#sig-name'))) await t.type('#sig-name', 'Laura Gómez');
      const b = await t.page.locator('#sig-canvas').boundingBox();
      await t.drag(Array.from({ length: 30 }, (_, i) => [b.x + 40 + i * 6.5, b.y + b.height / 2 + Math.sin(i / 1.6) * 26 * (1 - i / 45)]), 1300);
      await sleep(600);
      await t.tap('.modal [type=submit]');
      await sleep(1400);
      t.say('Imprímelo o guárdalo en PDF');
      await t.page.locator('#f-print').scrollIntoViewIfNeeded();
      await sleep(2300);
    },
  },
  modelos3d: {
    cover: 0.45,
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
      await t.pinch(130, 400, true);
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

/** Escena en PC: el inicio con su menú lateral (nº 282) y un proyecto. */
SCENES.pc = {
  pc: true,
  cover: 0.12,
  photos: true,
  before: (t) => t.go('#/'),
  async play(t) {
    t.say('A la izquierda, el menú de todas tus obras');
    await t.hover('.home-side .nav-item >> nth=1');
    await sleep(1300);
    t.say('Las cifras abren la lista de tareas');
    await t.tap('.home-kpis a >> nth=0');
    await t.page.waitForSelector('.home-row');
    await sleep(1700);
    t.say('Pulsa una tarea para ver su ficha');
    await t.tap('.home-row >> nth=0');
    await t.page.waitForSelector('.drawer [data-act=close]');
    await sleep(1900);
    await t.tap('.drawer [data-act=close]');
    await sleep(600);
    t.say('Este es el menú del proyecto');
    await t.tap('.sidebar .nav-item:has-text("Planos")');
    await t.page.waitForSelector('.folder-card');
    await sleep(1300);
    t.say('Con la casa vuelves al inicio');
    await t.tap('.sidebar-head a');
    await t.page.waitForSelector('.home-attend');
    await sleep(2000);
  },
};

async function record(id, server, browser, shots) {
  const scene = SCENES[id];
  const context = await browser.newContext({ ...(scene.pc ? { viewport: PC, deviceScaleFactor: 1.5 } : { ...devices['Pixel 7'], viewport: { width: W, height: H }, deviceScaleFactor: SCALE }), serviceWorkers: 'block', locale: 'es-ES', timezoneId: 'America/Lima' });
  await context.grantPermissions(['camera', 'microphone']);
  await quietBackupPrompt(context);
  await context.addInitScript(() => {
    if (location.protocol === 'about:') return;
    localStorage.setItem('obraplan.railPhoneOpen', '1');
    localStorage.setItem('obraplan.perf', '{"level":0,"fixed":true}');
    navigator.canShare = () => true; // para que salga «Compartir copia»
    navigator.share = async () => {};
    window.showDirectoryPicker = undefined;
    localStorage.setItem('obraplan.tutorialsSeen', '["metrar","recortar"]');
    localStorage.setItem('obraplan.apariencia', 'light');
  });
  await context.addInitScript(slowClock, SLOW);
  await context.addInitScript({ content: `window.__pose = ${handPose}; window.__pose.scale = ${HAND_SCALE};` });
  await context.addInitScript(scene.pc ? showMouse : showHand);
  const page = await context.newPage();
  if (id !== 'proyecto') page.on('filechooser', () => {}); // el selector de archivos del sistema no se puede grabar
  page.on('pageerror', (e) => console.error(`  ${id}: ${e.message}`));
  await page.goto(server.url);
  await page.waitForFunction(() => window.__obraplanBooted);
  const demo = await page.evaluate(async () => {
    const p = await (await import('/js/project/modeldemo.js')).createDemoProject();
    const { db } = await import('/js/core/db.js');
    (await import('/js/core/ui.js')).setUserName('Laura Gómez');
    localStorage.setItem('obraplan.backupNagUntil', String(Date.now() + 9e8));
    const sheets = (await db.byProject('sheets', p.id)).sort((a, b) => a.name.localeCompare(b.name));
    return { id: p.id, sheets: sheets.map((s) => s.id) };
  });
  if (scene.photos) await page.evaluate(async ({ pid, sheetId, list }) => {
    const { db, saveFile, uid } = await import('/js/core/db.js');
    const ids = [];
    for (const b64 of list) ids.push(await saveFile(pid, await (await fetch(`data:image/jpeg;base64,${b64}`)).blob(), 'foto.jpg'));
    const tasks = (await db.byProject('tasks', pid)).sort((a, b) => a.number - b.number);
    for (const [n, own] of [[0, [1]], [2, [2, 0]]]) {
      const copies = await Promise.all(own.map(async (k) => saveFile(pid, (await db.get('files', ids[k])).blob, `tarea-${n}-${k}.jpg`)));
      await db.put('tasks', { ...tasks[n], photoIds: copies });
    }
    await db.put('markups', { id: uid(), projectId: pid, sheetId, type: 'photo', points: [[0.4, 0.52]], photoIds: [ids[0], ids[1]], caption: 'Equipos de la cubierta', author: 'Laura Gómez', createdAt: Date.now(), updatedAt: Date.now() });
  }, { pid: demo.id, sheetId: demo.sheets[3], list: shots });
  let planPdf = null;
  if (id === 'proyecto') {
    const { b64, n } = await page.evaluate(async (sid) => {
      const { db } = await import('/js/core/db.js');
      const s = await db.get('sheets', sid);
      const bytes = new Uint8Array(await (await db.get('files', s.pdfFileId)).blob.arrayBuffer());
      let out = '';
      for (let i = 0; i < bytes.length; i += 32768) out += String.fromCharCode(...bytes.subarray(i, i + 32768));
      return { b64: btoa(out), n: s.pdfPage || 1 };
    }, demo.sheets[3]);
    const src = await PDFDocument.load(Buffer.from(b64, 'base64')), one = await PDFDocument.create();
    one.addPage((await one.copyPages(src, [n - 1]))[0]);
    planPdf = Buffer.from(await one.save());
  }
  const cdp = await context.newCDPSession(page);
  await cdp.send('Animation.enable');
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) });
  const frames = [];
  const cues = [];
  let t0 = 0;
  let mouse = [PC.width * 0.6, PC.height * 0.6];
  const t = {
    page, id: demo.id, planPdf,
    say: (text) => cues.push([Math.max(0, (Date.now() - t0) / 1000 / SLOW), text]),
    async go(hash) {
      await page.goto('about:blank');
      await page.goto(server.url + hash);
      await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 / SLOW }); // las animaciones del CSS, igual de lentas
      await page.waitForFunction(() => window.__obraplanBooted && document.querySelector('#view')?.children.length);
      await real(3500);
    },
    async sheet(n, near) {
      await t.go(`#/p/${demo.id}/plans/${demo.sheets[n]}`);
      await page.waitForSelector('#stage img');
      await real(4000);
      if (near) await t.zoomIn(120, 330, 2.2); // el plano entero se ve muy pequeño en el vídeo
      await t.approach([W * 0.9, H + 40], 1, 50); // empieza sin la mano a la vista
      await real(5000);
    },
    /** La mano (en PC, el puntero) va al punto antes de tocar. */
    approach: (p, open = 1, ms = 380) => page.evaluate(([a, o, m]) => window.__hand.to(a, o, m), [p, open, ms]),
    async press(x, y, ms = 130) {
      await t.approach([x, y]);
      await touch('touchStart', [[x, y]]);
      await sleep(ms);
      await touch('touchEnd', []);
    },
    async tap(sel) {
      const l = page.locator(sel).first();
      await l.waitFor({ timeout: 20000 });
      await l.scrollIntoViewIfNeeded();
      if (scene.pc) {
        await t.hover(sel);
        await sleep(120);
        await page.mouse.down();
        await sleep(80);
        return page.mouse.up();
      }
      const b = await l.boundingBox();
      await t.press(b.x + b.width / 2, b.y + b.height / 2);
    },
    async type(sel, text) {
      await t.tap(sel);
      await sleep(200);
      await page.keyboard.type(text, { delay: 60 * SLOW });
    },
    /** Mueve los dedos durante `ms` (del vídeo), arrancando y frenando suave. `points(k)`: dónde están en 0-1. */
    async glide(ms, points, soft = true) {
      const from = Date.now(), total = ms * SLOW;
      for (let k = 0; k < 1;) {
        k = Math.min(1, (Date.now() - from) / total);
        await touch('touchMove', points(soft ? k * k * (3 - 2 * k) : k));
        await real(8);
      }
    },
    async drag(pts, ms = 500) {
      const at = (f) => {
        const k = f * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(k)), u = k - i;
        return [[pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u]];
      };
      await t.approach(pts[0]);
      await touch('touchStart', [pts[0]]);
      await sleep(90);
      await t.glide(ms, at, ms > 300); // un deslizamiento rápido suelta con velocidad
      await touch('touchEnd', []);
    },
    /** Ampliar sin que salga en el vídeo (antes de empezar a grabar). */
    async zoomIn(x, y, times) {
      const pair = (d) => [[x - d, y], [x + d, y]];
      await touch('touchStart', pair(30));
      await t.glide(300, (k) => pair(30 + 30 * (times - 1) * k));
      await touch('touchEnd', []);
    },
    /** Pellizco alrededor de (x, y): la palma quieta y los dedos se abren (`open`, acerca ~2,7 veces) o se cierran. */
    async pinch(x, y, open, ms = 1000) {
      const pair = (o) => {
        const { index, thumb } = handPose(open ? o : 1 - o);
        return [thumb.tip, index.tip].map((p) => [x + (p[0] - 81) * HAND_SCALE, y + (p[1] - 240) * HAND_SCALE]);
      };
      await t.approach(pair(0)[1], open ? 0 : 1, 480);
      await touch('touchStart', pair(0));
      await sleep(110);
      await t.glide(ms, pair);
      await sleep(80);
      await touch('touchEnd', []);
    },
    /** El puntero va hasta el elemento a velocidad de persona. */
    async hover(sel) {
      const b = await page.locator(sel).first().boundingBox();
      const to = [b.x + Math.min(b.width / 2, 160), b.y + b.height / 2], from = mouse;
      const start = Date.now(), total = 520 * SLOW;
      for (let k = 0; k < 1;) {
        k = Math.min(1, (Date.now() - start) / total);
        const e = k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2;
        await page.mouse.move(from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e);
        await real(8);
      }
      mouse = to;
    },
  };
  await scene.before(t);
  cdp.on('Page.screencastFrame', (f) => {
    frames.push([f.metadata.timestamp, f.data]);
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 96 });
  await real(400);
  t0 = Date.now();
  let failed = null;
  await scene.play(t).catch((e) => (failed = e));
  const end = Date.now() / 1000;
  await cdp.send('Page.stopScreencast');
  await context.close();
  return { id, scene, frames, cues, start: t0 / 1000, end, failed };
}

const runAsync = (args) => new Promise((done, fail) => {
  const p = spawn('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: ['ignore', 'ignore', 'inherit'] });
  p.on('error', fail);
  p.on('close', (code) => (code ? fail(new Error(`ffmpeg: ${code}`)) : done()));
});

/** Fotogramas → vídeo y portada. Aparte de la grabación: codificar a la vez hace que la app vaya a saltos. */
async function encode({ id, scene, frames, cues, start, end, failed }) {
  // Fotogramas con su duración real → vídeo a FPS constantes
  const secs = (end - start) / SLOW;
  const dir = join(tmp, id);
  mkdirSync(dir);
  let list = '';
  const firstK = Math.max(0, frames.findLastIndex((f) => f[0] <= start));
  const used = frames.slice(firstK);
  used.forEach((f, i) => {
    writeFileSync(join(dir, `${i}.jpg`), Buffer.from(f[1], 'base64'));
    const from = i ? f[0] : start;
    list += `file '${i}.jpg'\nduration ${Math.max(0.0005, ((used[i + 1]?.[0] ?? end) - from) / SLOW).toFixed(5)}\n`;
  });
  list += `file '${used.length - 1}.jpg'\n`;
  writeFileSync(join(dir, 'l.txt'), list);
  const webm = join(OUT, `${id}.webm`);
  await runAsync(['-f', 'concat', '-safe', '0', '-i', join(dir, 'l.txt'), '-vf', `fps=${FPS},scale=${scene.pc ? '1600:-2' : `${W * SCALE}:${H * SCALE}`}:flags=lanczos,format=yuv420p`,
    '-c:v', 'libvpx-vp9', '-crf', '37', '-b:v', '0', '-row-mt', '1', ...(process.env.FAST ? ['-deadline', 'realtime'] : []), '-cpu-used', process.env.FAST ? '8' : '2', '-g', '250', '-an', webm]);
  await runAsync(['-ss', String(Math.max(0, secs * (scene.cover ?? 0.8))), '-i', webm, '-frames:v', '1', '-vf', `scale=${scene.pc ? 640 : 320}:-1`, '-quality', '70', join(OUT, `${id}.webp`)]);
  console.log(`${failed ? '✗' : '✓'} ${id}: ${secs.toFixed(1)} s · ${used.length} fotogramas · ${Math.round(statSync(webm).size / 1024)} KB${failed ? ` · ${failed.message.split('\n')[0]}` : ''}`);
  if (failed) process.exitCode = 1;
  return { secs: Math.round(secs), ...(scene.pc ? { wide: true } : {}), cues: cues.map(([s, x]) => [Math.round(s * 10) / 10, x]) };
}

/** Lo que «ve» la cámara: una imagen del modelo 3D del ejemplo (la cubierta con sus máquinas), como vídeo para Chromium, y tres fotos para el ejemplo. */
async function cameraScene(server) {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 720, height: 1280 } });
  await page.goto(server.url);
  await page.waitForFunction(() => window.__obraplanBooted);
  const id = await page.evaluate(async () => (await (await import('/js/project/modeldemo.js')).createDemoProject()).id);
  await page.goto(`${server.url}#/p/${id}/models`);
  await page.click('.model-card [data-open]');
  await page.waitForSelector('[data-act=search]');
  await real(2500);
  await page.mouse.move(330, 560);
  for (let i = 0; i < 7; i++) {
    await page.mouse.wheel(0, -240);
    await real(250);
  }
  await real(1200);
  await page.addStyleTag({ content: '.m3d > *:not(:has(canvas)):not(canvas), .toast { visibility: hidden !important; }' });
  await real(300);
  const png = join(tmp, 'camara.png');
  await page.screenshot({ path: png });
  const shots = [];
  for (const dx of [0, 190, 260]) {
    if (dx) {
      await page.mouse.move(300, 700);
      await page.mouse.down();
      await page.mouse.move(300 + dx, 660, { steps: 8 });
      await page.mouse.up();
      await real(900);
    }
    shots.push((await page.screenshot({ type: 'jpeg', quality: 88 })).toString('base64'));
  }
  await b.close();
  run(['-loop', '1', '-i', png, '-t', '1', '-r', '15', '-pix_fmt', 'yuvj420p', '-q:v', '3', join(tmp, 'camara.mjpeg')]);
  return { video: join(tmp, 'camara.mjpeg'), shots };
}

mkdirSync(OUT, { recursive: true });
const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SCENES);
const server = await serveApp();
const args = ['--lang=es-PE', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'];
let shots = [];
if (ids.some((id) => id === 'fotos' || SCENES[id].photos)) {
  const cam = await cameraScene(server);
  shots = cam.shots;
  args.push(`--use-file-for-fake-video-capture=${cam.video}`);
}
const browser = await chromium.launch({ args, env: { ...process.env, LANGUAGE: 'es', LANG: 'es_ES.UTF-8' } }); // fechas en español en los campos
try {
  // De dos en dos: con más a la vez, los movimientos salen a saltos
  const queue = [...ids];
  const takes = [];
  await Promise.all([0, 1].map(async () => {
    while (queue.length) {
      const id = queue.shift();
      takes.push(await record(id, server, browser, shots));
    }
  }));
  // Se lee al final: así se pueden grabar varias tandas a la vez sin pisarse
  const done = [];
  await Promise.all([0, 1, 2].map(async () => {
    for (let take = takes.shift(); take; take = takes.shift()) done.push([take.id, await encode(take)]);
  }));
  let all = {};
  try {
    all = JSON.parse(readFileSync(CUES_JS, 'utf8').match(/= (\{[\s\S]*\});/)[1]);
  } catch {
    /* primera vez */
  }
  Object.assign(all, Object.fromEntries(done));
  const ordered = Object.fromEntries(Object.keys(SCENES).filter((k) => all[k]).map((k) => [k, all[k]]));
  writeFileSync(CUES_JS, `// Generado por scripts/tutoriales.mjs: duración de cada vídeo y sus textos con el segundo en que salen. No editar a mano.
export const TUT_CUES = ${JSON.stringify(ordered, null, 2).replace(/\[\n\s+([\d.]+),\n\s+("[^\n]*")\n\s+\]/g, '[$1, $2]')};\n`);
} finally {
  await browser.close();
  await server.close();
  if (process.env.KEEP) console.log(tmp); else rmSync(tmp, { recursive: true, force: true });
}
