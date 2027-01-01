// Reconocer el texto dibujado en los planos (OCR, nº 142-143). AutoCAD exporta los textos con fuentes SHX como líneas: se ven,
// pero el PDF no los tiene como texto y no se pueden buscar. Aquí se dibuja la página con pdf.js por franjas y cada trozo de
// 2048 px se lee, en horizontal y girado 90° (rótulos verticales), con varios lectores Tesseract en paralelo (español, va con
// la app en vendor/tesseract: funciona sin conexión). El resultado se guarda aparte del texto del PDF (`plantext.js` ›
// `ocrKeyOf`) y desde ese momento la búsqueda, las citas a otros planos, los equipos y el cajetín lo usan como cualquier texto.
// Todo ocurre en el teléfono; el plano no sale del dispositivo.

import { db } from '../core/db.js';
import { esc, modal, toast, progressToast, logError } from '../core/ui.js';
import { withDoc, mapPage, regionFilter } from './hires.js';
import { hasText, ocrKeyOf, forgetTextMemo, fold, sheetTextIndex } from './plantext.js';
import { loadPdfJs } from '../media/media.js';
import { perfLevel } from '../core/perf.js';

const BASE = new URL('../../vendor/tesseract/', import.meta.url).href;
const TILE = 2048;
const OVERLAP = 384; // un rótulo cortado por el borde de un trozo sale entero en el de al lado
const MIN_CONF = 60;
const MIN_CONF_CODE = 30;

// ---------- Motor ----------
/**
 * Lectores en paralelo: Tesseract no usa la tarjeta gráfica (y WebGPU no existe en muchos Android), pero cada lector va en su
 * propio hilo, así que varios a la vez aprovechan los núcleos del procesador. Se deja un núcleo para la pantalla y el dibujo
 * del plano, y cada lector ocupa memoria (~60-100 MB): con poca memoria, menos lectores.
 */
function ocrThreads() {
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 4;
  const byMem = mem >= 6 ? 4 : mem >= 4 ? 3 : mem >= 2 ? 2 : 1;
  return Math.max(1, Math.min(4, cores - 1, byMem, [4, 2, 1][perfLevel()])); // en un aparato justo, que se pueda seguir usando
}

// Idioma español (gzip) con extensión .wasm (nº 150): la vista previa de Claude no sirve .gz. Tesseract pide
// `${langPath}/spa.traineddata`; con «#» al final esa parte queda como fragmento, que el navegador no envía al servidor (nº 151:
// con «?» un servidor que no ignore la consulta podría devolver otra cosa), y se descarga este archivo. El gzip lo reconoce por
// sus primeros bytes.
const LANG_FILE = `${BASE}lang/spa-traineddata-gz.wasm`;
const LANG_PATH = `${LANG_FILE}#`;

let enginePromise = null;
const loadTesseract = () => {
  enginePromise ||= (async () => {
    try {
      // El idioma se comprueba antes: si la librería no lo consigue descargar, lanza el error por su cuenta (fuera de esta
      // promesa) y saldría «Algo ha fallado». La segunda descarga sale de la caché del service worker.
      const lang = await fetch(LANG_FILE);
      if (!lang.ok) throw new Error(`Idioma del OCR: ${lang.status}`);
      const head = new Uint8Array(await lang.arrayBuffer(), 0, 2);
      if (head[0] !== 0x1f || head[1] !== 0x8b) throw new Error('Idioma del OCR: el archivo recibido no es el idioma'); // p. ej. una página de error
      return (await import(`${BASE}tesseract.esm.min.js`)).default;
    } catch (err) {
      // Sin conexión la primera vez, o un alojamiento que no sirve el idioma:
      // no es un fallo de la app, se explica y no se apunta en el registro de errores.
      const preview = /claudeusercontent|claude\.ai/.test(location.hostname);
      throw Object.assign(new Error(preview
        ? 'El lector de texto no está disponible en la vista previa de Claude. Ábrelo desde la app (GitHub Pages).'
        : 'No se pudo cargar el lector de texto. La primera vez necesita conexión para guardarlo en el teléfono.'), { ocrLoad: true, preview, cause: err });
    }
  })();
  enginePromise.catch(() => (enginePromise = null));
  return enginePromise;
};
/** Un lector. `mode` 11 = texto disperso (rótulos sueltos entre las líneas de un plano); 3 = página normal, con párrafos y columnas. */
async function makeReader(mode) {
  const Tesseract = await loadTesseract();
  const w = await Tesseract.createWorker('spa', 1, {
    workerPath: `${BASE}worker.min.js`, corePath: `${BASE}core`, langPath: LANG_PATH,
    gzip: false, cacheMethod: 'none', workerBlobURL: false,
  });
  await w.setParameters({ tessedit_pageseg_mode: mode, preserve_interword_spaces: '1' });
  return w;
}

