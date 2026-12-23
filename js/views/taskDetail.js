import { db, STATUSES, statusOf, createTask, saveTask, fileUrl, deleteFile, isOverdue, uid, applyStatus, rejectTask, saveFile } from '../core/db.js';
import { esc, modal, toast, confirmDialog, fmtDateTime, fmtDate, choosePhotos, userName, trackOverlay, MEMBER_COLORS, avatar } from '../core/ui.js';
import { savePhotos } from '../media/media.js';
import { mountAnnotatedPhoto, openPhotoAnnotator, deletePhotoMarkups, mediaList, mediaThumb } from '../media/photoannotate.js';
import { canEdit, isTaskOwner, isAdmin, currentUserEmail } from '../core/sync.js';
import { trashTask, restoreTask } from '../project/trashitems.js';
import { icon } from '../core/icons.js';
import { voiceSupported, recordVoice, voiceNoteHTML, bindVoiceNotes } from '../media/voicenote.js';

let drawer = null;

export function closeTaskDrawer() {
  drawer?.remove();
  drawer = null;
  document.body.classList.remove('drawer-open');
}

/** Cierre con animación (se desliza a la derecha), para el botón ✕ y el gesto Atrás. */
function closeTaskDrawerAnimated() {
  const el = drawer;
  if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return closeTaskDrawer();
  el.classList.add('closing');
  el.inert = true;
  drawer = null;
  document.body.classList.remove('drawer-open');
  setTimeout(() => el.remove(), 100);
}

function notify(ctx, task) {
  if (ctx.onTaskChanged) ctx.onTaskChanged(task);
  else ctx.rerender();
}

const NEW_MEMBER = '__nueva_persona';
const memberOptions = (ctx, selected) =>
  `<option value="">Sin asignar</option>` +
  ctx.members.map((m) => `<option value="${m.id}" ${m.id === selected ? 'selected' : ''}>${esc(m.name)}${m.company ? ` (${esc(m.company)})` : ''}</option>`).join('') +
  (canEdit(ctx.project.id) ? `<option value="${NEW_MEMBER}">＋ Añadir persona...</option>` : '');

/** Alta rápida de un responsable desde el formulario de la tarea (queda en Equipo). Devuelve la persona o null. */
function quickAddMember(ctx) {
  return new Promise((resolve) => {
    let created = null;
    const { el } = modal({
      title: 'Añadir responsable',
      sheet: true,
      body: `
        <label class="field"><span>Nombre *</span><input name="name" required autocomplete="name" placeholder="Ej. Juan Pérez" /></label>
        <div class="row2">
          <label class="field"><span>Empresa</span><input name="company" placeholder="Ej. Climatizaciones SAC" /></label>
          <label class="field"><span>Cargo</span><input name="role" placeholder="Ej. Supervisor" /></label>
        </div>
        <label class="field"><span>Teléfono</span><input type="tel" name="phone" /></label>
        <p class="muted small">Se añadirá al equipo del proyecto y podrás asignarle otras tareas.</p>`,
      submitLabel: 'Añadir y asignar',
      onSubmit: async (v) => {
        const name = v.name.trim();
        if (!name) return false;
        const same = ctx.members.find((m) => m.name.toLowerCase() === name.toLowerCase());
        if (same) {
          created = same; // ya existe: se asigna esa persona
          return;
        }
        created = await db.put('members', {
          id: uid(),
          projectId: ctx.project.id,
          name,
          role: v.role.trim(),
          company: v.company.trim(),
          email: '',
          phone: v.phone.trim(),
          color: MEMBER_COLORS[ctx.members.length % MEMBER_COLORS.length],
          createdAt: Date.now(),
        });
        ctx.members.push(created);
        ctx.members.sort((a, b) => a.name.localeCompare(b.name));
        toast(`${name} añadido al equipo`);
      },
    });
    const obs = new MutationObserver(() => {
      if (!el.isConnected) {
        obs.disconnect();
        resolve(created);
      }
    });
    obs.observe(document.getElementById('modal-root'), { childList: true });
  });
}

/** El desplegable de responsable abre el alta rápida al elegir «Añadir persona». */
function bindNewMember(ctx, select, onPicked) {
  let prev = select.value;
  select.addEventListener('change', async (e) => {
    if (select.value !== NEW_MEMBER) {
      prev = select.value;
      return;
    }
    e.stopImmediatePropagation();
    const m = await quickAddMember(ctx);
    select.innerHTML = memberOptions(ctx, m ? m.id : prev);
    if (m) {
      prev = m.id;
      onPicked?.(m);
    }
  }, true);
}

