// Leer el texto de los documentos de Especificaciones (nº 289), en el propio dispositivo y sin conexión: PDF, Word (.docx), Excel (.xlsx),
// texto e imágenes. Las páginas escaneadas se reconocen con el mismo lector que los planos (OCR), de una en una y en segundo plano.
// Resultado, en `meta` (no se sincroniza: cada dispositivo lee su archivo): { kind, pages, pending: [páginas por reconocer], error,
// passages: [{ p: página, h: título del apartado, c: títulos de los que lo contienen, t: texto, b: [x0, y0, x1, y1] en 0-1 de la página }] }.

import { db, fileBlob, specKey } from '../core/db.js';
import { logError } from '../core/errors.js';
import { whenCalm } from '../core/perf.js';
import { zipEntries, zipEntryBlob } from '../core/zip.js';
import { loadPdfJs } from '../media/media.js';
import { withDoc } from '../plans/hires.js';
import { openPageReader } from '../plans/ocr.js';
import { fold } from './specwords.js';

const MAX = 620; // letras por párrafo citado
const MIN = 200;
const READER = 2; // versión de la lectura: lo leído con otra se vuelve a leer (nº 290)
const SCAN_MIN = 25; // con menos letras, la página es una imagen

/** Tipo de documento por su extensión; null = se guarda, pero no se puede leer. */
export function specKind(name = '') {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  return { pdf: 'pdf', docx: 'docx', xlsx: 'xlsx', xlsm: 'xlsx', txt: 'text', md: 'text', csv: 'text', jpg: 'image', jpeg: 'image', png: 'image', webp: 'image' }[ext] || null;
}

