// Ficha de un RFI (nº 286) en el panel lateral, igual desde la lista que desde su pin en el plano, y su formulario.

import { db, fileUrl, saveFile, deleteFile } from '../core/db.js';
import { esc, modal, toast, confirmDialog, fmtDate, fmtDateTime, choosePhotos, pickFiles, fmtSize, userName, trackOverlay, avatar, logError } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { canEdit, session } from '../core/sync.js';
import { savePhotos } from '../media/media.js';
import { deletePhotoMarkups, mediaList, mediaThumb } from '../media/photoannotate.js';
import { openMediaWindow } from '../media/mediawindow.js';
import { downloadShown } from '../media/photodownload.js';
import { openPhotoAnnotator } from '../media/photoeditor.js';
import { IMPACTS, impactLabel, rfiStatus, isRfiOverdue, canManageRfi, createRfi, saveRfi, answerRfi, reopenRfi, closeRfi, trashRfi, restoreRfi } from '../project/rfis.js';
import { downloadRfiPdf } from '../project/rfireport.js';
import { memberOptions, bindNewMember } from './taskDetail.js';
import { sheetLabel } from './sheetpicker.js';

let drawer = null;
let draft = null; // respuesta a medio escribir: no se pierde si la ficha se vuelve a pintar

export function closeRfiCard() {
  drawer?.remove();
  drawer = null;
  document.body.classList.remove('drawer-open');
}
function closeAnimated() {
  const el = drawer;
  if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return closeRfiCard();
  el.classList.add('closing');
  el.inert = true;
  drawer = null;
  document.body.classList.remove('drawer-open');
  setTimeout(() => el.remove(), 100);
}
const notify = (ctx) => (ctx.onTaskChanged ? ctx.onTaskChanged() : ctx.rerender());

const docName = (name) => String(name || '').replace(/\.[^.]+$/, '').slice(0, 200);
/** Guarda archivos tal cual (documentos). Si uno falla, no deja ninguno a medias. */
async function saveDocs(ctx, files) {
  const ids = [];
  try {
    for (const f of files) ids.push(await saveFile(ctx.project.id, f, f.name));
    return ids;
  } catch (e) {
    for (const id of ids) await deleteFile(id);
    logError('RFI: guardar documento')(e);
    toast('No se pudo guardar el documento', 'error');
    return null;
  }
}

/**
 * Formulario para crear un RFI (con su punto del plano en `preset`) o cambiar los datos de uno. Devuelve el RFI o null.
 * Al crear hay dos opciones (nº 288): preguntar y asignarlo a alguien, con su documento si lo hay, o subir solo el documento ya aprobado.
 */
