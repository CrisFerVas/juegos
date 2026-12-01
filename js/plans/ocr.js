// Reconocer el texto dibujado en los planos (OCR, nº 142-143). AutoCAD exporta los textos con fuentes SHX como líneas: se ven,
// pero el PDF no los tiene como texto y no se pueden buscar. Aquí se dibuja la página con pdf.js por franjas y cada trozo de
// 2048 px se lee, en horizontal y girado 90° (rótulos verticales), con varios lectores Tesseract en paralelo (español, va con
// la app en vendor/tesseract: funciona sin conexión). El resultado se guarda aparte del texto del PDF (`plantext.js` ›
// `ocrKeyOf`) y desde ese momento la búsqueda, las citas a otros planos, los equipos y el cajetín lo usan como cualquier texto.
// Todo ocurre en el teléfono; el plano no sale del dispositivo.

import { db } from '../core/db.js';
import { esc, modal, toast, progressToast, logError } from '../core/ui.js';
import { openDoc } from './hires.js';
import { hasText, ocrKeyOf, forgetTextMemo, fold } from './plantext.js';

const BASE = new URL('../../vendor/tesseract/', import.meta.url).href;
const TILE = 2048;
const OVERLAP = 384; // un rótulo cortado por el borde de un trozo sale entero en el de al lado
const MIN_CONF = 60;

// ---------- Motor ----------
/**
 * Lectores en paralelo: Tesseract no usa la tarjeta gráfica (y WebGPU no existe en muchos Android), pero cada lector va en su
 * propio hilo, así que varios a la vez aprovechan los núcleos del procesador. Se deja un núcleo para la pantalla y el dibujo
 * del plano, y cada lector ocupa memoria (~60-100 MB): con poca memoria, menos lectores.
 */
export function ocrThreads() {
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 4;
  const byMem = mem >= 6 ? 4 : mem >= 4 ? 3 : mem >= 2 ? 2 : 1;
  return Math.max(1, Math.min(4, cores - 1, byMem));
}

