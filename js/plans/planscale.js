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
