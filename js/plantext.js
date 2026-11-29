// Buscar palabras escritas dentro de los planos PDF (nº 70): nombres de equipos, rótulos, referencias...
// El texto de cada página se lee una vez con pdf.js (getTextContent) y se guarda en el almacén interno `meta`
// con su posición normalizada (0-1, igual que tareas y anotaciones). Los planos que son imágenes no tienen texto.

import { db } from './db.js';
import { openDoc } from './hires.js';
import { loadPdfJs } from './media.js';

const KEY = 'plantext:v1:';
const memo = new Map(); // clave -> Promise<índice>

/** Texto sin mayúsculas ni tildes, para comparar («Ventilación» = «ventilacion»). */
export const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const keyOf = (sheet) => `${KEY}${sheet.pdfFileId}:${sheet.pdfPage || 1}`;
export const hasText = (sheet) => !!sheet.pdfFileId;

/** Índice de textos de un plano: [{ s: texto, b: [x0, y0, x1, y1] }] en coordenadas 0-1 de la hoja. */
export function sheetTextIndex(sheet) {
  if (!hasText(sheet)) return Promise.resolve([]);
  const key = keyOf(sheet);
  if (!memo.has(key)) {
    const p = (async () => {
      const saved = await db.metaGet(key).catch(() => null);
      if (Array.isArray(saved)) return saved;
      const pdfjs = await loadPdfJs();
      const page = await (await openDoc(sheet.pdfFileId)).getPage(sheet.pdfPage || 1);
      const vp = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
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
    })();
    p.catch(() => memo.delete(key));
    memo.set(key, p);
  }
  return memo.get(key);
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