/** Lector de páginas de texto escaneadas (nº 289): `read(lienzo)` da sus líneas { t, x0, y0, x1, y1 } en píxeles; `close()` lo libera. */
export async function openPageReader() {
  const w = await makeReader('3');
  return {
    async read(canvas) {
      const { data } = await w.recognize(canvas, {}, { blocks: true });
      return lineList(data).filter((l) => l.confidence >= 45 && /[\p{L}\d]{2}/u.test(l.text)).map((l) => ({ t: l.text.replace(/\s+/g, ' ').trim(), ...l.bbox }));
    },
    close: () => w.terminate().catch(() => {}),
  };
}

let poolPromise = null;
/** { scheduler, size }: varios lectores repartiéndose los trozos. */
function getPool() {
  if (!poolPromise) {
    poolPromise = (async () => {
      const first = await makeReader('11');
      const scheduler = (await loadTesseract()).createScheduler();
      const size = ocrThreads();
      // El primero se espera (si falla, falla todo); los demás se suman según van estando listos y los que fallen
      // (p. ej. por memoria) simplemente no se usan
      scheduler.addWorker(first);
      await Promise.all(Array.from({ length: size - 1 }, () => makeReader('11').then((w) => scheduler.addWorker(w)).catch(() => {})));
      return { scheduler, size: scheduler.getNumWorkers() };
    })();
    poolPromise.catch(() => (poolPromise = null));
  }
  return poolPromise;
}
/** Libera los lectores (cada uno ocupa memoria) cuando ya no se usan. */
async function releasePool() {
  const pool = await poolPromise?.catch(() => null);
  poolPromise = null;
  await pool?.scheduler.terminate().catch(() => {});
}

/** Escala de dibujo: ~250 ppp en un A1 (rótulos de 2,5 mm ≈ 25 px), menos en hojas enormes para no pasar de ~50 Mpx. */
const scaleFor = (w, h) => Math.max(2.5, Math.min(4, Math.sqrt(50e6 / (w * h))));

/** ¿Hay algo dibujado en el trozo? (los trozos en blanco no se leen) */
function hasInk(canvas) {
  const s = document.createElement('canvas');
  s.width = s.height = 96;
  const g = s.getContext('2d', { willReadFrequently: true });
  g.drawImage(canvas, 0, 0, 96, 96);
  const d = g.getImageData(0, 0, 96, 96).data;
  let dark = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 600) dark++;
  return dark > 96 * 96 * 0.002;
}

/**
 * Texto útil: las líneas del dibujo (sobre todo las rayas cortas y los rayados) se leen como «AN», «NN», «LAN», «LU LA»…
 * Se queda si tiene confianza, al menos 3 letras o cifras (mayoría del texto) y algo que parezca un rótulo: un bloque con
 * cifras de 2 caracteres o más (códigos y medidas: «UMA-01», «TG-1», «400x200», «150»; no «7 ul») o una palabra de 4 letras o
 * más con vocal («BAJA», «VESTÍBULO»).
 */
const LETTER = 'A-Za-zÁÉÍÓÚÑÜáéíóúñü';
const WORD4 = new RegExp(`(?=[${LETTER}]*[AEIOUÁÉÍÓÚaeiouáéíóú])[${LETTER}]{4,}`);
// Códigos de equipos sin cifras, en mayúsculas con guion: «VI-OCU», «VE-PCI» (nº 154; antes se tiraban como ruido del dibujo
// porque no tienen cifras ni una palabra de 4 letras)
const DASH_CODE = /(^|\s)[A-Z]{1,6}[-‐‑–—][A-Z]{2,8}(?=$|[\s./\-‐‑–—\d])/;
function useful(text, conf) {
  const s = text.replace(/\s+/g, ' ').trim();
  // Un rótulo con forma de código («VI-PCI») casi nunca sale del ruido del dibujo: se acepta con menos confianza (nº 154; en
  // los planos del usuario «VI—PCI» salía bien leído con 45)
  if (conf < (DASH_CODE.test(s) ? MIN_CONF_CODE : MIN_CONF)) return '';
  const alnum = (s.match(new RegExp(`[0-9${LETTER}]`, 'g')) || []).length;
  if (alnum < 3 || alnum / s.length < 0.5) return '';
  const code = s.split(' ').some((t) => /\d/.test(t) && (t.match(new RegExp(`[0-9${LETTER}]`, 'g')) || []).length >= 2);
  return code || WORD4.test(s) || DASH_CODE.test(s) ? s : '';
}

