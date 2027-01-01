// Papelera del proyecto: planos y documentos, tareas (nº 81) y fotos, adjuntos y enlaces del plano (nº 81) eliminados.
// Se conservan 30 días; luego se borran solos.
import { fileUrl, thumbUrl } from '../core/db.js';
import { esc, toast, confirmDialog, fmtDateTime } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { canEdit, isTaskOwner } from '../core/sync.js';
import { prettyPath, normPath } from '../plans/folders.js';
import { purgeSheet, restoreSheet } from './plans.js';
import { restoreTask, purgeTask, canPurgeTask, restorePin, purgePin } from '../project/trashitems.js';
import { restoreRfi, purgeRfi, rfiStatus, canManageRfi } from '../project/rfis.js';
import { restoreSpec, purgeSpec, canManageSpec } from '../project/specs.js';
import { restoreModel, purgeModel } from './models.js';
import { openTrashPreview } from '../project/trashpreview.js';

const TRASH_DAYS = 30;
const DAY = 86400000;

/**
 * Borra definitivamente lo que lleva más de 30 días en la papelera. Solo lo que esta persona puede borrar (nº 291): lo demás lo rechazaría el
 * servidor y volvería, pero ya sin sus fotos ni documentos. De lo de otras personas se ocupan ellas o un administrador.
 */