// ---------- De líneas a párrafos ----------
const NUMBERED = /^(?:\d{1,2}(?:\.\d{1,3}){1,5}[.)]?|\d{1,2}[.)])\s+(?=[A-ZÁÉÍÓÚÑ¿])/;
const NAMED = /^(CAP[IÍ]TULO|ANEXO|AP[EÉ]NDICE|SECCI[OÓ]N|T[IÍ]TULO|ART[IÍ]CULO)\b/i;
const SINGLE = /^\d{1,2}[.)]\s/; // «3. Concreto»: un apartado o un punto de una lista
/** ¿Es un título? `next`: la línea siguiente. `big`: letra mayor que la del texto (solo se sabe en los PDF). */
function isHeading(t, next = '', big = false) {
  if (t.length > 110 || /[.;,:]$/.test(t) || !/\p{L}{3}/u.test(t)) return false;
  if ((big && /^["«¿¡(]?[A-ZÁÉÍÓÚÑ\d]/.test(t)) || (NAMED.test(t) && t.length < 80)) return true;
  if (!NUMBERED.test(t)) return false;
  return !SINGLE.test(t) || t === t.toUpperCase() || (t.length <= 60 && !SINGLE.test(next) && /^["«¿(]?[A-ZÁÉÍÓÚÑ\d]/.test(next));
}
/** Entra en un apartado: `state.h`, su título; `state.c`, los de los apartados que lo contienen («5 Ductos» de «5.3 Aislamiento»). */
function enter(state, t, level = (t.match(/^\d{1,2}(?:\.\d{1,3})*/)?.[0].split('.').length || 1)) {
  state.path = (state.path || []).filter((x) => x.level < level);
  state.c = state.path.map((x) => x.t).join(' · ');
  state.path.push({ level, t });
  state.h = t;
}
const TOC = /(\.{4,}|(?:\. ){4,}|…{2,}|_{4,})\s*\d+$/; // línea del índice: «5.3 Ductos ........ 34»

/** Junta líneas { t, x0, y0, x1, y1 } (en 0-1 de la página `p`) en párrafos. `state.h`: apartado en el que se está. */
function toPassages(lines, p, state) {
  const out = [];
  let cur = null;
  const flush = () => {
    if (cur?.t) out.push(cur);
    else if (cur?.h && cur.b) out.push({ ...cur, t: cur.h, h: '' }); // un apartado sin texto debajo también se puede buscar
    cur = null;
  };
  let last = null;
  // La letra del texto: la altura con más letras de la página
  const heights = new Map();
  for (const l of lines) if (l.h) heights.set(Math.round(l.h * 2), (heights.get(Math.round(l.h * 2)) || 0) + l.t.length);
  const normal = [...heights].sort((a, b) => b[1] - a[1])[0]?.[0] / 2 || 0;
  state.normal = Math.max(state.normal || 0, normal && lines.length > 12 ? normal : 0) || normal;
  let wasBig = false;
  for (const [i, l] of lines.entries()) {
    const t = l.t.trim();
    if (!t || TOC.test(t)) continue;
    const big = !!l.h && l.h > state.normal * 1.15;
    const high = Math.max(0.006, l.y1 - l.y0);
    const gap = last ? l.y0 - last.y1 : 0;
    last = l;
    if (isHeading(t, lines[i + 1]?.t.trim(), big)) {
      if (wasBig && big && cur && !cur.t && !NUMBERED.test(t) && gap < high && `${cur.h} ${t}`.length < 140) {
        state.h = cur.h = state.path.at(-1).t = `${cur.h} ${t}`; // un título en dos líneas
        cur.b = [Math.min(cur.b[0], l.x0), cur.b[1], Math.max(cur.b[2], l.x1), l.y1];
        continue;
      }
      flush();
      enter(state, t);
      wasBig = big;
      cur = { p, h: t, c: state.c, t: '', b: [l.x0, l.y0, l.x1, l.y1] };
      continue;
    }
    wasBig = false;
    if (cur && (cur.t.length > MAX || (cur.t.length > MIN && (gap > high * 0.9 || gap < -0.05)))) flush();
    cur ||= { p, h: state.h, c: state.c, t: '', b: null };
    cur.t = /[a-záéíóúñ]-$/.test(cur.t) && /^[a-záéíóúñ]/.test(t) ? cur.t.slice(0, -1) + t : cur.t ? `${cur.t}\n${t}` : t;
    cur.b = cur.b ? [Math.min(cur.b[0], l.x0), Math.min(cur.b[1], l.y0), Math.max(cur.b[2], l.x1), Math.max(cur.b[3], l.y1)] : [l.x0, l.y0, l.x1, l.y1];
  }
  flush();
  return out.map((x) => ({ ...x, b: x.b.map((v) => Math.round(v * 1e4) / 1e4) }));
}

/** Encabezados y pies que se repiten en muchas páginas (nombre del proyecto, código, «Página 3 de 80»): estorban al buscar. */
function dropRepeated(pages) {
  if (pages.length < 4) return;
  const key = (t) => fold(t).replace(/\d+/g, '#').replace(/\s+/g, '');
  const seen = new Map();
  for (const lines of pages) for (const k of new Set(lines.filter((l) => l.y1 < 0.16 || l.y0 > 0.86).map((l) => key(l.t)))) seen.set(k, (seen.get(k) || 0) + 1);
  const limit = Math.max(3, pages.filter((l) => l.length).length * 0.4);
  for (const [i, lines] of pages.entries()) pages[i] = lines.filter((l) => !((l.y1 < 0.16 || l.y0 > 0.86) && seen.get(key(l.t)) >= limit));
}

// ---------- PDF ----------
/** Líneas de una página: pdf.js da trozos sueltos; los de la misma altura van juntos, con un espacio si están separados. */
function pdfLines(items, vp, Util) {
  const out = [];
  let cur = null;
  for (const it of items) {
    if (!it.str?.trim()) continue;
    const m = Util.transform(vp.transform, it.transform);
    const h = Math.hypot(m[2], m[3]) || 1;
    const turned = Math.abs(m[1]) > Math.abs(m[0]);
    const x0 = m[4], y = m[5], x1 = turned ? x0 + h : x0 + it.width;
    if (cur && !turned && Math.abs(y - cur.y) < h * 0.45 && x0 > cur.x1 - h) {
      cur.t += (x0 - cur.x1 > h * 0.15 && !/\s$/.test(cur.t) ? ' ' : '') + it.str;
      cur.x1 = Math.max(cur.x1, x1);
      cur.h = Math.max(cur.h, h);
    } else {
      if (cur) out.push(cur);
      cur = { t: it.str, x0, x1, y, h };
    }
  }
  if (cur) out.push(cur);
  const W = vp.width, H = vp.height;
  return out.map((l) => ({ t: l.t.replace(/\s+/g, ' '), h: l.h, x0: l.x0 / W, x1: l.x1 / W, y0: (l.y - l.h) / H, y1: (l.y + l.h * 0.25) / H }));
}

const readPdf = (fileId) => withDoc(fileId, async (doc) => {
  const { Util } = await loadPdfJs();
  const pages = [];
  const pending = [];
  for (let n = 1; n <= doc.numPages; n++) {
    await whenCalm();
    const page = await doc.getPage(n);
    const lines = pdfLines((await page.getTextContent()).items, page.getViewport({ scale: 1 }), Util);
    if (lines.reduce((k, l) => k + l.t.length, 0) < SCAN_MIN) pending.push(n);
    pages.push(lines);
    page.cleanup();
  }
  dropRepeated(pages);
  const state = { h: '' };
  return { pages: doc.numPages, pending, passages: pages.flatMap((lines, i) => toPassages(lines, i + 1, state)) };
});

// ---------- Word, Excel y texto ----------
async function zipXml(blob) {
  const entries = new Map((await zipEntries(blob)).map((e) => [e.name, e]));
  return async (name) => (entries.has(name) ? new DOMParser().parseFromString(await (await zipEntryBlob(blob, entries.get(name))).text(), 'application/xml') : null);
}
const tags = (node, name) => [...(node?.getElementsByTagNameNS('*', name) || [])];
const attr = (node, name) => [...(node?.attributes || [])].find((a) => a.localName === name)?.value || '';

/** Filas de una tabla en párrafos que repiten la cabecera: así «espesor» y su valor quedan juntos. */
function tablePassages(rows, p, h, c) {
  const list = rows.map((r) => Array.from(r, (c) => (c || '').trim())).filter((r) => r.some(Boolean)).map((r) => r.slice(0, r.findLastIndex(Boolean) + 1).map((c) => c || '—').join(' · '));
  const out = [];
  const head = list.length > 2 && list[0].length < 300 ? list.shift() : '';
  let t = head;
  for (const row of list) {
    if (t.length > head.length && t.length + row.length > MAX) {
      out.push({ p, h, c, t });
      t = head;
    }
    t += (t ? '\n' : '') + row;
  }
  if (t) out.push({ p, h, c, t });
  return out;
}

async function readDocx(blob) {
  const body = tags(await (await zipXml(blob))('word/document.xml'), 'body')[0];
  if (!body) throw new Error('no es un documento de Word');
  const textOf = (node) => tags(node, '*').map((n) => (n.localName === 't' ? n.textContent : n.localName === 'tab' ? ' ' : n.localName === 'br' ? '\n' : '')).join('');
  const passages = [];
  const state = { h: '' };
  let t = '';
  const flush = () => {
    if (t) passages.push({ p: 0, h: state.h, c: state.c, t });
    t = '';
  };
  const walk = (node) => {
    for (const el of node.children) {
      if (el.localName === 'tbl') {
        flush();
        passages.push(...tablePassages(tags(el, 'tr').map((r) => [...r.children].filter((c) => c.localName === 'tc').map(textOf)), 0, state.h, state.c));
      } else if (el.localName === 'p') {
        const s = textOf(el).trim();
        if (!s) continue;
        const style = attr(tags(el, 'pStyle')[0], 'val');
        if (/^TOC|^TDC|^Tabladecontenido/i.test(style) || TOC.test(s)) continue;
        const level = s.length < 200 && +style.match(/^(?:heading|t[ií]?tulo|ttulo)\s*(\d)/i)?.[1];
        if (level || isHeading(s)) {
          const bare = !t && passages.at(-1)?.h !== state.h && state.h;
          flush();
          if (bare) passages.push({ p: 0, h: '', t: bare });
          enter(state, s, level || undefined);
          continue;
        }
        if (t.length > MIN && t.length + s.length > MAX) flush();
        t += (t ? '\n' : '') + s;
      } else if (el.localName === 'sdt' || el.localName === 'sdtContent') walk(el);
    }
  };
  walk(body);
  flush();
  return { pages: 0, pending: [], passages };
}

async function readXlsx(blob) {
  const xml = await zipXml(blob);
  const book = await xml('xl/workbook.xml');
  if (!book) throw new Error('no es un libro de Excel');
  const rels = new Map(tags(await xml('xl/_rels/workbook.xml.rels'), 'Relationship').map((r) => [attr(r, 'Id'), attr(r, 'Target')]));
  const plain = (n) => tags(n, 't').filter((x) => x.parentNode.localName !== 'rPh').map((x) => x.textContent).join('');
  const shared = tags(await xml('xl/sharedStrings.xml'), 'si').map(plain);
  // Las fechas son números: se sabe por el formato de la celda
  const styles = await xml('xl/styles.xml');
  const dateFmt = new Set(tags(styles, 'numFmt').filter((n) => /[dy]/i.test(attr(n, 'formatCode').replace(/"[^"]*"|\[[^\]]*\]/g, ''))).map((n) => attr(n, 'numFmtId')));
  const isDate = tags(tags(styles, 'cellXfs')[0], 'xf').map((x) => dateFmt.has(attr(x, 'numFmtId')) || (+attr(x, 'numFmtId') >= 14 && +attr(x, 'numFmtId') <= 22));
  const cell = (c) => {
    const type = attr(c, 't');
    if (type === 'inlineStr') return plain(c);
    const v = tags(c, 'v')[0]?.textContent ?? '';
    if (type === 's') return shared[+v] || '';
    if (type === 'b') return v === '1' ? 'Sí' : 'No';
    if (v && !type && isDate[+attr(c, 's')]) return new Date(Math.round((+v - 25569) * 864e5)).toLocaleDateString('es', { timeZone: 'UTC' });
    return type !== 'str' && type !== 'e' && v && Number.isFinite(+v) ? String(Math.round(+v * 1e6) / 1e6) : v;
  };
  const passages = [];
  const sheets = tags(book, 'sheet');
  for (const [i, s] of sheets.entries()) {
    const target = rels.get([...s.attributes].find((a) => a.localName === 'id')?.value) || '';
    const doc = await xml(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    const rows = tags(doc, 'row').slice(0, 20000).map((r) => {
      const out = [];
      for (const c of tags(r, 'c')) {
        // Las celdas vacías no vienen: la letra de la columna dice el sitio
        const col = [...(attr(c, 'r').match(/^[A-Z]+/)?.[0] || '')].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0);
        out[col ? col - 1 : out.length] = cell(c);
      }
      return out;
    });
    passages.push(...tablePassages(rows, i + 1, `Hoja «${attr(s, 'name')}»`));
  }
  return { pages: sheets.length, pending: [], passages };
}

async function readText(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = new TextDecoder().decode(bytes);
  if (text.includes('\ufffd')) text = new TextDecoder('windows-1252').decode(bytes); // guardado con Windows, sin UTF-8
  const state = { h: '' };
  const lines = text.split(/\r?\n/).map((t, i) => ({ t: t.replace(/^#+\s*/, ''), x0: 0, x1: 1, y0: i * 0.01, y1: i * 0.01 + 0.01 }));
  return { pages: 0, pending: [], passages: toPassages(lines, 0, state).map(({ b, ...x }) => x) };
}

// ---------- Guardar y leer en segundo plano ----------
const memo = new Map(); // fileId → índice leído
/** Texto de un documento ya leído, o null. */
export async function specText(spec) {
  if (!memo.has(spec.fileId)) {
    const saved = await db.metaGet(specKey(spec.fileId)).catch(() => null);
    if (!saved || saved.v !== READER) return null;
    memo.set(spec.fileId, saved);
  }
  return memo.get(spec.fileId);
}
async function store(spec, data) {
  memo.set(spec.fileId, data);
  if (await db.get('files', spec.fileId)) await db.metaSet(specKey(spec.fileId), data); // borrado mientras se leía
  tell();
}
/** Las pantallas que muestran el estado de los documentos se enteran con este evento. */
const tell = () => window.dispatchEvent(new Event('obraplan:specs'));

/** Qué se está leyendo ahora: { fileId, page?, left? } o null. */
let now = null;
export const readingNow = () => now;
const queue = [];
let running = null;

/** Lee los documentos que falten: primero el texto de todos y después las páginas escaneadas. Se puede llamar las veces que haga falta. */
export function readSpecs(specs) {
  for (const s of specs) if (specKind(s.name) && !queue.some((q) => q.fileId === s.fileId)) queue.push(s);
  running ||= work().catch(logError('Especificaciones: leer documentos')).finally(() => {
    running = now = null;
    tell();
  });
  return running;
}

async function work() {
  const scans = [];
  for (;;) {
    while (queue.length) {
      const spec = queue.shift();
      let data = await specText(spec);
      if (!data) data = await readOne(spec);
      if (data?.pending.length && !data.stopped && !scans.some((s) => s.fileId === spec.fileId)) scans.push(spec);
    }
    const next = scans.shift();
    if (!next) return;
    await readScans(next);
  }
}

async function readOne(spec) {
  const kind = specKind(spec.name);
  now = { fileId: spec.fileId };
  tell();
  const blob = await fileBlob(spec.fileId).catch(() => null);
  if (!blob) return null; // sin conexión y aún sin descargar: se intentará la próxima vez
  let data;
  try {
    data = kind === 'pdf' ? await readPdf(spec.fileId) : kind === 'docx' ? await readDocx(blob) : kind === 'xlsx' ? await readXlsx(blob)
      : kind === 'text' ? await readText(blob) : { pages: 1, pending: [1], passages: [] };
  } catch (e) {
    data = { pages: 0, pending: [], passages: [], error: e?.name === 'PasswordException' ? 'Está protegido con contraseña' : 'El archivo está dañado o no se puede leer' };
  }
  // Las páginas escaneadas que ya se reconocieron con la versión anterior no se reconocen otra vez: tardan minutos
  const old = await db.metaGet(specKey(spec.fileId)).catch(() => null);
  const done = old && old.v !== READER ? data.pending.filter((n) => !old.pending.includes(n)) : [];
  if (done.length) {
    data.pending = data.pending.filter((n) => !done.includes(n));
    data.passages = [...data.passages, ...old.passages.filter((x) => done.includes(x.p))].sort((a, b) => a.p - b.p);
  }
  await store(spec, { kind, v: READER, at: Date.now(), ...data, ...(old?.stopped && data.pending.length ? { stopped: true } : {}) });
  return memo.get(spec.fileId);
}

/** Página dibujada en un lienzo para leerla: ~200 ppp, como mucho 8 Mpx. */
async function pageCanvas(spec, kind, n) {
  const c = document.createElement('canvas');
  const draw = (w, h, max) => {
    const k = Math.min(max, Math.sqrt(8e6 / (w * h)));
    c.width = Math.round(w * k);
    c.height = Math.round(h * k);
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    return { g, k };
  };
  if (kind === 'image') {
    const img = await createImageBitmap(await fileBlob(spec.fileId));
    const { g } = draw(img.width, img.height, 2);
    g.drawImage(img, 0, 0, c.width, c.height);
    img.close();
    return c;
  }
  await withDoc(spec.fileId, async (doc) => {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const { g, k } = draw(vp.width, vp.height, 2.8);
    await page.render({ canvasContext: g, viewport: page.getViewport({ scale: k }) }).promise;
    page.cleanup();
  });
  return c;
}

/** Reconoce las páginas escaneadas que falten. Lo leído se va guardando: si se cierra la app, sigue donde iba. */
async function readScans(spec) {
  let data = await specText(spec);
  let reader = null;
  try {
    reader = await openPageReader();
    while (data.pending.length && !data.stopped) {
      const n = data.pending[0];
      now = { fileId: spec.fileId, page: n, left: data.pending.length };
      tell();
      await whenCalm();
      const canvas = await pageCanvas(spec, data.kind, n);
      const W = canvas.width, H = canvas.height;
      const lines = (await reader.read(canvas)).map((l) => ({ t: l.t, x0: l.x0 / W, x1: l.x1 / W, y0: l.y0 / H, y1: l.y1 / H }));
      canvas.width = canvas.height = 0;
      data = await specText(spec); // «Detener» pudo cambiarlo
      const before = data.passages.filter((x) => x.p < n);
      const fresh = toPassages(lines, n, { h: before.at(-1)?.h || '', c: before.at(-1)?.c || '' });
      data = { ...data, at: Date.now(), pending: data.pending.filter((x) => x !== n), passages: [...before, ...fresh, ...data.passages.filter((x) => x.p > n)] };
      if (!(await db.get('files', spec.fileId))) return;
      await store(spec, data);
    }
  } catch (e) {
    // Sin el lector (primera vez sin conexión) se queda pendiente; una página que no se deja leer no para las demás la próxima vez
    if (!e.ocrLoad) {
      logError('Especificaciones: página escaneada')(e);
      await store(spec, { ...data, pending: data.pending.slice(1) });
    }
  } finally {
    await reader?.close();
  }
}

/** Parar o continuar la lectura de las páginas escaneadas de un documento. */
export async function stopReading(spec, stopped) {
  const data = await specText(spec);
  if (!data) return;
  await store(spec, { ...data, stopped });
  if (!stopped) readSpecs([spec]);
}