const lineList = (data) => (data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines));

/** Copia una zona de un lienzo en otro nuevo, girado 90° en el sentido del reloj si `rotate` (un punto (px, py) pasa a (h − py, px)). */
function crop(src, sx, sy, w, h, rotate = false) {
  const c = document.createElement('canvas');
  c.width = rotate ? h : w;
  c.height = rotate ? w : h;
  const g = c.getContext('2d');
  if (rotate) g.setTransform(0, 1, -1, 0, h, 0);
  g.drawImage(src, sx, sy, w, h, 0, 0, w, h);
  return c;
}

/**
 * Lee el texto dibujado de un plano PDF. Devuelve [{ s, b, ocr: 1 }] en coordenadas 0-1 de la hoja (como el índice de texto).
 * `onProgress(hechos, total)`; si `isCancelled()` devuelve true, para y devuelve null.
 *
 * Velocidad: la página se dibuja por **franjas** (varios trozos de ancho; dibujar con pdf.js un plano con miles de líneas es caro
 * y antes se repetía para cada trozo), mientras los lectores leen la franja anterior; dentro de una franja, todos los trozos
 * (en horizontal y girados) se leen a la vez repartidos entre los lectores. Solo hay dos franjas en memoria.
 */
async function ocrSheet(sheet, opts = {}) {
  // El documento queda reservado mientras dura el reconocimiento (no lo cierra otra lectura en segundo plano, nº 206)
  return withDoc(sheet.pdfFileId, (doc) => ocrPage(sheet, doc, opts));
}
async function ocrPage(sheet, doc, { onProgress = () => {}, isCancelled = () => false, onPartial = null }) {
  const page = await doc.getPage(sheet.pdfPage || 1);
  const base = page.getViewport({ scale: 1 });
  const scale = scaleFor(base.width, base.height);
  const full = page.getViewport({ scale });
  const W = Math.ceil(full.width), H = Math.ceil(full.height);
  const step = TILE - OVERLAP;
  // Franjas: una fila de trozos y hasta 3 de ancho (≤ ~11 Mpx por lienzo: dentro del límite de los navegadores móviles)
  const strips = [];
  for (let y = 0; y < H; y += step) {
    for (let x = 0; x < W; x += step * 3) {
      const tiles = [];
      for (let tx = x; tx < Math.min(W, x + step * 3); tx += step) tiles.push([tx, y, Math.min(TILE, W - tx), Math.min(TILE, H - y)]);
      const sw = Math.max(...tiles.map(([tx, , w]) => tx + w)) - x;
      strips.push({ x, y, w: sw, h: Math.min(TILE, H - y), tiles });
    }
  }
  const total = strips.reduce((n, st) => n + st.tiles.length, 0);
  const { scheduler } = await getPool();
  const out = [];
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  const add = (s, x0, y0, x1, y1) => {
    const b = [r4(x0 / W), r4(y0 / H), r4(x1 / W), r4(y1 / H)];
    // El mismo rótulo leído en dos trozos que se solapan (entero en uno y cortado por el borde en el otro): queda el más completo
    const f = fold(s).replace(/\s+/g, '');
    const i = out.findIndex((o) => o.b[0] < b[2] && b[0] < o.b[2] && o.b[1] < b[3] && b[1] < o.b[3] && (o.f.includes(f) || f.includes(o.f)));
    if (i >= 0) {
      if (f.length > out[i].f.length) out[i] = { s, b, f };
      return;
    }
    out.push({ s, b, f });
  };
  const render = async (st) => {
    const c = document.createElement('canvas');
    c.width = st.w;
    c.height = st.h;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, st.w, st.h);
    const operationsFilter = regionFilter(page, st.x / W, st.y / H, (st.x + st.w) / W, (st.y + st.h) / H); // solo lo de esta franja
    await page.render({ canvasContext: g, operationsFilter, viewport: page.getViewport({ scale, offsetX: -st.x, offsetY: -st.y }) }).promise;
    return c;
  };
  const read = (st, canvas) => Promise.all(st.tiles.map(async ([tx, ty, w, h]) => {
    const tile = crop(canvas, tx - st.x, 0, w, h);
    if (hasInk(tile)) {
      const rot = crop(canvas, tx - st.x, 0, w, h, true);
      const [r1, r2] = await Promise.all([
        scheduler.addJob('recognize', tile, {}, { blocks: true }),
        scheduler.addJob('recognize', rot, {}, { blocks: true }),
      ]);
      for (const l of lineList(r1.data)) {
        const s = useful(l.text, l.confidence);
        if (s) add(s, tx + l.bbox.x0, ty + l.bbox.y0, tx + l.bbox.x1, ty + l.bbox.y1);
      }
      // Girado: px = y', py = h − x' (los rótulos verticales que se leen de abajo arriba)
      for (const l of lineList(r2.data)) {
        const s = useful(l.text, l.confidence);
        if (s) add(s, tx + l.bbox.y0, ty + h - l.bbox.x1, tx + l.bbox.y1, ty + h - l.bbox.x0);
      }
      rot.width = rot.height = 0;
    }
    tile.width = tile.height = 0;
    onProgress(++done, total);
  }));
  let done = 0;
  onProgress(0, total);
  await mapPage(page);
  let next = render(strips[0]);
  for (let i = 0; i < strips.length; i++) {
    const canvas = await next;
    if (isCancelled()) return null;
    next = i + 1 < strips.length ? render(strips[i + 1]) : null; // se dibuja la siguiente mientras se lee esta
    await read(strips[i], canvas);
    canvas.width = canvas.height = 0;
    // Lo encontrado hasta ahora, para ir mostrándolo (nº 155)
    if (onPartial && i + 1 < strips.length) await onPartial(out.map(({ s, b }) => ({ s, b, ocr: 1 })));
    if (isCancelled()) {
      await next?.catch(() => {});
      return null;
    }
  }
  return out.map(({ s, b }) => ({ s, b, ocr: 1 }));
}

