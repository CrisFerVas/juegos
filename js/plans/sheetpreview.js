// Vistas ligeras de los planos para pasar de uno a otro sin tirones (nº 243). Cada una es un lienzo con lo justo
// para la pantalla (unos 4 MB en vez de los 64 MB de la imagen completa), preparado antes de que haga falta.
// Desde el nº 256 se guardan comprimidas en el almacén interno `meta` (`view:v1:<fileId>`, por dispositivo: ni se sincronizan ni van
// en las copias; se rehacen si faltan): al abrir un plano se ve al instante, sin esperar a descomprimir la imagen completa.
import { db, fileBlob, fileUrl, viewKey } from '../core/db.js';
import { logError } from '../core/errors.js';
import { whenCalm } from '../core/perf.js';
import { listenWhile, onGone } from '../core/ui.js';
import { createTiles } from './tiles.js';

const KEEP = 6; // planos con la vista preparada a la vez
const cache = new Map(); // `fileId:ancho` → { canvas, promise }

let worker = null;
let jobId = 0;
const jobs = new Map();
function shrink(fileId, blob, width, height) {
  if (!worker) {
    worker = new Worker(new URL('./previewworker.js', import.meta.url));
    worker.onmessage = ({ data }) => {
      const job = jobs.get(data.id);
      if (data.view) {
        jobs.delete(data.id);
        if (job) storeView(job.fileId, job.width, data.view);
        return;
      }
      if (data.error) jobs.delete(data.id);
      if (data.bitmap) job?.resolve(data.bitmap);
      else job?.reject(new Error(data.error));
    };
    worker.onerror = () => {
      for (const job of jobs.values()) job.reject(new Error('No se pudo preparar la vista del plano'));
      jobs.clear();
    };
  }
  return new Promise((resolve, reject) => {
    jobs.set(++jobId, { resolve, reject, fileId, width });
    worker.postMessage({ id: jobId, blob, width, height });
  });
}

// ---------- Vistas guardadas (nº 256) ----------
const VIEWS = 3; // por plano: la de vertical, la de horizontal (o dos tamaños de ventana en PC) y el fondo para ampliar (nº 258)
/** Vista guardada de un plano con ese ancho, o null. */
async function storedView(fileId, width) {
  const list = (await db.metaGet(viewKey(fileId)).catch(() => null)) || [];
  return list.find((v) => v.w === width)?.blob || null;
}
async function storeView(fileId, width, blob) {
  try {
    if (!(await db.get('files', fileId))) return; // borrado mientras se preparaba
    const old = ((await db.metaGet(viewKey(fileId))) || []).filter((v) => v.w !== width);
    await db.metaSet(viewKey(fileId), [{ w: width, blob }, ...old].slice(0, VIEWS));
  } catch {
    /* sin espacio: el plano se abre como siempre */
  }
}

// Ancho de la vista: la mitad, la cuarta parte… de la imagen completa, la menor que cubre la pantalla. Es la reducción que hace el
// navegador por dentro con la imagen, así que al cambiar una por otra no se nota (al tamaño exacto se veía más borrosa).
const viewWidth = (sheet, cw, ch) => {
  const need = fitBox(sheet, cw, ch).width * Math.min(window.devicePixelRatio || 1, 3);
  let width = sheet.width;
  while (width / 2 >= need) width /= 2;
  return Math.max(1, Math.round(width));
};
const viewHeight = (sheet, width) => Math.max(1, Math.round((width * sheet.height) / sheet.width));

// Tamaño del visor en este dispositivo, para preparar las vistas antes de abrirlo: el último, por ancho de ventana
const BOX_KEY = 'obraplan.viewerBox';
function viewerBox() {
  try {
    const box = JSON.parse(localStorage.getItem(BOX_KEY) || '{}')[window.innerWidth];
    if (box?.[0] > 0 && box[1] > 0) return box;
  } catch {
    /* sin almacenamiento */
  }
  return [window.innerWidth, Math.max(200, window.innerHeight - 110)];
}
function rememberBox(cw, ch) {
  try {
    const all = JSON.parse(localStorage.getItem(BOX_KEY) || '{}');
    if (String(all[window.innerWidth]) === String([cw, ch])) return;
    delete all[window.innerWidth];
    localStorage.setItem(BOX_KEY, JSON.stringify(Object.fromEntries([...Object.entries(all).slice(-5), [window.innerWidth, [cw, ch]]])));
  } catch {
    /* sin almacenamiento */
  }
}

// ---------- Memoria gráfica vaciada (nº 264) ----------
// Cuando a Android le falta memoria (o la app vuelve del fondo) puede vaciar la gráfica: los lienzos se quedan sin nada y el plano salía
// en blanco para siempre. Un lienzo testigo avisa, y cada capa vuelve a hacer los suyos (evento `obraplan:gpu`).
let witness = null;
function watchGpu() {
  if (witness) return;
  witness = document.createElement('canvas');
  witness.width = witness.height = 300; // los más pequeños no usan la gráfica y no se enterarían
  witness.getContext('2d').fillRect(0, 0, 300, 300);
  witness.addEventListener('contextlost', () => {
    cache.clear();
    window.dispatchEvent(new Event('obraplan:gpu'));
  });
  witness.addEventListener('contextrestored', () => witness.getContext('2d').fillRect(0, 0, 300, 300));
}