const categoryOptions = (ctx, selected) => {
  const cats = [...ctx.project.categories];
  if (selected && !cats.includes(selected)) cats.push(selected);
  return cats.map((c) => `<option ${c === selected ? 'selected' : ''}>${esc(c)}</option>`).join('');
};

const sheetOptions = (ctx, selected) =>
  `<option value="">Sin plano</option>` +
  ctx.sheets.map((s) => `<option value="${s.id}" ${s.id === selected ? 'selected' : ''}>${esc(s.name)}</option>`).join('');

/** Abre el modelo 3D de una tarea en su sitio (nº 239) o, con `place`, para colocarla tocando un punto. */
async function openTaskModel(ctx, task, modelId = task.modelId, place = false) {
  const model = ctx.models.find((m) => m.id === modelId);
  if (!model) return;
  closeTaskDrawer();
  const viewer = document.querySelector('.m3d:not(.closing)')?._m3d()?.tasks;
  if (viewer) return place ? viewer.start(task.id) : viewer.focus(task.id); // ya está abierto debajo
  const { openModel } = await import('./models.js');
  await openModel(ctx, model, null, place ? { place: task.id } : { focus: task.id });
}
const bindTaskModel = (ctx, task) => {
  drawer.querySelector('[data-act=model]')?.addEventListener('click', () => openTaskModel(ctx, task));
  drawer.querySelector('[data-act=model-place]')?.addEventListener('click', () => openTaskModel(ctx, task, drawer.querySelector('#place-model')?.value || task.modelId, true));
};
const modelThumb = async (m) => ((m?.thumbId && (await fileUrl(m.thumbId).catch(() => ''))) || '');
const modelRefHTML = (task, model, thumb) => `<div class="plan-ref-thumb plan-ref-model">${thumb ? `<img src="${thumb}" alt="" />` : icon('cube', 40)}</div>
  <div><strong>${esc(model.name)}</strong>${task.modelPin?.name ? `<span class="small">${esc(task.modelPin.name)}</span>` : ''}`;

/**
 * Formulario rápido para crear una tarea. `preset` permite fijar plano y coordenadas, o modelo 3D y punto; `suggest`: valores que se pueden
 * cambiar en el formulario.
 */
export function newTaskForm(ctx, { suggest = {}, ...preset } = {}) {
  return new Promise((resolve) => {
    let created = null;
    const m = modal({
      title: preset.modelId ? 'Nueva tarea en el modelo' : preset.sheetId ? 'Nueva tarea en plano' : 'Nueva tarea',
      body: `
        <label class="field"><span>Título *</span><input name="title" required placeholder="Describe brevemente el trabajo o incidencia" /></label>
        <div class="field"><span>Prioridad / estado</span>
          <div class="segmented">${STATUSES.slice(0, 3).map((s, i) => `
            <label><input type="radio" name="status" value="${s.id}" ${i === 1 ? 'checked' : ''} /><span style="--c:${s.color}">${s.short}</span></label>`).join('')}
          </div>
        </div>
        <div class="row2">
          <label class="field"><span>Responsable</span><select name="assigneeId">${memberOptions(ctx, '')}</select></label>
          <label class="field"><span>Categoría</span><select name="category">${categoryOptions(ctx, ctx.project.categories[0])}</select></label>
        </div>
        <div class="row2">
          <label class="field"><span>Vencimiento</span><input type="date" name="dueDate" /></label>
          <label class="field"><span>Ubicación</span><input name="location" placeholder="Ej. Planta 2, baño" value="${esc(suggest.location || '')}" /></label>
        </div>
        ${preset.sheetId || preset.modelId ? '' : `<label class="field"><span>Plano</span><select name="sheetId">${sheetOptions(ctx, '')}</select></label>`}
        <label class="field"><span>Descripción</span><textarea name="description" rows="3"></textarea></label>`,
      submitLabel: 'Crear tarea',
      onSubmit: async (v) => {
        const data = { ...v, ...preset };
        if (!preset.sheetId && v.sheetId) {
          // Sin coordenadas: se ubicará en el centro; el usuario puede moverlo luego.
          data.x = 0.5;
          data.y = 0.5;
        }
        created = await createTask(ctx.project, data, userName());
        toast(`Tarea #${created.number} creada`);
        notify(ctx, created);
        resolve(created);
        if (!preset.silent) openTaskDrawer(ctx, created.id);
      },
    });
    bindNewMember(ctx, m.el.querySelector('select[name=assigneeId]'));
    const obs = new MutationObserver(() => {
      if (!m.el.isConnected) {
        obs.disconnect();
        if (!created) resolve(null);
      }
    });
    obs.observe(document.getElementById('modal-root'), { childList: true });
  });
}

