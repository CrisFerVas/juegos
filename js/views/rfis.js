// Pantalla «RFI» del proyecto (nº 286): lista de solicitudes de información con búsqueda y filtro por estado.

import { todayISO } from '../core/db.js';
import { esc, fmtDate, download, fileSafe, toast, logError } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { RFI_STATUSES, rfiStatus, isRfiOverdue } from '../project/rfis.js';
import { rfiWorkbook } from '../project/rfireport.js';
import { newRfi, openRfiCard } from './rficard.js';
import { sheetLabel } from './sheetpicker.js';

const state = { project: '', q: '', filter: 'all' };

export function renderRfis(view, ctx) {
  ctx.onTaskChanged = null;
  if (state.project !== ctx.project.id) Object.assign(state, { project: ctx.project.id, q: '', filter: 'all' });
  const all = ctx.rfis;
  const FILTERS = [
    { id: 'all', label: 'Todos', test: () => true },
    ...RFI_STATUSES.map((s) => ({ id: s.id, label: s.plural, test: (r) => r.status === s.id })),
    { id: 'late', label: 'Vencidos', test: isRfiOverdue },
  ];
  view.innerHTML = `
    <div class="page-head">
      <div><h1 class="sec-title">RFI</h1><p class="muted">Solicitudes de información: pregunta, quién responde y para cuándo.</p></div>
      <div class="actions">
        ${all.length ? `<button class="btn" id="rfi-xlsx" title="Descargar el registro en Excel (.xlsx)">${icon('download', 18)} Excel</button>` : ''}
        <button class="btn btn-primary write" id="new-rfi">+ Nuevo RFI</button>
      </div>
    </div>
    ${all.length ? `
    <div class="filters"><input type="search" class="search" id="rfi-q" placeholder="Buscar en los RFI..." aria-label="Buscar en los RFI" value="${esc(state.q)}" /></div>
    <div class="pop-chips rfi-filters" role="group" aria-label="Estado">${FILTERS.map((f) => `<button type="button" class="chip" data-f="${f.id}" style="--c:var(--accent)">${f.label} (${all.filter(f.test).length})</button>`).join('')}</div>` : ''}
    <div id="rfi-list"></div>`;

  const list = view.querySelector('#rfi-list');
  const draw = () => {
    const words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    const test = FILTERS.find((f) => f.id === state.filter).test;
    const shown = all.filter((r) => {
      if (!test(r)) return false;
      const text = `rfi ${r.number} ${r.title} ${r.question} ${ctx.member(r.assigneeId)?.name || ''} ${ctx.sheet(r.sheetId)?.name || ''} ${r.answers.map((a) => a.text).join(' ')}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
    view.querySelectorAll('[data-f]').forEach((b) => {
      b.classList.toggle('active', b.dataset.f === state.filter);
      b.setAttribute('aria-pressed', String(b.dataset.f === state.filter));
    });
    list.innerHTML = shown.length ? `<div class="form-list">${shown.map((r) => cardHTML(ctx, r)).join('')}</div>` : `
      <div class="empty"><div class="empty-icon">${icon('rfi', 40)}</div><h2>${all.length ? 'Ningún RFI con estos filtros' : 'Aún no hay RFI'}</h2>
      ${all.length ? '' : '<p class="muted">Crea uno aquí o, desde un plano, con el botón RFI de la barra: toca el punto de la duda y escribe la pregunta.</p>'}</div>`;
  };
  draw();

  list.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rfi]');
    if (b) openRfiCard(ctx, b.dataset.rfi).catch(logError('RFI: abrir ficha'));
  });
  view.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { state.filter = b.dataset.f; draw(); }));
  view.querySelector('#rfi-q')?.addEventListener('input', (e) => { state.q = e.target.value; draw(); });
  view.querySelector('#new-rfi').onclick = () => newRfi(ctx).catch(logError('RFI: crear'));
  view.querySelector('#rfi-xlsx')?.addEventListener('click', async () => {
    try {
      download(`RFI_${fileSafe(ctx.project.code || ctx.project.name) || 'proyecto'}_${todayISO()}.xlsx`, await rfiWorkbook(ctx, all));
    } catch (e) {
      logError('RFI: Excel')(e);
      toast('No se pudo crear el Excel', 'error');
    }
  });
}

function cardHTML(ctx, r) {
  const st = rfiStatus(r.status);
  const sheet = ctx.sheet(r.sheetId);
  const late = isRfiOverdue(r);
  const n = r.photoIds.length + r.answers.reduce((k, a) => k + (a.photoIds?.length || 0), 0);
  return `
    <button type="button" class="card form-card rfi-item" data-rfi="${esc(r.id)}">
      <span class="form-card-top"><strong class="task-number">RFI ${r.number}</strong>
        <span class="rfi-tags">${late ? '<span class="pill pill-danger">Vencido</span>' : ''}<span class="status-pill" style="--c:${st.color}">${st.label}</span></span></span>
      <strong class="form-card-title">${esc(r.title)}</strong>
      <span class="form-card-meta muted small">
        ${r.status === 'approved' ? '' : `<span>${icon('team', 13)} ${esc(ctx.member(r.assigneeId)?.name || 'Sin asignar')}</span>`}
        ${r.dueDate ? `<span class="${late ? 'text-danger' : ''}">${icon('calendar', 13)} ${esc(fmtDate(r.dueDate))}</span>` : ''}
        ${sheet ? `<span>${icon('plans', 13)} ${esc(sheetLabel(sheet))}</span>` : ''}
        ${r.fileIds?.length ? `<span>${icon('file', 13)} ${r.fileIds.length > 1 ? `${r.fileIds.length} documentos` : 'Documento'}</span>` : ''}
        ${n ? `<span>${icon('camera', 13)} ${n}</span>` : ''}
      </span>
    </button>`;
}
