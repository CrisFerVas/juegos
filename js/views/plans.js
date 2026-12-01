import { db, saveFile, deleteFile, fileUrl, uid, statusOf } from '../core/db.js';
import { esc, modal, toast, progressToast, confirmDialog, pickFiles, userName, trackOverlay, throwToTrash } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { hasText, searchSheets, fold, forgetPdfText, warmTextIndex, sheetTextIndex } from '../plans/plantext.js';
import { titleBlockNames } from '../plans/titleblock.js';
import { ocrDialog, needsOcr, queueOcr } from '../plans/ocr.js';
import { logError } from '../core/errors.js';
import { maybeTutorial } from '../core/tutorials.js';
import { canEdit } from '../core/sync.js';
import { fileToSheets, pdfPageCount, isPdf } from '../media/media.js';
import { openExportDialog } from '../plans/exportplan.js';
import {
  SUGGESTED_FOLDERS, allFolders, childFolders, sheetsIn, normPath, parentOf, baseName, cleanName, isInside, prettyPath,
  folderOptions, folderPickerHTML, folderFromForm, createFolder, moveFolder, deleteFolder,
} from '../plans/folders.js';

const ICON_FOLDER = '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2.2h8.4A1.5 1.5 0 0 1 21 8.7v9.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/></svg>';
const ICON_FOLDER_OPEN = '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2.2h8.4A1.5 1.5 0 0 1 21 8.7V10H7.2a1.5 1.5 0 0 0-1.4 1L3 18.6z"/><path d="M6.6 11.5h15a.8.8 0 0 1 .8 1.1l-2.4 6.4a1.5 1.5 0 0 1-1.4 1H3.6z"/></svg>';

/** Carpetas desplegadas en la lista de planos (por proyecto, mientras dure la sesión). */
const openKey = (pid) => `obraplan.plansOpen.${pid}`;
function openSet(pid) {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(openKey(pid)) || '[]'));
  } catch {
    return new Set();
  }
}
function saveOpen(pid, set) {
  try {
    sessionStorage.setItem(openKey(pid), JSON.stringify([...set]));
  } catch {
    /* sin sessionStorage */
  }
}