function rfiForm(ctx, preset = {}, rfi = null) {
  return new Promise((resolve) => {
    let saved = null;
    let approved = rfi?.status === 'approved';
    let docs = [];
    const impact = (name, label) => `<label class="field"><span>${label}</span><select name="${name}">${IMPACTS.map((i) => `<option value="${i.id}" ${i.id === (rfi?.[name] || '') ? 'selected' : ''}>${i.label}</option>`).join('')}</select></label>`;
    const { el } = modal({
      title: rfi ? `Editar el RFI ${rfi.number}` : preset.sheetId ? 'Nuevo RFI en el plano' : 'Nuevo RFI',
      submitLabel: rfi ? 'Guardar' : 'Crear RFI',
      body: `
        ${rfi ? '' : `<div class="seg-choice rfi-kind" role="group" aria-label="Qué quieres hacer">
          <button type="button" data-kind="ask">Crear y asignar</button>
          <button type="button" data-kind="approved">Subir aprobado</button>
        </div>
        <p class="muted small rfi-kind-note"></p>`}
        <label class="field"><span>Título *</span><input name="title" required maxlength="200" autocomplete="off" value="${esc(rfi?.title || '')}" /></label>
        <label class="field" data-ask><span></span><textarea name="question" rows="4" placeholder="Qué necesitas que te aclaren">${esc(rfi?.question || '')}</textarea></label>
        ${rfi ? '' : `<div class="field rfi-docs"><span></span><ul class="rfi-doc-list"></ul><button type="button" class="btn btn-block" data-pick></button></div>`}
        <div class="row2" data-ask>
          <label class="field"><span>Quién debe responder</span><select name="assigneeId">${memberOptions(ctx, rfi?.assigneeId || '')}</select></label>
          <label class="field"><span>Responder antes de</span><input type="date" name="dueDate" value="${esc(rfi?.dueDate || '')}" /></label>
        </div>
        <div class="row2" data-ask>${impact('costImpact', 'Impacto en costo')}${impact('timeImpact', 'Impacto en plazo')}</div>`,
      onSubmit: async (v) => {
        const data = approved ? { title: v.title.trim() }
          : { title: v.title.trim(), question: v.question.trim(), assigneeId: v.assigneeId, dueDate: v.dueDate, costImpact: v.costImpact, timeImpact: v.timeImpact };
        if (rfi) saved = await saveRfi(Object.assign(rfi, data), 'Datos actualizados');
        else {
          if (approved && !docs.length) {
            toast('Elige el documento aprobado', 'error');
            return false;
          }
          const fileIds = await saveDocs(ctx, docs);
          if (!fileIds) return false;
          saved = await createRfi(ctx.project, { ...data, ...preset, fileIds, ...(approved ? { status: 'approved' } : {}) });
        }
        await notify(ctx);
      },
      onClose: () => setTimeout(() => resolve(saved), 0), // tras guardar: `saved` ya está puesto
    });
    const title = el.querySelector('[name=title]');
    const question = el.querySelector('[name=question]');
    const draw = () => {
      el.querySelectorAll('[data-ask]').forEach((x) => (x.hidden = approved));
      title.placeholder = approved ? 'Ej. RFI-045 Altura del ducto' : 'Ej. Altura del ducto en el eje C';
      // Con el documento adjunto, la pregunta puede estar ahí
      question.required = !approved && !docs.length && !rfi?.fileIds?.length;
      question.closest('.field').querySelector('span').textContent = question.required ? 'Pregunta *' : 'Pregunta';
      if (rfi) return;
      el.querySelectorAll('[data-kind]').forEach((b) => {
        const on = (b.dataset.kind === 'approved') === approved;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      });
      el.querySelector('.rfi-kind-note').textContent = approved ? 'Guarda el documento que ya se aprobó, sin asignarlo a nadie.' : 'Escribe la pregunta, elige quién responde y adjunta el documento si lo tienes.';
      el.querySelector('.rfi-docs > span').textContent = approved ? 'Documento aprobado *' : 'Documento del RFI';
      el.querySelector('.rfi-doc-list').innerHTML = docs.map((f, i) => `<li>${icon('file', 20)}<span class="att-name"><strong>${esc(f.name)}</strong><small class="muted">${fmtSize(f.size)}</small></span>
        <button type="button" class="icon-btn icon-btn-sm" data-undoc="${i}" aria-label="Quitar ${esc(f.name)}">✕</button></li>`).join('');
      el.querySelector('[data-pick]').textContent = docs.length ? '+ Añadir otro' : '+ Elegir documento';
      el.querySelector('[type=submit]').textContent = approved ? 'Guardar' : 'Crear RFI';
    };
    el.addEventListener('click', async (e) => {
      const kind = e.target.closest('[data-kind]');
      const undo = e.target.closest('[data-undoc]');
      if (kind) approved = kind.dataset.kind === 'approved';
      else if (undo) docs = docs.filter((_, i) => i !== Number(undo.dataset.undoc));
      else if (e.target.closest('[data-pick]')) {
        const files = await pickFiles({ multiple: true });
        docs.push(...files);
        if (files.length && !title.value.trim()) title.value = docName(files[0].name);
      } else return;
      draw();
    });
    draw();
    bindNewMember(ctx, el.querySelector('select[name=assigneeId]'));
  });
}
/** Crea un RFI y abre su ficha, para añadirle fotos o enviarlo. */
export async function newRfi(ctx, preset = {}) {
  const rfi = await rfiForm(ctx, preset);
  if (rfi) await openRfiCard(ctx, rfi.id);
  return rfi;
}

