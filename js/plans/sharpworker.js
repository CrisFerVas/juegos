// Lector de planos PDF en un hilo propio (nº 268): lee el PDF, sabe qué trazos hay en cada zona y dibuja la que se le pide. Así un
// plano pesado se prepara mientras el usuario ya lo mueve y amplía, sin quitarle fotogramas ni esperar a que suelte la pantalla (con
// pdf.js en la página, cada trozo del PDF pasaba dos veces por ella). Lo usa hires.js; si algo falla aquí, él lo hace como antes.
import * as pdfjs from '../../vendor/pdfjs/pdf.min.mjs';
import { recordMap, boxFilter, packMap, unpackMap } from './pdfregion.js';

const BASE = new URL('../../vendor/pdfjs/', import.meta.url).href;
const MAX_OPEN = (navigator.deviceMemory || 8) <= 4 ? 2 : 3; // PDF abiertos a la vez (el del plano a la vista es siempre el último usado)
const docs = new Map(); // archivo → { doc: promesa, maps: { página: mapa } }
const tasks = new Map(); // petición → lectura o dibujo en curso (null: pedido, aún sin empezar)

// Lo que pdf.js pide al documento de la página y aquí no existe
const newCanvas = (w, h) => {
  const c = new OffscreenCanvas(w, h);
  c.getContext('2d', { alpha: false, willReadFrequently: true }); // sin gráfica: no compite con el gesto
  return c;
};
class CanvasFactory {
  create(w, h) {
    const canvas = new OffscreenCanvas(w, h);
    return { canvas, context: canvas.getContext('2d', { willReadFrequently: true }) };
  }
  reset(c, w, h) {
    Object.assign(c.canvas, { width: w, height: h });
  }
  destroy(c) {
    c.canvas.width = c.canvas.height = 0;
    c.canvas = c.context = null;
  }
  getNoAlphaContext(canvas) {
    return canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  }
}
const none = () => 'none';
class FilterFactory {
  constructor() {
    for (const k of ['addFilter', 'addHCMFilter', 'addAlphaFilter', 'addLuminosityFilter', 'addKnockoutFilter', 'addHighlightHCMFilter', 'addSelectionHCMFilter', 'addSelectionFilter']) this[k] = none;
  }
  createSelectionStyle() {
    return null;
  }
  destroy() {}
}

let reader = null; // el worker de lectura de pdf.js, compartido por todos los documentos
function openDoc(id, blob) {
  let e = docs.get(id);
  if (e) docs.delete(id); // al final: el más reciente
  else {
    if (!reader) {
      const port = new Worker(`${BASE}pdf.worker.min.mjs`, { type: 'module' });
      port.onerror = () => self.postMessage({ fatal: true }); // sin él, lo pedido no llegaría nunca
      reader = new pdfjs.PDFWorker({ port });
    }
    e = {
      maps: {},
      doc: blob.arrayBuffer().then((data) => pdfjs.getDocument({
        data: new Uint8Array(data), worker: reader, wasmUrl: `${BASE}wasm/`, useWorkerFetch: true, disableWorkerRendering: true,
        ownerDocument: { fonts: self.fonts }, CanvasFactory, FilterFactory, verbosity: 0,
      }).promise),
    };
    e.doc.catch(() => docs.get(id) === e && docs.delete(id));
  }
  docs.set(id, e);
  for (const [old, o] of docs) {
    if (docs.size <= MAX_OPEN) break;
    docs.delete(old);
    o.doc.then((d) => d.loadingTask.destroy()).catch(() => {});
  }
  return e;
}

/** Hace un dibujo de pdf.js que se puede cortar con `{ cancel: req }`, también si aún no ha empezado. */
function run(req, start) {
  if (!tasks.has(req)) throw Object.assign(new Error('cortado'), { name: 'RenderingCancelledException' });
  const task = start();
  tasks.set(req, task);
  return task.promise;
}

/** Deja el plano listo para dibujar cualquier zona. Con el mapa guardado de otra vez, solo hay que leer el PDF. */
async function open({ req, id, page: n, blob, map }) {
  const e = openDoc(id, blob);
  const page = await (await e.doc).getPage(n);
  const { width } = page.getViewport({ scale: 1 });
  if (e.maps[n]) return { map: 'abierto', width };
  const saved = await unpackMap(map, pdfjs.version);
  if (saved) {
    // Sin dibujar nada: solo para que lea ya todas las instrucciones
    await run(req, () => page.render({ canvas: newCanvas(1, 1), viewport: page.getViewport({ scale: 0.01 }), operationsFilter: () => false }));
    e.maps[n] = saved;
    return { map: 'guardado', width };
  }
  await run(req, () => recordMap(page, newCanvas));
  const buffer = (e.maps[n] = page.recordedBBoxes.buffer);
  return { map: 'nuevo', width, save: await packMap(buffer, pdfjs.version) };
}

/** Dibuja una zona: `k` = píxeles por unidad del PDF, `x`,`y` = esquina en píxeles, `zone` = [x0, y0, x1, y1] en 0-1 de la hoja. */
async function draw({ req, id, page: n, k, x, y, w, h, zone }) {
  const e = docs.get(id);
  if (!e?.maps[n]) throw new Error('cerrado');
  openDoc(id); // el más reciente
  const page = await (await e.doc).getPage(n);
  const canvas = newCanvas(w, h);
  await run(req, () => page.render({ canvas, viewport: page.getViewport({ scale: k }), transform: [1, 0, 0, 1, -x, -y], operationsFilter: boxFilter(e.maps[n], ...zone) }));
  return { bitmap: canvas.transferToImageBitmap() };
}

self.onmessage = async ({ data }) => {
  if (data.cancel) {
    tasks.get(data.cancel)?.cancel();
    tasks.delete(data.cancel);
    return;
  }
  tasks.set(data.req, null);
  try {
    const r = await (data.zone ? draw(data) : open(data));
    self.postMessage({ req: data.req, ...r }, r.bitmap ? [r.bitmap] : []);
  } catch (err) {
    self.postMessage({ req: data.req, error: String(err?.message || err), cancelled: err?.name === 'RenderingCancelledException' });
  } finally {
    tasks.delete(data.req);
  }
};