export async function renderPlans(view, ctx, params = new URLSearchParams()) {
  const { tasks, project } = ctx;
  const allPaths = allFolders(ctx);
  const opened = openSet(project.id);
  // ?f=<ruta> (p. ej. al volver del visor): se despliega esa carpeta y las que la contienen
  let focus = normPath(params.get('f') || '');
  while (focus && !allPaths.includes(focus)) focus = parentOf(focus);
  if (focus && view.dataset.focused !== focus) {
    for (let p = focus; p; p = parentOf(p)) opened.add(p);
    saveOpen(project.id, opened);
  }
  for (const p of [...opened]) if (!allPaths.includes(p)) opened.delete(p);

  const q = (view.dataset.q || '').toLowerCase();
  const searching = !!q;
  // Planos visibles: los de la raíz y los de las carpetas desplegadas (con todas sus superiores desplegadas)
  const visibleFolder = (p) => { for (let x = p; x; x = parentOf(x)) if (!opened.has(x)) return false; return true; };
  const shown = searching
    ? ctx.sheets.filter((s) => s.name.toLowerCase().includes(q) || (s.folder || '').toLowerCase().includes(q))
    : ctx.sheets.filter((s) => { const f = normPath(s.folder); return !f || visibleFolder(f); });
  const thumbSheets = [...new Set(shown.map((s) => (s.docId ? docPages(ctx, s.docId)[0] : s)))];
  const thumbs = Object.fromEntries(await Promise.all(thumbSheets.map(async (s) => [s.id, await fileUrl(s.thumbId || s.fileId)])));

  const sheetCard = (s) => {
    const st = tasks.filter((t) => t.sheetId === s.id);
    const open = st.filter((t) => statusOf(t.status).open).length;
    return `
      <article class="sheet-card" data-sheet-card="${s.id}">
        <a href="#/p/${project.id}/plans/${s.id}" class="sheet-thumb"><img src="${thumbs[s.id]}" alt="" loading="lazy" />${open ? `<span class="sheet-badge" title="${open} tarea(s) abierta(s)">${open}</span>` : ''}</a>
        <div class="sheet-meta">
          <a href="#/p/${project.id}/plans/${s.id}" class="sheet-name">
            <strong title="${esc(s.name)}">${esc(s.name)}</strong>
            <small class="muted">${searching ? `${esc(prettyPath(normPath(s.folder)))} · ` : ''}v${s.version || 1} · ${st.length} tarea(s)</small>
          </a>
          <button class="icon-btn icon-btn-sm write" data-edit="${s.id}" aria-label="Editar plano ${esc(s.name)}">${icon('more', 18)}</button>
        </div>
      </article>`;
  };
  const docCard = (pagesOf) => {
    const first = pagesOf[0];
    const st = tasks.filter((t) => pagesOf.some((p) => p.id === t.sheetId));
    const open = st.filter((t) => statusOf(t.status).open).length;
    return `
      <article class="sheet-card doc-card" data-doc-card="${first.docId}">
        <a href="#/p/${project.id}/plans/${first.id}" class="sheet-thumb"><img src="${thumbs[first.id]}" alt="" loading="lazy" />${open ? `<span class="sheet-badge" title="${open} tarea(s) abierta(s)">${open}</span>` : ''}<span class="doc-pages">${icon('layers', 14)} ${pagesOf.length} págs.</span></a>
        <div class="sheet-meta">
          <a href="#/p/${project.id}/plans/${first.id}" class="sheet-name">
            <strong title="${esc(first.docName)}">${esc(first.docName)}</strong>
            <small class="muted">${searching ? `${esc(prettyPath(normPath(first.folder)))} · ` : ''}Documento · ${st.length} tarea(s)</small>
          </a>
          <button class="icon-btn icon-btn-sm write" data-doc="${first.docId}" aria-label="Opciones del documento ${esc(first.docName)}">${icon('more', 18)}</button>
        </div>
      </article>`;
  };
  // Las páginas de un mismo documento se muestran juntas como un solo elemento
  const sheetGrid = (list) => {
    if (!list.length) return '';
    const seen = new Set();
    const items = [];
    for (const s of list) {
      if (!s.docId) items.push(sheetCard(s));
      else if (!seen.has(s.docId)) {
        seen.add(s.docId);
        items.push(docCard(docPages(ctx, s.docId)));
      }
    }
    return `<div class="sheet-grid">${items.join('')}</div>`;
  };
  const folderCard = (p) => {
    const n = countPlans(sheetsIn(ctx, p, true));
    const subs = childFolders(ctx, p);
    const isOpen = opened.has(p);
    const empty = !n && !subs.length;
    return `
      <section class="folder-card ${isOpen ? 'open' : ''} ${p === focus ? 'focus' : ''}" data-path="${esc(p)}">
        <div class="folder-row">
          <button class="folder-toggle" data-toggle="${esc(p)}" aria-expanded="${isOpen}">
            <span class="folder-icon">${isOpen ? ICON_FOLDER_OPEN : ICON_FOLDER}</span>
            <span class="folder-text">
              <strong title="${esc(p)}">${esc(baseName(p))}</strong>
              <small class="muted">${n} plano${n === 1 ? '' : 's'}${subs.length ? ` · ${subs.length} subcarpeta${subs.length === 1 ? '' : 's'}` : ''}</small>
            </span>
            ${empty ? '' : `<span class="folder-chev">${icon(isOpen ? 'chevronUp' : 'chevronDown')}</span>`}
          </button>
          <button class="icon-btn" data-folder="${esc(p)}" aria-label="Opciones de la carpeta ${esc(baseName(p))}">${icon('more', 20)}</button>
        </div>
        ${isOpen ? `
        <div class="folder-body">
          ${subs.map(folderCard).join('')}
          ${sheetGrid(sheetsIn(ctx, p))}
          ${empty ? '<p class="muted small folder-empty">Carpeta vacía. Usa ⋮ para subir planos aquí o crear subcarpetas.</p>' : ''}
        </div>` : ''}
      </section>`;
  };

  const rootFolders = childFolders(ctx, '');
  const rootSheets = sheetsIn(ctx, '');
  const searchFolders = searching ? allPaths.filter((p) => baseName(p).toLowerCase().includes(q)) : [];
  view.innerHTML = `
    <div class="page-head plans-head">
      <div>
        <h1 class="sec-title">Planos</h1>
        <p class="muted hide-sm">${ctx.sheets.length} plano(s) · organízalos en carpetas y subcarpetas por especialidad.</p>
      </div>
      <div class="actions">
        <label class="searchbar">${icon('search', 20)}<input type="search" id="q" placeholder="Buscar planos o carpetas" value="${esc(view.dataset.q || '')}" /></label>
        ${ctx.sheets.length ? `<button class="btn" id="export-pdf" title="Descargar planos en PDF con anotaciones">${icon('download', 18)}<span class="btn-label">Descargar PDF</span></button>` : ''}
        ${allPaths.length ? `<button class="btn" id="toggle-all" title="${opened.size ? 'Plegar todas las carpetas' : 'Desplegar todas las carpetas'}">${icon(opened.size ? 'chevronUp' : 'chevronDown', 18)}<span class="btn-label">${opened.size ? 'Plegar todo' : 'Desplegar todo'}</span></button>` : ''}
        <a class="btn trash-btn" id="trash-btn" href="#/p/${project.id}/trash" title="Papelera" aria-label="Papelera${ctx.trashTotal() ? ` (${ctx.trashTotal()})` : ''}">${icon('trash', 18)}${ctx.trashTotal() ? `<span class="trash-count">${ctx.trashTotal()}</span>` : ''}</a>
        <button class="btn write" id="new-folder" title="Nueva carpeta" aria-label="Nueva carpeta">${icon('folderPlus', 18)}<span class="btn-label">Carpeta</span></button>
        <button class="btn btn-primary write hide-sm" id="upload">${icon('upload', 18)} Subir planos</button>
      </div>
    </div>
    ${searching ? `
      ${searchFolders.length ? `<h2 class="folder-title">Carpetas</h2><div class="folder-list">${searchFolders.map((p) => `
        <a class="folder-card folder-row folder-link" href="#/p/${project.id}/plans?f=${encodeURIComponent(p)}" data-clear-search>
          <span class="folder-icon">${ICON_FOLDER}</span>
          <span class="folder-text"><strong>${esc(baseName(p))}</strong><small class="muted">${parentOf(p) ? esc(prettyPath(parentOf(p))) + ' · ' : ''}${sheetsIn(ctx, p, true).length} plano(s)</small></span>
        </a>`).join('')}</div>` : ''}
      ${shown.length ? `<h2 class="folder-title">Planos <span class="muted small">${shown.length}</span></h2>${sheetGrid(shown)}` : ''}
      ${!shown.length && !searchFolders.length ? '<div class="empty" id="no-match"><p class="muted">No hay planos ni carpetas que coincidan.</p></div>' : ''}
      ${q.trim().length >= 2 && ctx.sheets.some(hasText) ? '<section class="text-results" id="text-results" aria-live="polite"></section>' : ''}` : `
      <div class="folder-list">
        ${rootFolders.map(folderCard).join('')}
        ${allPaths.length || ctx.sheets.length ? `<button class="folder-add write" id="add-folder">${icon('folderPlus')}<span>Nueva carpeta</span></button>` : ''}
      </div>
      ${rootSheets.length ? `${rootFolders.length ? '<h2 class="folder-title">Sin carpeta</h2>' : ''}${sheetGrid(rootSheets)}` : ''}
      ${!ctx.sheets.length && !allPaths.length ? `
      <div class="empty dropzone" id="drop">
        <div class="empty-icon">📐</div>
        <h2>Sube tus planos</h2>
        <p class="muted">PDF (multipágina) o imágenes (JPG, PNG). Puedes arrastrarlos aquí. También puedes crear carpetas por especialidad.</p>
        <button class="btn btn-primary write" id="upload2">Seleccionar archivos</button>
      </div>` : ''}`}
    <button class="fab write mobile-only" id="plans-fab" aria-label="Subir planos o crear carpeta">${icon('plus', 28)}</button>`;

  const rerenderKeepScroll = async () => {
    const y = window.scrollY;
    await renderPlans(view, ctx, params);
    window.scrollTo(0, y);
  };
  view.dataset.focused = focus;
  if (focus && !searching) {
    const el = view.querySelector(`.folder-card[data-path="${CSS.escape(focus)}"]`);
    if (el && !view.dataset.scrolled) {
      view.dataset.scrolled = '1';
      el.scrollIntoView({ block: 'start' });
      window.scrollBy(0, -70);
    }
  }

  if (view.querySelector('#text-results')) runTextSearch(view, ctx, view.dataset.q.trim());
  warmTextIndex(ctx.sheets, ctx.project.id + ':' + ctx.sheets.length); // texto de los PDF listo para buscar (nº 78)
  const qInput = view.querySelector('#q');
  qInput.addEventListener('input', () => {
    view.dataset.q = qInput.value;
    renderPlans(view, ctx, params).then(() => {
      const i = view.querySelector('#q');
      i.focus();
      i.setSelectionRange(i.value.length, i.value.length);
    });
  });
  view.querySelectorAll('[data-clear-search]').forEach((a) => a.addEventListener('click', () => {
    view.dataset.q = '';
    delete view.dataset.focused;
    delete view.dataset.scrolled;
  }));
  view.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => {
    const p = b.dataset.toggle;
    if (opened.has(p)) [...opened].forEach((x) => isInside(x, p) && opened.delete(x));
    else opened.add(p);
    saveOpen(project.id, opened);
    rerenderKeepScroll();
  }));
  view.querySelector('#toggle-all')?.addEventListener('click', () => {
    saveOpen(project.id, opened.size ? new Set() : new Set(allPaths));
    rerenderKeepScroll();
  });

  const doUpload = async (files, folder = '') => {
    if (!files.length) return;
    uploadDialog(ctx, files, folder);
  };
  const pickAndUpload = async (folder = '') => doUpload(await pickFiles({ accept: 'application/pdf,image/*', multiple: true }), folder);
  view.querySelector('#upload').addEventListener('click', () => pickAndUpload());
  view.querySelector('#upload2')?.addEventListener('click', () => pickAndUpload());
  view.querySelector('#new-folder').addEventListener('click', () => newFolderDialog(ctx, ''));
  view.querySelector('#add-folder')?.addEventListener('click', () => newFolderDialog(ctx, ''));
  view.querySelector('#plans-fab').addEventListener('click', () =>
    fabMenu([
      { icon: 'upload', label: 'Subir planos', run: () => pickAndUpload() },
      { icon: 'folderPlus', label: 'Nueva carpeta', run: () => newFolderDialog(ctx, '') },
    ])
  );

  // Arrastrar y soltar en toda la vista
  view.ondragover = (e) => {
    e.preventDefault();
    view.classList.add('dragging');
  };
  view.ondragleave = (e) => {
    if (e.target === view) view.classList.remove('dragging');
  };
  view.ondrop = (e) => {
    e.preventDefault();
    view.classList.remove('dragging');
    doUpload([...e.dataTransfer.files]);
  };

  view.querySelector('#export-pdf')?.addEventListener('click', () => openExportDialog(ctx, ctx.sheets, { choose: true }));
  view.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => sheetActions(ctx, [ctx.sheet(b.dataset.edit)])));
  view.querySelectorAll('[data-doc]').forEach((b) => b.addEventListener('click', () => sheetActions(ctx, docPages(ctx, b.dataset.doc))));
  view.querySelectorAll('[data-folder]').forEach((b) => b.addEventListener('click', () => folderActions(ctx, b.dataset.folder, pickAndUpload)));
}

