import { STATUSES, statusOf, isOverdue, saveTask, applyStatus } from '../core/db.js';
import { esc, avatar, fmtDate, download, toast, confirmDialog, userName } from '../core/ui.js';
import { openTaskDrawer, newTaskForm, canChangeTaskStatus, canVerifyTask } from './taskDetail.js';
import { canEdit, isTaskOwner } from '../core/sync.js';
import { trashTask, restoreTask } from '../project/trashitems.js';
import { openPhotoReport } from '../project/photoreport.js';
import { icon } from '../core/icons.js';

// Los filtros se mantienen mientras la sesión esté abierta.
const filters = { q: '', status: 'open', category: '', assignee: '', sheet: '', overdue: false, sort: 'number', mode: 'list', expanded: false };
const selected = new Set();

/** Número de filtros distintos de los valores por defecto (para el botón «Filtros» en el móvil). */
function activeFilters() {
  return ['category', 'assignee', 'sheet'].filter((k) => filters[k]).length + (filters.status !== 'open' ? 1 : 0) + (filters.overdue ? 1 : 0) + (filters.sort !== 'number' ? 1 : 0);
}

function applyFilters(ctx) {
  const q = filters.q.toLowerCase();
  let list = ctx.tasks.filter((t) => {
    if (filters.status === 'open' && !statusOf(t.status).open) return false;
    if (filters.status === 'closed' && statusOf(t.status).open) return false;
    if (!['all', 'open', 'closed'].includes(filters.status) && t.status !== filters.status) return false;
    if (filters.category && t.category !== filters.category) return false;
    if (filters.assignee === '_none' && ctx.member(t.assigneeId)) return false;
    if (filters.assignee && filters.assignee !== '_none' && t.assigneeId !== filters.assignee) return false;
    if (filters.sheet === '_none' && t.sheetId) return false;
    if (filters.sheet === '_model' && !t.modelId) return false;
    if (filters.sheet && !['_none', '_model'].includes(filters.sheet) && t.sheetId !== filters.sheet) return false;
    if (filters.overdue && !isOverdue(t)) return false;
    if (q) {
      const hay = `#${t.number} ${t.title} ${t.description} ${t.location} ${t.tags.join(' ')} ${ctx.member(t.assigneeId)?.name || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const order = Object.fromEntries(STATUSES.map((s, i) => [s.id, i]));
  const sorters = {
    number: (a, b) => b.number - a.number,
    due: (a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'),
    status: (a, b) => order[a.status] - order[b.status] || b.number - a.number,
    updated: (a, b) => b.updatedAt - a.updatedAt,
  };
  return list.sort(sorters[filters.sort]);
}

let lastShortcut = null;
export function renderTasks(view, ctx, params) {
  // Accesos directos del menú lateral (?status=, ?overdue=1, ?assignee=): se aplican una vez al llegar
  const shortcut = params ? ['status', 'overdue', 'assignee'].filter((k) => params.has(k)).map((k) => `${k}=${params.get(k)}`).join('&') : '';
  if (shortcut && shortcut !== lastShortcut) {
    Object.assign(filters, { q: '', status: params.get('status') || 'open', category: '', assignee: params.get('assignee') || '', sheet: '', overdue: params.get('overdue') === '1' });
  }
  if (params) lastShortcut = shortcut;
  ctx.onTaskChanged = null;
  const list = applyFilters(ctx);
  for (const id of [...selected]) if (!ctx.tasks.some((t) => t.id === id)) selected.delete(id);
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(label)}</option>`;

  view.innerHTML = `
    <div class="page-head">
      <div><h1 class="sec-title">Tareas</h1><p class="muted">${list.length} de ${ctx.tasks.length} tareas</p></div>
      <div class="actions">
        <div class="seg-toggle" role="group" aria-label="Vista">
          <button class="${filters.mode === 'list' ? 'active' : ''}" data-mode="list">Lista</button>
          <button class="${filters.mode === 'board' ? 'active' : ''}" data-mode="board">Tablero</button>
        </div>
        <button class="btn" id="csv">Exportar CSV</button>
        <button class="btn" id="report">Informe</button>
        <button class="btn btn-primary write" id="new">+ Nueva tarea</button>
      </div>
    </div>

    <div class="filters ${filters.expanded ? 'expanded' : ''}">
      <input type="search" class="search" id="f-q" placeholder="Buscar por texto, #número, ubicación..." value="${esc(filters.q)}" />
      <button type="button" class="btn filters-more-btn" id="f-more" aria-expanded="${filters.expanded}">Filtros${activeFilters() ? ` · ${activeFilters()}` : ''}</button>
      <select id="f-status" aria-label="Estado">
        ${opt('open', 'Abiertas', filters.status)}${opt('closed', 'Cerradas', filters.status)}${opt('all', 'Todos los estados', filters.status)}
        ${STATUSES.map((s) => opt(s.id, s.label, filters.status)).join('')}
      </select>
      <select id="f-category" aria-label="Categoría">${opt('', 'Todas las categorías', filters.category)}${ctx.project.categories.map((c) => opt(c, c, filters.category)).join('')}</select>
      <select id="f-assignee" aria-label="Responsable">${opt('', 'Todos los responsables', filters.assignee)}${opt('_none', 'Sin asignar', filters.assignee)}${ctx.members.map((m) => opt(m.id, m.name, filters.assignee)).join('')}</select>
      <select id="f-sheet" aria-label="Plano">${opt('', 'Todos los planos', filters.sheet)}${opt('_none', 'Sin plano', filters.sheet)}${ctx.models.length ? opt('_model', 'En un modelo 3D', filters.sheet) : ''}${ctx.sheets.map((s) => opt(s.id, s.name, filters.sheet)).join('')}</select>
      <select id="f-sort" aria-label="Ordenar">${opt('number', 'Más recientes', filters.sort)}${opt('due', 'Vencimiento', filters.sort)}${opt('status', 'Estado', filters.sort)}${opt('updated', 'Última modificación', filters.sort)}</select>
      <label class="check-label"><input type="checkbox" id="f-overdue" ${filters.overdue ? 'checked' : ''} /> Sólo vencidas</label>
    </div>

    ${selected.size ? `
    <div class="bulk-bar">
      <strong>${selected.size} seleccionada(s)</strong>
      <select id="bulk-status"><option value="">Cambiar estado...</option>${STATUSES.map((s) => `<option value="${s.id}">${s.label}</option>`).join('')}</select>
      <select id="bulk-assignee"><option value="">Asignar a...</option><option value="_none">Sin asignar</option>${ctx.members.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select>
      <button class="btn btn-sm btn-danger" id="bulk-delete">Eliminar</button>
      <button class="btn btn-sm" id="bulk-clear">Deseleccionar</button>
    </div>` : ''}

    ${filters.mode === 'list' ? listHTML(ctx, list) : boardHTML(ctx, list)}`;

  // Filtros
  const bind = (id, key, ev = 'change', prop = 'value') =>
    view.querySelector(id).addEventListener(ev, (e) => {
      filters[key] = e.target[prop];
      renderTasks(view, ctx);
      if (key === 'q') {
        const i = view.querySelector('#f-q');
        i.focus();
        i.setSelectionRange(i.value.length, i.value.length);
      }
    });
  bind('#f-q', 'q', 'input');
  bind('#f-status', 'status');
  bind('#f-category', 'category');
  bind('#f-assignee', 'assignee');
  bind('#f-sheet', 'sheet');
  bind('#f-sort', 'sort');
  bind('#f-overdue', 'overdue', 'change', 'checked');
  view.querySelector('#f-more').addEventListener('click', () => {
    filters.expanded = !filters.expanded;
    renderTasks(view, ctx);
  });
  view.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
    filters.mode = b.dataset.mode;
    renderTasks(view, ctx);
  }));

  view.querySelector('#new').addEventListener('click', () => newTaskForm(ctx));
  view.querySelector('#csv').addEventListener('click', () => exportCSV(ctx, list));
  view.querySelector('#report').addEventListener('click', () => openPhotoReport(ctx, { tasks: list, sheetId: filters.sheet }));

  view.querySelectorAll('[data-open]').forEach((el) =>
    el.addEventListener('click', (e) => {
      if (e.target.closest('input,button,a')) return;
      openTaskDrawer(ctx, el.dataset.open);
    })
  );

  // Selección
  view.querySelectorAll('[data-select]').forEach((cb) =>
    cb.addEventListener('change', () => {
      if (cb.checked) selected.add(cb.dataset.select);
      else selected.delete(cb.dataset.select);
      renderTasks(view, ctx);
    })
  );
  view.querySelector('#select-all')?.addEventListener('change', (e) => {
    list.forEach((t) => (e.target.checked ? selected.add(t.id) : selected.delete(t.id)));
    renderTasks(view, ctx);
  });
  // Solo se cambian las tareas que creó este usuario; las de otras personas se saltan con aviso
  const mine = () => [...selected].map((id) => ctx.tasks.find((x) => x.id === id)).filter((t) => t && isTaskOwner(t));
  const skippedNote = (n) => (selected.size > n ? ` · ${selected.size - n} sin permiso para cambiarlas` : '');
  // El estado lo pueden cambiar también el responsable y el administrador (nº 82)
  const mineStatus = () => [...selected].map((id) => ctx.tasks.find((x) => x.id === id)).filter((t) => t && canChangeTaskStatus(ctx, t));
  const bulk = async (fn, text, pick = mine) => {
    const own = pick();
    for (const t of own) await saveTask(fn(t) || t, text(t), userName());
    toast(`${own.length} tarea(s) actualizadas${skippedNote(own.length)}`, own.length < selected.size ? 'warn' : 'ok');
    selected.clear();
    ctx.rerender();
  };
  view.querySelector('#bulk-status')?.addEventListener('change', (e) => {
    const next = statusOf(e.target.value);
    const me = userName();
    bulk((t) => void (t._txt = applyStatus(t, next.id, me)), (t) => {
      const txt = t._txt;
      delete t._txt;
      return txt;
    }, () => mineStatus().filter((t) => next.id !== 'verified' || canVerifyTask(ctx, t)));
  });
  view.querySelector('#bulk-assignee')?.addEventListener('change', (e) => {
    const v = e.target.value === '_none' ? '' : e.target.value;
    bulk((t) => void (t.assigneeId = v), () => `Asignada a ${ctx.member(v)?.name || 'nadie'}`);
  });
  view.querySelector('#bulk-delete')?.addEventListener('click', async () => {
    const own = mine();
    if (!own.length) return toast('Solo puedes eliminar las tareas que creaste tú', 'warn');
    if (!(await confirmDialog(`¿Eliminar ${own.length} tarea(s)? Irán a la papelera del proyecto durante 30 días.${skippedNote(own.length)}`))) return;
    for (const t of own) await trashTask(t);
    toast(`${own.length} tarea(s) en la papelera${skippedNote(own.length)}`, 'ok', {
      action: { label: 'Deshacer', run: async () => { for (const t of own) await restoreTask(t); await ctx.reload?.(); ctx.rerender(); } },
    });
    await ctx.reload?.();
    selected.clear();
    ctx.rerender();
  });
  view.querySelector('#bulk-clear')?.addEventListener('click', () => {
    selected.clear();
    renderTasks(view, ctx);
  });

  // Tablero: arrastrar tarjetas entre columnas
  view.querySelectorAll('.board-card').forEach((card) =>
    card.addEventListener('dragstart', (e) => e.dataTransfer.setData('text/plain', card.dataset.open))
  );
  view.querySelectorAll('.board-col').forEach((col) => {
    col.addEventListener('dragover', (e) => {
      e.preventDefault();
      col.classList.add('drop');
    });
    col.addEventListener('dragleave', () => col.classList.remove('drop'));
    col.addEventListener('drop', async (e) => {
      e.preventDefault();
      col.classList.remove('drop');
      const t = ctx.tasks.find((x) => x.id === e.dataTransfer.getData('text/plain'));
      const next = statusOf(col.dataset.status);
      if (!t || t.status === next.id) return;
      if (!canChangeTaskStatus(ctx, t)) return toast('Solo quien creó la tarea, su responsable o el administrador pueden cambiar su estado', 'warn');
      if (next.id === 'verified' && !canVerifyTask(ctx, t)) return toast('Solo quien creó la tarea o el administrador pueden verificarla', 'warn');
      await saveTask(t, applyStatus(t, next.id, userName()), userName());
      ctx.rerender();
    });
  });
}

const modelName = (ctx, t) => (t.modelId && ctx.models.find((m) => m.id === t.modelId)?.name) || '';

function listHTML(ctx, list) {
  if (!list.length) return `<div class="empty"><div class="empty-icon">${icon('tasks', 40)}</div><h2>No hay tareas con estos filtros</h2></div>`;
  return `
    <div class="table-wrap">
      <table class="table">
        <thead><tr>
          <th class="col-check write"><input type="checkbox" id="select-all" aria-label="Seleccionar todas" ${list.every((t) => selected.has(t.id)) ? 'checked' : ''} /></th>
          <th>#</th><th>Tarea</th><th>Estado</th><th class="hide-sm">Categoría</th><th class="hide-sm">Plano</th><th>Vence</th><th>Resp.</th>
        </tr></thead>
        <tbody>
          ${list.map((t) => {
            const st = statusOf(t.status);
            const sheet = ctx.sheet(t.sheetId);
            const checks = t.checklist.length ? `<span class="muted small">${icon('check', 13)} ${t.checklist.filter((c) => c.done).length}/${t.checklist.length}</span>` : '';
            return `
            <tr data-open="${t.id}" class="${selected.has(t.id) ? 'selected' : ''}">
              <td class="col-check write"><input type="checkbox" data-select="${t.id}" ${selected.has(t.id) ? 'checked' : ''} aria-label="Seleccionar #${t.number}" /></td>
              <td class="muted">${t.number}</td>
              <td>
                <div class="task-title-cell">${esc(t.title)}</div>
                <div class="task-sub">${t.location ? `<span class="muted small">${icon('pin', 13)} ${esc(t.location)}</span>` : ''} ${checks} ${t.photoIds.length ? `<span class="muted small">${icon('camera', 13)} ${t.photoIds.length}</span>` : ''} ${t.comments.length ? `<span class="muted small">${icon('comment', 13)} ${t.comments.length}</span>` : ''}${t.rejections?.length && st.open ? ' <span class="pill pill-danger pill-xs">Rechazada</span>' : ''}</div>
              </td>
              <td><span class="status-pill" style="--c:${st.color}">${st.short}</span></td>
              <td class="hide-sm">${esc(t.category)}</td>
              <td class="hide-sm">${sheet ? `<a href="#/p/${ctx.project.id}/plans/${sheet.id}?task=${t.id}" class="link">${esc(sheet.name)}</a>` : modelName(ctx, t) ? `${icon('cube', 13)} ${esc(modelName(ctx, t))}` : '<span class="muted">—</span>'}</td>
              <td class="${isOverdue(t) ? 'text-danger' : ''}">${esc(fmtDate(t.dueDate)) || '<span class="muted">—</span>'}</td>
              <td>${avatar(ctx.member(t.assigneeId))}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>`;
}

function boardHTML(ctx, list) {
  return `
    <div class="board">
      ${STATUSES.map((s) => {
        const col = list.filter((t) => t.status === s.id);
        return `
        <section class="board-col" data-status="${s.id}">
          <header style="--c:${s.color}"><span class="dot" style="background:${s.color}"></span>${s.label}<span class="muted small">${col.length}</span></header>
          ${col.map((t) => `
            <article class="board-card" draggable="${canEdit(ctx.project.id)}" data-open="${t.id}">
              <div class="row-between"><span class="muted small">#${t.number} · ${esc(t.category)}</span>${avatar(ctx.member(t.assigneeId))}</div>
              <p>${esc(t.title)}</p>
              <div class="task-sub">
                ${t.dueDate ? `<span class="small ${isOverdue(t) ? 'text-danger' : 'muted'}">${icon('calendar', 13)} ${esc(fmtDate(t.dueDate))}</span>` : ''}
                ${t.sheetId ? `<span class="muted small" title="Ubicada en un plano">${icon('plans', 13)}</span>` : ''}
                ${t.modelId ? `<span class="muted small" title="Ubicada en un modelo 3D">${icon('cube', 13)}</span>` : ''}
                ${t.photoIds.length ? `<span class="muted small">${icon('camera', 13)} ${t.photoIds.length}</span>` : ''}
              </div>
            </article>`).join('') || '<p class="muted small center">Vacío</p>'}
        </section>`;
      }).join('')}
    </div>`;
}

function exportCSV(ctx, list) {
  const cols = ['Número', 'Título', 'Estado', 'Categoría', 'Responsable', 'Empresa', 'Inicio', 'Vencimiento', 'Ubicación', 'Plano', 'Modelo 3D', 'Descripción', 'Checklist', 'Fotos', 'Comentarios', 'Etiquetas', 'Creada', 'Actualizada'];
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = list.map((t) => {
    const m = ctx.member(t.assigneeId);
    return [
      t.number, t.title, statusOf(t.status).label, t.category, m?.name || '', m?.company || '',
      t.startDate, t.dueDate, t.location, ctx.sheet(t.sheetId)?.name || '', [modelName(ctx, t), t.modelPin?.name].filter(Boolean).join(' · '), t.description,
      t.checklist.length ? `${t.checklist.filter((c) => c.done).length}/${t.checklist.length}` : '',
      t.photoIds.length, t.comments.length, t.tags.join(', '),
      new Date(t.createdAt).toISOString(), new Date(t.updatedAt).toISOString(),
    ].map(q).join(';');
  });
  // BOM para que Excel reconozca UTF-8; separador ';' habitual en configuraciones en español.
  download(`tareas-${slug(ctx.project.name)}.csv`, '﻿' + [cols.map(q).join(';'), ...rows].join('\r\n'), 'text/csv;charset=utf-8');
  toast('CSV exportado');
}

const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