/** Vuelve a pintar la ficha abierta (cambios de otra persona). */
export async function refreshRfiCard(ctx) {
  if (!drawer) return;
  const rfi = await db.get('rfis', drawer.dataset.rfi);
  if (!rfi || rfi.trashedAt) return closeRfiCard();
  await render(ctx, rfi);
}

export async function openRfiCard(ctx, id) {
  const rfi = await db.get('rfis', id);
  if (!rfi) return;
  if (!drawer) {
    drawer = document.createElement('aside');
    drawer.className = 'drawer';
    drawer.setAttribute('aria-label', 'RFI');
    document.body.append(drawer);
    document.body.classList.add('drawer-open');
    trackOverlay(drawer, closeAnimated);
  }
  drawer.dataset.rfi = id;
  await render(ctx, rfi);
}

const photosHTML = (media, del) => media.map((m) => `<div class="photo${m.video ? ' is-video' : ''}">${mediaThumb(m, `data-photo="${esc(m.id)}"`, m.video ? 'Vídeo' : 'Foto')}${
  del ? `<button type="button" class="photo-del write" data-delphoto="${esc(m.id)}" aria-label="Eliminar">✕</button>` : ''}</div>`).join('');

async function render(ctx, rfi) {
  const box = drawer;
  const st = rfiStatus(rfi.status);
  const sheet = ctx.sheet(rfi.sheetId);
  const member = ctx.member(rfi.assigneeId);
  const manage = canManageRfi(rfi);
  const approved = rfi.status === 'approved';
  const canAnswer = canEdit(ctx.project.id) && rfi.status !== 'closed' && !approved;
  const fileIds = rfi.fileIds || [];
  const docs = await Promise.all(fileIds.map(async (id) => ({ id, meta: await db.get('files', id), url: await fileUrl(id) })));
  const [media, answerMedia, thumb] = await Promise.all([mediaList(rfi.photoIds), Promise.all(rfi.answers.map((a) => mediaList(a.photoIds || []))), sheet ? fileUrl(sheet.thumbId || sheet.fileId) : '']);
  if (!box.isConnected || box.dataset.rfi !== rfi.id) return; // se cerró mientras tanto
  if (draft?.id !== rfi.id) draft = { id: rfi.id, text: '', from: null, files: [] };
  const from = draft.from ?? (session.mode === 'server' ? userName() : member?.name || '');
  const row = (label, value) => `<div class="tv-row"><dt>${label}</dt><dd>${value}</dd></div>`;
  const scroll = box.querySelector('.drawer-body')?.scrollTop || 0;
  box.innerHTML = `
    <header class="drawer-head">
      <span class="task-number">RFI ${rfi.number}</span>
      <span class="status-pill" style="--c:${st.color}">${st.label}</span>
      ${isRfiOverdue(rfi) ? '<span class="pill pill-danger">Vencido</span>' : ''}
      <span class="spacer"></span>
      ${manage ? `<button type="button" class="icon-btn" data-act="edit" title="Editar" aria-label="Editar">${icon('pencil', 18)}</button>
      <button type="button" class="icon-btn" data-act="delete" title="Eliminar" aria-label="Eliminar">${icon('trash', 18)}</button>` : ''}
      <button type="button" class="icon-btn" data-act="close" title="Cerrar" aria-label="Cerrar la ficha">✕</button>
    </header>
    <div class="drawer-body task-view rfi-card">
      <h2 class="tv-title">${esc(rfi.title)}</h2>
      ${rfi.question ? `<p class="tv-text rfi-question">${esc(rfi.question)}</p>` : ''}
      <dl class="tv-grid">
        ${approved ? '' : `<div class="tv-row"><dt>Debe responder</dt><dd class="tv-person">${avatar(member)} <span>${member ? `${esc(member.name)}${member.company ? `<small>${esc(member.company)}</small>` : ''}` : 'Sin asignar'}</span></dd></div>`}
        ${approved ? '' : row('Responder antes de', rfi.dueDate ? `<span class="${isRfiOverdue(rfi) ? 'text-danger' : ''}">${esc(fmtDate(rfi.dueDate))}</span>` : 'Sin fecha')}
        ${row(approved ? 'Subido' : 'Creado', `${esc(fmtDateTime(rfi.createdAt))}${rfi.createdBy ? ` · ${esc(rfi.createdBy)}` : ''}`)}
        ${approved ? '' : row('Impacto en costo', impactLabel(rfi.costImpact)) + row('Impacto en plazo', impactLabel(rfi.timeImpact))}
      </dl>
      <button type="button" class="btn btn-block" data-act="pdf">${icon('download', 16)} ${approved ? 'Descargar el documento' : 'Descargar en PDF'}</button>

      ${docs.length || manage ? `
      <section class="drawer-section">
        <h4>${approved ? 'Documento aprobado' : 'Documentos'}</h4>
        <ul class="rfi-doc-list">${docs.map(({ id, meta, url }) => {
          const name = meta?.name || 'documento';
          return `<li>${icon('file', 20)}<span class="att-name"><strong>${esc(name)}</strong><small class="muted">${url ? fmtSize(meta?.size || meta?.blob?.size || 0) : 'No está en este dispositivo'}</small></span>
            ${url ? `<a class="btn btn-sm" href="${url}" target="_blank" rel="noopener">Abrir</a>` : ''}
            ${manage ? `<button type="button" class="icon-btn icon-btn-sm" data-deldoc="${esc(id)}" aria-label="Quitar ${esc(name)}">✕</button>` : ''}</li>`;
        }).join('')}</ul>
        ${manage ? '<button type="button" class="btn btn-sm" data-act="doc">+ Añadir documento</button>' : ''}
      </section>` : ''}

      ${sheet ? `
      <section class="drawer-section">
        <h4>Plano</h4>
        <div class="plan-ref">
          <a class="plan-ref-thumb" href="#/p/${ctx.project.id}/plans/${sheet.id}?rfi=${esc(rfi.id)}"><img src="${thumb}" alt="" />${rfi.x != null ? `<span class="pin rfi-pin pin-static" style="left:${rfi.x * 100}%;top:${rfi.y * 100}%;--c:${st.color}">${rfi.number}</span>` : ''}</a>
          <div><strong>${esc(sheetLabel(sheet))}</strong>
            <div class="actions"><a class="btn btn-sm" href="#/p/${ctx.project.id}/plans/${sheet.id}?rfi=${esc(rfi.id)}">Ver en el plano</a>
            ${manage ? `<a class="btn btn-sm" href="#/p/${ctx.project.id}/plans/${sheet.id}?placeRfi=${esc(rfi.id)}">Mover</a>` : ''}</div>
          </div>
        </div>
      </section>` : manage && ctx.sheets.length ? `
      <section class="drawer-section">
        <h4>Plano</h4>
        <select id="rfi-sheet" aria-label="Ubicar en un plano"><option value="">Ubicar en un plano…</option>${ctx.sheets.map((s) => `<option value="${esc(s.id)}">${esc(sheetLabel(s))}</option>`).join('')}</select>
      </section>` : ''}

      ${media.length || manage ? `
      <section class="drawer-section">
        <h4>Fotos y vídeos <span class="muted small">${media.length || ''}</span></h4>
        <div class="photos">${photosHTML(media, manage)}${manage ? '<button type="button" class="photo-add" data-act="photo">＋<small>Foto o vídeo</small></button>' : ''}</div>
      </section>` : ''}

      ${approved ? '' : `<section class="drawer-section">
        <h4>Respuestas</h4>
        <ul class="comments rfi-answers">${rfi.answers.map((a, i) => `
          <li class="${a.kind === 'ask' ? 'is-ask' : ''}"><div class="comment-head"><strong>${a.kind === 'ask' ? 'Falta aclarar · ' : ''}${esc(a.from)}</strong> <span class="muted small">${esc(fmtDateTime(a.at))}${a.by && a.by !== a.from ? ` · anotada por ${esc(a.by)}` : ''}</span></div>
            <p>${esc(a.text)}</p>${answerMedia[i].length ? `<div class="photos">${photosHTML(answerMedia[i])}</div>` : ''}</li>`).join('') || '<li class="muted small">Todavía no hay respuesta.</li>'}</ul>
        ${rfi.status === 'answered' && manage ? `
        <div class="rfi-decide">
          <button type="button" class="btn btn-primary" data-act="finish">${icon('check', 18)} Cerrar RFI</button>
          <button type="button" class="btn" data-act="reopen">Falta aclarar</button>
        </div>` : ''}
        ${rfi.status === 'closed' ? `<p class="muted small">Cerrado${rfi.closedAt ? ` el ${esc(fmtDateTime(rfi.closedAt))}` : ''}.</p>${manage ? '<button type="button" class="btn btn-sm" data-act="reopen">Reabrir</button>' : ''}` : ''}
        ${canAnswer ? `
        <form class="rfi-answer">
          <label class="field"><span>${rfi.status === 'answered' ? 'Otra respuesta' : 'Respuesta'}</span><textarea name="text" rows="3" placeholder="Escribe aquí la respuesta">${esc(draft.text)}</textarea></label>
          <label class="field"><span>Quién responde</span><input name="from" autocomplete="off" value="${esc(from)}" placeholder="${esc(userName())}" /></label>
          <div class="rfi-answer-foot">
            <button type="button" class="btn" data-act="answer-photo">${icon('camera', 18)} <span>${draft.files.length ? `${draft.files.length} adjunta(s)` : 'Foto'}</span></button>
            <button class="btn ${rfi.status === 'answered' ? '' : 'btn-primary'}">Guardar respuesta</button>
          </div>
        </form>` : ''}
      </section>`}

      <details class="drawer-section tv-history">
        <summary><h4>Historial <span class="muted small">${rfi.activity.length}</span></h4></summary>
        <ul class="activity">${[...rfi.activity].reverse().map((a) => `<li><span class="muted small">${esc(fmtDateTime(a.at))}</span> ${esc(a.text)}${a.by ? ` <span class="muted">· ${esc(a.by)}</span>` : ''}</li>`).join('')}</ul>
      </details>
    </div>`;
  box.querySelector('.drawer-body').scrollTop = scroll;

  const again = async () => {
    await notify(ctx);
    if (drawer === box) await render(ctx, rfi);
  };
  const act = (name, fn) => box.querySelector(`[data-act="${name}"]`)?.addEventListener('click', () => Promise.resolve(fn()).catch(logError('RFI')));
  act('close', closeAnimated);
  act('edit', async () => (await rfiForm(ctx, {}, rfi)) && refreshRfiCard(ctx));
  act('pdf', () => downloadRfiPdf(ctx, rfi));
  act('finish', () => closeRfi(rfi).then(again));
  act('reopen', () => modal({
    title: `Reabrir el RFI ${rfi.number}`,
    submitLabel: 'Reabrir',
    body: '<label class="field"><span>Qué falta aclarar</span><textarea name="text" rows="3" required></textarea></label>',
    onSubmit: async ({ text }) => {
      await reopenRfi(rfi, text.trim());
      await again();
    },
  }));
  act('delete', async () => {
    if (!(await confirmDialog(`¿Eliminar el RFI ${rfi.number}? Irá a la papelera del proyecto durante 30 días.`))) return;
    await trashRfi(rfi);
    closeRfiCard();
    await notify(ctx);
    toast(`RFI ${rfi.number} en la papelera`, 'ok', { action: { label: 'Deshacer', run: async () => { await restoreRfi(rfi); await notify(ctx); } } });
  });
  box.querySelector('#rfi-sheet')?.addEventListener('change', (e) => {
    if (e.target.value) location.hash = `#/p/${ctx.project.id}/plans/${e.target.value}?placeRfi=${encodeURIComponent(rfi.id)}`;
  });

  // ---------- Fotos ----------
  const store = async (files) => {
    const ids = await savePhotos(ctx.project.id, files);
    if (ids.length < files.length) toast(`${files.length - ids.length} archivo(s) no se pudieron leer`, 'error');
    return ids;
  };
  act('doc', async () => {
    const files = await pickFiles({ multiple: true });
    const ids = files.length ? await saveDocs(ctx, files) : null;
    if (!ids) return;
    rfi.fileIds = [...fileIds, ...ids];
    await saveRfi(rfi, `Documento añadido: ${files.map((f) => f.name).join(', ')}`);
    await again();
  });
  box.querySelectorAll('[data-deldoc]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmDialog('¿Eliminar este documento?'))) return;
    rfi.fileIds = fileIds.filter((x) => x !== b.dataset.deldoc);
    await saveRfi(rfi, 'Documento eliminado');
    await deleteFile(b.dataset.deldoc);
    await again();
  }));
  act('photo', async () => {
    const files = await choosePhotos({ title: `Fotos y vídeos del RFI ${rfi.number}`, video: true });
    const ids = files.length ? await store(files) : [];
    if (!ids.length) return;
    rfi.photoIds.push(...ids);
    await saveRfi(rfi, ids.length > 1 ? `${ids.length} fotos o vídeos añadidos` : 'Foto o vídeo añadido');
    await again();
  });
  box.querySelectorAll('[data-delphoto]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmDialog('¿Eliminar esta foto o vídeo?'))) return;
    const id = b.dataset.delphoto;
    rfi.photoIds = rfi.photoIds.filter((x) => x !== id);
    await saveRfi(rfi, 'Foto o vídeo eliminado');
    await deleteFile(id);
    await deletePhotoMarkups(ctx.project.id, id);
    await again();
  }));
  box.querySelectorAll('[data-photo]').forEach((img) => img.addEventListener('click', () => {
    // Se pasa entre las del mismo grupo: las de la pregunta o las de una respuesta
    const group = [rfi.photoIds, ...rfi.answers.map((x) => x.photoIds)].find((l) => l?.includes(img.dataset.photo)) || [img.dataset.photo];
    const win = openMediaWindow(ctx, {
      ids: () => group,
      index: group.indexOf(img.dataset.photo),
      describe: (id, i, isVid) => ({
        title: `RFI ${rfi.number}`,
        buttons: [
          { icon: 'download', label: 'Descargar', run: (box) => downloadShown(box, id, `RFI_${rfi.number}_foto_${String(i + 1).padStart(2, '0')}`) },
          canEdit(ctx.project.id) && !isVid && { icon: 'pencil', label: 'Anotar', main: true, attrs: 'id="rfi-annotate"', run: () => openPhotoAnnotator(ctx, id).then(() => win.show()) },
        ].filter(Boolean),
      }),
    });
  }));

  // ---------- Respuesta ----------
  const form = box.querySelector('.rfi-answer');
  if (!form) return;
  form.addEventListener('input', () => Object.assign(draft, { text: form.text.value, from: form.from.value }));
  act('answer-photo', async () => {
    const files = await choosePhotos({ title: 'Fotos de la respuesta', video: true });
    if (!files.length) return;
    draft.files.push(...files);
    form.querySelector('[data-act="answer-photo"] span').textContent = `${draft.files.length} adjunta(s)`;
  });
  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = form.text.value.trim();
    if (busy) return;
    if (!text) return form.text.focus();
    busy = true;
    try {
      const photoIds = draft.files.length ? await store(draft.files) : [];
      await answerRfi(rfi, { text, from: form.from.value.trim(), photoIds });
      draft = null;
      await again();
    } finally {
      busy = false;
    }
  });
}