/** Vuelve a pintar el panel abierto (p. ej. tras recibir cambios de otra persona). */
export async function refreshTaskDrawer(ctx) {
  if (!drawer) return;
  const task = await db.get('tasks', drawer.dataset.task);
  if (!task) return closeTaskDrawer();
  await renderDrawer(ctx, task);
}

export async function openTaskDrawer(ctx, taskId) {
  const task = await db.get('tasks', taskId);
  if (!task) return;
  if (!drawer) {
    drawer = document.createElement('aside');
    drawer.className = 'drawer';
    document.body.appendChild(drawer);
    document.body.classList.add('drawer-open');
    trackOverlay(drawer, closeTaskDrawerAnimated);
  }
  if (drawer.dataset.task !== task.id) drawer.dataset.mode = 'view'; // otra tarea: se abre en modo informativo
  drawer.dataset.task = task.id;
  await renderDrawer(ctx, task);
}

/** ¿Puede el usuario modificar esta tarea? (permiso en el proyecto y ser quien la creó) */
export const canModifyTask = (ctx, task) => canEdit(ctx.project.id) && isTaskOwner(task);
/** ¿Es el usuario el responsable de la tarea? (por el email de la persona asignada; solo en modo equipo) */
const isMyTask = (ctx, task) => {
  const email = currentUserEmail();
  return !!email && (ctx.member(task.assigneeId)?.email || '').toLowerCase() === email;
};
/**
 * ¿Puede cambiar el ESTADO de la tarea? (nº 82) Quien la creó, el administrador del proyecto o su responsable. El resto de
 * campos solo los cambia quien la creó.
 */
export const canChangeTaskStatus = (ctx, task) =>
  canEdit(ctx.project.id) && (canVerifyTask(ctx, task) || (isMyTask(ctx, task) && task.status !== 'verified'));
/** ¿Puede verificar o rechazar la tarea? (nº 131) Quien la creó o el administrador; el responsable solo la marca completada. */
export const canVerifyTask = (ctx, task) => canEdit(ctx.project.id) && (isTaskOwner(task) || isAdmin(ctx.project.id));
/** Estados que esta persona puede poner a la tarea (el responsable no puede ponerla «Verificada»). */
const statusesFor = (ctx, task) => STATUSES.filter((s) => s.id !== 'verified' || canVerifyTask(ctx, task));

/** Bloque de verificación de la ficha (nº 131): pendiente de verificar, verificada o rechazada antes. */
function verifyHTML(ctx, task) {
  const who = (by, at) => `${by ? `<strong>${esc(by)}</strong>` : ''}${at ? ` · ${esc(fmtDateTime(at))}` : ''}`;
  const rej = task.rejections || [];
  if (task.status === 'done') {
    const can = canVerifyTask(ctx, task);
    return `<section class="tv-verify tv-verify-pending" aria-live="polite">
      <div class="tv-verify-head">${icon('clock', 20)}<div><strong>Pendiente de verificar</strong>
        <span class="small">Completada${task.completedBy ? ' por' : ''} ${who(task.completedBy, task.completedAt)}</span></div></div>
      ${can ? `<div class="tv-verify-btns">
        <button type="button" class="btn btn-verify" data-verify="ok">${icon('check', 18)} Verificar</button>
        <button type="button" class="btn btn-reject" data-verify="reject">${icon('close', 18)} Rechazar</button>
      </div>` : '<p class="small muted">La verificará quien creó la tarea o el administrador del proyecto.</p>'}
    </section>`;
  }
  if (task.status === 'verified') {
    return `<section class="tv-verify tv-verify-ok">
      <div class="tv-verify-head">${icon('check', 20)}<div><strong>Verificada</strong>
        <span class="small">${task.verifiedBy || task.verifiedAt ? `Por ${who(task.verifiedBy, task.verifiedAt)}` : ''}${task.completedBy ? ` · completada por ${esc(task.completedBy)}` : ''}</span></div></div>
    </section>`;
  }
  if (rej.length) {
    const last = rej[rej.length - 1];
    return `<section class="tv-verify tv-verify-rejected">
      <div class="tv-verify-head">${icon('close', 20)}<div><strong>Rechazada${rej.length > 1 ? ` ${rej.length} veces` : ''}</strong>
        <span class="small">${who(last.by, last.at)}</span></div></div>
      <p class="tv-verify-reason">${esc(last.reason)}</p>
    </section>`;
  }
  return '';
}

