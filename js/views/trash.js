// Papelera del proyecto: planos y documentos eliminados (se conservan 30 días; luego se borran solos).
import { fileUrl } from '../db.js';
import { esc, toast, confirmDialog, fmtDateTime } from '../ui.js';
import { icon } from '../icons.js';
import { canEdit } from '../sync.js';
import { prettyPath, normPath } from '../folders.js';
import { purgeSheet, restoreSheet } from './plans.js';

export const TRASH_DAYS = 30;
const DAY = 86400000;

/** Borra definitivamente lo que lleva más de 30 días en la papelera. */
export async function purgeExpired(ctx) {
  const limit = Date.now() - TRASH_DAYS * DAY;
  const old = (ctx.trash || []).filter((s) => s.trashedAt < limit);
  for (const s of old) await purgeSheet(ctx, s);
  return old.length;
}

/** Agrupa las páginas de un mismo documento en un solo elemento. */
function groups(trash) {
  const out = [];
  const byDoc = new Map();
  for (const s of trash) {
    if (s.docId) {
      if (!byDoc.has(s.docId)) {
        const g = { key: `doc:${s.docId}`, name: s.docName, sheets: [], doc: true };
        byDoc.set(s.docId, g);
        out.push(g);
      }
      byDoc.get(s.docId).sheets.push(s);
    } else out.push({ key: s.id, name: s.name, sheets: [s], doc: false });
  }
  return out;
}

export async function renderTrash(view, ctx) {
  ctx.onTaskChanged = null;
  const purged = await purgeExpired(ctx);
  if (purged) toast(`${purged} plano(s) con más de ${TRASH_DAYS} días se borraron definitivamente`, 'info');
  const editable = canEdit(ctx.project.id);
  const items = groups(ctx.trash || []);
  const thumbs = Object.fromEntries(await Promise.all(items.map(async (g) => [g.key, await fileUrl(g.sheets[0].thumbId || g.sheets[0].fileId)])));
  const daysLeft = (s) => Math.max(0, Math.ceil((s.trashedAt + TRASH_DAYS * DAY - Date.now()) / DAY));

  view.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="sec-title">Papelera</h1>
        <p class="muted">Los planos eliminados se guardan aquí ${TRASH_DAYS} días. Después se borran solos.</p>
      </div>
      ${items.length && editable ? `<div class="actions"><button class="btn btn-danger" id="empty-trash">${icon('trash', 18)} Vaciar papelera</button></div>` : ''}
    </div>
    ${items.length ? `
      <div class="trash-list">
        ${items.map((g) => {
          const s = g.sheets[0];
          const left = daysLeft(s);
          return `
          <article class="trash-item" data-key="${esc(g.key)}">
            <div class="trash-thumb"><img src="${thumbs[g.key]}" alt="" loading="lazy" />${g.doc ? `<span class="doc-pages">${g.sheets.length} págs.</span>` : ''}</div>
            <div class="trash-info">
              <strong title="${esc(g.name)}">${esc(g.name)}</strong>
              <small class="muted">${esc(prettyPath(normPath(s.folder)))}</small>
              <small class="muted">Eliminado ${esc(fmtDateTime(s.trashedAt))}${s.trashedBy ? ` · ${esc(s.trashedBy)}` : ''}</small>
              <small class="${left <= 3 ? 'text-danger' : 'muted'}">${left === 0 ? 'Se borrará hoy' : `Se borrará en ${left} día${left === 1 ? '' : 's'}`}</small>
            </div>
            ${editable ? `
            <div class="trash-actions">
              <button class="btn btn-sm btn-primary" data-restore="${esc(g.key)}">${icon('restore', 16)} Restaurar</button>
              <button class="btn btn-sm" data-purge="${esc(g.key)}" aria-label="Eliminar definitivamente">${icon('close', 16)}<span class="btn-label">Eliminar</span></button>
            </div>` : ''}
          </article>`;
        }).join('')}
      </div>` : `
      <div class="empty trash-empty">
        <div class="trash-empty-ico">${icon('trash', 44)}</div>
        <h2>La papelera está vacía</h2>
        <p class="muted">Cuando elimines un plano o un documento aparecerá aquí durante ${TRASH_DAYS} días por si necesitas recuperarlo.</p>
      </div>`}`;

  const byKey = new Map(items.map((g) => [g.key, g]));
  const leave = async (key, cls) => {
    const el = view.querySelector(`.trash-item[data-key="${CSS.escape(key)}"]`);
    if (!el) return;
    el.classList.add(cls);
    await new Promise((r) => setTimeout(r, 380));
  };
  view.querySelectorAll('[data-restore]').forEach((b) => b.addEventListener('click', async () => {
    const g = byKey.get(b.dataset.restore);
    await leave(g.key, 'restoring');
    for (const s of g.sheets) await restoreSheet(s.id);
    const where = prettyPath(normPath(g.sheets[0].folder));
    toast(`«${g.name}» vuelve a Planos · ${where}`, 'ok', {
      title: 'Restaurado',
      action: { label: 'Abrir', run: () => (location.hash = `#/p/${ctx.project.id}/plans/${g.sheets[0].id}`) },
    });
    ctx.rerender();
  }));
  view.querySelectorAll('[data-purge]').forEach((b) => b.addEventListener('click', async () => {
    const g = byKey.get(b.dataset.purge);
    const linked = ctx.tasks.filter((t) => g.sheets.some((s) => s.id === t.sheetId)).length;
    if (!(await confirmDialog(`¿Eliminar definitivamente «${g.name}»? Se borran el plano, sus versiones, anotaciones, fotos y adjuntos. No se puede deshacer.${linked ? ` Sus ${linked} tarea(s) se conservan sin ubicación en plano.` : ''}`, { okLabel: 'Eliminar definitivamente' }))) return;
    await leave(g.key, 'purging');
    for (const s of g.sheets) await purgeSheet(ctx, s);
    toast(`«${g.name}» eliminado definitivamente`, 'ok');
    ctx.rerender();
  }));
  view.querySelector('#empty-trash')?.addEventListener('click', async () => {
    const n = (ctx.trash || []).length;
    if (!(await confirmDialog(`¿Vaciar la papelera? Se borran definitivamente ${n} plano(s) con sus anotaciones, fotos y adjuntos. No se puede deshacer.`, { okLabel: 'Vaciar papelera' }))) return;
    view.querySelectorAll('.trash-item').forEach((el, i) => setTimeout(() => el.classList.add('purging'), i * 60));
    await new Promise((r) => setTimeout(r, 380 + n * 60));
    for (const s of [...ctx.trash]) await purgeSheet(ctx, s);
    toast('Papelera vacía', 'ok');
    ctx.rerender();
  });
}
