// Protocolos desde Excel (nº 213): se sube el formato .xlsx del usuario tal cual, se lee (un .xlsx es un zip de XML) y se
// detectan las celdas a llenar para crear una plantilla de parte. Al llenarlo, excelfill.js escribe cada dato en su celda
// del mismo archivo (se conservan formato, logos, celdas combinadas y fórmulas).
//
// Detección (pensada para los formatos de obra habituales, con bordes y celdas combinadas):
// - Cada fila se parte en «tramos» separados por bordes verticales y celdas combinadas.
// - Etiqueta seguida de un tramo vacío (sin color de fondo) → campo en la primera celda del tramo.
// - «Etiqueta: …» que ocupa su celda entera (NOMBRE DEL PROYECTO:, Nombre:, Fecha) → se escribe a continuación del texto.
// - Fila de títulos con SI / NO / N/A → cada fila de debajo es un punto de inspección (se marca con X la columna elegida).
// - Casillas de Wingdings (£) con su texto delante → opciones; se marca la elegida.
// - Títulos de columna (Proyecto / Real, P. Cerrada / P. Abierta) → se añaden al nombre de los campos de debajo; filas
//   solo de casillas vacías bajo títulos → tabla.
// - Un título seguido de varias filas vacías a todo lo ancho → texto largo repartido en esas filas.
// - Fila en mayúsculas sin casilla al lado (MOTOR, VENTILADOR) → sección nueva.
// El usuario revisa y corrige el resultado una vez (views/excelTemplate.js).
import { unzipAll } from '../core/zip.js';

const td = new TextDecoder();
const parseXml = (bytes) => new DOMParser().parseFromString(typeof bytes === 'string' ? bytes : td.decode(bytes), 'application/xml');
const kids = (el, name) => (el ? [...el.children].filter((c) => c.localName === name) : []);
const all = (el, name) => (el ? [...el.getElementsByTagNameNS('*', name)] : []);

// ---------- Referencias de celda ----------
export const colName = (c) => {
  let s = '';
  for (let n = c; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};
export const refOf = (r, c) => `${colName(c)}${r}`;
export function parseRef(ref) {
  const m = /^\$?([A-Z]+)\$?(\d+)$/.exec(String(ref).toUpperCase());
  if (!m) return null;
  let c = 0;
  for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64;
  return { r: Number(m[2]), c };
}
const parseRange = (s) => {
  const [a, b = a] = String(s).split(':').map(parseRef);
  return a && b ? { r1: Math.min(a.r, b.r), c1: Math.min(a.c, b.c), r2: Math.max(a.r, b.r), c2: Math.max(a.c, b.c) } : null;
};
const resolve = (base, target) => {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const p of target.split('/')) {
    if (p === '..') parts.pop();
    else if (p !== '.') parts.push(p);
  }
  return parts.join('/');
};
export const relsPath = (path) => path.replace(/([^/]+)$/, '_rels/$1.rels');

// ---------- Lectura del libro ----------
/** Colores de relleno que cuentan como «fondo de título» (el blanco no). */
function colored(fill) {
  if (!fill || fill.type !== 'solid') return false;
  const { rgb, indexed, theme, tint } = fill;
  if (rgb) return !/^(FF)?FFFFFF$/i.test(rgb);
  if (indexed != null) return ![9, 64, 65, 1].includes(indexed);
  if (theme != null) return !(theme === 0 && (tint || 0) >= 0);
  return false;
}

