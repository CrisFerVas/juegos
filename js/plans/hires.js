// Capa de alta resolución para planos PDF.
// Al acercar el zoom, la zona visible se redibuja desde el PDF vectorial original a la resolución
// real de la pantalla, de modo que líneas y textos se ven nítidos a cualquier ampliación.
// Mientras tanto (o sin conexión, si el lector de PDF no está disponible) se ve la imagen base.

import { loadPdfJs } from '../media/media.js';
import { fileBlob } from '../core/db.js';

const MAX_CANVAS_PIXELS = 16_000_000; // límite de lienzo en navegadores móviles
// Documentos PDF abiertos (caché pequeña, nº 206). Un documento que se está usando no se cierra nunca: antes, con muchos
// planos, la lectura del texto en segundo plano abría otros PDF y cerraba el del plano a la vista en plena nitidez
// («Cannot read properties of null (reading 'sendWithPromise')»). `users` = trabajos en curso (`withDoc`); `holders` = capas
// que lo necesitan mientras sigan en pantalla (`holdDoc`).
const MAX_OPEN = 3;
const docs = new Map(); // fileId -> { promise, users, holders: Set<() => boolean> }

function entry(fileId) {
  let e = docs.get(fileId);
  if (e) {
    docs.delete(fileId); // al final: el más reciente
    docs.set(fileId, e);
    return e;
  }
  const promise = (async () => {
    const blob = await fileBlob(fileId);
    if (!blob) throw new Error('PDF no disponible');
    const pdfjs = await loadPdfJs();
    return pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
  })();
  e = { promise, users: 0, holders: new Set() };
  promise.catch(() => docs.get(fileId) === e && docs.delete(fileId));
  docs.set(fileId, e);
  prune();
  return e;
}

/** Cierra los documentos más antiguos que nadie usa hasta quedar en `MAX_OPEN` (los que se usan se quedan aunque haya más). */
function prune() {
  for (const [id, e] of docs) {
    if (docs.size <= MAX_OPEN) break;
    for (const alive of [...e.holders]) if (!alive()) e.holders.delete(alive);
    if (e.users || e.holders.size) continue;
    docs.delete(id);
    e.promise.then((d) => d.destroy()).catch(() => {});
  }
}

/** Usa un documento PDF sin que se cierre mientras dura `fn(doc)`. */
export async function withDoc(fileId, fn) {
  const e = entry(fileId);
  e.users++;
  try {
    return await fn(await e.promise);
  } finally {
    e.users--;
    prune();
  }
}

/** Mantiene abierto un documento mientras `alive()` sea verdadero (p. ej. mientras su capa siga en la página). */
function holdDoc(fileId, alive) {
  const e = entry(fileId);
  e.holders.add(alive);
  return e.promise;
}

/** Ancho real del papel en mm de un plano PDF (para planos subidos antes de guardarse este dato). */
export async function pdfPageWidthMm(sheet) {
  if (sheet.pageWidthMm) return sheet.pageWidthMm;
  if (!sheet.pdfFileId) return null;
  try {
    return await withDoc(sheet.pdfFileId, async (doc) => {
      const page = await doc.getPage(sheet.pdfPage || 1);
      return Math.round((page.getViewport({ scale: 1 }).width / 72) * 25.4 * 10) / 10;
    });
  } catch {
    return null;
  }
}

/**
 * @param sheet     plano (necesita pdfFileId, pdfPage, width)
 * @param stage     elemento transformado que contiene la imagen base y los pines
 * @param container área visible del visor
 * @param getState  () => ({ scale, tx, ty }) transformación actual del stage
 */
export function createPdfLayer({ sheet, stage, container, getState }) {
  const noop = { schedule() {}, setEnabled() {}, ready: Promise.resolve(false) };
  if (!sheet.pdfFileId) return noop;

  let page = null;
  let task = null;
  let timer = null;
  let current = null; // lienzo mostrado
  let generation = 0;
  let enabled = true;
  let retries = 0;
  // El documento sigue abierto mientras la capa esté en la página (o recién creada, antes de colocarse)
  const born = Date.now();
  const alive = () => stage.isConnected || Date.now() - born < 5000;

  const load = () => holdDoc(sheet.pdfFileId, alive)
    .then((doc) => doc.getPage(sheet.pdfPage || 1))
    .then((p) => {
      page = p;
      schedule(0);
      return true;
    })
    .catch(() => false);
  // Un instante después: leer el PDF a la vez que se abre el plano lo retrasaba, y no hace falta hasta ampliar (nº 256)
  const ready = new Promise((r) => setTimeout(() => r(stage.isConnected ? load() : false), 300));

  function schedule(delay = 200) {
    clearTimeout(timer);
    timer = setTimeout(() => render().catch(() => {}), delay);
  }

  function clear() {
    current?.remove();
    current = null;
  }

  async function render() {
    if (!enabled || !page || !stage.isConnected) return;
    const { scale, tx, ty } = getState();
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    // Sólo merece la pena cuando la pantalla muestra más detalle que la imagen base.
    if (scale * dpr <= 1.05) {
      task?.cancel();
      clear();
      return;
    }
    const W = sheet.width;
    const H = sheet.height;
    const rect = container.getBoundingClientRect();
    // Zona visible del plano, en coordenadas del stage (píxeles de la imagen base)
    const x0 = Math.max(0, -tx / scale);
    const y0 = Math.max(0, -ty / scale);
    const x1 = Math.min(W, (rect.width - tx) / scale);
    const y1 = Math.min(H, (rect.height - ty) / scale);
    if (x1 <= x0 || y1 <= y0) return clear();

    let k = scale * dpr; // píxeles de lienzo por píxel de la imagen base
    const area = (x1 - x0) * (y1 - y0) * k * k;
    if (area > MAX_CANVAS_PIXELS) k *= Math.sqrt(MAX_CANVAS_PIXELS / area);

    const vp1 = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: (W / vp1.width) * k });
    const canvas = document.createElement('canvas');
    canvas.className = 'hires';
    canvas.width = Math.ceil((x1 - x0) * k);
    canvas.height = Math.ceil((y1 - y0) * k);
    Object.assign(canvas.style, { left: `${x0}px`, top: `${y0}px`, width: `${canvas.width / k}px`, height: `${canvas.height / k}px` });

    task?.cancel();
    const gen = ++generation;
    try {
      task = page.render({
        canvasContext: canvas.getContext('2d'),
        viewport,
        transform: [1, 0, 0, 1, -x0 * k, -y0 * k],
      });
      await task.promise;
    } catch (err) {
      if (err?.name === 'RenderingCancelledException') return; // cancelado por un nuevo zoom/desplazamiento
      // El documento se cerró (no debería pasar): se vuelve a abrir una vez y se redibuja; mientras, se ve la imagen base
      if (retries++ < 1 && stage.isConnected) {
        page = null;
        load();
      }
      return;
    }
    retries = 0;
    if (gen !== generation || !stage.isConnected) return;
    clear();
    current = canvas;
    // Debajo de las anotaciones y los pines
    stage.insertBefore(canvas, stage.querySelector('.markups, .pins'));
  }

  /** Se desactiva mientras se comparan versiones (la imagen de comparación va debajo). */
  function setEnabled(v) {
    enabled = v;
    if (!v) {
      task?.cancel();
      generation++;
      clear();
    } else schedule(0);
  }

  return { schedule, ready, setEnabled };
}
