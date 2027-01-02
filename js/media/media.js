// Procesado de planos (PDF / imagen), miniaturas y compresión de fotos.

import { saveFile, storeThumb } from '../core/db.js';
import { packMap } from '../plans/pdfregion.js';
import { isVideo, canCompressVideo, needsCompression, compressVideo } from './video.js';
import { toast, progressToast, fmtSize } from '../core/ui.js';

// pdf.js 6 (versión «legacy», compatible con navegadores algo más antiguos). Es un módulo ES: se carga con import().
// `pdf.renderer` dibuja en un worker: ampliar un plano pesado no frena los dedos (nº 257).
// Va con la app en vendor/pdfjs (nº 110, `npm run vendor`): no depende de ningún CDN y el service worker lo precarga.
const PDFJS_BASE = new URL('../../vendor/pdfjs', import.meta.url).href;
let pdfjsPromise;

export function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (pdfjsPromise) return pdfjsPromise;
  pdfjsPromise = import(/* @vite-ignore */ `${PDFJS_BASE}/pdf.min.mjs`)
    .then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = `${PDFJS_BASE}/pdf.worker.min.mjs`; // workers de módulo del mismo origen
      lib.GlobalWorkerOptions.rendererSrc = `${PDFJS_BASE}/pdf.renderer.min.mjs`;
      window.pdfjsLib = lib;
      return lib;
    })
    .catch((err) => {
      pdfjsPromise = null;
      throw new Error(`No se pudo cargar el lector de PDF: ${err?.message || err}`);
    });
  return pdfjsPromise;
}

/** Abre un PDF. `offThread`: se dibuja en el worker (planos a la vista); al subir no, para no tener dos veces la hoja en memoria. */
export async function openPdf(blob, { offThread = false } = {}) {
  const pdfjs = await loadPdfJs();
  return pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), wasmUrl: `${PDFJS_BASE}/wasm/`, disableWorkerRendering: !offThread }).promise;
}

const canvasToBlob = (canvas, type = 'image/jpeg', quality = 0.9) =>
  new Promise((resolve) => canvas.toBlob(resolve, type, quality));

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Imagen no válida'));
    };
    img.src = url;
  });
}

/** Redimensiona una imagen para que su lado mayor no supere `max`. */
async function resizeImage(blob, max = 1600, type = 'image/jpeg', quality = 0.85) {
  const img = await loadImage(blob);
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const out = await canvasToBlob(c, type, quality);
  c.width = c.height = 0; // suelta ya la memoria del lienzo (una foto de 12-50 Mpx son 50-200 MB; nº 177)
  return { blob: out, width: w, height: h };
}

// Límite de píxeles del raster base: los navegadores móviles (iOS) no admiten lienzos mayores de ~16,7 Mpx.
const MAX_RASTER_PIXELS = 16_000_000;
const MAX_RASTER_SIDE = 8192;

/** Miniatura JPEG dibujada directamente desde un lienzo o imagen ya cargados. */
async function thumbFrom(source, w, h, max = 480) {
  const k = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * k);
  c.height = Math.round(h * k);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, c.width, c.height);
  const out = await canvasToBlob(c, 'image/jpeg', 0.85);
  c.width = c.height = 0;
  return out;
}

/**
 * Convierte un archivo de plano en una lista de hojas.
 * - PDF: se conserva el PDF original (para redibujar en vectorial al hacer zoom) y se genera
 *   por página una imagen base sin pérdida (PNG) de la mayor resolución que admite el navegador.
 * - Imagen: se conserva el archivo original sin recomprimir.
 * Devuelve { pdf?: Blob, sheets: [{ name, blob, thumb, width, height, pdfPage?, map? }] } (`map`: para `storeMap` de db.js)
 */
/** Número de páginas de un PDF (0 si no es PDF). */
export const isPdf = (file) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
export async function pdfPageCount(file) {
  if (!isPdf(file)) return 0;
  const pdf = await openPdf(file);
  const n = pdf.numPages;
  await pdf.loadingTask.destroy();
  return n;
}

export async function fileToSheets(file, onProgress = () => {}) {
  const base = file.name.replace(/\.[^.]+$/, '');
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const pdf = await openPdf(file);
    const sheets = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      onProgress(i, pdf.numPages);
      const page = await pdf.getPage(i);
      const vp1 = page.getViewport({ scale: 1 });
      const scale = Math.min(
        MAX_RASTER_SIDE / Math.max(vp1.width, vp1.height),
        Math.sqrt(MAX_RASTER_PIXELS / (vp1.width * vp1.height)),
        6
      );
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas');
      c.width = Math.floor(vp.width);
      c.height = Math.floor(vp.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      // De paso se anota qué trazos hay en cada parte (nº 268): el plano estará nítido antes la primera vez que se amplíe
      await page.render({ canvasContext: ctx, viewport: vp, recordOperations: true }).promise;
      const blob = await canvasToBlob(c, 'image/png');
      const thumb = await thumbFrom(c, c.width, c.height);
      sheets.push({
        name: pdf.numPages > 1 ? `${base} – pág. ${i}` : base, blob, thumb, width: c.width, height: c.height, pdfPage: i,
        map: await packMap(page.recordedBBoxes?.buffer, window.pdfjsLib.version),
        // Tamaño real del papel (1 pt = 1/72 pulgada): permite calibrar con la escala del plano (1:50, 1:100...)
        pageWidthMm: Math.round((vp1.width / 72) * 25.4 * 10) / 10,
      });
      c.width = c.height = 0;
      page.cleanup();
    }
    await pdf.loadingTask.destroy();
    return { pdf: file, sheets };
  }
  if (file.type.startsWith('image/')) {
    onProgress(1, 1);
    const img = await loadImage(file);
    const thumb = await thumbFrom(img, img.naturalWidth, img.naturalHeight);
    // Se guarda el archivo original tal cual: sin reducir ni recomprimir.
    return { sheets: [{ name: base, blob: file, thumb, width: img.naturalWidth, height: img.naturalHeight }] };
  }
  throw new Error(`Formato no soportado: ${file.name}`);
}