function readStyles(files) {
  const doc = files.has('xl/styles.xml') ? parseXml(files.get('xl/styles.xml')) : null;
  const fonts = all(kids(doc?.documentElement, 'fonts')[0], 'font').map((f) => all(f, 'name')[0]?.getAttribute('val') || '');
  const fills = kids(kids(doc?.documentElement, 'fills')[0], 'fill').map((f) => {
    const p = kids(f, 'patternFill')[0];
    const fg = kids(p, 'fgColor')[0];
    const num = (a) => (fg?.hasAttribute(a) ? Number(fg.getAttribute(a)) : null);
    return { type: p?.getAttribute('patternType') || 'none', rgb: fg?.getAttribute('rgb') || '', indexed: num('indexed'), theme: num('theme'), tint: num('tint') };
  });
  const borders = kids(kids(doc?.documentElement, 'borders')[0], 'border').map((b) => {
    const has = (side) => !!kids(b, side)[0]?.getAttribute('style');
    return { L: has('left') || has('start'), R: has('right') || has('end'), T: has('top'), B: has('bottom') };
  });
  const xfs = kids(kids(doc?.documentElement, 'cellXfs')[0], 'xf').map((x) => ({
    align: kids(x, 'alignment')[0]?.getAttribute('horizontal') || '',
    indent: Number(kids(x, 'alignment')[0]?.getAttribute('indent') || 0),
    font: fonts[Number(x.getAttribute('fontId') || 0)] || '',
    fill: fills[Number(x.getAttribute('fillId') || 0)],
    border: borders[Number(x.getAttribute('borderId') || 0)] || {},
  }));
  return xfs;
}

const cellText = (c, shared) => {
  const t = c.getAttribute('t');
  if (t === 'inlineStr') return all(c, 't').map((x) => x.textContent).join('');
  const v = kids(c, 'v')[0]?.textContent ?? '';
  if (t === 's') return shared[Number(v)] ?? '';
  if (t === 'b') return v === '1' ? 'VERDADERO' : v ? 'FALSO' : '';
  return v;
};

/**
 * Lee un libro .xlsx: { files (Map de partes), sheets: [{ name, path, cells, merges, colW, rowH, defH, defW, area }] }.
 * `cells`: Map 'r,c' → { v (texto), s (estilo), f (tiene fórmula) }.
 */