/** ¿Se reconoció ya el texto de este plano? */
// Un resultado a medias (`partial`, nº 155) ya se usa para buscar, pero el plano no cuenta como reconocido
export const ocrDone = async (sheet) => {
  if (!hasText(sheet)) return false;
  const saved = await db.metaGet(ocrKeyOf(sheet)).catch(() => null);
  return !!saved && !saved.partial;
};

/** Guarda el texto reconocido de un plano y hace que el índice lo incluya. */
async function saveOcr(sheet, items, partial = false) {
  await db.metaSet(ocrKeyOf(sheet), partial ? { at: Date.now(), items, partial: true } : { at: Date.now(), items });
  forgetTextMemo(sheet);
}

/**
 * ¿Hace falta OCR? Si el PDF trae el texto (pocas veces menos de 200 trozos en un plano real) no; si tiene poco texto y
 * muchísimos trazos (los rótulos SHX son miles de rayitas) o es una imagen escaneada sin texto, sí.
 */
export async function needsOcr(sheet) {
  if (!hasText(sheet) || (await ocrDone(sheet))) return false;
  const text = (await sheetTextIndex(sheet)).length;
  if (text >= 200) return false;
  const { OPS } = await loadPdfJs();
  const ops = await withDoc(sheet.pdfFileId, async (doc) => (await doc.getPage(sheet.pdfPage || 1)).getOperatorList());
  let segments = 0, images = 0;
  for (let i = 0; i < ops.fnArray.length; i++) {
    const f = ops.fnArray[i];
    if (f === OPS.constructPath) segments += (ops.argsArray[i]?.[1]?.[0]?.length || 0) / 3; // cada tramo recto son 3 números
    else if (f === OPS.paintImageXObject || f === OPS.paintInlineImageXObject || f === OPS.paintImageMaskXObject) images++;
  }
  return segments >= 3000 || (images > 0 && text < 20);
}