let poolPromise = null;
/** { scheduler, size }: varios lectores repartiéndose los trozos. */
function getPool() {
  if (!poolPromise) {
    poolPromise = (async () => {
      let Tesseract;
      try {
        // El idioma se comprueba antes: si la librería no lo consigue descargar, lanza el error por su cuenta (fuera de esta
        // promesa) y saldría «Algo ha fallado». La segunda descarga sale de la caché del service worker.
        const lang = await fetch(`${BASE}lang/spa.traineddata.gz`);
        if (!lang.ok) throw new Error(`Idioma del OCR: ${lang.status}`);
        await lang.arrayBuffer();
        ({ default: Tesseract } = await import(`${BASE}tesseract.esm.min.js`));
      } catch (err) {
        // Sin conexión la primera vez, o un alojamiento que no sirve el idioma (la vista previa de Claude no sirve .gz):
        // no es un fallo de la app, se explica y no se apunta en el registro de errores.
        const preview = /claudeusercontent|claude\.ai/.test(location.hostname);
        throw Object.assign(new Error(preview
          ? 'El lector de texto no está disponible en la vista previa de Claude. Ábrelo desde la app (GitHub Pages).'
          : 'No se pudo cargar el lector de texto. La primera vez necesita conexión para guardarlo en el teléfono.'), { ocrLoad: true, cause: err });
      }
      const make = async () => {
        const w = await Tesseract.createWorker('spa', 1, {
          workerPath: `${BASE}worker.min.js`, corePath: `${BASE}core`, langPath: `${BASE}lang`,
          gzip: true, cacheMethod: 'none', workerBlobURL: false,
        });
        // Texto disperso: rótulos sueltos entre las líneas del dibujo, sin párrafos
        await w.setParameters({ tessedit_pageseg_mode: '11', preserve_interword_spaces: '1' });
        return w;
      };
      const scheduler = Tesseract.createScheduler();
      const size = ocrThreads();
      // El primero se espera (si falla, falla todo); los demás se suman según van estando listos y los que fallen
      // (p. ej. por memoria) simplemente no se usan
      scheduler.addWorker(await make());
      await Promise.all(Array.from({ length: size - 1 }, () => make().then((w) => scheduler.addWorker(w)).catch(() => {})));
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
function useful(text, conf) {
  const s = text.replace(/\s+/g, ' ').trim();
  if (conf < MIN_CONF) return '';
  const alnum = (s.match(new RegExp(`[0-9${LETTER}]`, 'g')) || []).length;
  if (alnum < 3 || alnum / s.length < 0.5) return '';
  const code = s.split(' ').some((t) => /\d/.test(t) && (t.match(new RegExp(`[0-9${LETTER}]`, 'g')) || []).length >= 2);
  return code || WORD4.test(s) ? s : '';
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
export async function ocrSheet(sheet, { onProgress = () => {}, isCancelled = () => false } = {}) {
  const page = await (await openDoc(sheet.pdfFileId)).getPage(sheet.pdfPage || 1);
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
    await page.render({ canvasContext: g, viewport: page.getViewport({ scale, offsetX: -st.x, offsetY: -st.y }) }).promise;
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
  let next = render(strips[0]);
  for (let i = 0; i < strips.length; i++) {
    const canvas = await next;
    if (isCancelled()) return null;
    next = i + 1 < strips.length ? render(strips[i + 1]) : null; // se dibuja la siguiente mientras se lee esta
    await read(strips[i], canvas);
    canvas.width = canvas.height = 0;
    if (isCancelled()) {
      await next?.catch(() => {});
      return null;
    }
  }
  return out.map(({ s, b }) => ({ s, b, ocr: 1 }));
}

/** ¿Se reconoció ya el texto de este plano? */
export const ocrDone = async (sheet) => hasText(sheet) && !!(await db.metaGet(ocrKeyOf(sheet)).catch(() => null));

/** Guarda el texto reconocido de un plano y hace que el índice lo incluya. */
async function saveOcr(sheet, items) {
  await db.metaSet(ocrKeyOf(sheet), { at: Date.now(), items });
  forgetTextMemo(sheet);
}

// ---------- Trabajo en segundo plano ----------
let running = null; // { cancel }

/**
 * Reconoce el texto de varios planos, de uno en uno, con un aviso de progreso que se puede cancelar.
 * `onSheetDone(sheet)` se llama al terminar cada plano. Devuelve el número de planos reconocidos.
 */
export async function runOcr(sheets, { onSheetDone = () => {} } = {}) {
  if (running) {
    toast('Ya se está reconociendo el texto de otros planos. Espera a que termine.', 'warn');
    return 0;
  }
  let cancelled = false;
  running = { cancel: () => (cancelled = true) };
  const threads = ocrThreads();
  const pt = progressToast('Reconociendo texto (OCR)', `Preparando ${threads > 1 ? `${threads} lectores en paralelo` : 'el lector'}…`,
    { action: { label: 'Cancelar', run: () => (cancelled = true) } });
  const lock = await navigator.wakeLock?.request('screen').catch(() => null);
  let ok = 0, found = 0;
  try {
    for (const [i, sheet] of sheets.entries()) {
      if (cancelled) break;
      const name = sheet.docId ? `${sheet.docName} · pág. ${sheet.docPage}` : sheet.name;
      const items = await ocrSheet(sheet, {
        isCancelled: () => cancelled,
        onProgress: (d, t) => pt.update(`${sheets.length > 1 ? `Plano ${i + 1} de ${sheets.length} · ` : ''}${name} · ${t ? Math.round((d / t) * 100) : 0} %`,
          (i + (t ? d / t : 0)) / sheets.length),
      });
      if (!items) break;
      await saveOcr(sheet, items);
      ok++;
      found += items.length;
      onSheetDone(sheet);
    }
    if (cancelled) pt.fail(ok ? `Se reconocieron ${ok} de ${sheets.length} planos.` : 'No se reconoció ningún plano.', 'OCR cancelado');
    else pt.done(`${found} textos encontrados en ${ok} plano${ok === 1 ? '' : 's'}. Ya se pueden buscar.`, 'Texto reconocido');
  } catch (err) {
    if (!err?.ocrLoad) logError('OCR de planos')(err);
    pt.fail(err?.message || 'No se pudo reconocer el texto', 'OCR');
  } finally {
    running = null;
    lock?.release?.().catch(() => {});
    releasePool();
  }
  return ok;
}

/**
 * Ventana para reconocer el texto dibujado: este plano o todos los PDF del proyecto que aún no se hicieron.
 * `onSheetDone(sheet)` para refrescar lo que se ve (p. ej. el visor) y `onFinish(planos)` al terminar.
 */
export async function ocrDialog(ctx, sheet = null, { onSheetDone, onFinish = () => {} } = {}) {
  const pdfs = ctx.sheets.filter(hasText);
  const pending = [];
  for (const s of pdfs) if (!(await ocrDone(s))) pending.push(s);
  const thisDone = sheet ? await ocrDone(sheet) : false;
  const options = [
    sheet && { id: 'one', label: thisDone ? 'Volver a reconocer este plano' : 'Solo este plano', hint: 'Unos segundos o pocos minutos, según el tamaño.' },
    pending.length && { id: 'all', label: `Todos los planos PDF sin reconocer (${pending.length})`, hint: 'Puede tardar varios minutos: deja la app abierta.' },
  ].filter(Boolean);
  if (!options.length) {
    toast('El texto de todos los planos PDF ya está reconocido.', 'info', { important: true });
    return;
  }
  modal({
    title: 'Reconocer texto dibujado (OCR)',
    body: `
      <p>Algunos programas (p. ej. AutoCAD con fuentes <strong>SHX</strong>) guardan los rótulos del PDF como <strong>líneas</strong>: se ven,
        pero no se pueden buscar. El OCR los lee en el teléfono para poder buscarlos y para que salgan en <strong>Equipos</strong> y en las
        <strong>citas a otros planos</strong>.</p>
      <div class="ocr-options">
        ${options.map((o, i) => `<label class="ocr-option"><input type="radio" name="scope" value="${o.id}" ${i === 0 ? 'checked' : ''} />
          <span><strong>${esc(o.label)}</strong><small class="muted">${esc(o.hint)}</small></span></label>`).join('')}
      </div>
      <p class="muted small">Revisa lo importante: el OCR puede confundir algún símbolo (p. ej. «Ø150» → «9150»). Si puedes, pide los PDF
        exportados con <strong>PDFSHX = 1</strong> en AutoCAD: así el texto sale perfecto sin OCR.</p>`,
    submitLabel: 'Reconocer',
    onSubmit: (v) => {
      const list = v.scope === 'all' ? pending : [sheet];
      runOcr(list, { onSheetDone }).then((n) => n && onFinish(n)).catch(logError('OCR de planos'));
    },
  });
}