/** Páginas de un documento (PDF de varias páginas que se mantiene junto), en orden. */
const docPages = (ctx, docId) => ctx.sheets.filter((s) => s.docId === docId).sort((a, b) => (a.docPage || 0) - (b.docPage || 0));
/** Número de planos de una lista contando cada documento una sola vez. */
const countPlans = (list) => new Set(list.map((s) => s.docId || s.id)).size;

/** Opciones de un documento de varias páginas. */
function docDialog(ctx, docId) {
  const pagesOf = docPages(ctx, docId);
  if (!pagesOf.length) return;
  const first = pagesOf[0];
  const { el, close } = modal({
    title: 'Documento',
    body: `
      <label class="field"><span>Nombre *</span><input name="name" required value="${esc(first.docName)}" /></label>
      ${folderPickerHTML(ctx, normPath(first.folder))}
      <div class="field"><span>Páginas (${pagesOf.length})</span>
        <ul class="version-list">
          ${pagesOf.map((p, i) => `
            <li><span>${i + 1}. ${esc(p.name)}</span>
              <span class="version-actions">
                <a class="btn btn-sm" href="#/p/${ctx.project.id}/plans/${p.id}">Abrir</a>
                <button type="button" class="btn btn-sm" data-page="${p.id}">Editar</button>
              </span></li>`).join('')}
        </ul>
        <small class="muted">Cada página conserva sus tareas, anotaciones, escala y versiones.</small>
      </div>
      <hr />
      <div class="row-gap">
        <button type="button" class="btn btn-sm" id="split-doc">Separar en ${pagesOf.length} planos individuales</button>
        <button type="button" class="btn btn-danger btn-sm" id="del-doc">${icon('trash', 16)} Mover a la papelera</button>
      </div>`,
    onSubmit: async (v) => {
      const name = v.name.trim();
      if (!name) return false;
      const folder = folderFromForm(v);
      if (folder) await createFolder(ctx, folder);
      for (const p of pagesOf) await db.put('sheets', { ...p, docName: name, folder });
      toast('Documento actualizado');
      ctx.rerender();
    },
  });
  el.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => {
    close();
    editSheet(ctx, ctx.sheet(b.dataset.page));
  }));
  el.querySelector('#split-doc').addEventListener('click', async () => {
    if (!(await confirmDialog(`¿Separar «${first.docName}» en ${pagesOf.length} planos individuales? Cada página aparecerá por separado en la lista.`, { okLabel: 'Separar', danger: false }))) return;
    for (const p of pagesOf) {
      const { docId: _d, docName: _n, docPage: _p, ...rest } = p;
      await db.put('sheets', rest);
    }
    close();
    toast(`${pagesOf.length} planos separados`);
    ctx.rerender();
  });
  el.querySelector('#del-doc').addEventListener('click', async () => {
    close();
    await new Promise((r) => setTimeout(r, 200));
    await trashSheets(ctx, pagesOf, { animateFrom: document.querySelector(`[data-doc-card="${CSS.escape(docId)}"]`), label: first.docName });
  });
}

/**
 * Menú ⋮ de un plano o de un documento de varias páginas (`pages` = sus páginas): abrir, mover o copiar a otra carpeta,
 * editar (nombre, versiones) y mandar a la papelera (nº 157).
 */
function sheetActions(ctx, pages) {
  pages = pages.filter(Boolean);
  if (!pages.length) return;
  const first = pages[0];
  const isDoc = !!first.docId;
  const name = isDoc ? first.docName : first.name;
  const items = [
    { icon: 'eye', label: isDoc ? 'Abrir el documento' : 'Abrir el plano', run: () => (location.hash = `#/p/${ctx.project.id}/plans/${first.id}`) },
    { icon: 'folderMove', label: 'Mover a otra carpeta', run: () => moveCopyDialog(ctx, pages, 'move') },
    { icon: 'copy', label: 'Copiar a otra carpeta', run: () => moveCopyDialog(ctx, pages, 'copy') },
    { icon: 'edit', label: isDoc ? 'Renombrar, páginas y separar' : 'Renombrar y versiones', run: () => (isDoc ? docDialog(ctx, first.docId) : editSheet(ctx, first)) },
    { icon: 'trash', label: 'Mover a la papelera', danger: true, run: () => trashSheets(ctx, pages, { animateFrom: document.querySelector(isDoc ? `[data-doc-card="${CSS.escape(first.docId)}"]` : `[data-sheet-card="${CSS.escape(first.id)}"]`), label: name }) },
  ];
  const { el, close } = modal({
    title: name,
    sheet: true,
    body: `<p class="muted small sheet-where">${icon('plans', 16)} ${esc(prettyPath(normPath(first.folder)))}${isDoc ? ` · ${pages.length} págs.` : ''}</p>
      <div class="action-list">${items.map((it, i) => `<button type="button" class="action-item ${it.danger ? 'danger' : ''}" data-i="${i}">${icon(it.icon)}<span>${esc(it.label)}</span></button>`).join('')}</div>`,
  });
  el.querySelectorAll('[data-i]').forEach((b) => b.addEventListener('click', async () => {
    close();
    await new Promise((r) => setTimeout(r, 200)); // que se cierre la hoja antes de abrir la siguiente ventana o el efecto
    items[Number(b.dataset.i)].run();
  }));
}

