// Buscar palabras escritas dentro de los planos PDF (nº 70): nombres de equipos, rótulos, referencias...
// El texto de cada página se lee una vez con pdf.js (getTextContent) y se guarda en el almacén interno `meta`
// con su posición normalizada (0-1, igual que tareas y anotaciones). Los planos que son imágenes no tienen texto.

import { db } from '../core/db.js';
import { withDoc } from './hires.js';
import { whenCalm } from '../core/perf.js';
import { loadPdfJs } from '../media/media.js';

const KEY = 'plantext:v1:';
const memo = new Map(); // clave -> Promise<índice>

/** Texto sin mayúsculas ni tildes, para comparar («Ventilación» = «ventilacion»). */
export const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const keyOf = (sheet) => `${KEY}${sheet.pdfFileId}:${sheet.pdfPage || 1}`;
/** Texto reconocido por OCR (nº 142): va aparte del texto del PDF y se suma al índice. */
export const ocrKeyOf = (sheet) => `${keyOf(sheet)}:ocr`;
export const hasText = (sheet) => !!sheet.pdfFileId;

/**
 * Índice de textos de un plano: [{ s: texto, b: [x0, y0, x1, y1] }] en coordenadas 0-1 de la hoja. Incluye el texto
 * reconocido por OCR si se hizo (marcado con `ocr: 1`).
 */
export function sheetTextIndex(sheet) {
  if (!hasText(sheet)) return Promise.resolve([]);
  const key = keyOf(sheet);
  if (!memo.has(key)) {
    const p = Promise.all([pdfText(sheet, key), db.metaGet(ocrKeyOf(sheet)).catch(() => null)])
      .then(([items, ocr]) => (ocr?.items?.length ? items.concat(ocr.items) : items));
    p.catch(() => memo.delete(key));
    memo.set(key, p);
  }
  return memo.get(key);
}

/** Olvida el índice en memoria de un plano (p. ej. tras reconocer su texto con OCR) para leerlo de nuevo. */
export const forgetTextMemo = (sheet) => memo.delete(keyOf(sheet));

/** Texto escrito en el PDF (se lee una vez y se guarda en `meta`). */
async function pdfText(sheet, key) {
  const saved = await db.metaGet(key).catch(() => null);
  if (Array.isArray(saved)) return saved;
  const pdfjs = await loadPdfJs();
  const { vp, content } = await withDoc(sheet.pdfFileId, async (doc) => {
    const page = await doc.getPage(sheet.pdfPage || 1);
    return { vp: page.getViewport({ scale: 1 }), content: await page.getTextContent() };
  });
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  const items = [];
  for (const it of content.items) {
    const s = (it.str || '').trim();
    if (!s) continue;
    // Matriz del texto en la hoja (con el giro de la página): línea base, dirección y altura de la letra
    const t = pdfjs.Util.transform(vp.transform, it.transform);
    const len = Math.hypot(t[0], t[1]) || 1;
    const dir = [t[0] / len, t[1] / len];
    const w = it.width * (vp.scale || 1);
    // (t[2], t[3]) = vector «hacia arriba» de la letra, ya con su tamaño
    const p0 = [t[4], t[5]];
    const p1 = [p0[0] + dir[0] * w, p0[1] + dir[1] * w];
    const pts = [p0, p1, [p0[0] + t[2], p0[1] + t[3]], [p1[0] + t[2], p1[1] + t[3]]];
    const xs = pts.map((p) => p[0] / vp.width), ys = pts.map((p) => p[1] / vp.height);
    items.push({ s, b: [r4(Math.min(...xs)), r4(Math.min(...ys)), r4(Math.max(...xs)), r4(Math.max(...ys))] });
  }
  await db.metaSet(key, items).catch(() => {});
  return items;
}

/** Coincidencias de `q` en el índice de un plano (cada trozo de texto que la contiene). */
export function findInIndex(index, q) {
  const f = fold(q).trim();
  if (!f) return [];
  return index.filter((it) => fold(it.s).includes(f));
}

/**
 * Busca `q` en el texto de varios planos. Llama a `onResult({ sheet, matches })` por cada plano con coincidencias
 * y a `onProgress(hechos, total)`. `isCancelled()` permite parar si el usuario sigue escribiendo.
 */
export async function searchSheets(sheets, q, { onResult, onProgress, isCancelled = () => false } = {}) {
  const list = sheets.filter(hasText);
  let done = 0;
  for (const sheet of list) {
    if (isCancelled()) return;
    try {
      const matches = findInIndex(await sheetTextIndex(sheet), q);
      if (isCancelled()) return;
      if (matches.length) onResult?.({ sheet, matches });
    } catch {
      /* PDF no disponible en este dispositivo: se salta */
    }
    onProgress?.(++done, list.length);
  }
}

/** Borra el texto guardado de un PDF que ya no existe (al eliminar un plano o una versión para siempre). */
export async function forgetPdfText(pdfFileId) {
  if (!pdfFileId) return;
  const keys = await db.metaKeys(`${KEY}${pdfFileId}:`);
  for (const k of keys) {
    memo.delete(k);
    await db.metaDel(k);
  }
}

/** Limpieza general: quita el texto guardado de PDF que ya no están en el dispositivo (p. ej. proyectos borrados). */
export async function pruneOrphanText() {
  const keys = await db.metaKeys(KEY);
  const ids = [...new Set(keys.map((k) => k.slice(KEY.length).split(':')[0]))];
  for (const id of ids) if (!(await db.get('files', id))) await forgetPdfText(id);
}

/**
 * Lee en segundo plano el texto de los planos que aún no lo tienen guardado (una vez por sesión y proyecto), para que
 * la primera búsqueda sea inmediata. Va de uno en uno, con pausas y solo con la app a la vista, para no frenar el móvil.
 */
const warmed = new Set();
export function warmTextIndex(sheets, key = '') {
  if (warmed.has(key)) return;
  warmed.add(key);
  const list = sheets.filter(hasText);
  const idle = () => new Promise((r) => (self.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 3000 }) : setTimeout(r, 400)));
  const visible = () => new Promise((r) => {
    if (document.visibilityState === 'visible') return r();
    const on = () => document.visibilityState === 'visible' && (document.removeEventListener('visibilitychange', on), r());
    document.addEventListener('visibilitychange', on);
  });
  (async () => {
    await new Promise((r) => setTimeout(r, 2500)); // que la pantalla termine de abrirse
    for (const sheet of list) {
      const k = keyOf(sheet);
      if (memo.has(k) || Array.isArray(await db.metaGet(k).catch(() => null))) continue;
      await visible();
      await whenCalm();
      await idle();
      await sheetTextIndex(sheet).catch(() => {}); // PDF no disponible: se intentará al buscar
      await new Promise((r) => setTimeout(r, 600));
    }
    await pruneOrphanText().catch(() => {});
  })();
}
