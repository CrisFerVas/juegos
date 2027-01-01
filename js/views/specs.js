// Pantalla «Especificaciones del proyecto» (nº 289): los documentos por carpetas y el chat que busca y cita en ellos. En PC se ven
// juntos; en el teléfono, en dos pestañas.

import { esc, modal, toast, confirmDialog, pickFiles, fmtSize, fmtDateTime, progressToast, logError, listenWhile, onGone } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { canEdit } from '../core/sync.js';
import { addSpec, saveSpec, trashSpec, canManageSpec, specFolders } from '../project/specs.js';
import { specKind, specText, readSpecs, readingNow, stopReading } from '../project/spectext.js';
import { mountSpecChat } from './specchat.js';
import { openSpec, downloadSpec } from './specreader.js';

const state = { project: '', tab: 'docs', closed: new Set() };
const extOf = (name) => (name.match(/\.([a-z0-9]{1,5})$/i)?.[1] || '').toUpperCase();
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export async function renderSpecs(view, ctx) {
  ctx.onTaskChanged = null;
  if (state.project !== ctx.project.id) Object.assign(state, { project: ctx.project.id, tab: 'docs', closed: new Set() });
  const specs = ctx.specs;
  const info = new Map(await Promise.all(specs.map(async (s) => [s.fileId, await specText(s)])));
  if (!view.isConnected) return;
  const editable = canEdit(ctx.project.id);
  const folders = [...new Set(specs.map((s) => s.folder || ''))].sort((a, b) => (!a) - (!b) || a.localeCompare(b, 'es', { numeric: true }));

  view.innerHTML = `
    <div class="page-head">
      <div><h1 class="sec-title">Especificaciones del proyecto</h1><p class="muted">EDI, especificaciones técnicas, memorias, normas y otros documentos de consulta.</p></div>
      <div class="actions"><button type="button" class="btn btn-primary write" id="spec-add">+ Subir documentos</button></div>
    </div>
    ${specs.length ? `
    <div class="seg-choice spec-tabs" role="group" aria-label="Qué ver">
      <button type="button" data-tab="docs">Documentos (${specs.length})</button>
      <button type="button" data-tab="chat">Preguntar</button>
    </div>
    <div class="spec-cols">
      <section class="spec-docs" aria-label="Documentos">${folders.map((f) => `
        <details class="card spec-folder" data-folder="${esc(f)}" ${state.closed.has(f) ? '' : 'open'}>
          <summary><strong>${esc(f || 'Sin carpeta')}</strong><span class="muted small">${specs.filter((s) => (s.folder || '') === f).length}</span>${icon('chevronDown', 18)}</summary>
          <ul>${specs.filter((s) => (s.folder || '') === f).map((s) => `
            <li class="spec-row">
              <button type="button" class="spec-open" data-open="${esc(s.id)}"><span class="spec-ext">${esc(extOf(s.name) || '?')}</span>
                <span class="att-name"><strong>${esc(s.name.replace(/\.[^.]+$/, ''))}</strong><small class="muted" data-info="${esc(s.fileId)}"></small></span></button>
              <button type="button" class="icon-btn" data-more="${esc(s.id)}" aria-label="Opciones de ${esc(s.name)}">${icon('more')}</button>
            </li>`).join('')}</ul>
        </details>`).join('')}
      </section>
      <section class="card spec-chat" aria-label="Preguntar a los documentos"></section>
    </div>` : `
    <div class="empty"><div class="empty-icon">${icon('specs', 40)}</div><h2>Aún no hay documentos</h2>
      <p class="muted">Sube el EDI, las especificaciones técnicas o las normas del proyecto. Después podrás preguntar y verás el párrafo que responde, con su página, también sin conexión.</p>
      <p class="muted small">Se leen PDF, Word (.docx), Excel (.xlsx), texto e imágenes. Los demás archivos solo se guardan.</p></div>`}`;

  view.querySelector('#spec-add').onclick = () => upload(ctx).catch(logError('Especificaciones: subir'));
  if (!specs.length) return;
  const cols = view.querySelector('.spec-cols');
  const showTab = () => {
    cols.dataset.tab = state.tab;
    view.querySelector('.page-head').classList.toggle('spec-asking', state.tab === 'chat');
    view.querySelectorAll('[data-tab][type]').forEach((b) => {
      b.classList.toggle('on', b.dataset.tab === state.tab);
      b.setAttribute('aria-pressed', String(b.dataset.tab === state.tab));
    });
  };
  view.querySelectorAll('.spec-tabs button').forEach((b) => (b.onclick = () => {
    state.tab = b.dataset.tab;
    showTab();
  }));
  showTab();
  view.querySelectorAll('details').forEach((d) => d.addEventListener('toggle', () => state.closed[d.open ? 'delete' : 'add'](d.dataset.folder)));

  const chat = mountSpecChat(view.querySelector('.spec-chat'), ctx);
  const byId = (id) => specs.find((s) => s.id === id);
  cols.addEventListener('click', (e) => {
    const open = e.target.closest('[data-open]');
    const more = e.target.closest('[data-more]');
    if (open) openSpec(byId(open.dataset.open)).catch(logError('Especificaciones: abrir'));
    else if (more) options(ctx, byId(more.dataset.more), editable);
  });

  // Estado de cada documento: cambia mientras se leen
  const draw = async () => {
    for (const s of specs) {
      const el = view.querySelector(`[data-info="${CSS.escape(s.fileId)}"]`);
      if (!el) return;
      const d = await specText(s);
      const busy = readingNow()?.fileId === s.fileId ? readingNow() : null;
      const pages = d?.pages && d.kind !== 'image' ? plural(d.pages, ...(d.kind === 'xlsx' ? ['hoja', 'hojas'] : ['página', 'páginas'])) : '';
      const note = !specKind(s.name) ? 'Solo se guarda: no se puede leer' : d?.error || (busy?.page ? `Leyendo página escaneada ${busy.page} · ${busy.left === 1 ? 'queda 1' : `quedan ${busy.left}`}` : busy ? 'Leyendo…'
        : !d ? 'Por leer' : d.pending.length ? `${plural(d.pending.length, 'página escaneada', 'páginas escaneadas')} sin leer` : !d.passages.length ? 'Sin texto' : '');
      const html = esc([fmtSize(s.size), pages, note].filter(Boolean).join(' · '));
      if (el.innerHTML !== html) el.innerHTML = html;
    }
    chat.refresh();
  };
  let timer = 0;
  listenWhile(cols, window, 'obraplan:specs', () => {
    clearTimeout(timer);
    timer = setTimeout(() => draw().catch(logError('Especificaciones: estado')), 120);
  });
  onGone(cols, () => clearTimeout(timer));
  await draw();
  if (specs.some((s) => specKind(s.name) && (!info.get(s.fileId) || info.get(s.fileId).pending.length))) readSpecs(specs);
}