/** Deja desplegada en la lista una carpeta y sus superiores (para ver dónde quedó lo movido o copiado). */
function revealFolder(ctx, path) {
  const set = openSet(ctx.project.id);
  for (let p = normPath(path); p; p = parentOf(p)) set.add(p);
  saveOpen(ctx.project.id, set);
}

/**
 * Mover (`mode = 'move'`: deja de estar en su carpeta) o copiar (`'copy'`: el original se queda y aparece una copia en la
 * carpeta elegida) un plano o un documento. La copia comparte los archivos del plano (imagen, PDF, versiones) sin duplicarlos
 * y puede llevarse las anotaciones y mediciones; las tareas y las fotos se quedan en el original.
 */
function moveCopyDialog(ctx, pages, mode) {
  const first = pages[0];
  const isDoc = !!first.docId;
  const name = isDoc ? first.docName : first.name;
  const from = normPath(first.folder);
  const copying = mode === 'copy';
  const { el } = modal({
    title: copying ? `Copiar ${isDoc ? 'el documento' : 'el plano'}` : `Mover ${isDoc ? 'el documento' : 'el plano'}`,
    submitLabel: copying ? 'Copiar' : 'Mover',
    body: `
      <p class="muted small">«${esc(name)}» está en <strong>${esc(prettyPath(from))}</strong>.
        ${copying ? 'El original se queda donde está y la copia aparece en la carpeta que elijas.' : 'Dejará de estar en esa carpeta y pasará a la que elijas.'}</p>
      ${folderPickerHTML(ctx, copying ? from : '')}
      ${copying ? `
        <label class="field"><span>Nombre de la copia</span><input name="name" required value="${esc(name)}" /></label>
        <label class="check-label tb-check"><input type="checkbox" name="markups" checked /> Copiar también las anotaciones y mediciones</label>
        <small class="muted">Las tareas y las fotos del plano se quedan solo en el original.</small>` : ''}
      <p class="mc-error small hidden" role="alert"></p>`,
    onSubmit: async (v) => {
      const to = folderFromForm(v);
      const err = el.querySelector('.mc-error');
      if (!copying && to === from) {
        err.textContent = 'Ya está en esa carpeta: elige otra.';
        err.classList.remove('hidden');
        return false;
      }
      const newName = copying ? String(v.name || '').trim() : name;
      if (!newName) return false;
      if (to) await createFolder(ctx, to);
      const where = to ? `«${baseName(to)}»` : 'Planos (sin carpeta)';
      if (copying) {
        const copies = await copySheets(ctx, pages, to, newName, { markups: !!v.markups });
        revealFolder(ctx, to);
        toast(`Copia de «${name}» en ${where}`, 'ok', {
          title: isDoc ? 'Documento copiado' : 'Plano copiado',
          important: true,
          action: { label: 'Abrir', run: () => (location.hash = `#/p/${ctx.project.id}/plans/${copies[0].id}`) },
        });
      } else {
        const before = pages.map((p) => ({ ...p }));
        for (const p of pages) await db.put('sheets', { ...p, folder: to });
        revealFolder(ctx, to);
        toast(`«${name}» ahora está en ${where}`, 'ok', {
          title: isDoc ? 'Documento movido' : 'Plano movido',
          important: true,
          action: {
            label: 'Deshacer',
            run: async () => {
              for (const p of before) {
                const cur = await db.get('sheets', p.id);
                if (cur) await db.put('sheets', { ...cur, folder: p.folder || '' });
              }
              revealFolder(ctx, from);
              ctx.rerender();
            },
          },
        });
      }
      ctx.rerender();
    },
  });
}

/** Crea una copia de un plano o de las páginas de un documento en `folder`. Devuelve los planos nuevos. */
async function copySheets(ctx, pages, folder, name, { markups = true } = {}) {
  const isDoc = !!pages[0].docId;
  const docId = isDoc ? uid() : null;
  const now = Date.now();
  const all = markups ? await db.byProject('markups', ctx.project.id) : [];
  const out = [];
  for (const p of pages) {
    const { trashedAt: _t, trashedBy: _b, ...rest } = p;
    const copy = {
      ...structuredClone(rest),
      id: uid(),
      folder,
      createdAt: now,
      copiedFrom: p.id,
      ...(isDoc ? { docId, docName: name } : { name }),
    };
    await db.put('sheets', copy);
    out.push(copy);
    // Dibujos, mediciones y enlaces (no las fotos ni los adjuntos: sus archivos son del original)
    for (const m of all) {
      if (m.sheetId !== p.id || m.trashedAt || m.type === 'photo' || m.type === 'attach') continue;
      const { photoPinId: _pp, ...mm } = m;
      await db.put('markups', { ...structuredClone(mm), id: uid(), sheetId: copy.id });
    }
  }
  return out;
}

/** Menú de acciones de una carpeta (⋮). */
function folderActions(ctx, path, pickAndUpload) {
  const editable = canEdit(ctx.project.id);
  const n = sheetsIn(ctx, path, true).length;
  const items = [
    editable && { icon: 'upload', label: 'Subir planos aquí', run: () => pickAndUpload(path) },
    editable && { icon: 'folderPlus', label: 'Nueva subcarpeta', run: () => newFolderDialog(ctx, path) },
    n && { icon: 'download', label: `Descargar PDF (${n} página${n === 1 ? '' : 's'})`, run: () => openExportDialog(ctx, sheetsIn(ctx, path, true), { choose: true }) },
    editable && { icon: 'edit', label: 'Renombrar, mover o eliminar', run: () => editFolderDialog(ctx, path, '') },
  ].filter(Boolean);
  if (!items.length) return toast('No hay acciones disponibles para esta carpeta');
  const { el, close } = modal({
    title: baseName(path),
    sheet: true,
    body: `<div class="action-list">${items.map((it, i) => `<button type="button" class="action-item" data-i="${i}">${icon(it.icon)}<span>${esc(it.label)}</span></button>`).join('')}</div>`,
  });
  el.querySelectorAll('[data-i]').forEach((b) => b.addEventListener('click', () => {
    close();
    items[Number(b.dataset.i)].run();
  }));
}

/** Menú del botón flotante (+). */
function fabMenu(items) {
  const scrim = document.createElement('div');
  scrim.className = 'fab-scrim';
  const menu = document.createElement('div');
  menu.className = 'fab-menu';
  menu.innerHTML = items.map((it, i) => `<button type="button" data-i="${i}">${icon(it.icon)}<span>${esc(it.label)}</span></button>`).join('');
  const close = () => {
    scrim.remove();
    menu.remove();
  };
  scrim.addEventListener('click', close);
  menu.querySelectorAll('[data-i]').forEach((b) => b.addEventListener('click', () => {
    close();
    items[Number(b.dataset.i)].run();
  }));
  document.body.append(scrim, menu);
  trackOverlay(scrim, close);
}

