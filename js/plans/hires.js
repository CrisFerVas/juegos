// Capa de alta resolución para planos PDF.
// Al acercar el zoom, la zona visible se redibuja desde el PDF vectorial original a la resolución
// real de la pantalla, de modo que líneas y textos se ven nítidos a cualquier ampliación.
// Mientras tanto (o sin conexión, si el lector de PDF no está disponible) se ve la imagen base.

import { openPdf } from '../media/media.js';
import { db, fileBlob, mapKey } from '../core/db.js';
import { perfLevel, whenCalm } from '../core/perf.js';
import { listenWhile, onGone } from '../core/ui.js';
import { recordMap, boxFilter } from './pdfregion.js';

const MAX_CANVAS_PIXELS = 16_000_000; // límite de lienzo en navegadores móviles
// Según la potencia del dispositivo (nº 260): con el margen de alrededor, no más de estos píxeles; y cuánto
// se espera sin tocar la pantalla para dibujar. Con el plano quieto la resolución es siempre la de la pantalla.
const MARGIN_PIXELS = [8_000_000, 5_000_000, 3_500_000];
const REST_MS = [60, 120, 200];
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

// ---------- Dibujar solo lo que se ve (nº 257, pdfregion.js) ----------
const maps = new WeakMap(); // página → promesa
export function mapPage(page) {
  if (page.recordedBBoxes) return Promise.resolve();
  let p = maps.get(page);
  if (!p) {
    const canvas = document.createElement('canvas');
    p = recordMap(page, (width, height) => Object.assign(canvas, { width, height })).promise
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
export const regionFilter = (page, x0, y0, x1, y1) => boxFilter(page.recordedBBoxes?.buffer, x0, y0, x1, y1);

// ---------- Quién dibuja ----------
// Un «pintor» deja el plano listo (`ready`) y dibuja zonas: `paint({ k, x, y, w, h, zone })` → { promise: lienzo, cancel }.
// El normal es un hilo propio (sharpworker.js, nº 268); si el navegador no puede con él, se dibuja desde la página como antes.

let worker = null; // null: sin crear · false: aquí no funciona
let lastReq = 0;
const asked = new Map(); // petición → { resolve, reject }
function ask(msg) {
  if (worker === null) {
    const broken = () => {
      worker?.terminate?.();
      worker = false;
      for (const a of asked.values()) a.reject(new Error('sin hilo de dibujo'));
      asked.clear();
    };
    worker = new Worker(new URL('./sharpworker.js', import.meta.url), { type: 'module' });
    worker.onerror = broken;
    worker.onmessage = ({ data }) => {
      if (data.fatal) return broken();
      const a = asked.get(data.req);
      asked.delete(data.req);
      if (data.error) a?.reject(Object.assign(new Error(data.error), { name: data.cancelled ? 'RenderingCancelledException' : 'Error' }));
      else if (a) a.resolve(data);
      else data.bitmap?.close();
    };
  }
  const req = ++lastReq;
  return { req, promise: new Promise((resolve, reject) => {
    if (!worker) return reject(new Error('sin hilo de dibujo'));
    asked.set(req, { resolve, reject });
    worker.postMessage({ ...msg, req });
  }) };
}

/** Tiempos del último plano (⚙ › Diagnóstico): ms hasta poder dibujarlo, de dónde salió su mapa y ms del último dibujo. */
export const sharpTimes = { ready: 0, map: '', draw: 0 };

async function threadPainter(sheet, stage) {
  const id = sheet.pdfFileId, page = sheet.pdfPage || 1, key = mapKey(id, page);
  const [blob, map] = await Promise.all([fileBlob(id), db.metaGet(key).catch(() => null)]);
  if (!blob) throw new Error('PDF no disponible');
  // Si se sale del plano antes de tenerlo leído, se deja: al pasar varios seguidos, el último no espera a los demás
  const opening = ask({ id, page, blob, map });
  let read = false;
  onGone(stage, () => read || (worker && worker.postMessage({ cancel: opening.req })));
  const r = await opening.promise.finally(() => (read = true));
  if (r.save) db.metaSet(key, r.save).catch(() => {}); // sin sitio: se volverá a hacer
  sharpTimes.map = r.map;
  return {
    width: r.width,
    paint(zone) {
      const { req, promise } = ask({ id, page, ...zone });
      return {
        cancel: () => worker && worker.postMessage({ cancel: req }),
        promise: promise.then(({ bitmap }) => {
          const canvas = document.createElement('canvas');
          canvas.width = zone.w;
          canvas.height = zone.h;
          canvas.getContext('bitmaprenderer').transferFromImageBitmap(bitmap);
          return canvas;
        }),
      };
    },
  };
}

async function pagePainter(sheet, alive) {
  const page = await (await holdDoc(sheet.pdfFileId, alive)).getPage(sheet.pdfPage || 1);
  await whenCalm(400, 15000);
  await mapPage(page);
  sharpTimes.map = 'en la página';
  return {
    width: page.getViewport({ scale: 1 }).width,
    paint({ k, x, y, w, h, zone }) {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const task = page.render({ canvas, viewport: page.getViewport({ scale: k }), transform: [1, 0, 0, 1, -x, -y], operationsFilter: regionFilter(page, ...zone) });
      return { cancel: () => task.cancel(), promise: task.promise.then(() => canvas) };
    },
  };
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

  let painter = null;
  let task = null;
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

  const load = async () => {
    try {
      const p = await threadPainter(sheet, stage).catch(() => stage.isConnected && pagePainter(sheet, alive));
      if (!p || !stage.isConnected) return false;
      painter = p;
      sharpTimes.ready = Date.now() - born;
      schedule(0);
      return true;
    } catch {
      return false; // PDF ilegible: se queda la imagen
    }
  };
  // Enseguida y sin esperar a que se suelte la pantalla: se lee en otro hilo (nº 268). Solo el nivel mínimo, con pocos núcleos, espera
  // un momento de calma. El retraso deja que el plano se pinte antes (y que al pasar varios planos seguidos no se lean todos)
  const ready = new Promise((r) => setTimeout(async () => {
    if (perfLevel() === 2) await whenCalm(300, 3000);
    r(stage.isConnected ? load() : false);
  }, 150));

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
    if (!task) return;
    task.cancel();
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
  const canSharpen = () => enabled && !!painter;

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
    if (!enabled || !painter || !stage.isConnected) return;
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

    const w = Math.ceil((x1 - x0) * k), h = Math.ceil((y1 - y0) * k);
    task?.cancel();
    const gen = ++generation;
    const from = performance.now();
    let canvas;
    try {
      task = painter.paint({ k: (W / painter.width) * k, x: x0 * k, y: y0 * k, w, h, zone: [x0 / W, y0 / H, x1 / W, y1 / H] });
      canvas = await task.promise;
    } catch (err) {
      if (err?.name === 'RenderingCancelledException') return; // cancelado por un nuevo zoom/desplazamiento
      // El documento se cerró (se han abierto otros después): se vuelve a abrir una vez y se redibuja; mientras, se ve la imagen base
      if (gen === generation && retries++ < 1 && stage.isConnected) {
        painter = null;
        load();
      }
      return;
    } finally {
      if (gen === generation) task = null;
    }
    sharpTimes.draw = Math.round(performance.now() - from);
    retries = 0;
    if (gen !== generation || !stage.isConnected) return;
    canvas.className = 'hires';
    Object.assign(canvas.style, { left: `${x0}px`, top: `${y0}px`, width: `${w / k}px`, height: `${h / k}px` });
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
