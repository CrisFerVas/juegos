// Vista previa de lo que está en la papelera (nº 106): ver un plano, una tarea, fotos, adjuntos, un enlace o un modelo 3D
// antes de restaurarlo o eliminarlo definitivamente. Vale para el dedo y para el ratón (zoom con pellizco o Ctrl + rueda).
import { db, fileUrl, statusOf } from '../core/db.js';
import { esc, modal, fmtDateTime, fmtSize } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { mountAnnotatedPhoto } from '../media/photoannotate.js';
import { openModelViewer } from '../models3d/model3d.js';
import { modelFormat } from '../models3d/modelload.js';


/**
 * Abre la vista previa de un elemento de la papelera.
 * `item.preview` = { kind: 'pages' | 'task' | 'files' | 'link' | 'model', ... } y `onRestore` / `onPurge` (opcionales).
 */
export async function openTrashPreview(ctx, item, { onRestore, onPurge } = {}) {
  const p = item.preview;
  const { el, close } = modal({ title: item.name, wide: true, body: '<div class="tp"><div class="tp-body"></div><div class="tp-foot"></div></div>' });
  el.querySelector('.modal')?.classList.add('trash-preview');
  const body = el.querySelector('.tp-body');
  const foot = el.querySelector('.tp-foot');
  foot.innerHTML = `
    <p class="muted small">Eliminado ${esc(fmtDateTime(item.at))}${item.by ? ` · ${esc(item.by)}` : ''} · ${item.left === 0 ? 'se borrará hoy' : `se borrará en ${item.left} día${item.left === 1 ? '' : 's'}`}</p>
    ${onRestore || onPurge ? `<div class="tp-actions">
      ${onRestore ? `<button type="button" class="btn btn-primary" data-tp="restore">${icon('restore', 16)} Restaurar</button>` : ''}
      ${onPurge ? `<button type="button" class="btn" data-tp="purge">${icon('close', 16)} Eliminar definitivamente</button>` : ''}
    </div>` : ''}`;
  foot.querySelector('[data-tp=restore]')?.addEventListener('click', () => {
    close();
    onRestore();
  });
  foot.querySelector('[data-tp=purge]')?.addEventListener('click', () => {
    close();
    onPurge();
  });

  // Visor de imágenes con zoom de una en una (‹ 2 / 5 ›)
  const pager = (host, list) => {
    let i = 0;
    host.innerHTML = `
      <div class="tp-pager">
        <div class="att-photo tp-photo"></div>
        ${list.length > 1 ? `<div class="tp-nav">
          <button type="button" class="btn btn-sm" data-nav="-1" aria-label="Anterior">‹</button>
          <span class="tp-count"></span>
          <button type="button" class="btn btn-sm" data-nav="1" aria-label="Siguiente">›</button>
        </div>` : ''}
        <p class="tp-label muted small"></p>
      </div>`;
    const box = host.querySelector('.tp-photo');
    const show = async () => {
      const it = list[i];
      host.querySelector('.tp-count') && (host.querySelector('.tp-count').textContent = `${i + 1} / ${list.length}`);
      host.querySelector('.tp-label').textContent = it.label || '';
      host.querySelectorAll('[data-nav]').forEach((b) => (b.disabled = (b.dataset.nav === '-1' && i === 0) || (b.dataset.nav === '1' && i === list.length - 1)));
      box.innerHTML = '';
      box.className = 'att-photo tp-photo';
      await mountAnnotatedPhoto(box, ctx, it.id, { zoomable: true, onSwipe: (d) => go(d) });
    };
    const go = (d) => {
      const n = i + d;
      if (n < 0 || n >= list.length) return;
      i = n;
      show();
    };
    host.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', () => go(+b.dataset.nav)));
    show();
  };

  if (p.kind === 'pages') {
    if (p.note) body.insertAdjacentHTML('beforeend', `<p class="muted small">${esc(p.note)}</p>`);
    const host = document.createElement('div');
    body.appendChild(host);
    pager(host, p.images);
  } else if (p.kind === 'task') {
    const t = p.task;
    const st = p.status || statusOf(t.status);
    const member = ctx.members?.find((m) => m.id === t.assigneeId);
    const rows = [
      ['Estado', `<span class="tp-status" style="--c:${st.color}">${esc(st.label)}</span>`],
      member ? ['Responsable', esc(member.name)] : null,
      p.status && t.fileIds?.length ? ['Documentos', String(t.fileIds.length)] : null,
      t.category ? ['Categoría', esc(t.category)] : null,
      t.dueDate ? ['Vence', esc(new Date(t.dueDate).toLocaleDateString('es'))] : null,
      ['Plano', esc(p.sheetName)],
      t.createdBy ? [p.status ? 'Creado por' : 'Creada por', esc(t.createdBy)] : null,
    ].filter(Boolean);
    body.innerHTML = `
      <dl class="tp-dl">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
      ${t.description ? `<p class="tp-desc">${esc(t.description)}</p>` : ''}
      ${t.checklist?.length ? `<ul class="tp-check">${t.checklist.map((c) => `<li class="${c.done ? 'done' : ''}">${c.done ? '☑' : '☐'} ${esc(c.text || '')}</li>`).join('')}</ul>` : ''}
      ${t.comments?.length ? `<p class="muted small">${t.comments.length} ${p.status ? 'respuesta(s)' : 'comentario(s)'}</p>` : ''}
      <div class="tp-task-photos"></div>`;
    if (t.photoIds?.length) pager(body.querySelector('.tp-task-photos'), t.photoIds.map((id, k) => ({ id, label: `Foto ${k + 1}` })));
  } else if (p.kind === 'files') {
    const files = await Promise.all(p.fileIds.map(async (id) => ({ id, meta: await db.get('files', id), url: await fileUrl(id) })));
    body.innerHTML = `
      ${p.caption ? `<p>${esc(p.caption)}</p>` : ''}
      <div class="att-list">${files.map(({ id, meta, url }) => {
        const type = meta?.type || meta?.blob?.type || '';
        const name = meta?.name || 'archivo';
        const size = meta?.size || meta?.blob?.size;
        const media = !url ? '<p class="muted small">Archivo no disponible en este dispositivo.</p>'
          : type.startsWith('video/') ? `<video src="${url}" controls playsinline preload="metadata"></video>`
          : type.startsWith('image/') ? `<div class="att-photo" data-photo="${id}"></div>` : '';
        return `
          <article class="att-item">
            ${media}
            <div class="att-meta">
              <span class="att-name"><strong>${esc(name)}</strong><small class="muted">${size ? fmtSize(size) : ''}</small></span>
              ${url && modelFormat(name) ? `<button type="button" class="btn btn-sm" data-model3d="${id}">${icon('cube', 16)} Ver en 3D</button>` : ''}
              ${url && !modelFormat(name) && !type.startsWith('image/') && !type.startsWith('video/') ? `<a class="btn btn-sm" href="${url}" target="_blank" rel="noopener">Abrir</a>` : ''}
            </div>
          </article>`;
      }).join('')}</div>`;
    body.querySelectorAll('[data-photo]').forEach((box) => mountAnnotatedPhoto(box, ctx, box.dataset.photo, { zoomable: true }));
    body.querySelectorAll('[data-model3d]').forEach((b) =>
      b.addEventListener('click', () => {
        const f = files.find((x) => x.id === b.dataset.model3d);
        if (!f?.meta?.blob) return;
        close();
        openModelViewer({ blob: f.meta.blob, name: f.meta.name });
      })
    );
  } else if (p.kind === 'link') {
    const thumb = p.target ? await fileUrl(p.target.thumbId || p.target.fileId) : null;
    body.innerHTML = `
      <p>Enlace del plano <strong>${esc(p.sheetName)}</strong> a ${p.model ? `el modelo 3D <strong>${esc(p.model.name)}</strong>` : `<strong>${esc(p.target?.name || 'un plano que ya no existe')}</strong>`}.</p>
      ${thumb ? `<img class="tp-link-thumb" src="${thumb}" alt="" />` : ''}`;
  } else if (p.kind === 'model') {
    const m = p.model;
    const thumb = m.thumbId ? await fileUrl(m.thumbId) : null;
    body.innerHTML = `
      ${thumb ? `<img class="tp-link-thumb" src="${thumb}" alt="" />` : `<div class="tp-model-ico">${icon('cube', 48)}</div>`}
      <p class="muted small">${esc((m.format || '').toUpperCase())}${m.size ? ` · ${fmtSize(m.size)}` : ''}${m.pack ? ' comprimido' : ''}</p>
      <button type="button" class="btn btn-primary" data-open3d>${icon('cube', 16)} Ver el modelo en 3D</button>`;
    body.querySelector('[data-open3d]').addEventListener('click', () => {
      close(); // el visor 3D va por debajo de los diálogos
      openModelViewer({ model: m, canEdit: false });
    });
  }
  return { close };
}