// ---------- Cola en segundo plano ----------
// Los planos pendientes se guardan en `meta` (por dispositivo): si la app se cierra a mitad, el reconocimiento sigue al
// volver a abrirla (o al volver a ella). Una web no puede seguir trabajando con la app cerrada del todo: el sistema la para.
const QUEUE = 'ocr:queue';
const readQueue = async () => (await db.metaGet(QUEUE).catch(() => null)) || [];
const writeQueue = (q) => (q.length ? db.metaSet(QUEUE, q) : db.metaDel(QUEUE)).catch(() => {});
let running = null; // promesa del trabajo en curso

/** Añade planos a la cola y la procesa. `force`: también si ya se reconocieron (volver a hacerlo). Devuelve cuántos se hicieron. */
export async function queueOcr(sheets, { force = false } = {}) {
  const q = await readQueue();
  for (const s of sheets) if (hasText(s) && !q.some((e) => e.sheetId === s.id)) q.push({ projectId: s.projectId, sheetId: s.id, force });
  await writeQueue(q);
  return processQueue();
}

/** Procesa la cola (si ya se está haciendo, devuelve ese mismo trabajo). */
function processQueue() {
  if (!running) running = drain().finally(() => (running = null));
  return running;
}

/** Al abrir la app y al volver a ella: continúa lo que quedó pendiente. */
export function startOcrResume() {
  const resume = async () => {
    if (!running && document.visibilityState === 'visible' && (await readQueue()).length) processQueue().catch(logError('OCR de planos'));
  };
  setTimeout(resume, 6000); // que la app termine de arrancar
  document.addEventListener('visibilitychange', resume);
}

