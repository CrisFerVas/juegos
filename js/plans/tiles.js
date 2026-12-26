// Imagen completa de un plano en cuadros (nº 262). Dibujar el PDF en cada ampliación deja sin aliento a los teléfonos de gama de
// entrada. Mientras se mueve el plano se ven cuadros de la imagen ya hecha: solo los que caen en pantalla y de uno en uno, para
// que la gráfica nunca reciba 64 MB de golpe. Con el plano quieto, hires.js pone encima el dibujo exacto del PDF.
import { fileBlob } from '../core/db.js';

// px de la imagen por lado (2,4 MB los grandes). Al ampliar mucho, cuadros más pequeños: estirado a más de 15 000 px de pantalla, uno
// grande perdía precisión en la gráfica del teléfono y no encajaba con el de al lado (nº 268)
const SIZES = [768, 192, 48];
const MAX_ON_SCREEN = 4000;
const ENOUGH = 1.5; // el fondo se puede estirar hasta esto antes de que hagan falta (con menos zoom solo costarían fotogramas)
const PACE_MS = 45; // entre un cuadro grande y el siguiente; los pequeños, uno por fotograma
const IDLE_MS = 20000; // sin ampliar este tiempo se suelta la imagen completa (64 MB); se vuelve a leer al ampliar (nº 264)
const KEEP = 24; // cuadros colocados a la vez, como mucho (más los que se ven)

/** `from`: resolución (píxeles de pantalla por píxel de la imagen) a partir de la cual el fondo se queda corto; `canSharpen`: el PDF se puede dibujar. */
export function createTiles({ sheet, stage, container, getState, from, canSharpen }) {
  const box = document.createElement('div');
  box.className = 'sheet-tiles';
  const tiles = new Map(); // clave → { canvas (null hasta que llega) }
  let worker = null, size = null, timer = 0, waiting = false, opening = false, idle = 0, dead = false;
  const arrived = [];

  const close = () => {
    worker?.terminate(); // suelta la imagen completa (64 MB)
    worker = size = null;
    opening = waiting = false;
    clearTimeout(idle);
    for (const t of tiles.values()) drop(t);
    tiles.clear();
    for (const a of arrived.splice(0)) a.bitmap.close();
    box.remove();
  };
  const drop = (t) => {
    if (!t.canvas) return;
    t.canvas.remove();
    t.canvas.width = t.canvas.height = 0;
  };
  /** Cuadros que se ven ahora, primero los del centro. */
  const visible = () => {
    const { scale, tx, ty } = getState();
    if (scale * Math.min(window.devicePixelRatio || 1, 3) <= from * (canSharpen() ? ENOUGH : 1.05)) return null;
    if (!size) return [];
    const px = scale * Math.min(window.devicePixelRatio || 1, 3);
    const SIZE = SIZES.find((s) => s * px <= MAX_ON_SCREEN) || SIZES[SIZES.length - 1];
    const k = size.width / sheet.width; // la imagen puede no medir justo lo mismo que el plano
    const x0 = Math.max(0, (-tx / scale) * k), y0 = Math.max(0, (-ty / scale) * k);
    const x1 = Math.min(size.width, ((container.clientWidth - tx) / scale) * k), y1 = Math.min(size.height, ((container.clientHeight - ty) / scale) * k);
    const list = [];
    for (let j = Math.floor(y0 / SIZE); j * SIZE < y1; j++) {
      for (let i = Math.floor(x0 / SIZE); i * SIZE < x1; i++) {
        list.push({ key: `${SIZE}:${i},${j}`, x: i * SIZE, y: j * SIZE, SIZE, d: Math.hypot((i + 0.5) * SIZE - (x0 + x1) / 2, (j + 0.5) * SIZE - (y0 + y1) / 2) });
      }
    }
    return list.sort((a, b) => a.d - b.d);
  };
  /** Pide el siguiente cuadro que falte: de uno en uno, así los que dejan de verse ni se piden. */
  const update = () => {
    if (dead) return;
    const list = visible();
    box.classList.toggle('hidden', !list);
    clearTimeout(idle);
    if (!list) {
      if (worker) idle = setTimeout(close, IDLE_MS);
      return;
    }
    // Hasta que no se amplía no se lee nada: abierta con cada plano, la imagen completa llenaba la memoria del teléfono
    if (!size) return void (opening || open().catch(fail));
    for (const { key } of list) {
      const t = tiles.get(key);
      if (!t) continue;
      tiles.delete(key); // al final: los más recientes
      tiles.set(key, t);
    }
    for (const [key, t] of tiles) {
      if (tiles.size <= Math.max(KEEP, list.length)) break;
      drop(t);
      tiles.delete(key);
    }
    if (waiting) return;
    const next = list.find(({ key }) => !tiles.has(key));
    if (!next) return;
    waiting = true;
    const { x, y, SIZE } = next;
    // Un píxel de más a la derecha y abajo: sin rendijas entre cuadros
    const tile = { key: next.key, x, y, w: Math.min(SIZE + 1, size.width - x), h: Math.min(SIZE + 1, size.height - y) };
    tiles.set(next.key, { ...tile, canvas: null });
    worker.postMessage({ tile });
  };
  const place = () => {
    timer = 0;
    const a = arrived.shift();
    if (!a) return;
    const t = tiles.get(a.key);
    if (!t || t.canvas) a.bitmap.close();
    else {
      const canvas = (t.canvas = document.createElement('canvas'));
      canvas.width = t.w;
      canvas.height = t.h;
      canvas.getContext('bitmaprenderer').transferFromImageBitmap(a.bitmap);
      const k = sheet.width / size.width;
      Object.assign(canvas.style, { left: `${t.x * k}px`, top: `${t.y * k}px`, width: `${t.w * k}px`, height: `${t.h * k}px` });
      box.append(canvas);
    }
    waiting = false;
    update();
  };
  const fail = () => {
    dead = true; // sin cuadros queda lo de siempre: el fondo y el dibujo del PDF
    close();
  };
  const open = async () => {
    opening = true;
    const blob = stage.isConnected && (await fileBlob(sheet.fileId));
    if (!blob || !stage.isConnected || worker) return;
    worker = new Worker(new URL('./tileworker.js', import.meta.url));
    worker.onerror = fail;
    worker.onmessage = ({ data }) => {
      if (!stage.isConnected || data.error) {
        data.bitmap?.close();
        return stage.isConnected ? fail() : close();
      }
      if (data.width) {
        size = { width: data.width, height: data.height };
        stage.querySelector('img').after(box);
        return update();
      }
      arrived.push(data);
      timer ||= setTimeout(() => requestAnimationFrame(place), data.bitmap.width > SIZES[1] + 1 ? PACE_MS : 0);
    };
    worker.postMessage({ blob });
    const watch = setInterval(() => {
      if (stage.isConnected && worker) return;
      clearInterval(watch);
      close();
    }, 1500);
  };
  update();
  return { update, close, ready: () => !!size };
}