/** Carpeta en un formulario: las que hay, las habituales o una nueva. */
const folderFields = (ctx, selected = '') => `
  <label class="field"><span>Carpeta</span><select name="folder"><option value="">Sin carpeta</option>
    ${specFolders(ctx.specs).map((f) => `<option ${f === selected ? 'selected' : ''}>${esc(f)}</option>`).join('')}<option value="+">Nueva carpeta…</option></select></label>
  <label class="field" data-new hidden><span>Nombre de la carpeta</span><input name="newFolder" maxlength="80" autocomplete="off" /></label>`;
function bindFolder(el) {
  const sel = el.querySelector('[name=folder]');
  const box = el.querySelector('[data-new]');
  sel.addEventListener('change', () => {
    box.hidden = sel.value !== '+';
    if (!box.hidden) box.querySelector('input').focus();
  });
}
const folderOf = (v) => (v.folder === '+' ? v.newFolder.trim() : v.folder);

async function upload(ctx) {
  const files = await pickFiles({ multiple: true });
  if (!files.length) return;
  const { el } = modal({
    title: files.length === 1 ? 'Subir documento' : `Subir ${files.length} documentos`,
    submitLabel: 'Subir',
    quiet: true,
    body: `
      <ul class="rfi-doc-list">${files.map((f) => `<li>${icon('file', 20)}<span class="att-name"><strong>${esc(f.name)}</strong><small class="muted">${fmtSize(f.size)}${specKind(f.name) ? '' : ' · Solo se guarda: el chat no puede leerlo'}</small></span></li>`).join('')}</ul>
      ${folderFields(ctx, ctx.specs.at(-1)?.folder)}`,
    onSubmit: async (v) => {
      const job = progressToast('Subiendo documentos', '');
      try {
        for (const [i, f] of files.entries()) {
          job.update(f.name, i / files.length);
          await addSpec(ctx.project, f, folderOf(v));
        }
        job.done(plural(files.length, 'documento', 'documentos'), 'Documentos subidos');
      } catch (e) {
        logError('Especificaciones: guardar')(e);
        job.fail(e?.name === 'QuotaExceededError' ? 'No queda espacio en el dispositivo' : 'No se pudo guardar el documento');
      }
      await ctx.rerender();
    },
  });
  bindFolder(el);
}

