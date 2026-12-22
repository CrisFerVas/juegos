// Escala del plano leída de su texto (nº 222): «ESC. 1:50», «ESCALA 1/100», «SCALE 1:75»… en el cajetín o bajo los títulos
// de los dibujos. Usa el índice de textos del plano (texto del PDF y, si se hizo, el reconocido por OCR) y decide:
//  · `auto`: una escala clara (una sola rotulada, o la del cajetín si hay detalles a otra escala) → se aplica sola;
//  · `candidates`: las escalas encontradas, de más a menos probable, para proponerlas en la ventana «Escala del plano»;
//  · `none`: el plano dice «S/E», «Sin escala» o «Indicadas» (no hay una sola escala para todo el plano).

import { sheetTextIndex, hasText, fold } from './plantext.js';

// Escalas habituales en planos (las sin rótulo «ESC» solo cuentan si son de esta lista)
const COMMON = new Set([1, 2, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 1250, 1500,
  2000, 2500, 5000, 7500, 10000]);
// «1:50», «1/100», «1 = 75» sin cifras pegadas delante ni detrás (no confunde fechas 1/12/2026 ni ½" de tuberías: piden N ≥ 10 sin rótulo)
const RATIO = /(?<![\w.,/:])1\s*[:/=]\s*(\d{1,3}(?:\.\d{3})+|\d{1,6})(?![\d/:]|[.,]\d)/g;
const LABEL = /\b(esc|escala|scale)\b/;
const NO_SCALE = /\b(s\/e|sin escala|nts|n\.t\.s\.?|not to scale)\b/;
const VARIOUS = /\b(indicadas?|varias|segun (se )?indica|as shown|various)\b/;

/** Zona del cajetín: abajo a la derecha (o franja derecha de los planos con cajetín vertical). */
const inTitleBlock = (b) => (b[0] > 0.55 && b[1] > 0.6) || b[0] > 0.8;

/** Textos vecinos (misma línea a la derecha/izquierda, o justo encima/debajo) para unir «ESCALA» y «1:50» partidos. */
function near(a, b) {
  const h = Math.max(a[3] - a[1], 0.004);
  const dx = Math.max(0, b[0] - a[2], a[0] - b[2]);
  const dy = Math.max(0, b[1] - a[3], a[1] - b[3]);
  return dx < 0.06 && dy < h * 2.5;
}

/** Escalas escritas en un índice de textos [{ s, b }]. */
function scalesInIndex(index) {
  const found = new Map(); // N -> { n, score, labelled, block, text }
  let none = false, various = false;
  const labels = index.filter((it) => LABEL.test(fold(it.s)));
  for (const it of index) {
    const t = fold(it.s);
    const labelledHere = LABEL.test(t);
    const block = inTitleBlock(it.b);
    if (labelledHere || labels.some((l) => near(l.b, it.b))) {
      if (NO_SCALE.test(t)) none ||= block;
      if (VARIOUS.test(t)) various ||= block;
    }
    for (const m of t.matchAll(RATIO)) {
      const n = Number(m[1].replace(/\./g, ''));
      if (!(n >= 1 && n <= 100000)) continue;
      const labelled = labelledHere || labels.some((l) => l !== it && near(l.b, it.b));
      if (!labelled && !(COMMON.has(n) && n >= 10)) continue;
      const score = (labelled ? 3 : 1) + (labelled && block ? 3 : 0);
      const c = found.get(n) || { n, score: 0, count: 0, labelled: false, block: false, text: '' };
      c.score += score;
      c.count++;
      c.labelled ||= labelled;
      c.block ||= labelled && block;
      if (!c.text || (labelled && !LABEL.test(fold(c.text)))) c.text = labelledHere ? it.s : `1:${n}`;
      found.set(n, c);
    }
  }
  const candidates = [...found.values()].sort((a, b) => b.score - a.score || b.count - a.count);
  const labelled = candidates.filter((c) => c.labelled);
  const inBlock = labelled.filter((c) => c.block);
  let auto = null;
  if (!none && !various) {
    if (inBlock.length === 1) auto = inBlock[0];
    else if (!inBlock.length && labelled.length === 1) auto = labelled[0];
  }
  return { auto, candidates: candidates.slice(0, 6), none: none && !labelled.length };
}

/** Escalas de un plano (el índice de textos ya se guarda; contar las escalas es inmediato). */
export async function detectScale(sheet) {
  if (!hasText(sheet)) return { auto: null, candidates: [], none: false };
  return scalesInIndex(await sheetTextIndex(sheet));
}

// ---------- Escala general del proyecto (nº 233) ----------
// `project.planScale = { n, written, mPerPx, w, h, sheetId, sheetName, reference, by, at }`:
//  · `n`: escala real (1:n) medida sobre un plano PDF. Vale para cualquier tamaño de papel, porque se aplica al ancho de cada uno.
//  · `written`: la que dice el cajetín del plano medido (si el PDF está reducido, no coincide con `n`).
//  · `mPerPx`, `w`, `h`: cuando se midió en un plano de imagen (sin papel conocido): solo vale para imágenes del mismo tamaño.

const isGeneral = (g) => !!(g && (g.n > 0 || g.mPerPx > 0));

/** Escala propia del plano: puesta a mano (la leída sola del cajetín cede ante la general). */
export const hasOwnScale = (sheet) => !!sheet.calibration && !sheet.calibration.auto;

/** ¿La escala general sirve para este plano? (sin leer el PDF) */
export const generalFits = (sheet, g) => isGeneral(g)
  && (g.n ? !!(sheet.pageWidthMm || sheet.pdfFileId) : !sheet.pdfFileId && sheet.width === g.w && sheet.height === g.h);

/** Calibración que usa un plano: la suya, la general del proyecto o la leída del cajetín, en ese orden. */
export function calibrationOf(sheet, project, paperMm = sheet.pageWidthMm) {
  if (hasOwnScale(sheet)) return sheet.calibration;
  const g = project?.planScale;
  if (generalFits(sheet, g)) {
    if (!g.n) return { method: 'line', metersPerWidth: g.mPerPx * sheet.width, general: true };
    if (paperMm) return { method: 'scale', scale: g.n, metersPerWidth: (paperMm * g.n) / 1000, general: true };
  }
  return sheet.calibration || null;
}

/** Escala 1:N de una medida a mano: si queda a menos de un 1 % de una habitual (o de la del cajetín), es esa. */
export function snapScale(n, written = null) {
  const near = [written, ...COMMON].filter((c) => c >= 10 && Math.abs(n / c - 1) <= 0.01);
  return near.length ? near.reduce((a, b) => (Math.abs(n / b - 1) < Math.abs(n / a - 1) ? b : a)) : Math.round(n * 100) / 100;
}

/**
 * Plano con otra escala escrita que la del plano con el que se midió la general: { written, scale } para proponerla, o null.
 * Con PDF reducidos se mantiene la proporción (medido 1:71 donde dice 1:50 → uno que dice 1:20 mide 1:28,4).
 */
export function differentScale(g, auto) {
  const base = g?.written || (COMMON.has(g?.n) ? g.n : null);
  if (!base || !auto || Math.abs(auto.n / base - 1) < 0.02) return null;
  return { written: auto.n, scale: Math.round(((g.n * auto.n) / base) * 100) / 100 };
}