function newFolderDialog(ctx, parent) {
  modal({
    title: parent ? `Nueva subcarpeta en ${baseName(parent)}` : 'Nueva carpeta',
    body: `
      <label class="field"><span>Nombre *</span>
        <input name="name" required list="folder-suggest-new" autocomplete="off" placeholder="${parent ? 'Ej. Ventilación, Extinción, Baja tensión' : 'Ej. Instalaciones'}" />
        <datalist id="folder-suggest-new">${SUGGESTED_FOLDERS.map((f) => `<option value="${esc(f)}"></option>`).join('')}</datalist>
      </label>
      <label class="field"><span>Dentro de</span><select name="parent">${folderOptions(ctx, parent)}</select></label>`,
    submitLabel: 'Crear',
    onSubmit: async (v) => {
      const name = cleanName(v.name);
      if (!name) return false;
      const path = normPath(`${v.parent}/${name}`);
      if (allFolders(ctx).includes(path)) {
        toast('Ya existe una carpeta con ese nombre', 'error');
        return false;
      }
      await createFolder(ctx, path);
      toast(`Carpeta «${name}» creada`);
      ctx.rerender();
    },
  });
}

function editFolderDialog(ctx, path, current) {
  const n = sheetsIn(ctx, path, true).length;
  const subs = allFolders(ctx).filter((p) => p !== path && isInside(p, path)).length;
  const { el, close } = modal({
    title: 'Carpeta',
    body: `
      <label class="field"><span>Nombre *</span><input name="name" required value="${esc(baseName(path))}" /></label>
      <label class="field"><span>Dentro de</span><select name="parent">${folderOptions(ctx, parentOf(path), { exclude: path })}</select></label>
      <p class="muted small">${n} plano(s)${subs ? ` y ${subs} subcarpeta(s)` : ''}. Al renombrar o mover, todo su contenido se mueve con ella.</p>
      <hr />
      <button type="button" class="btn btn-danger btn-sm" id="del-folder">Eliminar carpeta</button>`,
    onSubmit: async (v) => {
      const name = cleanName(v.name);
      if (!name) return false;
      const to = normPath(`${v.parent}/${name}`);
      if (to === path) return;
      if (allFolders(ctx).includes(to)) {
        toast('Ya existe una carpeta con ese nombre en ese lugar', 'error');
        return false;
      }
      try {
        await moveFolder(ctx, path, to);
      } catch (err) {
        toast(err.message, 'error');
        return false;
      }
      toast('Carpeta actualizada');
      // Si se estaba dentro de la carpeta movida, se sigue en su nueva ubicación
      if (current && isInside(current, path)) location.hash = `#/p/${ctx.project.id}/plans?f=${encodeURIComponent(to + current.slice(path.length))}`;
      else ctx.rerender();
    },
  });
  el.querySelector('#del-folder').addEventListener('click', async () => {
    const parent = parentOf(path);
    const msg = n || subs
      ? `¿Eliminar la carpeta «${baseName(path)}»? Sus ${n} plano(s)${subs ? ` y ${subs} subcarpeta(s)` : ''} no se borran: pasan a «${parent ? baseName(parent) : 'Planos'}».`
      : `¿Eliminar la carpeta vacía «${baseName(path)}»?`;
    if (!(await confirmDialog(msg))) return;
    await deleteFolder(ctx, path);
    close();
    toast('Carpeta eliminada');
    if (current && isInside(current, path)) location.hash = `#/p/${ctx.project.id}/plans${parent ? `?f=${encodeURIComponent(parent)}` : ''}`;
    else ctx.rerender();
  });
}

/** Procesa y guarda los planos mostrando el avance en una notificación (no bloquea la pantalla). */
async function uploadInBackground(ctx, files, v, folder) {
  const n = files.length;
  const pt = progressToast(n > 1 ? `Subiendo ${n} archivos` : 'Subiendo plano', files[0].name);
  let count = 0;
  let docs = 0;
  let failed = 0;
  const fromPdf = []; // planos de PDF subidos: para leer su cajetín al terminar (nº 133)
  let reviewNames = null;
  if (folder) await createFolder(ctx, folder);
  for (const [fi, file] of files.entries()) {
    const head = n > 1 ? `${fi + 1}/${n} · ` : '';
    try {
      const { pdf, sheets: list } = await fileToSheets(file, (i, total) => pt.update(`${head}${file.name} · página ${i} de ${total}`, (fi + (i - 1) / total) / n));
      pt.update(`${head}Guardando ${file.name}...`, (fi + 0.95) / n);
      // El PDF original se guarda una vez y lo comparten todas sus páginas.
      const pdfFileId = pdf ? await saveFile(ctx.project.id, pdf, file.name) : '';
      // «Mantener como un documento»: las páginas comparten docId y se muestran como un solo elemento
      const doc = list.length > 1 && v[`mode-${fi}`] === 'doc' ? { docId: uid(), docName: file.name.replace(/\.[^.]+$/, '') } : null;
      if (doc) docs++;
      for (const p of list) {
        const saved = await db.put('sheets', {
          id: uid(),
          projectId: ctx.project.id,
          name: p.name,
          folder,
          version: 1,
          fileId: await saveFile(ctx.project.id, p.blob, p.name),
          thumbId: await saveFile(ctx.project.id, p.thumb, p.name + ' (miniatura)'),
          width: p.width,
          height: p.height,
          pdfFileId,
          pdfPage: p.pdfPage || null,
          pageWidthMm: p.pageWidthMm || null,
          ...(doc ? { ...doc, docPage: p.pdfPage } : {}),
          uploadedAt: Date.now(),
          uploadedBy: userName(),
          createdAt: Date.now(),
        });
        if (pdfFileId) fromPdf.push(saved);
        count++;
      }
    } catch (err) {
      failed++;
      toast(err.message || `No se pudo leer ${file.name}`, 'error', { title: file.name });
    }
  }
  if (v.titleblock && fromPdf.length) {
    try {
      localStorage.setItem(TB_KEY, '1');
    } catch {
      /* sin almacenamiento */
    }
    reviewNames = await titleBlockProposals(fromPdf, (msg) => pt.update(msg, 0.99)).catch((err) => (logError('Nombres del cajetín')(err), null));
  } else if (fromPdf.length) {
    try {
      localStorage.setItem(TB_KEY, '0');
    } catch {
      /* sin almacenamiento */
    }
  }
  if (count) pt.done(docs ? `${count} página(s) · ${docs} documento(s) de varias páginas` : `${count} plano(s) añadido(s)${folder ? ` en «${folder.split('/').pop()}»` : ''}`, 'Planos subidos');
  else pt.fail(failed ? 'Ningún archivo se pudo procesar' : 'No se añadió ningún plano');
  // Se actualiza la lista si se sigue en los planos de este proyecto (aunque se haya salido y vuelto entretanto)
  const [path] = location.hash.split('?');
  let routed = Promise.resolve();
  if (path === `#/p/${ctx.project.id}/plans` || path === `#/p/${ctx.project.id}`) {
    const y = window.scrollY;
    // Al refrescar se cierran las ventanas abiertas: la de los nombres se abre cuando ya ha pasado (con las transiciones
    // animadas puede tardar, sobre todo en un teléfono cargado)
    routed = new Promise((resolve) => {
      window.addEventListener('obraplan:route', resolve, { once: true });
      setTimeout(resolve, 5000);
    });
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    setTimeout(() => window.scrollTo(0, y), 300);
  }
  if (reviewNames?.length) routed.then(() => setTimeout(() => offerTitleBlockNames(ctx, reviewNames), 350));
  // OCR automático (nº 144): solo los planos cuyo PDF no trae el texto (rótulos SHX dibujados como líneas, escaneados)
  if (fromPdf.length) {
    setAutoOcr(!!v.ocr);
    if (v.ocr) ocrIfNeeded(fromPdf);
  }
}