let warmTurn = 0;
/** Prepara en segundo plano, de una en una, las vistas que falten de estos planos (los recién subidos y los de antes del nº 256). */
export async function warmPreviews(sheets) {
  const turn = ++warmTurn;
  const [cw, ch] = viewerBox();
  for (const s of sheets) {
    await new Promise((r) => setTimeout(r, 250));
    await whenCalm();
    if (turn !== warmTurn) return; // otra lista más reciente
    if (!s.width || !s.fileId) continue;
    const width = viewWidth(s, cw, ch);
    if (await storedView(s.fileId, width)) continue;
    // Solo archivos que ya están en el dispositivo: en modo equipo no se descarga el proyecto entero por esto
    const job = queue.then(async () => {
      const blob = (await db.get('files', s.fileId))?.blob;
      if (blob) (await shrink(s.fileId, blob, width, viewHeight(s, width))).close();
    }).catch(() => {}); // imagen que no se puede leer: se verá el error al abrir el plano
    queue = job;
    await job;
  }
}

/**
 * Deja listo lo que se verá al abrir un plano: al tocarlo en la lista (antes de levantar el dedo) y al cambiar de pantalla, que
 * espera a esto con la lista aún a la vista en vez de quedarse en blanco. Nunca más de `max` ms.
 */
