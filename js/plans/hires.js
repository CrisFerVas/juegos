// Capa de alta resolución para planos PDF.
// Al acercar el zoom, la zona visible se redibuja desde el PDF vectorial original a la resolución
// real de la pantalla, de modo que líneas y textos se ven nítidos a cualquier ampliación.
// Mientras tanto (o sin conexión, si el lector de PDF no está disponible) se ve la imagen base.

import { openPdf } from '../media/media.js';
import { fileBlob } from '../core/db.js';
import { perfLevel, whenCalm } from '../core/perf.js';
import { listenWhile, onGone } from '../core/ui.js';

const MAX_CANVAS_PIXELS = 16_000_000; // límite de lienzo en navegadores móviles
// Según la potencia del dispositivo (nº 260): con el margen de alrededor, no más de estos píxeles; y cuánto
// se espera sin tocar la pantalla para dibujar. Con el plano quieto la resolución es siempre la de la pantalla.
const MARGIN_PIXELS = [8_000_000, 5_000_000, 3_500_000];
const REST_MS = [120, 250, 350];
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
    return openPdf(blob, { offThread: true });
  })();
  e = { promise, users: 0, holders: new Set() };
  promise.catch(() => docs.get(fileId) === e && docs.delete(fileId));
  docs.set(fileId, e);
  prune();
  return e;
}

