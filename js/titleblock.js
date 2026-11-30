// Nombre de cada plano leído del cajetín (nº 133). Al subir un PDF se lee su texto (plantext.js) y se busca, en la zona del
// cajetín (abajo a la derecha, o en la franja derecha o inferior), el código de la lámina («IM-01», «A-101») y su título
// («INSTALACIONES MECÁNICAS - SÓTANO 1»). Es una propuesta: quien sube los planos la revisa antes de aplicarla.
import { fold } from './plantext.js';

const CODE_RE = /(^|[^A-Za-z0-9])([A-Z]{1,4}[-_. ]?\d{1,4}(?:\.\d{1,3})?[A-Z]?)(?![A-Za-z0-9])/;
const PAPER = /^A[0-4]$/; // formatos de papel, no son códigos
// Etiquetas del cajetín (sin tildes ni mayúsculas, ver `fold`)
const CODE_LABEL = /^(n[°ºo.]*\s*(de\s*)?)?(lamina|plano|hoja|codigo|sheet|n[°ºo.]*\s*plano)\s*(n[°ºo.]*)?\s*:?$/;
const TITLE_LABEL = /^(titulo|contenido|descripcion|nombre del plano|denominacion|plano)\s*:?$/;
const ANY_LABEL = /^(proyecto|obra|cliente|propietario|especialidad|ubicacion|direccion|escala|fecha|dibujo|dibujado|disenado|diseno|reviso|revisado|revision|rev|aprobado|aprobo|firma|sello|formato|archivo|lamina|plano|hoja|codigo|titulo|contenido|descripcion|indicada|s\/e|profesional|responsable|cad|arquitecto|ingeniero|empresa)\b/;

const thick = (b) => Math.min(b[2] - b[0], b[3] - b[1]);
const inBlock = (b) => (b[0] > 0.55 && b[1] > 0.55) || b[0] > 0.8 || b[1] > 0.88;
const near = (a, b, d) => Math.max(0, a[0] - b[2], b[0] - a[2]) < d && Math.max(0, a[1] - b[3], b[1] - a[3]) < d;
const isLabel = (s) => ANY_LABEL.test(fold(s).replace(/[:.]+$/, '').trim()) && s.length < 40 && !/\d{2,}/.test(s);

/** Código de lámina que aparece dentro de un texto, o null. */
function codeIn(s) {
  const m = CODE_RE.exec(s);
  if (!m) return null;
  const c = m[2].trim();
  return PAPER.test(c) || /^(R|REV)[-_. ]?\d/.test(c) ? null : c;
}

/** Texto que sigue a una etiqueta: el más cercano a su derecha o debajo. */
function valueAfter(label, items, ok) {
  let best = null;
  let bestD = Infinity;
  const h = thick(label.b) || 0.01;
  for (const it of items) {
    if (it === label || !ok(it)) continue;
    const right = it.b[0] >= label.b[2] - h * 0.5 && Math.abs(it.b[1] - label.b[1]) < h * 1.2;
    const below = it.b[1] >= label.b[3] - h * 0.3 && it.b[1] - label.b[3] < h * 4 && it.b[0] < label.b[2] + h * 2 && it.b[2] > label.b[0] - h * 2;
    if (!right && !below) continue;
    const d = right ? it.b[0] - label.b[2] : (it.b[1] - label.b[3]) * 1.5 + Math.abs(it.b[0] - label.b[0]);
    if (d < bestD) {
      bestD = d;
      best = it;
    }
  }
  return best;
}

/** Une una línea de título con la siguiente si sigue debajo con el mismo tamaño de letra (títulos en 2 líneas). */
function withNextLine(first, items, ok) {
  const h = thick(first.b);
  const next = items
    .filter((it) => it !== first && ok(it) && Math.abs(thick(it.b) - h) < h * 0.3 && it.b[1] > first.b[1] && it.b[1] - first.b[3] < h * 1.2 && it.b[0] < first.b[2] && it.b[2] > first.b[0])
    .sort((a, b) => a.b[1] - b.b[1])[0];
  return next ? `${first.s} ${next.s}` : first.s;
}

/**
 * Propuesta de nombre por página. `pages` = índices de texto de cada página ([{ s, b }]); devuelve
 * [{ code, title, name }] (null en las páginas donde no se encontró nada).
 */
export function titleBlockNames(pages) {
  // Textos que se repiten en la mayoría de las páginas (nombre del proyecto, empresa…) no son el título de la lámina
  const counts = new Map();
  for (const items of pages) for (const s of new Set(items.map((it) => fold(it.s).trim()))) counts.set(s, (counts.get(s) || 0) + 1);
  const repeated = (s) => pages.length >= 2 && (counts.get(fold(s).trim()) || 0) >= Math.max(2, pages.length * 0.6);

  return pages.map((items) => {
    const block = items.filter((it) => inBlock(it.b));
    if (!block.length) return null;
    // Código: el que sigue a una etiqueta «LÁMINA / PLANO N°…», o el código con la letra más grande del cajetín
    let code = null;
    for (const lab of block.filter((it) => CODE_LABEL.test(fold(it.s).trim()))) {
      const v = valueAfter(lab, block, (it) => !!codeIn(it.s));
      if (v) {
        code = codeIn(v.s);
        break;
      }
      const inline = codeIn(lab.s.replace(/^[^:]*:/, ''));
      if (inline) code = inline;
    }
    if (!code) {
      const cands = block.filter((it) => codeIn(it.s) && !repeated(it.s) && it.s.length <= 24).sort((a, b) => thick(b.b) - thick(a.b));
      if (cands.length) code = codeIn(cands[0].s);
    }
    // Título: el que sigue a «TÍTULO / CONTENIDO…», o el texto (sin cifras) de letra más grande que no se repite
    const titleOk = (it) => {
      const s = it.s.trim();
      return s.length >= 4 && s.length <= 70 && /[A-Za-zÁÉÍÓÚÑáéíóúñ]{3}/.test(s) && !isLabel(s) && !repeated(s) && !(code && s.includes(code)) && !/^\d|[\d.,]+\s*(m|mm|cm|kg)\b/i.test(s) && (s.match(/\d/g) || []).length <= 3;
    };
    let titleItem = null;
    for (const lab of block.filter((it) => TITLE_LABEL.test(fold(it.s).trim()))) {
      titleItem = valueAfter(lab, block, titleOk);
      if (titleItem) break;
    }
    if (!titleItem && code) titleItem = block.filter(titleOk).sort((a, b) => thick(b.b) - thick(a.b))[0] || null;
    const title = titleItem ? withNextLine(titleItem, block, titleOk).replace(/\s+/g, ' ').trim() : '';
    if (!code && !title) return null;
    const name = [code, title].filter(Boolean).join(' ').slice(0, 100);
    return { code, title, name };
  });
}