export function prepareOpen(sheet, max = 150) {
  const box = viewerBox();
  const ready = Promise.all([
    fileUrl(sheet.fileId),
    fileUrl(sheet.thumbId),
    storedView(sheet.fileId, viewWidth(sheet, ...box)).then((v) => v && sheetPreview(sheet, ...box).promise),
  ]).catch(logError('Abrir el plano'));
  return Promise.race([ready, new Promise((r) => setTimeout(r, max))]);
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
  const width = viewWidth(sheet, cw, ch), height = viewHeight(sheet, width);
  const key = `${sheet.fileId}:${width}`;
  let e = cache.get(key);
  if (e) {
    cache.delete(key); // al final: la más reciente
    cache.set(key, e);
    return e;
  }
  e = { canvas: null };
  cache.set(key, e);
  const make = () => (queue = queue.then(async () => {
    if (cache.get(key) !== e) return null; // ya no hace falta
    const blob = await fileBlob(sheet.fileId);
    if (!blob) throw new Error('Imagen no disponible');
    return shrink(sheet.fileId, blob, width, height);
  }).catch(() => null));
  e.promise = storedView(sheet.fileId, width).then((view) => (view ? createImageBitmap(view) : null)).catch(() => null).then((b) => b || make()).then((bitmap) => {
    if (!bitmap) throw new Error('Sin vista');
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
 * Coloca en el visor nuevo lo mismo que ya se veía en el carrusel. La vista ligera se queda siempre debajo de la imagen completa
 * (nº 245): cuando el navegador tiene que volver a descodificar los 16 Mpx (al empezar a ampliar, o si los soltó por memoria) deja
 * huecos mientras tanto, y por ellos se ve el plano en vez de un destello blanco. La imagen completa no se pinta hasta que el
 * usuario deja de moverse, y las anotaciones y pines del carrusel se cambian por los propios todos a la vez.
 */
export function mountArrival(sheet, stage, container, isMoving, getState, canSharpen = () => false) {
  if (container.clientWidth) rememberBox(container.clientWidth, container.clientHeight);
  const a = arriving?.sheetId === sheet.id ? arriving : null;
  arriving = null;
  // La caché guarda los lienzos: el que se quede dentro de un visor ya cerrado retendría en memoria el visor entero (nº 266)
  const root = stage.closest('.viewer') || stage;
  onGone(stage, () => root.querySelectorAll('canvas').forEach((c) => c.remove()));
  const img = stage.querySelector('img');
  let zoomed = false;
  let tiles = null;
  let mid = false; // fondo de media resolución puesto
  let settled = 0;
  const putBase = (canvas) => {
    if (!canvas || !img.isConnected) return;
    canvas.className = 'sheet-base';
    stage.style.background = ''; // la miniatura ya no se ve: que no se vuelva a descomprimir en cada cambio de tamaño
    if (mid) return; // ya está el de media resolución
    img.before(canvas);
  };
  const reveal = () => stage.classList.remove('covered', 'lite');
  // La imagen completa no se pinta (ni se descomprime) hasta que el plano está quieto un momento o se empieza a ampliar
  const cover = (canvas) => {
    putBase(canvas);
    stage.classList.add('covered');
    const calm = () => {
      if (!stage.isConnected || !stage.classList.contains('covered')) return;
      if (isMoving()) setTimeout(calm, 300);
      else if (wantHalf) lite(); // con el plano entero, la vista ligera ya tiene la resolución de la pantalla
      else reveal();
    };
    setTimeout(calm, 600);
  };
  // Planos PDF (nº 258): la imagen completa no se pinta nunca. Al ampliar, la gráfica del teléfono la descomprimía otra vez en cada cambio
  // de tamaño (64 MB, 100-200 ms) y se notaba como tirones. De fondo queda un lienzo de media resolución, ya en la memoria gráfica, y
  // encima el dibujo nítido del PDF. `lite` = así; sin ella (imagen suelta, PDF ilegible o aún sin leer), la imagen completa.
  const half = Math.round(sheet.width / 2);
  const wantHalf = !!sheet.pdfFileId && container.clientWidth > 0 && viewWidth(sheet, container.clientWidth, container.clientHeight) <= half;
  const lite = () => {
    stage.classList.add('lite');
    stage.classList.remove('covered');
  };
  const prepareHalf = async () => {
    while (isMoving()) await new Promise((r) => setTimeout(r, 200));
    if (!stage.isConnected) return;
    const view = await storedView(sheet.fileId, half);
    const bitmap = await (view ? createImageBitmap(view).catch(() => null) : (queue = queue.then(async () => {
      const blob = stage.isConnected && await fileBlob(sheet.fileId);
      return blob ? shrink(sheet.fileId, blob, half, viewHeight(sheet, half)) : null;
    }).catch(() => null)));
    if (!stage.isConnected) return bitmap?.close();
    if (!bitmap) return reveal();
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('bitmaprenderer').transferFromImageBitmap(bitmap);
    const old = stage.querySelectorAll('.sheet-base');
    putBase(canvas);
    requestAnimationFrame(() => requestAnimationFrame(() => old.forEach((c) => c.remove())));
    mid = true;
    tiles = createTiles({ sheet, stage, container, getState, from: half / sheet.width, canSharpen }); // la imagen completa, en cuadros (nº 262)
    if (!zoomed || canSharpen()) lite();
  };
  if (wantHalf) setTimeout(() => prepareHalf().catch(reveal), 350);
  watchGpu();
  listenWhile(stage, window, 'obraplan:gpu', () => {
    reveal(); // la imagen completa la repone el navegador solo; los lienzos, no
    stage.querySelectorAll('.sheet-base').forEach((c) => c.remove());
    tiles?.close();
    tiles = null;
    mid = false;
    if (wantHalf) setTimeout(() => prepareHalf().catch(reveal), 350);
  });
  if (a?.canvas) cover(a.canvas);
  else if (container.clientWidth) {
    // Abierto desde la lista (nº 256): con la vista guardada se ve al instante; si aún no la tiene, la miniatura mientras se
    // descomprime la imagen completa, y después se prepara su vista para la próxima vez
    if (sheet.thumbId) fileUrl(sheet.thumbId).then((u) => u && !stage.querySelector('.sheet-base') && (stage.style.background = `#fff url("${u}") center / 100% 100% no-repeat`)).catch(logError('Miniatura del plano'));
    const { clientWidth: cw, clientHeight: ch } = container;
    const now = cache.get(`${sheet.fileId}:${viewWidth(sheet, cw, ch)}`)?.canvas;
    if (now) cover(now);
    else storedView(sheet.fileId, viewWidth(sheet, cw, ch)).then(async (view) => {
      if (!view) await img.decode().catch(() => {});
      if (!stage.isConnected) return;
      const canvas = await sheetPreview(sheet, cw, ch).promise;
      if (canvas && view && !zoomed) cover(canvas);
      else putBase(canvas);
    });
  }
  if (a?.ghost) {
    a.ghost.removeAttribute('style');
    stage.append(a.ghost);
    stage.classList.add('arriving');
  }
  return {
    /** Se amplía: basta el fondo de media resolución si el PDF está listo; si no, la imagen completa. */
    zoomed() {
      zoomed = true;
      if (!stage.classList.contains('covered') && !stage.classList.contains('lite')) return;
      if (!wantHalf) return reveal();
      lite();
      // PDF aún sin leer (recién abierto): la imagen completa entra al soltar los dedos, nunca a mitad del gesto
      clearTimeout(settled);
      settled = setTimeout(function rest() {
        if (!stage.isConnected || canSharpen() || tiles?.ready()) return;
        if (isMoving()) settled = setTimeout(rest, 250);
        else reveal();
      }, 250);
    },
    /** Tras cada movimiento: los cuadros que falten a la vista. */
    moved: () => tiles?.update(),
    /** El dibujo nítido ya tapa lo visible: la imagen completa deja de hacer falta. */
    sharp() {
      if (mid) lite();
    },
    /** Resolución del fondo respecto a la imagen completa: a partir de ahí hace falta el dibujo nítido. */
    baseScale: () => (mid && stage.classList.contains('lite') ? half / sheet.width : 1),
    /** Las anotaciones y los pines propios ya están pintados. */
    ready() {
      a?.ghost?.remove();
      stage.classList.remove('arriving');
    },
  };
}