// ---------- OCR automático al subir (nº 144) ----------
const OCR_KEY = 'obraplan.autoOcr';
const autoOcr = () => {
  try {
    return localStorage.getItem(OCR_KEY) !== '0';
  } catch {
    return true;
  }
};
const setAutoOcr = (on) => {
  try {
    localStorage.setItem(OCR_KEY, on ? '1' : '0');
  } catch {
    /* sin almacenamiento */
  }
};
/** Pone en la cola de OCR los planos que lo necesitan (en segundo plano: la cola avisa de su avance). */
async function ocrIfNeeded(sheets) {
  const list = [];
  for (const s of sheets) if (await needsOcr(s).catch(() => false)) list.push(s);
  if (list.length) await queueOcr(list);
}

// ---------- Nombre de cada plano leído del cajetín (nº 133) ----------
const TB_KEY = 'obraplan.readTitleBlock';
const tbDefault = () => {
  try {
    return localStorage.getItem(TB_KEY) !== '0';
  } catch {
    return true;
  }
};

/** Lee el cajetín de los planos recién subidos: [{ sheet, name }] con los nombres propuestos distintos del actual. */
async function titleBlockProposals(sheets, progress) {
  progress('Leyendo el cajetín de los planos...');
  const indexes = [];
  for (const s of sheets) indexes.push(await sheetTextIndex(s).catch(() => []));
  const names = titleBlockNames(indexes);
  return sheets.map((s, i) => ({ sheet: s, name: names[i]?.name })).filter((r) => r.name && r.name !== r.sheet.name);
}

/** Abre la revisión de nombres; si hay otra ventana abierta, un aviso con botón para no taparla. */
function offerTitleBlockNames(ctx, rows) {
  const open = () => titleBlockDialog(ctx, rows);
  if (document.querySelector('#modal-root > *:not(.closing)')) toast(`Se leyeron ${rows.length} nombre(s) del cajetín`, 'info', { title: 'Planos subidos', action: { label: 'Revisar', run: open }, duration: 15000 });
  else open();
}

function titleBlockDialog(ctx, rows) {
  modal({
    title: 'Nombres leídos del cajetín',
    wide: true,
    submitLabel: 'Aplicar nombres',
    body: `
      <p class="muted small">Revisa el código y el título que se leyeron de cada plano. Corrige lo que haga falta o desmarca los que quieras dejar como están.</p>
      <ul class="tb-list">${rows.map((r, i) => `
        <li class="tb-row">
          <input type="checkbox" name="use-${i}" checked aria-label="Usar este nombre" />
          <div class="tb-fields">
            <span class="muted small tb-old">${esc(r.sheet.name)}</span>
            <input type="text" name="name-${i}" value="${esc(r.name)}" aria-label="Nombre nuevo de ${esc(r.sheet.name)}" />
          </div>
        </li>`).join('')}</ul>`,
    onSubmit: async (v) => {
      let n = 0;
      for (const [i, r] of rows.entries()) {
        const name = (v[`name-${i}`] || '').trim();
        if (!v[`use-${i}`] || !name) continue;
        const sheet = (await db.get('sheets', r.sheet.id)) || r.sheet;
        sheet.name = name;
        await db.put('sheets', sheet);
        n++;
      }
      if (!n) return;
      const [path] = location.hash.split('?');
      if (path.startsWith(`#/p/${ctx.project.id}/plans`)) window.dispatchEvent(new HashChangeEvent('hashchange'));
    },
  });
}

function uploadDialog(ctx, files, current = '') {
  const { el } = modal({
    title: 'Subir planos',
    body: `
      <ul class="upload-files">${files.map((f, i) => `<li data-file="${i}"><strong>${esc(f.name)}</strong> <span class="muted small" data-pages></span><div data-choice></div></li>`).join('')}</ul>
      ${folderPickerHTML(ctx, current)}
      ${files.some(isPdf) ? `<label class="check-label tb-check"><input type="checkbox" name="titleblock" ${tbDefault() ? 'checked' : ''} />
        <span>Leer el código y el nombre de cada plano del cajetín <small class="muted">(podrás revisarlos antes de aplicarlos)</small></span></label>` : ''}
      ${files.some(isPdf) ? `<label class="check-label tb-check"><input type="checkbox" name="ocr" ${autoOcr() ? 'checked' : ''} />
        <span>Reconocer el texto dibujado (OCR) si el PDF no lo trae como texto <small class="muted">(se hace después de subir;
          si cierras la app, continúa al volver a abrirla)</small></span></label>` : ''}
      <p class="muted small">Se conserva el PDF original para verlo con toda su calidad al hacer zoom. Puedes seguir usando la app mientras se suben.</p>`,
    submitLabel: 'Subir',
    onSubmit: async (v, form) => {
      // Cada PDF con varias páginas necesita su opción: separar o mantener como un documento
      // Se pregunta por todo PDF salvo los que ya se sabe que tienen una sola página
      const missing = files.findIndex((f, i) => form.querySelector(`[data-file="${i}"] .pdf-choice`) && !v[`mode-${i}`]);
      if (missing >= 0) {
        const box = form.querySelector(`[data-file="${missing}"] .pdf-choice`);
        box.classList.add('invalid');
        box.scrollIntoView({ block: 'center' });
        toast(`Elige qué hacer con «${files[missing].name}»`, 'error');
        return false;
      }
      // El diálogo se cierra enseguida: el avance se ve en una tarjeta de progreso
      const folder = folderFromForm(v);
      uploadInBackground(ctx, files, v, folder);
    },
  });
  // Todo PDF muestra la pregunta enseguida (separar o mantener como documento). Luego se cuentan sus páginas:
  // con una sola página la pregunta desaparece; si no se pueden contar, se mantiene.
  const choiceHTML = (i, n) => `
    <fieldset class="pdf-choice">
      <legend>⚠ ${n > 1 ? `Este PDF contiene ${n} planos.` : 'Si este PDF tiene varios planos:'} ¿Qué quieres hacer?</legend>
      <label class="radio-card"><input type="radio" name="mode-${i}" value="split" />
        <span><strong>Separar en ${n > 1 ? `${n} ` : ''}planos individuales</strong><small>Cada página aparece como un plano propio en la lista.</small></span></label>
      <label class="radio-card"><input type="radio" name="mode-${i}" value="doc" />
        <span><strong>Mantener en un solo archivo</strong><small>Se conserva como un único documento en la lista; dentro pasas de página con ‹ ›. Se puede separar después.</small></span></label>
    </fieldset>`;
  files.forEach(async (file, i) => {
    if (!isPdf(file)) return;
    const li = el.querySelector(`[data-file="${i}"]`);
    const info = li.querySelector('[data-pages]');
    const box = li.querySelector('[data-choice]');
    info.textContent = '· comprobando páginas...';
    box.innerHTML = choiceHTML(i, 0);
    let n = 0;
    try {
      n = await pdfPageCount(file);
    } catch {
      n = 0;
    }
    const picked = box.querySelector('input:checked')?.value;
    info.textContent = n > 1 ? `· ${n} páginas` : n === 1 ? '· 1 página' : '';
    if (n === 1) box.innerHTML = '';
    else {
      box.innerHTML = choiceHTML(i, n);
      if (picked) box.querySelector(`input[value="${picked}"]`).checked = true;
    }
  });
  el.addEventListener('change', (e) => e.target.matches('.pdf-choice input') && e.target.closest('.pdf-choice').classList.remove('invalid'));
}