/** Cierra los documentos más antiguos que nadie usa hasta quedar en `MAX_OPEN` (los que se usan se quedan aunque haya más). */
function prune() {
  // Primero, en todos: con pocos PDF abiertos, las capas cerradas se quedaban apuntadas y con ellas su visor entero (nº 266)
  for (const e of docs.values()) for (const alive of [...e.holders]) if (!alive()) e.holders.delete(alive);
  for (const [id, e] of docs) {
    if (docs.size <= MAX_OPEN) break;
    if (e.users || e.holders.size) continue;
    docs.delete(id);
    e.promise.then((d) => d.loadingTask.destroy()).catch(() => {});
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

// ---------- Dibujar solo lo que se ve (nº 257) ----------
// Un plano de climatización son cientos de miles de trazos y antes se repasaban todos en cada ampliación, aunque en pantalla
// hubiera un rincón: varios segundos en el teléfono. Una sola vez, en segundo plano, se anota qué parte de la hoja ocupa cada
// trazo (`recordedBBoxes` de pdf.js) y después solo se dibujan los de la zona visible.
const maps = new WeakMap(); // página → promesa
export function mapPage(page) {
  if (page.recordedBBoxes) return Promise.resolve();
  let p = maps.get(page);
  if (!p) {
    const vp1 = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 1000 / Math.max(vp1.width, vp1.height) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    p = page.render({ canvas, viewport, recordOperations: true }).promise
      .catch(() => {}) // sin mapa se dibuja la hoja entera, como antes
      .finally(() => {
        canvas.width = canvas.height = 0;
        maps.delete(page);
      });
    maps.set(page, p);
  }
  return p;
}
/** Filtro para `page.render`: solo lo que toca la zona [x0, y0, x1, y1] (0-1 de la hoja). undefined si aún no hay mapa. */
export function regionFilter(page, x0, y0, x1, y1) {
  const b = page.recordedBBoxes;
  if (!b) return undefined;
  const e = 1 / 256; // margen para los trazos finos del borde
  return (i) => !b.isEmpty(i) && b.minX(i) <= x1 + e && b.maxX(i) >= x0 - e && b.minY(i) <= y1 + e && b.maxY(i) >= y0 - e;
}

/**
 * @param sheet     plano (necesita pdfFileId, pdfPage, width)
 * @param stage     elemento transformado que contiene la imagen base y los pines
 * @param container área visible del visor
 * @param getState  () => ({ scale, tx, ty }) transformación actual del stage
 * @param baseScale () => resolución del fondo (1 = imagen completa); isMoving: () => hay dedos encima; onSharp: al mostrar un dibujo nítido
 */
export function createPdfLayer({ sheet, stage, container, getState, baseScale = () => 1, isMoving = () => false, onSharp }) {
  const noop = { schedule() {}, setEnabled() {}, canSharpen: () => false, ready: Promise.resolve(false) };
  if (!sheet.pdfFileId) return noop;

  let page = null;
  let task = null;
  let drawing = false;
  let timer = null;
  let current = null; // lienzo mostrado
  let shown = null; // zona y resolución que cubre: { x0, y0, x1, y1, k }
  let generation = 0;
  let enabled = true;
  let retries = 0;
  // El documento sigue abierto mientras la capa esté en la página (o recién creada, antes de colocarse)
  const born = Date.now();
  const alive = () => stage.isConnected || Date.now() - born < 5000;
  onGone(stage, () => setTimeout(prune, 5000));

  const load = () => holdDoc(sheet.pdfFileId, alive)
    .then((doc) => doc.getPage(sheet.pdfPage || 1))
    .then((p) => {
      page = p;
      whenCalm(400, 15000).then(() => mapPage(p)).then(() => schedule(0)); // listo antes de que se amplíe
      return true;
    })
    .catch(() => false);
  // Un instante después: leer el PDF a la vez que se abre el plano lo retrasaba, y no hace falta hasta ampliar (nº 256)
  const ready = new Promise((r) => setTimeout(() => whenCalm(300, 15000).then(() => r(stage.isConnected ? load() : false)), 300));

  // El dibujo exacto espera a que nadie toque la pantalla y se corta en cuanto se vuelve a tocar: calcularlo durante el gesto (o
  // justo antes del siguiente) quitaba fotogramas en los teléfonos justos; mientras tanto se ven los cuadros de tiles.js (nº 262)
  function schedule(delay = REST_MS[perfLevel()]) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (isMoving()) return schedule();
      render().catch(() => {});
    }, delay);
  }
  container.addEventListener('pointerdown', () => {
    if (!task && !drawing) return;
    task?.cancel();
    generation++;
    schedule();
  }, true);
  // El sistema vació la memoria gráfica (nº 264): el dibujo ya no está
  listenWhile(container, window, 'obraplan:gpu', () => {
    task?.cancel();
    generation++;
    clear();
    schedule();
  });
  const canSharpen = () => enabled && !!page?.recordedBBoxes;

  function clear() {
    current?.remove();
    current = shown = null;
  }

  /** Cambia el lienzo nítido sin huecos: el nuevo aparece encima y el anterior no se quita hasta que lo tapa del todo. */
  function swap(canvas, area) {
    const old = current, sharper = !shown || area.k > shown.k * 1.1;
    stage.insertBefore(canvas, stage.querySelector('.markups, .pins')); // debajo de las anotaciones y los pines
    current = canvas;
    shown = area;
    if (!sharper || perfLevel() || matchMedia('(prefers-reduced-motion: reduce)').matches) return old?.remove();
    const drop = () => old?.remove();
    canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: 'ease-out' }).finished.then(drop, drop);
  }

  async function render() {
    if (!enabled || !page || !stage.isConnected) return;
    const { scale, tx, ty } = getState();
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    // Sólo merece la pena cuando la pantalla muestra más detalle que la imagen base.
    if (scale * dpr <= baseScale() * 1.05) {
      task?.cancel();
      clear();
      return;
    }
    const W = sheet.width;
    const H = sheet.height;
    const rect = container.getBoundingClientRect();
    // Zona visible del plano, en coordenadas del stage (píxeles de la imagen base)
    let x0 = Math.max(0, -tx / scale);
    let y0 = Math.max(0, -ty / scale);
    let x1 = Math.min(W, (rect.width - tx) / scale);
    let y1 = Math.min(H, (rect.height - ty) / scale);
    if (x1 <= x0 || y1 <= y0) return clear();
    // Ya está nítida (se movió un poco dentro de lo dibujado): nada que hacer.
    if (shown && Math.abs(shown.k / (scale * dpr) - 1) < 0.02 && shown.x0 <= x0 && shown.y0 <= y0 && shown.x1 >= x1 && shown.y1 >= y1) {
      task?.cancel();
      generation++;
      return;
    }
    // Un margen alrededor de lo visible: al mover el plano un poco sigue nítido sin esperar
    const spare = Math.min(1, MARGIN_PIXELS[perfLevel()] / ((x1 - x0) * (y1 - y0) * scale * dpr * scale * dpr) - 1);
    if (spare > 0) {
      const m = (Math.sqrt(1 + spare) - 1) / 2;
      const mx = (x1 - x0) * m, my = (y1 - y0) * m;
      x0 = Math.max(0, x0 - mx);
      y0 = Math.max(0, y0 - my);
      x1 = Math.min(W, x1 + mx);
      y1 = Math.min(H, y1 + my);
    }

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
    drawing = true;
    try {
      await mapPage(page); // si se amplía nada más abrir: esperar al mapa y dibujar solo la zona es más rápido que la hoja entera
      if (gen !== generation || !page) return;
      task = page.render({
        canvas,
        viewport,
        transform: [1, 0, 0, 1, -x0 * k, -y0 * k],
        operationsFilter: regionFilter(page, x0 / W, y0 / H, x1 / W, y1 / H),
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
    } finally {
      if (gen === generation) {
        drawing = false;
        task = null;
      }
    }
    retries = 0;
    if (gen !== generation || !stage.isConnected) return;
    swap(canvas, { x0, y0, x1, y1, k });
    onSharp?.();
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

  return { schedule, ready, setEnabled, canSharpen };
}
