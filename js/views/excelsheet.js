// Protocolos desde Excel (nº 213): la hoja del formato dibujada como tabla, con las celdas de cada campo resaltadas.
// Sirve para revisar la plantilla: tocar una celda resaltada dice qué campo va ahí; tocar una vacía permite añadir un campo.
import { fileBlob } from '../core/db.js';
import { esc, modal, toast } from '../core/ui.js';
import { readWorkbook, sheetTools, refOf, fieldCells, pretty } from '../project/excelform.js';

const books = new Map(); // fileId → libro leído (para no descomprimirlo cada vez)

async function loadBook(fileId) {
  if (!books.has(fileId)) {
    const blob = await fileBlob(fileId);
    if (!blob) throw new Error('No se encuentra el archivo Excel de la plantilla');
    books.set(fileId, await readWorkbook(blob));
  }
  return books.get(fileId);
}

const isColored = (fill) => fill && fill.type === 'solid' && !(fill.rgb && /^(FF)?FFFFFF$/i.test(fill.rgb)) && !(fill.indexed === 9 || fill.indexed === 64) && !(fill.theme === 0 && !(fill.tint < 0));

function sheetHTML(sh, marks) {
  const T = sheetTools(sh);
  const { r1, r2, c1, c2 } = sh.area;
  const px = (c) => Math.max(0, Math.round(T.width(c) * 7 + 5));
  const covered = new Set();
  let html = `<table class="xs-table"><colgroup>${Array.from({ length: c2 - c1 + 1 }, (_, i) => `<col style="width:${px(c1 + i)}px">`).join('')}</colgroup>`;
  for (let r = r1; r <= r2; r++) {
    const h = T.height(r);
    if (!h) continue;
    html += `<tr style="height:${Math.round(h * 1.33)}px">`;
    for (let c = c1; c <= c2; c++) {
      if (covered.has(`${r},${c}`)) continue;
      const m = T.merge(r, c);
      let span = '';
      let last = { r, c };
      if (m && m.r1 === r && m.c1 === c) {
        const cs = Math.min(m.c2, c2) - c + 1, rs = Math.min(m.r2, r2) - r + 1;
        span = `${cs > 1 ? ` colspan="${cs}"` : ''}${rs > 1 ? ` rowspan="${rs}"` : ''}`;
        for (let rr = r; rr <= m.r2; rr++) for (let cc = c; cc <= m.c2; cc++) covered.add(`${rr},${cc}`);
        last = { r: Math.min(m.r2, r2), c: Math.min(m.c2, c2) };
      }
      const xf = T.xf(r, c);
      const b = xf.border || {};
      const bl = T.xf(r, last.c).border || {}, bb = T.xf(last.r, c).border || {};
      const cls = [b.L && 'bl', (bl.R || T.xf(r, last.c + 1).border?.L) && 'br', b.T && 'bt', (bb.B || T.xf(last.r + 1, c).border?.T) && 'bb', isColored(xf.fill) && 'fill', xf.align === 'center' && 'ac', xf.align === 'right' && 'ar'].filter(Boolean);
      const ref = refOf(r, c);
      const mk = marks.get(ref);
      if (mk) cls.push('xs-field');
      let text = T.text(r, c);
      if (/wingdings/i.test(xf.font) && text.length === 1) text = '☐';
      html += `<td data-ref="${ref}"${span} class="${cls.join(' ')}"${mk ? ` data-n="${mk.n}" title="${esc(mk.label)}"` : ''}>${mk ? `<i class="xs-badge">${mk.n}</i>` : ''}${esc(text)}</td>`;
    }
    html += '</tr>';
  }
  return `${html}</table>`;
}

/**
 * Abre la hoja. `template`: plantilla con `source` y secciones; `onAdd({ sheet, ref, label, section })` añade un campo
 * (si no se pasa, solo se mira). `section`: índice de la sección donde se añadirá por defecto.
 */