// Campos que describen el archivo de una versión del plano
const VERSION_FIELDS = ['version', 'fileId', 'thumbId', 'pdfFileId', 'pdfPage', 'pageWidthMm', 'width', 'height', 'calibration', 'uploadedAt', 'uploadedBy'];
const pickVersion = (sheet) => Object.fromEntries(VERSION_FIELDS.map((k) => [k, sheet[k] ?? null]));
const dateFmt = new Intl.DateTimeFormat('es', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Elimina DEFINITIVAMENTE un plano con sus versiones, anotaciones y fotos; sus tareas quedan sin ubicación. */
export async function purgeSheet(ctx, sheet) {
  for (const t of ctx.tasks.filter((x) => x.sheetId === sheet.id)) {
    t.sheetId = '';
    t.x = t.y = null;
    await db.put('tasks', t);
  }
  for (const v of [pickVersion(sheet), ...(sheet.versions || [])]) await deleteVersionFiles(ctx, v, sheet.id);
  for (const m of await db.byProject('markups', ctx.project.id)) {
    if (m.sheetId !== sheet.id) continue;
    for (const id of [...(m.photoIds || []), ...(m.fileIds || [])]) await deleteFile(id); // fotos y adjuntos colocados en el plano
    await db.del('markups', m.id);
  }
  await db.del('sheets', sheet.id);
  // Para que el PDF compartido se libere con la última página que lo usa
  ctx.sheets = ctx.sheets.filter((s) => s.id !== sheet.id);
  ctx.trash = (ctx.trash || []).filter((s) => s.id !== sheet.id);
}

/**
 * Manda planos a la papelera (no se borra nada: se pueden restaurar durante 30 días).
 * Con `animateFrom` (tarjeta de la lista), la tarjeta se dobla como un papel y vuela a la papelera.
 */
async function trashSheets(ctx, sheets, { animateFrom = null, label = '' } = {}) {
  const target = document.querySelector('#trash-btn');
  if (animateFrom) await throwToTrash(animateFrom, target);
  const now = Date.now();
  for (const sh of sheets) await db.put('sheets', { ...sh, trashedAt: now, trashedBy: userName() });
  const name = label || (sheets.length === 1 ? sheets[0].name : `${sheets.length} planos`);
  toast(`«${name}» está en la papelera durante 30 días`, 'ok', {
    title: 'Movido a la papelera',
    action: {
      label: 'Deshacer',
      run: async () => {
        for (const sh of sheets) await restoreSheet(sh.id);
        toast('Restaurado', 'ok');
        ctx.rerender();
      },
    },
  });
  ctx.rerender();
}

/** Saca un plano de la papelera. */
export async function restoreSheet(id) {
  const sh = await db.get('sheets', id);
  if (!sh) return null;
  const { trashedAt, trashedBy, ...rest } = sh;
  await db.put('sheets', rest);
  return rest;
}

/**
 * ¿Otro plano (o otra versión del mismo) usa el archivo `id` en el campo `field`? Las copias de un plano (nº 157) y las
 * páginas de un PDF comparten archivos; también cuentan los planos de la papelera.
 */
function fileInUse(ctx, field, id, sheetId, exceptVersion = null) {
  const inVersions = (s) => (s.versions || []).some((v) => v !== exceptVersion && v[field] === id);
  return [...ctx.sheets, ...(ctx.trash || [])].some((s) => (s.id !== sheetId ? s[field] === id || inVersions(s) : inVersions(s)));
}

/** Borra los archivos de una versión que ningún otro plano use. */
async function deleteVersionFiles(ctx, v, sheetId) {
  for (const field of ['fileId', 'thumbId']) if (v[field] && !fileInUse(ctx, field, v[field], sheetId, v)) await deleteFile(v[field]);
  await releasePdf(ctx, v.pdfFileId, sheetId, v);
}

function editSheet(ctx, sheet) {
  const versions = [...(sheet.versions || [])].sort((a, b) => b.version - a.version);
  const current = sheet.version || 1;
  const vLabel = (v) => `v${v.version || 1}${v.uploadedAt || v.createdAt ? ` · ${dateFmt.format(v.uploadedAt || v.createdAt)}` : ''}${v.uploadedBy ? ` · ${v.uploadedBy}` : ''}`;
  const { el, close } = modal({
    title: 'Editar plano',
    body: `
      <label class="field"><span>Nombre *</span><input name="name" required value="${esc(sheet.name)}" /></label>
      ${folderPickerHTML(ctx, normPath(sheet.folder))}
      <div class="field"><span>Versiones</span>
        <ul class="version-list">
          <li><strong>${esc(vLabel({ ...sheet, createdAt: sheet.createdAt }))}</strong> <span class="pill">Actual</span></li>
          ${versions.map((v) => `
            <li>
              <span>${esc(vLabel(v))}</span>
              <span class="version-actions">
                <a class="btn btn-sm" href="#/p/${ctx.project.id}/plans/${sheet.id}?compare=${v.version}">Comparar</a>
                <button type="button" class="icon-btn icon-btn-sm" data-delver="${v.version}" title="Eliminar esta versión" aria-label="Eliminar versión ${v.version}">✕</button>
              </span>
            </li>`).join('')}
        </ul>
        <button type="button" class="btn btn-sm" id="newver">Subir nueva versión (v${current + 1})...</button>
        <small class="muted">La versión actual se conserva en el historial para poder compararla. Las tareas y anotaciones mantienen su posición.</small>
      </div>
      <hr />
      <button type="button" class="btn btn-danger btn-sm" id="del">${icon('trash', 16)} Mover a la papelera</button>
      <small class="muted">Se puede restaurar durante 30 días desde la Papelera.</small>`,
    onSubmit: async (v) => {
      sheet.name = v.name.trim();
      sheet.folder = folderFromForm(v);
      if (sheet.folder) await createFolder(ctx, sheet.folder);
      await db.put('sheets', sheet);
      ctx.rerender();
    },
  });
  el.querySelector('#del').addEventListener('click', async () => {
    close();
    await new Promise((r) => setTimeout(r, 200)); // que se cierre el diálogo antes del efecto
    await trashSheets(ctx, [sheet], { animateFrom: document.querySelector(`[data-sheet-card="${CSS.escape(sheet.id)}"]`) });
  });
  el.querySelectorAll('[data-delver]').forEach((b) =>
    b.addEventListener('click', async () => {
      const n = Number(b.dataset.delver);
      if (!(await confirmDialog(`¿Eliminar la versión ${n} del historial? No se podrá comparar con ella.`))) return;
      const v = (sheet.versions || []).find((x) => x.version === n);
      sheet.versions = (sheet.versions || []).filter((x) => x.version !== n);
      await db.put('sheets', sheet);
      if (v) await deleteVersionFiles(ctx, v, sheet.id);
      close();
      toast(`Versión ${n} eliminada`);
      ctx.rerender();
    })
  );
  el.querySelector('#newver').addEventListener('click', async () => {
    const [file] = await pickFiles({ accept: 'application/pdf,image/*' });
    if (!file) return;
    const btn = el.querySelector('#newver');
    btn.disabled = true;
    btn.textContent = 'Procesando...';
    try {
      const { pdf, sheets: [page] } = await fileToSheets(file);
      // La versión actual pasa al historial (sus archivos se conservan)
      sheet.versions = [...(sheet.versions || []), { ...pickVersion(sheet), uploadedAt: sheet.uploadedAt || sheet.createdAt }];
      sheet.fileId = await saveFile(ctx.project.id, page.blob, sheet.name);
      sheet.thumbId = await saveFile(ctx.project.id, page.thumb, sheet.name + ' (miniatura)');
      sheet.pdfFileId = pdf ? await saveFile(ctx.project.id, pdf, file.name) : '';
      sheet.pdfPage = page.pdfPage || null;
      sheet.pageWidthMm = page.pageWidthMm || null;
      sheet.width = page.width;
      sheet.height = page.height;
      sheet.version = current + 1;
      sheet.uploadedAt = Date.now();
      sheet.uploadedBy = userName();
      // Una escala de impresión (1:N) se recalcula con el tamaño del nuevo papel
      if (sheet.calibration?.method === 'scale' && sheet.pageWidthMm) {
        sheet.calibration = { ...sheet.calibration, metersPerWidth: (sheet.pageWidthMm * sheet.calibration.scale) / 1000 };
      }
      await db.put('sheets', sheet);
      close();
      toast(`Versión ${sheet.version} subida`);
      ctx.rerender();
      if (sheet.pdfFileId && autoOcr()) ocrIfNeeded([sheet]).catch(logError('OCR de planos'));
    } catch (err) {
      btn.disabled = false;
      btn.textContent = `Subir nueva versión (v${current + 1})...`;
      toast(err.message, 'error');
    }
  });
}

/** Borra el PDF original si ningún otro plano lo usa. */
async function releasePdf(ctx, pdfFileId, sheetId, exceptVersion = null) {
  if (!pdfFileId || fileInUse(ctx, 'pdfFileId', pdfFileId, sheetId, exceptVersion)) return;
  await deleteFile(pdfFileId);
  await forgetPdfText(pdfFileId).catch(logError('Texto del plano')); // su texto leído para la búsqueda
}

/**
 * Búsqueda de palabras escritas dentro de los planos PDF (nº 70). Se lanza poco después de dejar de escribir;
 * los resultados enlazan al visor con `?find=`, que centra y resalta la coincidencia.
 */
let textSearchSeq = 0;
function runTextSearch(view, ctx, q) {
  const box = view.querySelector('#text-results');
  const seq = ++textSearchSeq;
  const cancelled = () => seq !== textSearchSeq || !box.isConnected;
  box.innerHTML = `<h2 class="folder-title">Texto dentro de los planos</h2><p class="tr-status muted small"><span class="tr-spin"></span>Buscando «${esc(q)}» en los planos...</p><div class="tr-list"></div>`;
  const list = box.querySelector('.tr-list');
  const status = box.querySelector('.tr-status');
  const f = fold(q);
  const snippet = (s) => {
    const i = fold(s).indexOf(f);
    if (i < 0) return esc(s);
    return `${esc(s.slice(0, i))}<mark>${esc(s.slice(i, i + q.length))}</mark>${esc(s.slice(i + q.length))}`;
  };
  let found = 0;
  setTimeout(() => {
    if (cancelled()) return;
    searchSheets(ctx.sheets, q, {
      isCancelled: cancelled,
      onProgress: (n, total) => {
        if (n < total) status.innerHTML = `<span class="tr-spin"></span>Buscando «${esc(q)}»... ${n} de ${total} planos`;
        else if (found) status.textContent = `${found} plano(s) con «${q}»`;
        else {
          // Puede estar dibujado como líneas (fuentes SHX de AutoCAD): se ofrece reconocerlo con OCR (nº 142)
          status.innerHTML = `«${esc(q)}» no aparece escrito en ningún plano.
            <button type="button" class="btn btn-sm tr-ocr">${icon('search', 16)} ¿Está dibujado? Reconocer texto (OCR)</button>`;
          status.querySelector('.tr-ocr').onclick = () => ocrDialog(ctx, null, { onFinish: () => box.isConnected && runTextSearch(view, ctx, q) });
        }
      },
      onResult: ({ sheet, matches }) => {
        found++;
        if (found === 1) maybeTutorial('buscar-texto', 1200);
        view.querySelector('#no-match')?.remove();
        const label = sheet.docId ? `${sheet.docName} · pág. ${sheet.docPage}` : sheet.name;
        const texts = [...new Set(matches.map((m) => m.s))].slice(0, 3);
        list.insertAdjacentHTML('beforeend', `
          <a class="tr-item" href="#/p/${ctx.project.id}/plans/${sheet.id}?find=${encodeURIComponent(q)}">
            <span class="tr-ico">${icon('search', 18)}</span>
            <span class="tr-text"><strong>${esc(label)}</strong>
              <small class="muted">${normPath(sheet.folder) ? esc(prettyPath(normPath(sheet.folder))) + ' · ' : ''}${matches.length} coincidencia${matches.length === 1 ? '' : 's'}</small>
              <span class="tr-snips">${texts.map((t) => `<span class="tr-snip">${snippet(t)}</span>`).join('')}</span>
            </span>
            ${icon('chevronRight', 18)}
          </a>`);
      },
    });
  }, 350);
}