export async function readWorkbook(blob) {
  const files = await unzipAll(blob);
  if (!files.has('xl/workbook.xml')) throw new Error('No es un libro de Excel .xlsx');
  const wb = parseXml(files.get('xl/workbook.xml'));
  const rels = parseXml(files.get('xl/_rels/workbook.xml.rels') || '<Relationships/>');
  const target = new Map(all(rels.documentElement, 'Relationship').map((r) => [r.getAttribute('Id'), resolve('xl/workbook.xml', r.getAttribute('Target'))]));
  const shared = files.has('xl/sharedStrings.xml')
    ? kids(parseXml(files.get('xl/sharedStrings.xml')).documentElement, 'si').map((si) => all(si, 't').filter((t) => t.parentElement.localName !== 'rPh').map((t) => t.textContent).join(''))
    : [];
  const xfs = readStyles(files);
  const printAreas = new Map(all(wb.documentElement, 'definedName').filter((d) => d.getAttribute('name') === '_xlnm.Print_Area').map((d) => [Number(d.getAttribute('localSheetId')), d.textContent]));
  const sheets = [];
  for (const [i, s] of all(wb.documentElement, 'sheet').entries()) {
    const path = target.get(s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'));
    if (!path || !files.has(path) || !/worksheets\//.test(path)) continue; // hojas de gráficos, etc.
    const doc = parseXml(files.get(path));
    const root = doc.documentElement;
    const fmt = kids(root, 'sheetFormatPr')[0];
    const defH = Number(fmt?.getAttribute('defaultRowHeight') || 15);
    const defW = Number(fmt?.getAttribute('defaultColWidth') || (Number(fmt?.getAttribute('baseColWidth') || 8) + 0.7));
    const colW = [];
    for (const col of all(kids(root, 'cols')[0], 'col')) {
      const a = Number(col.getAttribute('min')), b = Math.min(Number(col.getAttribute('max')), 200);
      for (let c = a; c <= b; c++) colW[c] = col.getAttribute('hidden') === '1' ? 0 : Number(col.getAttribute('width') || defW);
    }
    const cells = new Map();
    const rowH = [];
    let maxR = 0, maxC = 0;
    for (const row of all(kids(root, 'sheetData')[0], 'row')) {
      const r = Number(row.getAttribute('r'));
      if (row.getAttribute('ht')) rowH[r] = Number(row.getAttribute('ht'));
      if (row.getAttribute('hidden') === '1') rowH[r] = 0;
      for (const c of kids(row, 'c')) {
        const p = parseRef(c.getAttribute('r'));
        if (!p) continue;
        const v = cellText(c, shared).replace(/\r/g, '');
        cells.set(`${p.r},${p.c}`, { v, s: Number(c.getAttribute('s') || 0), f: !!kids(c, 'f')[0] });
        if (v.trim()) {
          maxR = Math.max(maxR, p.r);
          maxC = Math.max(maxC, p.c);
        }
      }
    }
    const merges = all(kids(root, 'mergeCells')[0], 'mergeCell').map((m) => parseRange(m.getAttribute('ref'))).filter(Boolean);
    for (const m of merges) {
      maxR = Math.max(maxR, m.r2);
      maxC = Math.max(maxC, m.c2);
    }
    // Zona de impresión (si existe): es el formato «de verdad»
    const pa = printAreas.get(i);
    const area = pa ? parseRange(pa.split(',')[0].replace(/^.*!/, '').replace(/\$/g, '')) : { r1: 1, c1: 1, r2: maxR, c2: maxC };
    area.r2 = Math.min(area.r2, 400);
    area.c2 = Math.min(area.c2, 40);
    sheets.push({ name: s.getAttribute('name'), path, cells, merges, colW, rowH, defH, defW, area, xfs });
  }
  if (!sheets.length) throw new Error('El libro no tiene hojas con celdas');
  return { files, sheets };
}

// ---------- Utilidades de una hoja ----------
export function sheetTools(sh) {
  const cell = (r, c) => sh.cells.get(`${r},${c}`);
  const text = (r, c) => (cell(r, c)?.v || '').trim();
  const xf = (r, c) => sh.xfs[cell(r, c)?.s || 0] || { border: {}, font: '' };
  const mergeAt = new Map();
  for (const m of sh.merges) for (let r = m.r1; r <= m.r2; r++) for (let c = m.c1; c <= m.c2; c++) mergeAt.set(`${r},${c}`, m);
  const merge = (r, c) => mergeAt.get(`${r},${c}`);
  // Bordes de una celda combinada: los de sus celdas de los extremos
  const border = (r, c) => xf(r, c).border;
  const vline = (r, c) => border(r, c).R || border(r, c + 1).L; // línea entre c y c+1
  const width = (c) => sh.colW[c] ?? sh.defW;
  const height = (r) => sh.rowH[r] ?? sh.defH;
  return { cell, text, xf, merge, border, vline, width, height };
}

const BOX_CHARS = new Set(['£', '¨', 'o', 'q', '', '', '□', '☐', '❑', '❏']);
const markFor = (font) => (/wingdings\s*2/i.test(font) ? 'R' : /wingdings/i.test(font) ? 'þ' : '☒');

/** Tramos de una fila: [{ c1, c2, text, ref, covered, colored, mark? }]. */
function segments(sh, T, r) {
  const { c1: A, c2: Z } = sh.area;
  const out = [];
  let c = A;
  while (c <= Z) {
    const m = T.merge(r, c);
    if (m) {
      const covered = m.r1 !== r || m.c1 !== c;
      const t = T.text(m.r1, m.c1);
      out.push({ c1: Math.max(m.c1, A), c2: Math.min(m.c2, Z), text: covered && m.r1 !== r ? '' : t, ref: refOf(m.r1, m.c1), covered: m.r1 !== r, merge: m, colored: colored(T.xf(m.r1, m.c1).fill), font: T.xf(m.r1, m.c1).font });
      c = m.c2 + 1;
      continue;
    }
    const seg = { c1: c, c2: c, text: T.text(r, c), ref: refOf(r, c), covered: false, colored: colored(T.xf(r, c).fill), font: T.xf(r, c).font };
    while (c < Z && !T.vline(r, c) && !T.merge(r, c + 1) && !(seg.text && T.text(r, c + 1))) {
      c++;
      seg.c2 = c;
      if (!seg.text && T.text(r, c)) {
        // texto dentro del tramo: el tramo empieza ahí (lo de antes queda como hueco sin borde)
        if (seg.c2 - 1 >= seg.c1) out.push({ ...seg, c2: c - 1 });
        Object.assign(seg, { c1: c, text: T.text(r, c), ref: refOf(r, c), colored: colored(T.xf(r, c).fill), font: T.xf(r, c).font });
      }
    }
    out.push(seg);
    c++;
  }
  for (const s of out) s.r = r;
  for (const s of out) if (s.text && BOX_CHARS.has(s.text) && (/wingdings/i.test(s.font) || /[□☐❑❏]/.test(s.text))) s.mark = markFor(s.font);
  return out;
}

// ---------- Detección ----------
const isCaps = (t) => /[A-ZÁÉÍÓÚÑ]{3}/.test(t) && t === t.toUpperCase();
const clean = (t) => t.replace(/\s+/g, ' ').replace(/\s*:\s*$/, '').trim();
/** «NOMBRE DEL PROYECTO» → «Nombre del proyecto» (los textos en mayúsculas se leen mejor así en el teléfono). */
const KEEP = new Set(['SAT', 'PID', 'BT', 'MT', 'AT', 'N/A', 'UMA', 'VRF', 'HVAC', 'EPP', 'ID', 'OK', 'RPM', 'CO2', 'DNI', 'RUC']);
export const pretty = (t) => {
  const s = clean(t);
  if (!isCaps(s.replace(/\([^)]*\)/g, ''))) return s;
  // Lo de dentro de los paréntesis (unidades) y las siglas o códigos (con números) se dejan como están
  const low = s.replace(/\([^)]*\)|[^\s()]+/g, (w) => (w.startsWith('(') || KEEP.has(w) || /\d/.test(w) ? w : w.toLowerCase()));
  return low.charAt(0).toUpperCase() + low.slice(1);
};
const norm = (t) => clean(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const CHECK_OK = ['SI', 'S', 'CUMPLE', 'CONFORME', 'OK', 'C', 'BIEN', 'APROBADO'];
const CHECK_NC = ['NO', 'N', 'NO CUMPLE', 'NO CONFORME', 'NC', 'MAL', 'OBSERVADO'];
const CHECK_NA = ['N/A', 'NA', 'NO APLICA', 'N.A.', 'N.A'];
const SIGN_WORDS = /^(nombre|firma|fecha|cargo|dni|empresa)\s*:?$/i;

/** Tipo de campo según la etiqueta. */
function guessType(label) {
  const parts = label.split(' · ');
  const last = parts[parts.length - 1];
  if (/^firma\b/i.test(last)) return 'sign';
  if (/fecha|expiraci[oó]n|vencimiento/i.test(last)) return 'date';
  const unit = /\(([^)]*)\)\s*$/.exec(parts[0]);
  if (unit && !/,|\s\/\s/.test(unit[1]) && !/ - |\s\/\s/.test(parts[0]) && !/serie|modelo|marca|tipo|referencia/i.test(label)) return 'number';
  return 'text';
}

