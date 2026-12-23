// Vistas ligeras de los planos para pasar de uno a otro sin tirones (nº 243). Cada una es un lienzo del tamaño exacto en que
// se verá el plano en pantalla (unos 3 MB en vez de los 64 MB de la imagen completa), preparado antes de que haga falta.
import { fileBlob } from '../core/db.js';

const KEEP = 6; // planos con la vista preparada a la vez
const cache = new Map(); // `fileId:ancho` → { canvas, promise }

let worker = null;
let jobId = 0;
const jobs = new Map();
function shrink(blob, width, height) {
  if (!worker) {
    worker = new Worker(new URL('./previewworker.js', import.meta.url));
    worker.onmessage = ({ data }) => {
      const job = jobs.get(data.id);
      jobs.delete(data.id);
      if (data.bitmap) job?.resolve(data.bitmap);
      else job?.reject(new Error(data.error));
    };
    worker.onerror = () => {
      for (const job of jobs.values()) job.reject(new Error('No se pudo preparar la vista del plano'));
      jobs.clear();
    };
  }
  return new Promise((resolve, reject) => {
    jobs.set(++jobId, { resolve, reject });
    worker.postMessage({ id: jobId, blob, width, height });
  });
}

let queue = Promise.resolve(); // de una en una: cada imagen completa ocupa mucha memoria mientras se reduce

/** Tamaño y posición del plano entero en un visor de `cw`×`ch`, igual que `fit()` (95 %, centrado). */
export function fitBox(sheet, cw, ch) {
  const k = Math.min(cw / sheet.width, ch / sheet.height) * 0.95;
  const width = sheet.width * k, height = sheet.height * k;
  return { k, width, height, left: (cw - width) / 2, top: (ch - height) / 2 };
}

/** Lienzo con el plano a tamaño de pantalla: { canvas (null hasta estar listo), promise }. */
export function sheetPreview(sheet, cw, ch) {
  const box = fitBox(sheet, cw, ch);
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const width = Math.max(1, Math.round(Math.min(sheet.width, box.width * dpr)));
  const height = Math.max(1, Math.round((width * sheet.height) / sheet.width));
  const key = `${sheet.fileId}:${width}`;
  let e = cache.get(key);
  if (e) {
    cache.delete(key); // al final: la más reciente
    cache.set(key, e);
    return e;
  }
  e = { canvas: null };
  cache.set(key, e);
  e.promise = queue = queue.then(async () => {
    if (cache.get(key) !== e) return null; // ya no hace falta
    const blob = await fileBlob(sheet.fileId);
    if (!blob) throw new Error('Imagen no disponible');
    const bitmap = await shrink(blob, width, height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('bitmaprenderer').transferFromImageBitmap(bitmap);
    e.canvas = canvas;
    return canvas;
  }).catch(() => {
    if (cache.get(key) === e) cache.delete(key); // sin vista ligera se usa la miniatura
    return null;
  });
  for (const [k, old] of cache) {
    if (cache.size <= KEEP) break;
    if (old === e || old.canvas?.isConnected) continue;
    cache.delete(k);
    if (old.canvas) old.canvas.width = old.canvas.height = 0; // libera la memoria ya
  }
  return e;
}

// ---------- Llegada de un plano al visor ----------
let arriving = null; // { sheetId, canvas, ghost }: lo que se veía en el carrusel y pasa tal cual al visor nuevo
export const setArrival = (a) => (arriving = a);

/**
 * Coloca en el visor nuevo lo mismo que ya se veía en el carrusel, y no lo quita hasta que lo suyo está listo: la imagen completa
 * se descodifica debajo cuando el usuario ya no se mueve, y las anotaciones y pines se cambian todos a la vez.
 */
export function mountArrival(sheet, stage, isMoving) {
  const a = arriving?.sheetId === sheet.id ? arriving : null;
  arriving = null;
  const img = stage.querySelector('img');
  const cover = a?.canvas || null;
  let revealed = !cover;
  const reveal = (delay = 250) => {
    if (revealed) return;
    revealed = true;
    stage.classList.remove('covered');
    img.decode().catch(() => {}).then(() => setTimeout(() => cover.parentNode === stage && cover.remove(), delay));
  };
  if (cover) {
    cover.className = 'sheet-cover';
    img.after(cover);
    stage.classList.add('covered');
    const calm = () => {
      if (!stage.isConnected || revealed) return;
      if (isMoving()) setTimeout(calm, 300);
      else reveal();
    };
    setTimeout(calm, 600);
  }
  if (a?.ghost) {
    a.ghost.removeAttribute('style');
    stage.append(a.ghost);
    stage.classList.add('arriving');
  }
  return {
    /** Se va a ampliar: hace falta la imagen completa. */
    zoomed: () => reveal(60),
    /** Las anotaciones y los pines propios ya están pintados. */
    ready() {
      a?.ghost?.remove();
      stage.classList.remove('arriving');
    },
  };
}