// Calidad de las fotos de obra (ajuste de este dispositivo; también es la casilla «Original» de la cámara, nº 300):
// 'original' = la foto tal cual sale de la cámara (máxima resolución); 'optimized' = máx. 2560 px (menos datos).
const PHOTO_QUALITY_KEY = 'obraplan.photoQuality';
export function photoQuality() {
  try {
    return localStorage.getItem(PHOTO_QUALITY_KEY) === 'optimized' ? 'optimized' : 'original';
  } catch {
    return 'original';
  }
}
export function setPhotoQuality(q) {
  try {
    localStorage.setItem(PHOTO_QUALITY_KEY, q === 'optimized' ? 'optimized' : 'original');
  } catch {
    /* sin almacenamiento */
  }
}

/** Guarda un vídeo, reducido a 720p / 30 fps si pesa o mide más (con aviso de progreso; si falla, el original). */
async function saveVideo(projectId, f) {
  const name = f.name || `video-${Date.now()}.mp4`;
  let out = f;
  try {
    if (canCompressVideo() && (await needsCompression(f)).needed) {
      const pt = progressToast('Reduciendo el vídeo', 'Se guarda en 720p para que ocupe menos. Tarda lo que dura el vídeo.');
      try {
        out = await compressVideo(f, { onProgress: (p) => pt.update(`${Math.round(p * 100)} %`, p) });
        pt.done(`Listo: ${fmtSize(f.size)} → ${fmtSize(out.size)}`, 'Vídeo reducido');
      } catch {
        out = f;
        pt.fail('No se pudo reducir: se guarda el original');
      }
    }
  } catch {
    out = f; // no se pudo leer el tamaño: se guarda tal cual
  }
  return saveFile(projectId, out, out === f ? name : name.replace(/\.[^.]+$/, '') + (out.type.includes('webm') ? '.webm' : '.mp4'));
}

/**
 * Prepara y guarda fotos de obra (y vídeos, nº 111). En calidad original se guarda el archivo tal cual (sin reducir ni
 * recomprimir, con sus datos EXIF); los formatos que no todos los navegadores muestran se pasan a JPEG
 * a resolución completa. En calidad optimizada se reducen a 2560 px. Las de la cámara traen la suya en `file.quality`
 * (la que estaba marcada al hacerlas, nº 300). Devuelve los identificadores guardados.
 */
export async function savePhotos(projectId, files, onProgress = () => {}) {
  const ids = [];
  let failed = 0;
  let full = false; // sin espacio en el dispositivo
  const lost = (err) => {
    failed++;
    if (err?.name === 'QuotaExceededError') full = true;
  };
  for (const [i, f] of files.entries()) {
    onProgress(i + 1, files.length);
    const name = f.name || `foto-${Date.now()}.jpg`;
    if (isVideo(f)) {
      // Vídeos de obra (nº 111): los grabados con la cámara de la app ya van a 720p; los de la galería se reducen si hace falta
      const id = await saveVideo(projectId, f).catch(lost);
      if (id) ids.push(id);
      continue;
    }
    const original = (f.quality || photoQuality()) === 'original';
    try {
      if (original && /^image\/(jpeg|png|webp)$/.test(f.type)) {
        const img = await loadImage(f); // comprueba que el navegador puede mostrarla
        const id = await saveFile(projectId, f, name);
        // Miniatura ligera ahora que la foto ya está cargada (nº 177): las listas no descodifican la foto entera
        await storeThumb(id, img, img.naturalWidth, img.naturalHeight).catch(() => {});
        img.src = '';
        ids.push(id);
        continue;
      }
      const { blob } = original ? await resizeImage(f, 8192, 'image/jpeg', 0.92) : await resizeImage(f, 2560, 'image/jpeg', 0.86);
      // Una foto que ya pesaba poco puede salir mayor al recomprimirla: se queda la suya
      const keep = blob.size >= f.size && /^image\/(jpeg|png|webp)$/.test(f.type);
      ids.push(await saveFile(projectId, keep ? f : blob, name));
    } catch (err) {
      lost(err); // sin espacio, o formato no legible por el navegador (p. ej. HEIC en algunos equipos)
    }
  }
  // Antes se perdían sin decir nada: con el teléfono lleno, se creía que la foto estaba guardada (nº 255)
  if (full) toast(`No hay espacio en este dispositivo: ${failed} de ${files.length} no se ${failed === 1 ? 'guardó' : 'guardaron'}. Libera espacio y vuelve a añadir lo que falta.`, 'error', { key: 'photos-lost' });
  else if (failed && ids.length) toast(`${failed} de ${files.length} archivos no se pudieron leer y no se guardaron.`, 'error', { key: 'photos-lost' });
  return ids;
}