export async function purgeExpired(ctx) {
  if (!canEdit(ctx.project.id)) return 0;
  const limit = Date.now() - TRASH_DAYS * DAY;
  const old = (ctx.trash || []).filter((s) => s.trashedAt < limit);
  for (const s of old) await purgeSheet(ctx, s);
  const oldTasks = (ctx.trashTasks || []).filter((t) => t.trashedAt < limit && canPurgeTask(t));
  for (const t of oldTasks) await purgeTask(ctx, t);
  const oldPins = (ctx.trashPins || []).filter((m) => m.trashedAt < limit);
  for (const m of oldPins) await purgePin(ctx, m);
  const oldModels = (ctx.trashModels || []).filter((m) => m.trashedAt < limit);
  for (const m of oldModels) await purgeModel(m);
  if (oldModels.length) ctx.trashModels = ctx.trashModels.filter((m) => !oldModels.includes(m));
  const oldRfis = (ctx.trashRfis || []).filter((r) => r.trashedAt < limit && canManageRfi(r));
  for (const r of oldRfis) await purgeRfi(ctx, r);
  if (oldRfis.length) ctx.trashRfis = ctx.trashRfis.filter((r) => !oldRfis.includes(r));
  const oldSpecs = (ctx.trashSpecs || []).filter((s) => s.trashedAt < limit && canManageSpec(s));
  for (const s of oldSpecs) await purgeSpec(s);
  if (oldSpecs.length) ctx.trashSpecs = ctx.trashSpecs.filter((s) => !oldSpecs.includes(s));
  if (oldTasks.length || oldPins.length) {
    ctx.trashTasks = ctx.trashTasks.filter((t) => !oldTasks.includes(t));
    ctx.trashPins = ctx.trashPins.filter((m) => !oldPins.includes(m));
  }
  return old.length + oldTasks.length + oldPins.length + oldModels.length + oldRfis.length + oldSpecs.length;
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

const PIN_LABEL = { photo: 'Fotos del plano', attach: 'Adjuntos del plano', link: 'Enlace a otro plano' };

export async function renderTrash(view, ctx) {
  ctx.onTaskChanged = null;
  const purged = await purgeExpired(ctx);
  if (purged) toast(`${purged} elemento(s) con más de ${TRASH_DAYS} días se borraron definitivamente`, 'info');
  const editable = canEdit(ctx.project.id);
  const daysLeft = (x) => Math.max(0, Math.ceil((x.trashedAt + TRASH_DAYS * DAY - Date.now()) / DAY));
  const sheetName = (id) => ctx.sheet(id)?.name || (ctx.trash || []).find((s) => s.id === id)?.name || 'Plano eliminado';
  const sheetTrashed = (id) => !ctx.sheet(id) && (ctx.trash || []).some((s) => s.id === id);

  // Elementos de la papelera por apartados, cada uno con su miniatura, restaurar y eliminar definitivamente (`canRestore`, `canPurge`: si son
  // de otra persona, el servidor no lo aceptaría)
  const entries = [];
  for (const g of groups(ctx.trash || [])) {
    const s = g.sheets[0];
    entries.push({
      section: 'Planos', key: g.key, name: g.name, sub: prettyPath(normPath(s.folder)), at: s.trashedAt, by: s.trashedBy, left: daysLeft(s),
      thumb: () => fileUrl(s.thumbId || s.fileId), badge: g.doc ? `${g.sheets.length} págs.` : '',
      preview: { kind: 'pages', note: prettyPath(normPath(s.folder)), images: [...g.sheets].sort((a, b) => (a.docPage || 0) - (b.docPage || 0)).map((x) => ({ id: x.fileId, label: g.doc ? `Página ${x.docPage || ''} · ${x.name}` : x.name })) },
      restore: async () => {
        for (const x of g.sheets) await restoreSheet(x.id);
        toast(`«${g.name}» vuelve a Planos · ${prettyPath(normPath(s.folder))}`, 'ok', { title: 'Restaurado', action: { label: 'Abrir', run: () => (location.hash = `#/p/${ctx.project.id}/plans/${s.id}`) } });
      },
      purgeMsg: () => {
        const linked = ctx.tasks.filter((t) => g.sheets.some((x) => x.id === t.sheetId)).length;
        return `¿Eliminar definitivamente «${g.name}»? Se borran el plano, sus versiones, anotaciones, fotos y adjuntos. No se puede deshacer.${linked ? ` Sus ${linked} tarea(s) se conservan sin ubicación en plano.` : ''}`;
      },
      purge: async () => { for (const x of g.sheets) await purgeSheet(ctx, x); },
    });
  }
  for (const t of ctx.trashTasks || []) {
    entries.push({
      section: 'Tareas', key: `task:${t.id}`, name: `#${t.number} ${t.title}`, sub: t.sheetId ? `${sheetName(t.sheetId)}${sheetTrashed(t.sheetId) ? ' (en la papelera)' : ''}` : 'Sin plano', at: t.trashedAt, by: t.trashedBy, left: daysLeft(t),
      thumb: () => (t.photoIds?.[0] ? thumbUrl(t.photoIds[0]) : null), icon: 'tasks',
      preview: { kind: 'task', task: t, sheetName: t.sheetId ? sheetName(t.sheetId) : 'Sin plano' },
      restore: async () => {
        await restoreTask(t);
        toast(`Tarea #${t.number} restaurada`, 'ok', { title: 'Restaurada', action: { label: 'Abrir', run: () => (location.hash = `#/p/${ctx.project.id}/tasks?task=${t.id}`) } });
      },
      purgeMsg: () => `¿Eliminar definitivamente la tarea #${t.number}${t.photoIds?.length ? ` y sus ${t.photoIds.length} foto(s)` : ''}? No se puede deshacer.`,
      purge: () => purgeTask(ctx, t),
      canRestore: isTaskOwner(t), canPurge: canPurgeTask(t),
    });
  }
  for (const r of ctx.trashRfis || []) {
    entries.push({
      section: 'RFI', key: `rfi:${r.id}`, name: `RFI ${r.number} · ${r.title}`, sub: r.sheetId ? sheetName(r.sheetId) : 'Sin plano', at: r.trashedAt, by: r.trashedBy, left: daysLeft(r),
      thumb: () => (r.photoIds[0] ? thumbUrl(r.photoIds[0]) : null), icon: 'rfi',
      // La misma vista previa que una tarea: estado, responsable, texto y fotos
      preview: { kind: 'task', task: { ...r, description: r.question, comments: r.answers, photoIds: [...r.photoIds, ...r.answers.flatMap((a) => a.photoIds || [])] }, status: rfiStatus(r.status), sheetName: r.sheetId ? sheetName(r.sheetId) : 'Sin plano' },
      restore: async () => {
        await restoreRfi(r);
        toast(`RFI ${r.number} restaurado`, 'ok', { title: 'Restaurado', action: { label: 'Abrir', run: () => (location.hash = `#/p/${ctx.project.id}/rfis?rfi=${r.id}`) } });
      },
      purgeMsg: () => `¿Eliminar definitivamente el RFI ${r.number} con sus documentos, respuestas y fotos? No se puede deshacer.`,
      purge: () => purgeRfi(ctx, r),
      canRestore: canManageRfi(r), canPurge: canManageRfi(r),
    });
  }
  for (const s of ctx.trashSpecs || []) {
    entries.push({
      section: 'Especificaciones', key: `spec:${s.id}`, name: s.name, sub: s.folder || 'Sin carpeta', at: s.trashedAt, by: s.trashedBy, left: daysLeft(s),
      thumb: () => null, icon: 'file',
      preview: { kind: 'files', fileIds: [s.fileId] },
      restore: async () => {
        await restoreSpec(s);
        toast(`«${s.name}» vuelve a Especificaciones`, 'ok', { title: 'Restaurado', action: { label: 'Abrir', run: () => (location.hash = `#/p/${ctx.project.id}/specs`) } });
      },
      purgeMsg: () => `¿Eliminar definitivamente el documento «${s.name}»? No se puede deshacer.`,
      purge: () => purgeSpec(s),
      canRestore: canManageSpec(s), canPurge: canManageSpec(s),
    });
  }
  for (const m of ctx.trashPins || []) {
    const n = (m.photoIds || m.fileIds || []).length;
    entries.push({
      section: 'Fotos y adjuntos', key: `pin:${m.id}`,
      name: m.type === 'link' ? `${PIN_LABEL.link}${m.label ? ` · ${m.label}` : ''}` : `${PIN_LABEL[m.type]}${n > 1 ? ` · ${n} archivos` : ''}`,
      sub: `${sheetName(m.sheetId)}${sheetTrashed(m.sheetId) ? ' (en la papelera)' : ''}`, at: m.trashedAt, by: m.trashedBy, left: daysLeft(m),
      thumb: () => (m.type === 'photo' && m.photoIds?.[0] ? thumbUrl(m.photoIds[0]) : null), icon: m.type === 'photo' ? 'camera' : m.type === 'link' ? 'open' : 'layers',
      preview: m.type === 'photo' ? { kind: 'pages', images: (m.photoIds || []).map((id, k) => ({ id, label: `Foto ${k + 1}${m.caption ? ` · ${m.caption}` : ''}` })) }
        : m.type === 'link' ? { kind: 'link', sheetName: sheetName(m.sheetId), target: ctx.sheet(m.targetSheetId) || (ctx.trash || []).find((x) => x.id === m.targetSheetId), model: m.targetModelId ? (ctx.models || []).find((x) => x.id === m.targetModelId) || { name: 'Modelo 3D' } : null }
        : { kind: 'files', fileIds: m.fileIds || [], caption: m.caption },
      restore: async () => {
        await restorePin(m);
        toast(sheetTrashed(m.sheetId) ? 'Restaurado: se verá cuando restaures también su plano' : 'Restaurado en su sitio del plano', 'ok', {
          title: 'Restaurado',
          action: ctx.sheet(m.sheetId) ? { label: 'Abrir', run: () => (location.hash = `#/p/${ctx.project.id}/plans/${m.sheetId}`) } : undefined,
        });
      },
      purgeMsg: () => `¿Eliminar definitivamente ${m.type === 'photo' ? (n > 1 ? `estas ${n} fotos` : 'esta foto') : m.type === 'link' ? 'este enlace' : n > 1 ? `estos ${n} archivos` : 'este archivo'}? No se puede deshacer.`,
      purge: () => purgePin(ctx, m),
    });
  }
  for (const m of ctx.trashModels || []) {
    entries.push({
      section: 'Modelos 3D', key: `model:${m.id}`, name: m.name, sub: `${(m.format || '').toUpperCase()}`, at: m.trashedAt, by: m.trashedBy, left: daysLeft(m),
      thumb: () => (m.thumbId ? fileUrl(m.thumbId) : null), icon: 'cube',
      preview: { kind: 'model', model: m },
      restore: async () => {
        await restoreModel(m);
        toast(`«${m.name}» vuelve a Modelos 3D`, 'ok', { title: 'Restaurado', action: { label: 'Abrir', run: () => (location.hash = `#/p/${ctx.project.id}/models`) } });
      },
      purgeMsg: () => `¿Eliminar definitivamente el modelo «${m.name}» y sus vistas guardadas? No se puede deshacer.`,
      purge: () => purgeModel(m),
    });
  }
  const canRestore = (e) => editable && e.canRestore !== false;
  const canPurge = (e) => editable && e.canPurge !== false;
  const thumbs = Object.fromEntries(await Promise.all(entries.map(async (e) => [e.key, await Promise.resolve(e.thumb()).catch(() => null)])));
  const sections = ['Planos', 'Tareas', 'RFI', 'Especificaciones', 'Fotos y adjuntos', 'Modelos 3D'].map((title) => ({ title, list: entries.filter((e) => e.section === title) })).filter((x) => x.list.length);

  const item = (e) => `
          <article class="trash-item" data-key="${esc(e.key)}">
            <button type="button" class="trash-thumb${thumbs[e.key] ? '' : ' trash-thumb-ico'}" data-preview="${esc(e.key)}" aria-label="Ver ${esc(e.name)}">${thumbs[e.key] ? `<img src="${thumbs[e.key]}" alt="" loading="lazy" />` : icon(e.icon || 'trash', 28)}${e.badge ? `<span class="doc-pages">${e.badge}</span>` : ''}<span class="trash-eye">${icon('eye', 16)}</span></button>
            <div class="trash-info">
              <button type="button" class="trash-name" data-preview="${esc(e.key)}" title="Ver ${esc(e.name)}"><strong>${esc(e.name)}</strong></button>
              <small class="muted">${esc(e.sub)}</small>
              <small class="muted">Eliminado ${esc(fmtDateTime(e.at))}${e.by ? ` · ${esc(e.by)}` : ''}</small>
              <small class="${e.left <= 3 ? 'text-danger' : 'muted'}">${e.left === 0 ? 'Se borrará hoy' : `Se borrará en ${e.left} día${e.left === 1 ? '' : 's'}`}</small>
            </div>
            ${canRestore(e) || canPurge(e) ? `
            <div class="trash-actions">
              <button class="btn btn-sm" data-preview="${esc(e.key)}" aria-label="Ver">${icon('eye', 16)}<span class="btn-label">Ver</span></button>
              ${canRestore(e) ? `<button class="btn btn-sm btn-primary" data-restore="${esc(e.key)}">${icon('restore', 16)} Restaurar</button>` : ''}
              ${canPurge(e) ? `<button class="btn btn-sm" data-purge="${esc(e.key)}" aria-label="Eliminar definitivamente">${icon('close', 16)}<span class="btn-label">Eliminar</span></button>` : ''}
            </div>` : `
            <div class="trash-actions"><button class="btn btn-sm" data-preview="${esc(e.key)}">${icon('eye', 16)} Ver</button></div>`}
          </article>`;

  view.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="sec-title">Papelera</h1>
        <p class="muted">Los planos, tareas, RFI, documentos, fotos, adjuntos y modelos 3D eliminados se guardan aquí ${TRASH_DAYS} días. Después se borran solos.</p>
      </div>
      ${entries.some(canPurge) ? `<div class="actions"><button class="btn btn-danger" id="empty-trash">${icon('trash', 18)} Vaciar papelera</button></div>` : ''}
    </div>
    ${sections.length ? sections.map((sec) => `
      <h2 class="folder-title trash-section">${sec.title} <span class="muted small">${sec.list.length}</span></h2>
      <div class="trash-list">${sec.list.map(item).join('')}</div>`).join('') : `
      <div class="empty trash-empty">
        <div class="trash-empty-ico">${icon('trash', 44)}</div>
        <h2>La papelera está vacía</h2>
        <p class="muted">Cuando elimines un plano, una tarea, fotos o adjuntos aparecerán aquí durante ${TRASH_DAYS} días por si necesitas recuperarlos.</p>
      </div>`}`;

  const byKey = new Map(entries.map((e) => [e.key, e]));
  const leave = async (key, cls) => {
    const el = view.querySelector(`.trash-item[data-key="${CSS.escape(key)}"]`);
    if (!el) return;
    el.classList.add(cls);
    await new Promise((r) => setTimeout(r, 380));
  };
  const refresh = async () => {
    await ctx.reload();
    ctx.rerender();
  };
  const doRestore = async (e) => {
    await leave(e.key, 'restoring');
    await e.restore();
    await refresh();
  };
  const doPurge = async (e) => {
    if (!(await confirmDialog(e.purgeMsg(), { okLabel: 'Eliminar definitivamente' }))) return;
    await leave(e.key, 'purging');
    await e.purge();
    toast('Eliminado definitivamente', 'ok');
    await refresh();
  };
  view.querySelectorAll('[data-restore]').forEach((b) => b.addEventListener('click', () => doRestore(byKey.get(b.dataset.restore))));
  view.querySelectorAll('[data-purge]').forEach((b) => b.addEventListener('click', () => doPurge(byKey.get(b.dataset.purge))));
  // Vista previa (nº 106): miniatura, nombre o «Ver»; desde ella también se restaura o se elimina
  view.querySelectorAll('[data-preview]').forEach((b) => b.addEventListener('click', () => {
    const e = byKey.get(b.dataset.preview);
    openTrashPreview(ctx, e, { ...(canRestore(e) ? { onRestore: () => doRestore(e) } : {}), ...(canPurge(e) ? { onPurge: () => doPurge(e) } : {}) });
  }));
  view.querySelector('#empty-trash')?.addEventListener('click', async () => {
    const mine = entries.filter(canPurge);
    const n = mine.length, others = entries.length - n;
    if (!(await confirmDialog(`¿Vaciar la papelera? Se borran definitivamente ${n} elemento(s) (planos con sus anotaciones, tareas, fotos y adjuntos). No se puede deshacer.${others ? ` Quedan ${others} de otras personas: solo los borran ellas o un administrador.` : ''}`, { okLabel: 'Vaciar papelera' }))) return;
    mine.forEach((e, i) => setTimeout(() => view.querySelector(`.trash-item[data-key="${CSS.escape(e.key)}"]`)?.classList.add('purging'), i * 60));
    await new Promise((r) => setTimeout(r, 380 + Math.min(n, 20) * 60));
    for (const e of mine) await e.purge();
    toast(others ? 'Papelera vaciada' : 'Papelera vacía', 'ok');
    await refresh();
  });
}