/** Rechazar: pide el motivo (obligatorio) y la tarea vuelve a abrirse con su prioridad. */
function rejectDialog(ctx, task, after) {
  modal({
    title: `Rechazar la tarea #${task.number}`,
    submitLabel: 'Rechazar y reabrir',
    body: `<p class="muted small">La tarea vuelve a quedar abierta para ${esc(ctx.member(task.assigneeId)?.name || 'su responsable')}. Explica qué falta o qué hay que corregir.</p>
      <label class="field"><span>Motivo del rechazo</span><textarea name="reason" rows="3" required placeholder="Ej.: falta sellar la junta del ducto en el eje C"></textarea></label>`,
    onSubmit: async ({ reason }) => {
      const me = userName();
      await saveTask(task, rejectTask(task, reason.trim(), me), me);
      notify(ctx, task);
      toast(`Tarea #${task.number} rechazada: vuelve a estar abierta`, 'warn', { important: true });
      await after();
    },
  });
}

/** Lista de comentarios: texto y notas de voz (nº 212). */
const commentsHTML = (task) =>
  task.comments.map((c) => `<li${c.audioId ? ' class="has-voice"' : ''}><div class="comment-head"><strong>${esc(c.by)}</strong> <span class="muted small">${esc(fmtDateTime(c.at))}</span></div>${c.audioId ? voiceNoteHTML(c) : ''}${c.text ? `<p>${esc(c.text)}</p>` : ''}</li>`).join('') ||
  '<li class="muted small">Sin comentarios todavía.</li>';
/** Campo para comentar, con el micrófono para dejar una nota de voz. */
const commentForm = (me) => `<form class="inline-form comment-form" data-form="comment"><input name="text" placeholder="Escribe un comentario como ${esc(me)}..." />${voiceSupported()
  ? `<button type="button" class="icon-btn voice-btn" data-act="voice" title="Grabar una nota de voz" aria-label="Grabar una nota de voz">${icon('mic', 20)}</button>` : ''}<button class="btn btn-sm btn-primary">Enviar</button></form>`;
/** Comentar por escrito o con una nota de voz; `after()` vuelve a pintar la ficha. */
function bindComments(ctx, task, me, after) {
  bindVoiceNotes(drawer);
  const form = drawer.querySelector('[data-form=comment]');
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = e.target.text.value.trim();
    if (!text) return;
    task.comments.push({ id: uid(), by: me, at: Date.now(), text });
    await saveTask(task, 'Comentario añadido', me);
    notify(ctx, task);
    await after();
  });
  form.querySelector('[data-act=voice]')?.addEventListener('click', () =>
    recordVoice(form, async (blob, dur) => {
      const audioId = await saveFile(ctx.project.id, blob, `nota-de-voz-${task.number}.${/mp4/.test(blob.type) ? 'm4a' : /ogg/.test(blob.type) ? 'ogg' : 'webm'}`);
      task.comments.push({ id: uid(), by: me, at: Date.now(), text: '', audioId, dur });
      await saveTask(task, 'Nota de voz añadida', me);
      notify(ctx, task);
      if (drawer?.dataset.task === task.id) await after();
    })
  );
}

async function renderDrawer(ctx, task) {
  if (drawer.dataset.mode === 'edit' && canModifyTask(ctx, task)) return renderEdit(ctx, task);
  return renderView(ctx, task);
}