/** ⋮ de un documento. */
function options(ctx, spec, editable) {
  const manage = editable && canManageSpec(spec);
  const items = [['open', 'eye', 'Abrir'], ['download', 'download', 'Descargar'], ...(manage ? [['edit', 'edit', 'Cambiar nombre o carpeta'], ['remove', 'trash', 'Eliminar']] : [])];
  const acts = {
    open: () => openSpec(spec),
    download: () => downloadSpec(spec),
    edit: () => edit(ctx, spec),
    remove: async () => {
      if (!(await confirmDialog(`¿Eliminar «${spec.name}»? Irá a la papelera durante 30 días.`))) return;
      await trashSpec(spec);
      toast('Documento en la papelera');
      await ctx.rerender();
    },
  };
  const scan = stoppable(spec);
  scan.then((s) => {
    if (!s || !el.isConnected) return;
    el.querySelector('.action-list').insertAdjacentHTML('beforeend', `<button type="button" class="action-item" data-act="scan">${icon(s.stopped ? 'search' : 'close')}<span>${s.stopped ? 'Leer las páginas escaneadas' : 'No leer las páginas escaneadas'}</span></button>`);
    acts.scan = () => stopReading(spec, !s.stopped);
  });
  const { el, close } = modal({
    title: spec.name, sheet: true,
    body: `<p class="muted small spec-by">${esc([spec.createdBy, fmtDateTime(spec.createdAt)].filter(Boolean).join(' · '))}</p>
      <div class="action-list">${items.map(([k, ic, label]) => `<button type="button" class="action-item ${k === 'remove' ? 'danger' : ''}" data-act="${k}">${icon(ic)}<span>${label}</span></button>`).join('')}</div>`,
  });
  el.addEventListener('click', (e) => {
    const k = e.target.closest('[data-act]')?.dataset.act;
    if (!k) return;
    close();
    Promise.resolve(acts[k]()).catch(logError(`Especificaciones: ${k}`));
  });
}
/** ¿Tiene páginas escaneadas por leer? */
const stoppable = async (spec) => {
  const d = await specText(spec);
  return d?.pending.length && !d.error ? { stopped: !!d.stopped } : null;
};

function edit(ctx, spec) {
  const ext = spec.name.match(/\.[^.]+$/)?.[0] || '';
  const { el } = modal({
    title: 'Cambiar nombre o carpeta',
    body: `<label class="field"><span>Nombre *</span><input name="name" required maxlength="190" autocomplete="off" value="${esc(spec.name.slice(0, spec.name.length - ext.length))}" /></label>${folderFields(ctx, spec.folder)}`,
    onSubmit: async (v) => {
      await saveSpec(Object.assign(spec, { name: v.name.trim() + ext, folder: folderOf(v) }));
      await ctx.rerender();
    },
  });
  bindFolder(el);
}
