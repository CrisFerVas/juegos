// Selector de planos del visor (nº 66): ventana desplegable de cristal bajo el título, compacta, agrupada por carpeta,
// con miniaturas, buscador y animación como los menús del sistema. Separado de viewer.js en la auditoría (nº 80).

import { statusOf, fileUrl } from '../core/db.js';
import { esc, trackOverlay } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { normPath, prettyPath } from '../plans/folders.js';

export const sheetLabel = (s) => (s ? (s.docId ? `${s.docName} · pág. ${s.docPage}` : s.name) : '');

/**
 * Selector de planos (nº 66): ventana desplegable de cristal bajo el título, compacta, agrupada por carpeta,
 * con miniaturas, buscador y animación al estilo de los menús del sistema (sustituye al <select> nativo).
 */
export async function openSheetPicker(ctx, currentId, btn) {
  if (document.querySelector('.sheet-picker-wrap')) return;
  const groups = new Map();
  for (const s of ctx.sheets) {
    const f = normPath(s.folder);
    if (!groups.has(f)) groups.set(f, []);
    groups.get(f).push(s);
  }
  const sorted = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, 'es', { numeric: true }));
  const openTasks = (id) => ctx.tasks.filter((t) => t.sheetId === id && statusOf(t.status).open).length;
  const item = (s, i) => {
    const n = openTasks(s.id);
    return `<a class="sp-item${s.id === currentId ? ' current' : ''}" role="option" aria-selected="${s.id === currentId}" href="#/p/${ctx.project.id}/plans/${s.id}" data-name="${esc(sheetLabel(s).toLowerCase())}" style="--i:${i}">
      <span class="sp-thumb" data-thumb="${s.thumbId || s.fileId}"></span>
      <span class="sp-name">${esc(sheetLabel(s))}</span>
      ${n ? `<span class="sp-badge" title="${n} tarea(s) abierta(s)">${n}</span>` : ''}
      ${s.id === currentId ? `<span class="sp-check">${icon('check', 16)}</span>` : ''}
    </a>`;
  };
  let k = 0;
  const body = sorted.map(([f, list]) => `<div class="sp-group">
      ${sorted.length > 1 || f ? `<p class="sp-folder">${esc(prettyPath(f) || 'Sin carpeta')}</p>` : ''}
      ${list.map((s) => item(s, k++)).join('')}
    </div>`).join('');
  const wrap = document.createElement('div');
  wrap.className = 'sheet-picker-wrap';
  wrap.innerHTML = `<div class="sheet-picker" role="listbox" aria-label="Planos">
      ${ctx.sheets.length > 6 ? `<label class="sp-search">${icon('search', 16)}<input type="search" placeholder="Buscar plano" aria-label="Buscar plano" /></label>` : ''}
      <div class="sp-list">${body}<p class="sp-empty hidden">Ningún plano coincide</p></div>
    </div>`;
  const panel = wrap.firstElementChild;
  const r = btn.getBoundingClientRect();
  panel.style.top = `${r.bottom + 6}px`;
  panel.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - Math.min(380, window.innerWidth - 16) - 8))}px`;
  document.body.append(wrap);
  btn.setAttribute('aria-expanded', 'true');
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    btn.setAttribute('aria-expanded', 'false');
    wrap.classList.add('closing');
    setTimeout(() => wrap.remove(), 200);
  };
  wrap.addEventListener('click', (e) => (e.target === wrap || e.target.closest('a')) && close());
  trackOverlay(wrap, close);
  // Con teclado (PC): Esc cierra; el buscador recibe el foco (en el móvil no, para no abrir el teclado)
  const onKey = (e) => {
    if (!wrap.isConnected) return document.removeEventListener('keydown', onKey);
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };
  document.addEventListener('keydown', onKey);
  if (matchMedia('(pointer: fine)').matches) setTimeout(() => panel.querySelector('.sp-search input')?.focus(), 60);
  // El actual, a la vista
  panel.querySelector('.sp-item.current')?.scrollIntoView({ block: 'center' });
  const search = panel.querySelector('.sp-search input');
  if (search) {
    search.oninput = () => {
      const q = search.value.trim().toLowerCase();
      let any = false;
      panel.querySelectorAll('.sp-group').forEach((g) => {
        let vis = 0;
        g.querySelectorAll('.sp-item').forEach((a) => {
          const on = !q || a.dataset.name.includes(q);
          a.classList.toggle('hidden', !on);
          vis += on;
        });
        g.classList.toggle('hidden', !vis);
        any ||= vis > 0;
      });
      panel.querySelector('.sp-empty').classList.toggle('hidden', any);
    };
  }
  // Miniaturas (en segundo plano)
  for (const el of panel.querySelectorAll('[data-thumb]')) {
    fileUrl(el.dataset.thumb).then((u) => u && (el.style.backgroundImage = `url("${u}")`)).catch(() => {});
  }
}