/** Ficha informativa de la tarea (lo que ve todo el mundo al tocarla). */
async function renderView(ctx, task) {
  const st = statusOf(task.status);
  const sheet = ctx.sheet(task.sheetId);
  const member = ctx.member(task.assigneeId);
  const owner = canModifyTask(ctx, task);
  const canStatus = !owner && canChangeTaskStatus(ctx, task);
  const canComment = canEdit(ctx.project.id);
  const doneCount = task.checklist.filter((c) => c.done).length;
  const media = await mediaList(task.photoIds);
  const sheetThumb = sheet ? await fileUrl(sheet.thumbId || sheet.fileId) : '';
  const model = ctx.models?.find((m) => m.id === task.modelId);
  const modelImg = await modelThumb(model);
  const creator = task.createdBy || task.activity?.[0]?.by || '';
  const row = (label, value) => (value ? `<div class="tv-row"><dt>${label}</dt><dd>${value}</dd></div>` : '');
  const me = userName();
  drawer.innerHTML = `
    <header class="drawer-head">
      <span class="task-number">#${task.number}</span>
      <span class="status-pill" style="--c:${st.color}">${esc(st.label)}</span>
      ${isOverdue(task) ? '<span class="pill pill-danger">Vencida</span>' : ''}
      <span class="spacer"></span>
      ${owner ? '<button class="btn btn-sm btn-primary" data-act="edit">✎ Editar</button>' : ''}
      <button class="icon-btn" data-act="close" title="Cerrar" aria-label="Cerrar">✕</button>
    </header>
    <div class="drawer-body task-view">
      <h2 class="tv-title">${esc(task.title)}</h2>
      ${!owner && canEdit(ctx.project.id) ? `<p class="tv-lock">${icon('lock', 14)} Solo ${esc(creator || 'quien la creó')} puede modificar esta tarea. ${canStatus ? `Como ${isMyTask(ctx, task) ? 'responsable' : 'administrador'} puedes cambiar su estado y comentarla.` : 'Puedes comentarla.'}</p>` : ''}
      ${verifyHTML(ctx, task)}
      ${canStatus ? `<div class="status-buttons tv-status" role="group" aria-label="Estado de la tarea">
        ${statusesFor(ctx, task).map((s) => `<button class="status-btn ${s.id === task.status ? 'active' : ''}" data-status="${s.id}" style="--c:${s.color}">${s.short}</button>`).join('')}
      </div>` : ''}
      <dl class="tv-grid">
        <div class="tv-row"><dt>Responsable</dt><dd class="tv-person">${avatar(member)} <span>${member ? `${esc(member.name)}${member.company ? `<small>${esc(member.company)}</small>` : ''}` : 'Sin asignar'}</span></dd></div>
        ${row('Categoría', esc(task.category))}
        ${row('Inicio', task.startDate ? esc(fmtDate(task.startDate)) : '')}
        ${row('Vencimiento', task.dueDate ? `<span class="${isOverdue(task) ? 'text-danger' : ''}">${esc(fmtDate(task.dueDate))}</span>` : '')}
        ${row('Ubicación', esc(task.location))}
        ${row('Etiquetas', task.tags.map((t) => `<span class="pill">${esc(t)}</span>`).join(' '))}
        ${row('Creada', `${esc(fmtDateTime(task.createdAt))}${creator ? ` · ${esc(creator)}` : ''}`)}
      </dl>

      ${task.description ? `<section class="drawer-section"><h4>Descripción</h4><p class="tv-text">${esc(task.description)}</p></section>` : ''}

      ${sheet ? `
      <section class="drawer-section">
        <h4>Plano</h4>
        <a class="plan-ref" href="#/p/${ctx.project.id}/plans/${sheet.id}?task=${task.id}">
          <div class="plan-ref-thumb">
            <img src="${sheetThumb}" alt="" />
            ${task.x != null ? `<span class="pin pin-static" style="left:${task.x * 100}%;top:${task.y * 100}%;--c:${st.color}">${task.number}</span>` : ''}
          </div>
          <div><strong>${esc(sheet.name)}</strong><span class="muted small">Ver en el plano ›</span></div>
        </a>
      </section>` : ''}

      ${model ? `
      <section class="drawer-section">
        <h4>Modelo 3D</h4>
        <button type="button" class="plan-ref plan-ref-btn" data-act="model">${modelRefHTML(task, model, modelImg)}<span class="muted small">Ver en el modelo ›</span></div></button>
      </section>` : ''}

      ${task.checklist.length ? `
      <section class="drawer-section">
        <h4>Lista de verificación <span class="muted small">${doneCount}/${task.checklist.length}</span></h4>
        <div class="progress progress-sm"><span style="width:${(doneCount / task.checklist.length) * 100}%"></span></div>
        <ul class="tv-checklist">${task.checklist.map((c) => `<li class="${c.done ? 'done' : ''}"><span>${c.done ? '✓' : '○'}</span>${esc(c.text)}</li>`).join('')}</ul>
      </section>` : ''}

      ${task.photoIds.length ? `
      <section class="drawer-section">
        <h4>Fotos y vídeos <span class="muted small">${task.photoIds.length}</span></h4>
        <div class="photos">${media.map((m, i) => `<div class="photo${m.video ? ' is-video' : ''}">${mediaThumb(m, `data-photo="${i}"`, `${m.video ? 'Vídeo' : 'Foto'} ${i + 1}`)}</div>`).join('')}</div>
      </section>` : ''}

      <section class="drawer-section">
        <h4>Comentarios <span class="muted small">${task.comments.length || ''}</span></h4>
        <ul class="comments">${commentsHTML(task)}</ul>
        ${canComment ? commentForm(me) : ''}
      </section>

      <details class="drawer-section tv-history">
        <summary><h4>Historial <span class="muted small">${task.activity.length}</span></h4></summary>
        <ul class="activity">
          ${[...task.activity].reverse().map((a) => `<li><span class="muted small">${esc(fmtDateTime(a.at))}</span> ${esc(a.text)}${a.by ? ` <span class="muted">· ${esc(a.by)}</span>` : ''}</li>`).join('')}
        </ul>
      </details>
    </div>`;

  drawer.querySelector('[data-act=close]').onclick = closeTaskDrawerAnimated;
  drawer.querySelector('[data-act=edit]')?.addEventListener('click', () => {
    drawer.dataset.mode = 'edit';
    renderDrawer(ctx, task);
  });
  bindPhotoViewer(ctx, task, false);
  // Responsable o administrador: cambiar el estado sin poder editar el resto (nº 82)
  drawer.querySelectorAll('.tv-status [data-status]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (b.dataset.status === task.status) return;
      await saveTask(task, applyStatus(task, b.dataset.status, me), me);
      notify(ctx, task);
      await renderDrawer(ctx, task);
    })
  );
  // Verificar o rechazar una tarea completada (nº 131)
  drawer.querySelector('[data-verify=ok]')?.addEventListener('click', async () => {
    await saveTask(task, applyStatus(task, 'verified', me), me);
    notify(ctx, task);
    await renderDrawer(ctx, task);
  });
  drawer.querySelector('[data-verify=reject]')?.addEventListener('click', () => rejectDialog(ctx, task, () => renderDrawer(ctx, task)));
  bindComments(ctx, task, me, () => renderDrawer(ctx, task));
  bindTaskModel(ctx, task);
}

