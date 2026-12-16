// Protocolos desde Excel (nº 213): escribe los datos de un parte en su formato .xlsx original.
// Se cambian solo las celdas de los campos (con su estilo de siempre) y se añaden las firmas como imágenes; el resto del
// libro (formato, logos, celdas combinadas, fórmulas, área de impresión) se copia tal cual.
import { fileBlob } from '../core/db.js';
import { storeZip, unzipAll } from '../core/zip.js';
import { parseRef, relsPath } from './excelform.js';

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
const XDR = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const td = new TextDecoder();
const te = new TextEncoder();
const parse = (bytes) => new DOMParser().parseFromString(typeof bytes === 'string' ? bytes : td.decode(bytes), 'application/xml');
const kids = (el, name) => (el ? [...el.children].filter((c) => c.localName === name) : []);
const serialize = (doc) => {
  const s = new XMLSerializer().serializeToString(doc);
  return te.encode(s.startsWith('<?xml') ? s : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${s}`);
};

/** dd/mm/aaaa (como se escribe a mano en los protocolos). */
const fmtDay = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso.split('-').reverse().join('/') : iso || '');

/** Reparte un texto en líneas de como mucho `max` caracteres (respeta los saltos de línea). */
function wrapLines(text, max) {
  const out = [];
  for (const para of String(text || '').split('\n')) {
    let line = '';
    for (const w of para.split(/\s+/).filter(Boolean)) {
      if (line && (line + ' ' + w).length > max) {
        out.push(line);
        line = '';
      }
      line = line ? `${line} ${w}` : w;
      while (line.length > max) {
        out.push(line.slice(0, max));
        line = line.slice(max);
      }
    }
    out.push(line);
  }
  while (out.length && !out[out.length - 1]) out.pop();
  return out;
}

/** Celdas que hay que escribir para cada hoja: { [nº hoja]: { cells: Map ref → valor, images: [{ ref, fileId, label }] } }. */
function plannedWrites(template, values) {
  const plan = {};
  const sheet = (i) => (plan[i] ||= { cells: new Map(), images: [], centered: new Set() });
  const fields = template.sections.flatMap((s) => s.fields).filter((f) => f.x);
  const notes = {}; // observaciones de los puntos no conformes, por hoja
  for (const f of fields) {
    const x = f.x;
    const v = values[f.id];
    const S = sheet(x.sheet);
    const empty = v == null || v === '' || (Array.isArray(v) && !v.some((r) => (Array.isArray(r) ? r.some(Boolean) : r)));
    switch (x.mode) {
      case 'set':
        if (!empty) S.cells.set(x.ref, f.type === 'number' && typeof v === 'number' ? v : f.type === 'date' ? fmtDay(v) : String(v));
        break;
      case 'append': {
        const val = empty ? f.default || '' : f.type === 'date' ? fmtDay(v) : String(v);
        if (val || !empty) S.cells.set(x.ref, `${x.prefix}${val}`);
        break;
      }
      case 'check':
        if (v?.result && x.refs[v.result]) {
          S.cells.set(x.refs[v.result], x.mark || 'X');
          S.centered.add(x.refs[v.result]);
        }
        if (v?.note?.trim()) (notes[x.sheet] ||= []).push(`${f.label.replace(/[.\s]+$/, '')}: ${v.note.trim()}`);
        break;
      case 'mark':
        if (v && x.refs[v]) S.cells.set(x.refs[v], x.mark || 'X');
        break;
      case 'lines':
        f.text = String(v || '');
        break;
      case 'grid':
        if (Array.isArray(v)) v.forEach((row, ri) => (row || []).forEach((cell, ci) => {
          const ref = x.rows[ri]?.[ci];
          if (ref && cell !== '' && cell != null) S.cells.set(ref, String(cell));
        }));
        break;
      case 'sign':
        if (v?.fileId) {
          S.cells.set(x.ref, `${x.label} ${v.name ? `(${v.name})` : ''}`.trim());
          S.images.push({ ref: x.ref, fileId: v.fileId });
        } else if (v?.name) S.cells.set(x.ref, `${x.label} ${v.name}`);
        break;
    }
  }
  // Texto largo: en sus filas, con las observaciones de los puntos no conformes al final
  for (const f of fields) {
    if (f.x.mode !== 'lines') continue;
    const extra = notes[f.x.sheet] ? `${f.text ? '\n' : ''}No conformidades:\n${notes[f.x.sheet].map((n) => `- ${n}`).join('\n')}` : '';
    delete notes[f.x.sheet];
    const lines = wrapLines(`${f.text}${extra}`, f.x.chars || 100);
    const refs = f.x.refs;
    if (lines.length > refs.length) lines.splice(refs.length - 1, Infinity, lines.slice(refs.length - 1).join(' '));
    lines.forEach((l, i) => l && sheet(f.x.sheet).cells.set(refs[i], l));
    delete f.text;
  }
  return plan;
}

// ---------- Celdas ----------
/** Estilo igual al de la celda pero centrado (para las X de SI / NO / N/A). Se añade a styles.xml una vez por estilo. */
function centeredStyles(files) {
  const doc = files.has('xl/styles.xml') ? parse(files.get('xl/styles.xml')) : null;
  const xfs = doc && kids(doc.documentElement, 'cellXfs')[0];
  const made = new Map();
  return {
    get(s) {
      if (!xfs) return null;
      if (made.has(s)) return made.get(s);
      const base = kids(xfs, 'xf')[Number(s) || 0];
      if (!base) return null;
      const xf = base.cloneNode(true);
      let al = kids(xf, 'alignment')[0];
      if (!al) {
        al = doc.createElementNS(NS, 'alignment');
        xf.insertBefore(al, xf.firstChild);
      }
      al.setAttribute('horizontal', 'center');
      al.setAttribute('vertical', 'center');
      xf.setAttribute('applyAlignment', '1');
      xfs.appendChild(xf);
      xfs.setAttribute('count', kids(xfs, 'xf').length);
      made.set(s, String(kids(xfs, 'xf').length - 1));
      return made.get(s);
    },
    save() {
      if (made.size) files.set('xl/styles.xml', serialize(doc));
    },
  };
}

/** Escribe un valor en la celda (conserva su estilo) y devuelve el elemento <c>. */
function setCell(doc, ref, value) {
  const root = doc.documentElement;
  const data = kids(root, 'sheetData')[0];
  const p = parseRef(ref);
  let row = kids(data, 'row').find((r) => Number(r.getAttribute('r')) >= p.r);
  if (!row || Number(row.getAttribute('r')) !== p.r) {
    const nr = doc.createElementNS(NS, 'row');
    nr.setAttribute('r', p.r);
    data.insertBefore(nr, row || null);
    row = nr;
  }
  let c = kids(row, 'c').find((x) => (parseRef(x.getAttribute('r'))?.c || 0) >= p.c);
  if (!c || parseRef(c.getAttribute('r')).c !== p.c) {
    const nc = doc.createElementNS(NS, 'c');
    nc.setAttribute('r', ref);
    // Estilo: el de la fila o el de la columna, si lo hay
    const colStyle = kids(kids(root, 'cols')[0], 'col').find((k) => Number(k.getAttribute('min')) <= p.c && p.c <= Number(k.getAttribute('max')))?.getAttribute('style');
    const st = row.getAttribute('customFormat') === '1' ? row.getAttribute('s') : colStyle;
    if (st) nc.setAttribute('s', st);
    row.insertBefore(nc, c || null);
    c = nc;
  }
  while (c.firstChild) c.removeChild(c.firstChild);
  if (typeof value === 'number' && Number.isFinite(value)) {
    c.removeAttribute('t');
    const v = doc.createElementNS(NS, 'v');
    v.textContent = String(value);
    c.appendChild(v);
    return c;
  }
  c.setAttribute('t', 'inlineStr');
  const is = doc.createElementNS(NS, 'is');
  const t = doc.createElementNS(NS, 't');
  t.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
  t.textContent = String(value);
  is.appendChild(t);
  c.appendChild(is);
  return c;
}

// ---------- Imágenes (firmas) ----------
const ORDER_AFTER_DRAWING = ['legacyDrawing', 'legacyDrawingHF', 'drawingHF', 'picture', 'oleObjects', 'controls', 'webPublishItems', 'tableParts', 'extLst'];
const insertOrdered = (parent, el, before) => {
  const ref = [...parent.children].find((c) => before.includes(c.localName));
  parent.insertBefore(el, ref || null);
};
const nextFree = (files, pattern) => {
  let i = 1;
  while (files.has(pattern(i))) i++;
  return pattern(i);
};

function readRels(files, path) {
  const doc = files.has(path) ? parse(files.get(path)) : parse(`<Relationships xmlns="${PKG}"/>`);
  return doc;
}
function addRel(doc, type, target) {
  const ids = new Set(kids(doc.documentElement, 'Relationship').map((r) => r.getAttribute('Id')));
  let n = ids.size + 1;
  while (ids.has(`rId${n}`)) n++;
  const r = doc.createElementNS(PKG, 'Relationship');
  r.setAttribute('Id', `rId${n}`);
  r.setAttribute('Type', type);
  r.setAttribute('Target', target);
  doc.documentElement.appendChild(r);
  return `rId${n}`;
}
function ensureContentType(files, { ext, type, part }) {
  const doc = parse(files.get('[Content_Types].xml'));
  const root = doc.documentElement;
  const CT = root.namespaceURI;
  if (ext && !kids(root, 'Default').some((d) => d.getAttribute('Extension').toLowerCase() === ext)) {
    const d = doc.createElementNS(CT, 'Default');
    d.setAttribute('Extension', ext);
    d.setAttribute('ContentType', type);
    root.insertBefore(d, root.firstElementChild);
  }
  if (part && !kids(root, 'Override').some((o) => o.getAttribute('PartName') === `/${part}`)) {
    const o = doc.createElementNS(CT, 'Override');
    o.setAttribute('PartName', `/${part}`);
    o.setAttribute('ContentType', type);
    root.appendChild(o);
  }
  files.set('[Content_Types].xml', serialize(doc));
}

/** Tamaños de la hoja en EMU (1 pt = 12700 EMU; ancho de columna en caracteres ≈ 7 px + 5 px de margen). */
function geometry(sheetDoc) {
  const root = sheetDoc.documentElement;
  const fmt = kids(root, 'sheetFormatPr')[0];
  const defH = Number(fmt?.getAttribute('defaultRowHeight') || 15);
  const defW = Number(fmt?.getAttribute('defaultColWidth') || Number(fmt?.getAttribute('baseColWidth') || 8) + 0.7);
  const cols = kids(kids(root, 'cols')[0], 'col');
  const rows = new Map(kids(kids(root, 'sheetData')[0], 'row').map((r) => [Number(r.getAttribute('r')), r.getAttribute('ht') ? Number(r.getAttribute('ht')) : defH]));
  const colW = (c) => {
    const k = cols.find((x) => Number(x.getAttribute('min')) <= c && c <= Number(x.getAttribute('max')));
    const w = k ? Number(k.getAttribute('width') || defW) : defW;
    return Math.round((w * 7 + 5) * 9525);
  };
  const rowH = (r) => Math.round((rows.get(r) ?? defH) * 12700);
  const merge = (p) => kids(kids(root, 'mergeCells')[0], 'mergeCell').map((m) => m.getAttribute('ref').split(':').map(parseRef)).find(([a, b]) => b && a.r <= p.r && p.r <= b.r && a.c <= p.c && p.c <= b.c);
  return { colW, rowH, merge };
}

async function imageSize(blob) {
  const bmp = await createImageBitmap(blob);
  const s = { w: bmp.width, h: bmp.height };
  bmp.close?.();
  return s;
}

async function addImages(files, sheetPath, sheetDoc, images) {
  const sheetRelsPath = relsPath(sheetPath);
  const sheetRels = readRels(files, sheetRelsPath);
  let drawingEl = kids(sheetDoc.documentElement, 'drawing')[0];
  let drawingPath;
  if (drawingEl) {
    const id = drawingEl.getAttributeNS(RNS, 'id') || drawingEl.getAttribute('r:id');
    const rel = kids(sheetRels.documentElement, 'Relationship').find((r) => r.getAttribute('Id') === id);
    drawingPath = rel && new URL(rel.getAttribute('Target'), `http://x/${sheetPath}`).pathname.slice(1);
  }
  if (!drawingPath || !files.has(drawingPath)) {
    drawingPath = nextFree(files, (i) => `xl/drawings/drawing${i}.xml`);
    files.set(drawingPath, te.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<xdr:wsDr xmlns:xdr="${XDR}" xmlns:a="${A}"/>`));
    ensureContentType(files, { part: drawingPath, type: 'application/vnd.openxmlformats-officedocument.drawing+xml' });
    const rid = addRel(sheetRels, 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing', `../drawings/${drawingPath.split('/').pop()}`);
    files.set(sheetRelsPath, serialize(sheetRels));
    if (!sheetDoc.documentElement.lookupPrefix(RNS)) sheetDoc.documentElement.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns:r', RNS);
    drawingEl = sheetDoc.createElementNS(NS, 'drawing');
    drawingEl.setAttributeNS(RNS, 'r:id', rid);
    insertOrdered(sheetDoc.documentElement, drawingEl, ORDER_AFTER_DRAWING);
  }
  const drawing = parse(files.get(drawingPath));
  const dRelsPath = relsPath(drawingPath);
  const dRels = readRels(files, dRelsPath);
  ensureContentType(files, { ext: 'png', type: 'image/png' });
  const geo = geometry(sheetDoc);
  let picId = 1000;
  for (const img of images) {
    const blob = await fileBlob(img.fileId);
    if (!blob) continue;
    const media = nextFree(files, (i) => `xl/media/firma${i}.png`);
    files.set(media, new Uint8Array(await blob.arrayBuffer()));
    const rid = addRel(dRels, 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image', `../media/${media.split('/').pop()}`);
    // Zona: la celda (o su combinación); la firma va a la derecha del texto «Firma:», con la altura de la zona
    const p = parseRef(img.ref);
    const m = geo.merge(p);
    const [a, b] = m || [p, p];
    let zoneW = 0;
    for (let c = a.c; c <= b.c; c++) zoneW += geo.colW(c);
    let zoneH = 0;
    for (let r = a.r; r <= b.r; r++) zoneH += geo.rowH(r);
    const { w, h } = await imageSize(blob);
    const left = Math.min(Math.round(zoneW * 0.25), 12 * 9525 * 7);
    const maxW = zoneW - left - 4 * 9525;
    const maxH = Math.max(zoneH - 6 * 9525, 12 * 12700);
    const k = Math.min(maxW / w, maxH / h);
    const cx = Math.round(w * k), cy = Math.round(h * k);
    // Desplazamiento dentro de la primera celda (si «left» pasa de su ancho, se avanza de columna)
    let col = a.c, off = left;
    while (off > geo.colW(col) && col < b.c) off -= geo.colW(col++);
    const anchor = parse(`<xdr:oneCellAnchor xmlns:xdr="${XDR}" xmlns:a="${A}" xmlns:r="${RNS}">
      <xdr:from><xdr:col>${col - 1}</xdr:col><xdr:colOff>${off}</xdr:colOff><xdr:row>${a.r - 1}</xdr:row><xdr:rowOff>${Math.round((zoneH - cy) / 2)}</xdr:rowOff></xdr:from>
      <xdr:ext cx="${cx}" cy="${cy}"/>
      <xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${picId++}" name="Firma ${picId}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>
        <xdr:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
        <xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>
      <xdr:clientData/></xdr:oneCellAnchor>`).documentElement;
    drawing.documentElement.appendChild(drawing.importNode(anchor, true));
  }
  files.set(drawingPath, serialize(drawing));
  files.set(dRelsPath, serialize(dRels));
}

/** Pide a Excel que recalcule las fórmulas al abrir (las que dependan de los datos escritos). */
function recalcOnOpen(files) {
  const doc = parse(files.get('xl/workbook.xml'));
  const root = doc.documentElement;
  let calc = kids(root, 'calcPr')[0];
  if (!calc) {
    calc = doc.createElementNS(NS, 'calcPr');
    calc.setAttribute('calcId', '191029');
    insertOrdered(root, calc, ['oleSize', 'customWorkbookViews', 'pivotCaches', 'smartTagPr', 'smartTagTypes', 'webPublishing', 'fileRecoveryPr', 'webPublishObjects', 'extLst']);
  }
  calc.setAttribute('fullCalcOnLoad', '1');
  files.set('xl/workbook.xml', serialize(doc));
}

/** Devuelve el .xlsx del parte (Blob) con todos sus datos escritos en el formato original. */
export async function buildFilledExcel(form) {
  const src = form.template.source;
  const blob = src?.fileId && (await fileBlob(src.fileId));
  if (!blob) throw new Error('No se encuentra el archivo Excel original de la plantilla');
  const files = await unzipAll(blob);
  // Hojas del libro en orden (para traducir el nº de hoja de cada campo a su archivo)
  const wb = parse(files.get('xl/workbook.xml'));
  const rels = parse(files.get('xl/_rels/workbook.xml.rels'));
  const target = new Map(kids(rels.documentElement, 'Relationship').map((r) => [r.getAttribute('Id'), new URL(r.getAttribute('Target'), 'http://x/xl/workbook.xml').pathname.slice(1)]));
  const sheetPaths = [...wb.getElementsByTagNameNS('*', 'sheet')]
    .map((s) => target.get(s.getAttributeNS(RNS, 'id') || s.getAttribute('r:id')))
    .filter((p) => p && files.has(p) && /worksheets\//.test(p));
  const plan = plannedWrites(form.template, form.values || {});
  const center = centeredStyles(files);
  for (const [i, { cells, images, centered }] of Object.entries(plan)) {
    const path = sheetPaths[Number(i)];
    if (!path) continue;
    const doc = parse(files.get(path));
    for (const [ref, value] of cells) {
      const c = setCell(doc, ref, value);
      const st = centered.has(ref) && center.get(c.getAttribute('s') || '0');
      if (st) c.setAttribute('s', st);
    }
    if (images.length) await addImages(files, path, doc, images);
    files.set(path, serialize(doc));
  }
  center.save();
  recalcOnOpen(files);
  files.delete('xl/calcChain.xml'); // se rehace al abrir; si quedara desfasada, Excel avisaría de «contenido ilegible»
  if (files.has('[Content_Types].xml')) {
    const ct = td.decode(files.get('[Content_Types].xml')).replace(/<Override[^>]*PartName="\/xl\/calcChain\.xml"[^>]*\/>/, '');
    files.set('[Content_Types].xml', te.encode(ct));
  }
  if (files.has('xl/_rels/workbook.xml.rels')) {
    const r = td.decode(files.get('xl/_rels/workbook.xml.rels')).replace(/<Relationship[^>]*Target="[^"]*calcChain\.xml"[^>]*\/>/, '');
    files.set('xl/_rels/workbook.xml.rels', te.encode(r));
  }
  // [Content_Types].xml primero, como en los archivos de Excel
  const names = ['[Content_Types].xml', ...[...files.keys()].filter((n) => n !== '[Content_Types].xml')];
  return storeZip(names.map((name) => ({ name, data: files.get(name) })), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