export async function openExcelSheet(template, { onAdd, section = 0 } = {}) {
  let book;
  try {
    book = await loadBook(template.source.fileId);
  } catch (e) {
    return toast(e.message, 'error');
  }
  const fields = template.sections.flatMap((s, si) => s.fields.map((f) => ({ ...f, si })));
  let current = fields[0]?.x?.sheet || 0;
  const { el, close } = modal({
    title: onAdd ? 'Toca la celda del dato nuevo' : template.source.name || 'Hoja del formato',
    full: true,
    body: `<div class="xs">
      ${book.sheets.length > 1 ? `<div class="seg-toggle xs-tabs" role="group">${book.sheets.map((s, i) => `<button type="button" data-sheet="${i}">${esc(s.name)}</button>`).join('')}</div>` : ''}
      <p class="muted small xs-hint">${onAdd ? 'Toca una celda vacía para añadir ahí un dato. Las celdas de color ya son campos.' : 'Las celdas de color son los datos que se piden al llenar el protocolo. Toca una para ver cuál es.'}</p>
      <div class="xs-scroll"></div>
      <div class="xs-info muted small" aria-live="polite"></div>
    </div>`,
  });
  const draw = () => {
    const marks = new Map();
    fields.forEach((f, i) => {
      if ((f.x?.sheet || 0) !== current) return;
      for (const ref of fieldCells(f)) marks.set(ref, { n: i + 1, label: f.label, f });
    });
    el.querySelectorAll('[data-sheet]').forEach((b) => b.classList.toggle('active', Number(b.dataset.sheet) === current));
    const box = el.querySelector('.xs-scroll');
    box.innerHTML = sheetHTML(book.sheets[current], marks);
    box.onclick = (e) => {
      const td = e.target.closest('td[data-ref]');
      if (!td) return;
      const mk = marks.get(td.dataset.ref);
      const info = el.querySelector('.xs-info');
      if (mk) {
        info.innerHTML = `<b>${mk.n}.</b> ${esc(template.sections[mk.f.si]?.title || '')} › <b>${esc(mk.label)}</b>`;
        box.querySelectorAll('.xs-on').forEach((x) => x.classList.remove('xs-on'));
        box.querySelectorAll(`td[data-n="${mk.n}"]`).forEach((x) => x.classList.add('xs-on'));
        return;
      }
      if (!onAdd) return (info.textContent = `Celda ${td.dataset.ref}: no se llena desde la app.`);
      if (td.textContent.trim() && !/^☐$/.test(td.textContent.trim())) return toast('Esa celda ya tiene texto del formato: elige una vacía', 'error');
      askField(template, td.dataset.ref, book.sheets[current], section).then((r) => {
        if (!r) return;
        close();
        onAdd({ sheet: current, ref: td.dataset.ref, ...r });
      });
    };
  };
  el.querySelectorAll('[data-sheet]').forEach((b) => (b.onclick = () => { current = Number(b.dataset.sheet); draw(); }));
  draw();
}

/** Nombre y sección del campo nuevo (propone como nombre el texto de su izquierda). */
function askField(template, ref, sh, section) {
  const T = sheetTools(sh);
  const p = /^([A-Z]+)(\d+)$/.exec(ref);
  let guess = '';
  if (p) {
    const r = Number(p[2]);
    for (let c = 1; c < sh.area.c2 && refOf(r, c) !== ref; c++) if (T.text(r, c)) guess = T.text(r, c);
  }
  return new Promise((resolve) => {
    let out = null;
    modal({
      title: `Dato nuevo en ${sh.name} · ${ref}`,
      sheet: true,
      body: `<label class="field"><span>Nombre del dato *</span><input name="label" required value="${esc(pretty(guess))}" /></label>
        <label class="field"><span>Sección</span><select name="section">${template.sections.map((s, i) => `<option value="${i}" ${i === section ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}</select></label>
        <label class="field"><span>Tipo</span><select name="type"><option value="text">Texto</option><option value="number">Número</option><option value="date">Fecha</option></select></label>`,
      submitLabel: 'Añadir',
      onSubmit: (v) => {
        out = { label: v.label.trim(), section: Number(v.section), type: v.type };
      },
      onClose: () => resolve(out),
    });
  });
}