/** Al tocar una foto de la tarea: verla con zoom (y anotarla si se puede modificar la tarea). */
function bindPhotoViewer(ctx, task, editable) {
  drawer.querySelectorAll('[data-photo]').forEach((img) =>
    img.addEventListener('click', () => {
      const fileId = task.photoIds[Number(img.dataset.photo)];
      const isVid = img.tagName === 'VIDEO';
      const show = () => {
        const { el, close } = modal({
          title: `${isVid ? 'Vídeo' : 'Foto'} ${Number(img.dataset.photo) + 1} · Tarea #${task.number}`,
          full: true,
          body: `<div class="pv"><div class="pv-stage"><div class="pv-photo" id="tp-photo"></div></div>
            ${editable && !isVid ? '<div class="pv-info"><div class="pv-actions"><button type="button" class="btn btn-primary" id="tp-annotate">✎ Anotar foto</button></div></div>' : ''}</div>`,
        });
        mountAnnotatedPhoto(el.querySelector('#tp-photo'), ctx, fileId, { zoomable: true });
        el.querySelector('#tp-annotate')?.addEventListener('click', async () => {
          await openPhotoAnnotator(ctx, fileId);
          close();
          show(); // se vuelve a mostrar con las anotaciones nuevas
        });
      };
      show();
    })
  );
}