/** Aviso del sistema si el reconocimiento termina mientras se está en otra app (si se dio permiso de notificaciones). */
async function notifyIfHidden(body) {
  if (document.visibilityState === 'visible' || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker?.getRegistration?.().catch(() => null);
  reg?.showNotification('Texto reconocido (OCR)', { body, tag: 'obraplan-ocr', icon: new URL('../../icons/icon-192.png', import.meta.url).href, data: { url: location.href } })
    .catch(() => {});
}

const PARTIAL_EVERY = 3000;
async function drain() {
  let cancelled = false;
  const threads = ocrThreads();
  const pt = progressToast('Reconociendo texto (OCR)', `Preparando ${threads > 1 ? `${threads} lectores en paralelo` : 'el lector'}…`,
    { action: { label: 'Cancelar', run: () => (cancelled = true) } });
  const lock = await navigator.wakeLock?.request('screen').catch(() => null);
  let ok = 0, found = 0, n = 0, empty = 0, current = null;
  const drop = async (id) => writeQueue((await readQueue()).filter((e) => e.sheetId !== id));
  try {
    for (;;) {
      const q = await readQueue();
      if (!q.length || cancelled) break;
      const entry = q[0];
      const sheet = await db.get('sheets', entry.sheetId);
      if (!sheet || sheet.trashedAt || !hasText(sheet) || (!entry.force && (await ocrDone(sheet)))) {
        await drop(entry.sheetId);
        continue;
      }
      current = sheet.id;
      n++;
      const total = n - 1 + q.length;
      const name = sheet.docId ? `${sheet.docName} · pág. ${sheet.docPage}` : sheet.name;
      // Cada pocos segundos se guarda lo encontrado y se avisa (Equipos y la búsqueda lo muestran mientras sigue, nº 155)
      let lastPartial = Date.now(), partialCount = 0;
      const items = await ocrSheet(sheet, {
        isCancelled: () => cancelled,
        onPartial: async (found) => {
          if (Date.now() - lastPartial < PARTIAL_EVERY || found.length <= partialCount) return;
          lastPartial = Date.now();
          partialCount = found.length;
          await saveOcr(sheet, found, true);
          window.dispatchEvent(new CustomEvent('obraplan:ocr', { detail: { sheetId: sheet.id, partial: true } }));
        },
        onProgress: (d, t) => pt.update(`${total > 1 ? `Plano ${n} de ${total} · ` : ''}${name} · ${t ? Math.round((d / t) * 100) : 0} %`,
          (n - 1 + (t ? d / t : 0)) / total),
      });
      if (!items) break;
      // Sin ningún texto legible no se marca como reconocido: se puede volver a intentar (nº 151)
      if (items.length) await saveOcr(sheet, items);
      else empty++;
      await drop(sheet.id);
      current = null;
      ok++;
      found += items.length;
      window.dispatchEvent(new CustomEvent('obraplan:ocr', { detail: { sheetId: sheet.id } }));
    }
    if (cancelled) {
      await writeQueue([]);
      pt.fail(ok ? `Se reconocieron ${ok} plano${ok === 1 ? '' : 's'}; el resto se canceló.` : 'No se reconoció ningún plano.', 'OCR cancelado');
    } else if (ok && !found) {
      pt.fail(`No se encontró texto legible en ${ok === 1 ? 'el plano' : `los ${ok} planos`}. Puede que el dibujo sea muy pequeño o borroso.`, 'OCR sin resultados');
    } else if (ok) {
      const msg = `${found} textos encontrados en ${ok - empty} plano${ok - empty === 1 ? '' : 's'}${empty ? ` (${empty} sin texto legible)` : ''}. Ya se pueden buscar.`;
      pt.done(msg, 'Texto reconocido');
      notifyIfHidden(msg);
    } else pt.close();
  } catch (err) {
    if (!err?.ocrLoad) {
      logError('OCR de planos')(err);
      if (current) await drop(current); // un plano que falla no se reintenta sin fin
    } else if (err.preview) await writeQueue([]); // en la vista previa de Claude no se podrá nunca: no se reintenta al abrirla
    pt.fail(err?.message || 'No se pudo reconocer el texto', 'OCR');
  } finally {
    lock?.release?.().catch(() => {});
    releasePool();
  }
  return ok;
}

/**
 * Ventana para reconocer el texto dibujado: este plano o todos los PDF del proyecto que aún no se hicieron.
 * `onFinish(planos)` al terminar (cada plano terminado avisa con el evento `obraplan:ocr`).
 */
export async function ocrDialog(ctx, sheet = null, { onFinish = () => {} } = {}) {
  const pdfs = ctx.sheets.filter(hasText);
  const pending = [];
  for (const s of pdfs) if (!(await ocrDone(s))) pending.push(s);
  const thisDone = sheet ? await ocrDone(sheet) : false;
  const options = [
    sheet && { id: 'one', label: thisDone ? 'Volver a reconocer este plano' : 'Solo este plano', hint: 'Unos segundos o pocos minutos, según el tamaño.' },
    pending.length && { id: 'all', label: `Todos los planos PDF sin reconocer (${pending.length})`, hint: 'Puede tardar varios minutos. Si cierras la app, continúa al volver a abrirla.' },
    // Ya reconocidos todos (nº 151): antes solo salía «ya está reconocido» y no había forma de repetirlo
    !sheet && !pending.length && pdfs.length && { id: 'redo', label: `Volver a reconocer todos los planos PDF (${pdfs.length})`, hint: 'Ya se reconocieron. Repítelo si falta algún texto. Puede tardar varios minutos.' },
  ].filter(Boolean);
  if (!options.length) {
    toast('No hay planos PDF en este proyecto.', 'info', { important: true });
    return;
  }
  modal({
    title: 'Reconocer texto dibujado (OCR)',
    body: `
      <p>Algunos programas (p. ej. AutoCAD con fuentes <strong>SHX</strong>) guardan los rótulos del PDF como <strong>líneas</strong>: se ven,
        pero no se pueden buscar. El OCR los lee en el teléfono para poder buscarlos y para que salgan en las
        <strong>citas a otros planos</strong>.</p>
      <div class="ocr-options">
        ${options.map((o, i) => `<label class="ocr-option"><input type="radio" name="scope" value="${o.id}" ${i === 0 ? 'checked' : ''} />
          <span><strong>${esc(o.label)}</strong><small class="muted">${esc(o.hint)}</small></span></label>`).join('')}
      </div>
      <p class="muted small">Revisa lo importante: el OCR puede confundir algún símbolo (p. ej. «Ø150» → «9150»). Si puedes, pide los PDF
        exportados con <strong>PDFSHX = 1</strong> en AutoCAD: así el texto sale perfecto sin OCR.</p>`,
    submitLabel: 'Reconocer',
    onSubmit: (v) => {
      const list = v.scope === 'all' ? pending : v.scope === 'redo' ? pdfs : [sheet];
      queueOcr(list, { force: v.scope !== 'all' }).then((n) => n && onFinish(n)).catch(logError('OCR de planos'));
    },
  });
}