/**
 * Detecta los campos de todas las hojas. Devuelve las secciones de la plantilla: [{ title, fields: [{ id, label, type, x }] }],
 * donde `x` dice dónde se escribe: { sheet (nº de hoja), mode: 'set'|'append'|'check'|'mark'|'lines'|'grid'|'sign', … }.
 */
function detectFields(book) {
  const sections = [];
  let n = 0;
  const nid = () => `x${++n}`;
  book.sheets.forEach((sh, si) => {
    const T = sheetTools(sh);
    const { r1, r2, c1: A, c2: Z } = sh.area;
    // El encabezado (logo, código, revisión, página): filas de las celdas combinadas que empiezan en la primera fila
    const headEnd = Math.max(r1 - 1, ...sh.merges.filter((m) => m.r1 === r1).map((m) => m.r2));
    let sec = null;
    const newSection = (title) => {
      sec = { title: pretty(title) || sh.name, sheetName: sh.name, fields: [] };
      sections.push(sec);
    };
    newSection(sh.name);
    const add = (label, x, type) => {
      let l = pretty(label);
      if (!l) return null;
      // Etiqueta repetida en la misma sección (p. ej. cuatro bloques «Nombre / Marca / …»): bloque nuevo
      if (sec.fields.some((f) => f.label === l)) {
        const base = sec.base || sec.title;
        const k = (sec.group || 1) + 1;
        const prevTitle = sec.title;
        sections.push((sec = { title: `${base} ${k}`, sheetName: sh.name, fields: [], base, group: k }));
        if (k === 2) {
          const first = sections[sections.length - 2];
          if (first.title === prevTitle) first.title = `${base} 1`;
        }
      }
      const f = { id: nid(), label: l, type: type || guessType(l), x: { sheet: si, ...x } };
      sec.fields.push(f);
      return f;
    };
    const live = (r) => segments(sh, T, r).filter((s) => !s.covered);
    const segW = (s) => {
      let w = 0;
      for (let c = s.c1; c <= s.c2; c++) w += T.width(c);
      return w;
    };
    // Texto que no cabe en su celda y se sale a la siguiente (vacía): esa celda es parte de la etiqueta, no una casilla
    const rightAligned = (seg) => ['right', 'center', 'centerContinuous'].includes(T.xf(seg.r, seg.c1).align);
    const spills = (prev, s) => prev?.text && !prev.merge && s.c1 === prev.c2 + 1 && !rightAligned(prev) &&
      prev.text.trim().length + T.xf(prev.r, prev.c1).indent * 1.5 > segW(prev) * 1.1;
    // Una casilla tiene borde a ambos lados (los huecos sin bordes entre dos etiquetas no lo son)
    const walled = (s) => (s.c1 === A ? T.border(s.r, A).L || !!s.merge : T.vline(s.r, s.c1 - 1)) && T.vline(s.r, s.c2);
    const isBox = (s, prev) => !s.text && !s.covered && walled(s) && !spills(prev, s) && (!s.colored || (prev?.text && /:\s*$/.test(prev.text)));
    const isAppend = (s, next) => s.text && !s.mark && ((/^[^:]{2,45}:/.test(s.text) && !(next && isBox(next, s) && !/:\s*\S/.test(s.text))) || (SIGN_WORDS.test(s.text.trim()) && !(next && isBox(next, s))));
    const rowHasInputs = (r) => {
      const segs = live(r);
      return segs.some((s, i) => isBox(s, segs[i - 1]) || isAppend(s, segs[i + 1]));
    };
    let headers = [];
    let lastHeaderRow = -9;
    let labelMerge = null;
    let checkCols = null;
    let grid = null;
    const headerFor = (s) => headers.filter((h) => h.c1 <= s.c1 && s.c2 <= h.c2).map((h) => pretty(h.text));
    for (let r = headEnd + 1; r <= r2; r++) {
      const segs = live(r);
      if (!segs.length) continue;
      const texts = segs.filter((s) => s.text && !s.mark);
      if (labelMerge && r > labelMerge.r2) labelMerge = null;
      // Opciones con casillas (☐ Aceptable ☐ No aceptable)
      if (segs.some((s) => s.mark)) {
        const refs = {};
        let mark = 'X';
        segs.forEach((s, i) => {
          if (!s.mark) return;
          const lab = [...segs.slice(0, i)].reverse().find((x) => x.text && !x.mark);
          if (lab) refs[pretty(lab.text)] = s.ref;
          mark = s.mark;
        });
        const opts = Object.keys(refs);
        const label = texts.find((t) => !opts.includes(pretty(t.text)))?.text || 'Resultado';
        if (opts.length) add(label, { mode: 'mark', refs, mark }, 'select').options = opts;
        grid = null;
        continue;
      }
      // Títulos SI / NO / N/A → puntos de inspección
      const cols = {};
      for (const s of texts) {
        const t = norm(s.text);
        if (CHECK_OK.includes(t)) cols.ok = s;
        else if (CHECK_NC.includes(t)) cols.nc = s;
        else if (CHECK_NA.includes(t)) cols.na = s;
      }
      if (cols.ok && cols.nc) {
        checkCols = cols;
        grid = null;
        continue;
      }
      if (checkCols) {
        const desc = segs[0].text && segs[0].c2 < checkCols.ok.c1 ? segs[0] : null;
        const at = (h) => (h ? segs.find((s) => s.c1 <= h.c1 && h.c1 <= s.c2) : null);
        if (desc && !at(checkCols.ok)?.text) {
          const refs = {};
          for (const k of ['ok', 'nc', 'na']) if (checkCols[k]) refs[k] = refOf(r, checkCols[k].c1);
          add(desc.text, { mode: 'check', refs, mark: 'X' }, 'check');
          continue;
        }
        checkCols = null;
        if (!texts.length) continue;
      }
      // Texto largo: un título y debajo varias filas vacías a todo lo ancho
      if (texts.length === 1 && segs.length === 1) {
        const lines = [];
        for (let k = r + 1; k <= r2; k++) {
          const ks = segments(sh, T, k);
          if (ks.length !== 1 || ks[0].text || ks[0].colored || ks[0].covered || ks[0].c2 - ks[0].c1 + 1 < (Z - A + 1) * 0.6) break;
          const bd = T.border(k, ks[0].c1);
          if (!(bd.L || bd.B || bd.T)) break; // fila sin bordes: ya no es parte del recuadro
          lines.push(ks[0].ref);
        }
        if (lines.length >= 3) {
          const span = segments(sh, T, r + 1)[0];
          let w = 0;
          for (let c = span.c1; c <= span.c2; c++) w += T.width(c);
          add(texts[0].text, { mode: 'lines', refs: lines, chars: Math.max(20, Math.round(w * 0.9)) }, 'textarea');
          r += lines.length;
          grid = null;
          continue;
        }
      }
      // Fila de títulos de columna (Proyecto / Real…): solo textos y debajo, casillas
      const boxesHere = segs.some((s, i) => isBox(s, segs[i - 1]));
      const appendsHere = segs.some((s, i) => isAppend(s, segs[i + 1]));
      if (!boxesHere && !appendsHere && texts.length >= 2 && texts.every((t) => t.text.length <= 45)) {
        let k = r + 1;
        while (k <= r2 && k - r <= 3 && !rowHasInputs(k) && live(k).every((s) => !s.text || s.text.length <= 45) && live(k).some((s) => s.text)) k++;
        if (k <= r2 && rowHasInputs(k)) {
          if (lastHeaderRow !== r - 1) headers = [];
          const inputs = live(k);
          texts.forEach((t, i) => {
            const under = inputs.some((s, j) => s.c1 >= t.c1 && s.c1 <= t.c2 && (isBox(s, inputs[j - 1]) || isAppend(s, inputs[j + 1])));
            if (i === 0 && !under) {
              if (isCaps(t.text)) newSection(t.text);
              else if (t.merge && t.merge.r2 > r) labelMerge = { text: t.text, r2: t.merge.r2 };
              else labelMerge = { text: t.text, r2: k };
            } else headers.push({ c1: t.c1, c2: t.c2, text: t.text });
          });
          // Bloque de firmas (Subcontratista / Consorcio / Supervisión con Nombre, Firma, Fecha debajo)
          if (inputs.some((s) => SIGN_WORDS.test((s.text || '').trim()) || /^(nombre|firma)\s*:/i.test(s.text || ''))) newSection('Firmas');
          lastHeaderRow = r;
          grid = null;
          continue;
        }
      }
      // Sección: texto en mayúsculas sin casilla al lado
      let start = 0;
      if (segs[0].text && isCaps(segs[0].text) && !isAppend(segs[0], segs[1]) && !(segs[1] && isBox(segs[1], segs[0]))) {
        newSection(segs[0].text);
        headers = [];
        start = 1;
        grid = null;
      }
      // Fila solo de casillas bajo títulos de columna → tabla
      const rowBoxes = segs.filter((s, i) => i >= start && isBox(s, segs[i - 1]));
      // Los títulos de columna dejan de valer en cuanto una fila no tiene ninguna casilla debajo de ellos
      if (headers.length && !segs.some((s, i) => (isBox(s, segs[i - 1]) || isAppend(s, segs[i + 1])) && headerFor(s).length)) headers = [];
      if (!texts.length && rowBoxes.length >= 2 && headers.length && !(labelMerge && segs[0].c1 > A)) {
        const colsKey = rowBoxes.map((s) => s.c1).join(',');
        if (grid && grid.key === colsKey && grid.row === r - 1) {
          grid.field.x.rows.push(rowBoxes.map((s) => s.ref));
          grid.row = r;
        } else {
          const labels = rowBoxes.map((s) => headerFor(s).join(' · ') || colName(s.c1));
          const f = add(sec.fields.length ? `${sec.title} (tabla)` : sec.title, { mode: 'grid', cols: labels, rows: [rowBoxes.map((s) => s.ref)] }, 'grid');
          grid = f ? { key: colsKey, row: r, field: f } : null;
        }
        continue;
      }
      grid = null;
      // Etiquetas con su casilla, y etiquetas «Nombre:» que se completan
      let prev = null;
      let lastBase = '';
      const rowLabel = labelMerge && segs[0].c1 > A ? labelMerge.text : '';
      for (let i = start; i < segs.length; i++) {
        const s = segs[i];
        if (s.text) {
          if (isAppend(s, segs[i + 1])) {
            const m = /^([^:]*:)\s*([\s\S]*)$/.exec(s.text);
            const label = [...headerFor(s), pretty(m ? m[1] : s.text)].join(' · ');
            const def = m ? m[2].trim() : '';
            const f = add(label, { mode: 'append', ref: s.ref, prefix: m ? `${m[1]} ` : `${s.text.trim()}: ` });
            if (f && def) f.default = def;
            if (f && f.type === 'sign') f.x = { sheet: si, mode: 'sign', ref: s.ref, label: s.text.trim() };
            prev = null;
            continue;
          }
          prev = s;
          continue;
        }
        if (!isBox(s, prev)) {
          if (!spills(prev, s)) prev = null;
          continue;
        }
        // Dos casillas seguidas tras la etiqueta y sin títulos: la primera es la continuación de la etiqueta
        const next = segs[i + 1];
        if (prev && !rightAligned(prev) && next && isBox(next, s) && !headerFor(s).length && !headerFor(next).length) continue;
        // Varias casillas tras una etiqueta solo si cada una tiene su título de columna (P. Cerrada / P. Abierta)
        const base = prev ? prev.text : rowLabel || (headerFor(s).length ? lastBase : '');
        if (base) {
          lastBase = base;
          const label = [pretty(base), ...headerFor(s)].join(' · ');
          add(label, { mode: 'set', ref: s.ref });
        }
        prev = null;
      }
    }
  });
  // Firmas: por persona (columna) y no por fila
  for (const s of sections) {
    if (s.title !== 'Firmas') continue;
    const pos = (f) => parseRef(f.x.ref) || { r: 0, c: 0 };
    s.fields.sort((a, b) => pos(a).c - pos(b).c || pos(a).r - pos(b).r);
  }
  return sections.filter((s) => s.fields.length);
}

/** Lee el archivo y devuelve { sections, title } para una plantilla nueva. */
export async function importExcelTemplate(blob, fileName = '') {
  const book = await readWorkbook(blob);
  const sections = detectFields(book);
  // Título: el texto más largo del encabezado de la primera hoja (suele ser «Protocolo … de …»)
  const sh = book.sheets[0];
  const headEnd = Math.max(0, ...sh.merges.filter((m) => m.r1 === sh.area.r1).map((m) => m.r2));
  let title = '';
  for (const [k, c] of sh.cells) if (Number(k.split(',')[0]) <= headEnd && c.v.trim().length > title.length) title = c.v.trim();
  return { sections, title: title.replace(/\s+/g, ' '), name: fileName.replace(/\.xlsx$/i, ''), sheets: book.sheets.map((s) => s.name) };
}

/** Celdas donde escribe un campo (para resaltarlas en la vista de la hoja). */
export function fieldCells(f) {
  const x = f.x || {};
  if (x.ref) return [x.ref];
  if (x.mode === 'check' || x.mode === 'mark') return Object.values(x.refs || {});
  if (x.mode === 'lines') return x.refs || [];
  if (x.mode === 'grid') return (x.rows || []).flat();
  return [];
}