/** Ficha en modo edición (solo para quien creó la tarea). */
async function renderEdit(ctx, task) {
  const st = statusOf(task.status);
  const sheet = ctx.sheet(task.sheetId);
  const doneCount = task.checklist.filter((c) => c.done).length;
  const media = await mediaList(task.photoIds);
  const sheetThumb = sheet ? await fileUrl(sheet.thumbId || sheet.fileId) : '';
  const model = ctx.models?.find((m) => m.id === task.modelId);
  const modelImg = await modelThumb(model);
  const me = userName();

  drawer.innerHTML = `
    <header class="drawer-head">
      <span class="task-number">#${task.number}</span>
      ${isOverdue(task) ? '<span class="pill pill-danger">Vencida</span>' : ''}
      <span class="muted small">Editando</span>
      <span class="spacer"></span>
      <button class="icon-btn write" data-act="delete" title="Eliminar tarea" aria-label="Eliminar tarea">${icon('trash', 18)}</button>
      <button class="btn btn-sm btn-primary" data-act="done">Listo</button>
    </header>
    <div class="drawer-body">
      <fieldset class="plain" ${canEdit(ctx.project.id) ? '' : 'disabled'}>
      <textarea class="title-input" data-field="title" rows="2">${esc(task.title)}</textarea>

      <div class="status-picker">
        ${STATUSES.map((s) => `<button class="status-btn ${s.id === task.status ? 'active' : ''}" data-status="${s.id}" style="--c:${s.color}">${s.short}</button>`).join('')}
      </div>

      <div class="field-grid">
        <label class="field"><span>Responsable</span><select data-field="assigneeId">${memberOptions(ctx, task.assigneeId)}</select></label>
        <label class="field"><span>Categoría</span><select data-field="category">${categoryOptions(ctx, task.category)}</select></label>
        <label class="field"><span>Inicio</span><input type="date" data-field="startDate" value="${esc(task.startDate)}" /></label>
        <label class="field"><span>Vencimiento</span><input type="date" data-field="dueDate" value="${esc(task.dueDate)}" /></label>
        <label class="field"><span>Ubicación</span><input data-field="location" value="${esc(task.location)}" /></label>
        <label class="field"><span>Etiquetas</span><input data-field="tags" value="${esc(task.tags.join(', '))}" placeholder="separadas por comas" /></label>
      </div>

      <section class="drawer-section">
        <h4>Plano</h4>
        ${sheet ? `
          <div class="plan-ref">
            <div class="plan-ref-thumb">
              <img src="${sheetThumb}" alt="" />
              ${task.x != null ? `<span class="pin pin-static" style="left:${task.x * 100}%;top:${task.y * 100}%;--c:${st.color}">${task.number}</span>` : ''}
            </div>
            <div>
              <strong>${esc(sheet.name)}</strong>
              <div class="actions">
                <a class="btn btn-sm" href="#/p/${ctx.project.id}/plans/${sheet.id}?task=${task.id}">Ver en plano</a>
                <a class="btn btn-sm write" href="#/p/${ctx.project.id}/plans/${sheet.id}?place=${task.id}">Reubicar</a>
                <button class="btn btn-sm" data-act="unpin">Quitar</button>
              </div>
            </div>
          </div>` : `
          <div class="row-gap">
            <select id="place-sheet">${sheetOptions(ctx, '')}</select>
            <button class="btn btn-sm" data-act="place">Ubicar en plano</button>
          </div>`}
      </section>

      ${ctx.models?.length ? `
      <section class="drawer-section">
        <h4>Modelo 3D</h4>
        ${model ? `
          <div class="plan-ref">${modelRefHTML(task, model, modelImg)}
              <div class="actions">
                <button type="button" class="btn btn-sm" data-act="model">Ver en 3D</button>
                <button type="button" class="btn btn-sm" data-act="model-place">Reubicar</button>
                <button type="button" class="btn btn-sm" data-act="model-off">Quitar</button>
              </div>
            </div>
          </div>` : `
          <div class="row-gap">
            <select id="place-model" aria-label="Modelo 3D">${ctx.models.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</select>
            <button type="button" class="btn btn-sm" data-act="model-place">Ubicar en el modelo</button>
          </div>`}
      </section>` : ''}

      <section class="drawer-section">
        <h4>Descripción</h4>
        <textarea data-field="description" rows="3" placeholder="Añade detalles...">${esc(task.description)}</textarea>
      </section>

      <section class="drawer-section">
        <h4>Lista de verificación ${task.checklist.length ? `<span class="muted small">${doneCount}/${task.checklist.length}</span>` : ''}</h4>
        ${task.checklist.length ? `<div class="progress progress-sm"><span style="width:${(doneCount / task.checklist.length) * 100}%"></span></div>` : ''}
        <ul class="checklist">
          ${task.checklist.map((c) => `
            <li>
              <label><input type="checkbox" data-check="${c.id}" ${c.done ? 'checked' : ''} /> <span class="${c.done ? 'done' : ''}">${esc(c.text)}</span></label>
              <button class="icon-btn icon-btn-sm" data-uncheck="${c.id}" aria-label="Eliminar elemento">✕</button>
            </li>`).join('')}
        </ul>
        <form class="inline-form" data-form="check"><input name="text" placeholder="Añadir elemento..." /><button class="btn btn-sm">Añadir</button></form>
      </section>

      <section class="drawer-section">
        <h4>Fotos y vídeos <span class="muted small">${task.photoIds.length || ''}</span></h4>
        <div class="photos">
          ${media.map((m, i) => `
            <div class="photo${m.video ? ' is-video' : ''}">
              ${mediaThumb(m, `data-photo="${i}"`, `${m.video ? 'Vídeo' : 'Foto'} ${i + 1}`)}
              <button class="photo-del write" data-delphoto="${task.photoIds[i]}" aria-label="Eliminar">✕</button>
            </div>`).join('')}
          <button class="photo-add write" data-act="photo">＋<small>Foto o vídeo</small></button>
        </div>
      </section>

      <section class="drawer-section">
        <h4>Comentarios</h4>
        <ul class="comments">${commentsHTML(task)}</ul>
        ${commentForm(me)}
      </section>

      <section class="drawer-section">
        <h4>Historial</h4>
        <ul class="activity">
          ${[...task.activity].reverse().map((a) => `<li><span class="muted small">${esc(fmtDateTime(a.at))}</span> ${esc(a.text)}${a.by ? ` <span class="muted">· ${esc(a.by)}</span>` : ''}</li>`).join('')}
        </ul>
      </section>
      </fieldset>
    </div>`;

  const save = async (text) => {
    await saveTask(task, text, me);
    notify(ctx, task);
    await renderDrawer(ctx, task);
  };

  drawer.querySelector('[data-act=done]').onclick = () => {
    drawer.dataset.mode = 'view';
    renderDrawer(ctx, task);
  };
  drawer.querySelector('[data-act=delete]').onclick = async () => {
    if (!(await confirmDialog(`¿Eliminar la tarea #${task.number}? Irá a la papelera del proyecto durante 30 días.`))) return;
    await trashTask(task);
    closeTaskDrawer();
    toast(`Tarea #${task.number} en la papelera`, 'ok', { action: { label: 'Deshacer', run: async () => { await restoreTask(task); ctx.reload?.().then(() => ctx.rerender()); } } });
    notify(ctx, { ...task, deleted: true });
  };

  drawer.querySelectorAll('[data-status]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (b.dataset.status === task.status) return;
      await save(applyStatus(task, b.dataset.status, userName()));
    })
  );

  // Responsable nuevo desde la ficha: se crea y se asigna
  const assSel = drawer.querySelector('[data-field=assigneeId]');
  if (assSel) bindNewMember(ctx, assSel, () => assSel.dispatchEvent(new Event('change')));
  drawer.querySelectorAll('[data-field]').forEach((el) =>
    el.addEventListener('change', async () => {
      const f = el.dataset.field;
      let value = el.value;
      if (f === 'tags') value = value.split(',').map((s) => s.trim()).filter(Boolean);
      if (f === 'title' && !value.trim()) {
        el.value = task.title;
        return;
      }
      const labels = { title: 'Título', category: 'Categoría', startDate: 'Inicio', dueDate: 'Vencimiento', location: 'Ubicación', description: 'Descripción', tags: 'Etiquetas' };
      task[f] = value;
      let text = `${labels[f] || f} actualizado`;
      if (f === 'assigneeId') text = `Asignada a ${ctx.member(value)?.name || 'nadie'}`;
      await save(text);
    })
  );

  drawer.querySelector('[data-act=unpin]')?.addEventListener('click', async () => {
    task.sheetId = '';
    task.x = task.y = null;
    await save('Quitada del plano');
  });
  drawer.querySelector('[data-act=place]')?.addEventListener('click', () => {
    const sid = drawer.querySelector('#place-sheet').value;
    if (!sid) return toast('Selecciona un plano', 'error');
    location.hash = `#/p/${ctx.project.id}/plans/${sid}?place=${task.id}`;
  });

  drawer.querySelector('[data-form=check]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = e.target.text.value.trim();
    if (!text) return;
    task.checklist.push({ id: uid(), text, done: false });
    await save(`Elemento añadido: ${text}`);
    drawer.querySelector('[data-form=check] input')?.focus();
  });
  drawer.querySelectorAll('[data-check]').forEach((cb) =>
    cb.addEventListener('change', async () => {
      const item = task.checklist.find((c) => c.id === cb.dataset.check);
      item.done = cb.checked;
      await save(`${item.done ? 'Marcado' : 'Desmarcado'}: ${item.text}`);
    })
  );
  drawer.querySelectorAll('[data-uncheck]').forEach((b) =>
    b.addEventListener('click', async () => {
      task.checklist = task.checklist.filter((c) => c.id !== b.dataset.uncheck);
      await save('Elemento de verificación eliminado');
    })
  );

  drawer.querySelector('[data-act=photo]').addEventListener('click', async () => {
    const files = await choosePhotos({ title: `Fotos y vídeos de la tarea #${task.number}`, video: true });
    if (!files.length) return;
    const ids = await savePhotos(ctx.project.id, files);
    if (ids.length < files.length) toast(`${files.length - ids.length} archivo(s) no se pudieron leer`, 'error');
    if (!ids.length) return;
    task.photoIds.push(...ids);
    await save(ids.length > 1 ? `${ids.length} fotos o vídeos añadidos` : 'Foto o vídeo añadido');
  });
  bindPhotoViewer(ctx, task, true);
  drawer.querySelectorAll('[data-delphoto]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!(await confirmDialog('¿Eliminar esta foto o vídeo?'))) return;
      await deleteFile(b.dataset.delphoto);
      await deletePhotoMarkups(ctx.project.id, b.dataset.delphoto);
      task.photoIds = task.photoIds.filter((id) => id !== b.dataset.delphoto);
      await save('Foto o vídeo eliminado');
    })
  );

  bindComments(ctx, task, me, () => renderDrawer(ctx, task));
  bindTaskModel(ctx, task);
  drawer.querySelector('[data-act=model-off]')?.addEventListener('click', async () => {
    delete task.modelId;
    delete task.modelPin;
    await save('Quitada del modelo 3D');
  });
}

