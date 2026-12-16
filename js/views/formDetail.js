import { db, fileUrl, saveFile, deleteFile, createTask, todayISO } from '../core/db.js';
import { esc, toast, confirmDialog, choosePhotos, modal, userName, fmtDateTime, download, fileSafe, progressToast } from '../core/ui.js';
import { canEdit, isAdmin } from '../core/sync.js';
import { savePhotos } from '../media/media.js';
import { CHECK_RESULTS, checkSummary, missingRequired, printForm, KIND_LABEL } from '../project/forms.js';
import { captureSignature } from '../media/signature.js';
import { mountAnnotatedPhoto, openPhotoAnnotator, deletePhotoMarkups, mediaList, mediaThumb } from '../media/photoannotate.js';
import { openTaskDrawer } from './taskDetail.js';

export async function renderFormDetail(view, ctx, formId) {
  ctx.onTaskChanged = null;
  const pid = ctx.project.id;
  const form = await db.get('forms', formId);
  if (!form) {
    view.innerHTML = `<div class="empty"><h2>Parte no encontrado</h2><a class="btn" href="#/p/${pid}/forms">Volver a partes</a></div>`;
    return;
  }
  const editable = canEdit(pid) && form.status !== 'closed';
  const media = await mediaList(form.photoIds);
  const signUrl = form.signature?.fileId ? await fileUrl(form.signature.fileId) : '';
  // Protocolos de Excel (nº 213): firmas dentro del formato y descarga del Excel lleno
  const allFields = form.template.sections.flatMap((x) => x.fields);
  const signFields = allFields.filter((x) => x.type === 'sign');
  const signUrls = Object.fromEntries(await Promise.all(signFields.filter((x) => form.values[x.id]?.fileId).map(async (x) => [x.id, await fileUrl(form.values[x.id].fileId)])));
  const isExcel = !!form.template.source;
  const s = checkSummary(form);
  const taskNum = (id) => ctx.tasks.find((t) => t.id === id)?.number;

  const fieldHTML = (fd) => {
    const v = form.values[fd.id];
    const req = fd.required ? ' <span class="req" title="Obligatorio">*</span>' : '';
    const name = `data-field="${esc(fd.id)}"`;
    switch (fd.type) {
      case 'textarea':
        return `<label class="field"><span>${esc(fd.label)}${req}</span><textarea ${name} rows="3">${esc(v || '')}</textarea></label>`;
      case 'number':
        return `<label class="field"><span>${esc(fd.label)}${req}</span><input ${name} type="number" inputmode="decimal" step="any" value="${esc(v ?? '')}" /></label>`;
      case 'date':
        return `<label class="field"><span>${esc(fd.label)}${req}</span><input ${name} type="date" value="${esc(v || '')}" /></label>`;
      case 'select':
        return `<label class="field"><span>${esc(fd.label)}${req}</span><select ${name}><option value="">—</option>${(fd.options || []).map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
      case 'yesno':
        return `<div class="field"><span>${esc(fd.label)}${req}</span><div class="seg-choice" role="group">
          <button type="button" data-yesno="${esc(fd.id)}" data-val="true" class="${v === true ? 'on' : ''}">Sí</button>
          <button type="button" data-yesno="${esc(fd.id)}" data-val="false" class="${v === false ? 'on' : ''}">No</button></div></div>`;
      case 'check': {
        const r = v?.result;
        const tid = v?.taskId;
        return `<div class="check-item ${r ? `is-${r}` : ''}">
          <div class="check-label">${esc(fd.label)}${req}</div>
          <div class="check-btns" role="group" aria-label="${esc(fd.label)}">
            ${CHECK_RESULTS.map((c) => `<button type="button" class="check-btn ${r === c.id ? 'on' : ''}" style="--c:${c.color}" data-check="${esc(fd.id)}" data-res="${c.id}" aria-pressed="${r === c.id}">${c.short} <span>${c.n}</span></button>`).join('')}
          </div>
          ${r === 'nc' || v?.note ? `<textarea class="check-note" data-note="${esc(fd.id)}" rows="2" placeholder="Describe el problema o la observación...">${esc(v?.note || '')}</textarea>` : ''}
          ${r === 'nc' ? (tid ? `<button type="button" class="link small" data-opentask="${esc(tid)}">Ver tarea #${taskNum(tid) ?? ''}</button>` : `<button type="button" class="btn btn-sm write-form" data-mktask="${esc(fd.id)}">＋ Crear tarea</button>`) : ''}
        </div>`;
      }
      case 'crew': {
        const rows = Array.isArray(v) && v.length ? v : [{ company: '', trade: '', workers: '', hours: '' }];
        const total = rows.reduce((n, x) => n + (Number(x.workers) || 0), 0);
        return `<div class="field"><span>${esc(fd.label)}${req}</span>
          <div class="crew">
            ${rows.map((x, i) => `
              <div class="crew-row" data-crew="${esc(fd.id)}" data-row="${i}">
                <label class="crew-cell"><small>Empresa</small><input data-k="company" placeholder="Empresa" value="${esc(x.company)}" /></label>
                <label class="crew-cell"><small>Oficio</small><input data-k="trade" placeholder="Oficio" value="${esc(x.trade)}" /></label>
                <label class="crew-cell"><small>Nº trabajadores</small><input data-k="workers" type="number" inputmode="numeric" min="0" placeholder="Nº" value="${esc(x.workers)}" /></label>
                <label class="crew-cell"><small>Horas</small><input data-k="hours" type="number" inputmode="decimal" min="0" step="any" placeholder="Horas" value="${esc(x.hours)}" /></label>
                <button type="button" class="icon-btn icon-btn-sm write-form" data-crewdel="${esc(fd.id)}" data-row="${i}" aria-label="Quitar fila">✕</button>
              </div>`).join('')}
            <div class="crew-foot"><button type="button" class="btn btn-sm write-form" data-crewadd="${esc(fd.id)}">＋ Añadir empresa</button><span class="muted small">Total: <strong>${total}</strong> trabajadores</span></div>
          </div></div>`;
      }
      case 'grid': {
        const cols = fd.x?.cols || [];
        const rows = fd.x?.rows || [];
        return `<div class="field"><span>${esc(fd.label)}${req}</span>
          <div class="xl-grid-wrap"><table class="xl-grid">
            <thead><tr><th>#</th>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
            <tbody>${rows.map((_, ri) => `<tr><th>${ri + 1}</th>${cols.map((c, ci) => `<td><input data-grid="${esc(fd.id)}" data-r="${ri}" data-c="${ci}" aria-label="${esc(c)} fila ${ri + 1}" value="${esc(v?.[ri]?.[ci] ?? '')}" /></td>`).join('')}</tr>`).join('')}</tbody>
          </table></div></div>`;
      }
      case 'sign':
        return `<div class="field xl-sign"><span>${esc(fd.label)}${req}</span>
          ${v?.fileId ? `<div class="sign-view"><img src="${signUrls[fd.id] || ''}" alt="Firma" /><div><strong>${esc(v.name || '')}</strong><br><span class="muted small">${esc(fmtDateTime(v.at))}</span></div></div>` : ''}
          <button type="button" class="btn btn-sm write-form" data-sign="${esc(fd.id)}">✍ ${v?.fileId ? 'Volver a firmar' : 'Firmar'}</button></div>`;
      default:
        return `<label class="field"><span>${esc(fd.label)}${req}</span><input ${name} value="${esc(v || '')}"${fd.default ? ` placeholder="${esc(fd.default)}"` : ''} /></label>`;
    }
  };

  view.innerHTML = `
    <div class="form-detail ${editable ? '' : 'form-locked'}">
      <a href="#/p/${pid}/forms" class="muted small">← Partes</a>
      <div class="page-head form-head">
        <div>
          <span class="form-kind kind-${esc(form.template.kind)}">${esc(KIND_LABEL[form.template.kind] || 'Parte')}</span>
          <h1>#${form.number} · ${esc(form.title)}</h1>
          <p class="muted small">${esc(form.author || '')} · creado ${esc(fmtDateTime(form.createdAt))} <span class="save-state" id="save-state"></span></p>
        </div>
        <span class="pill ${form.status === 'closed' ? 'pill-closed' : 'pill-draft'}">${form.status === 'closed' ? 'Cerrado' : 'Borrador'}</span>
      </div>
      ${form.status === 'closed' ? `<div class="readonly-banner form-banner">Parte cerrado${form.closedAt ? ` el ${esc(fmtDateTime(form.closedAt))}` : ''}. ${canEdit(pid) ? 'Para modificarlo, reábrelo.' : ''}</div>` : ''}
      <fieldset class="plain" ${editable ? '' : 'disabled'}>
        <section class="card form-section">
          <div class="row2">
            <label class="field"><span>Título</span><input data-meta="title" value="${esc(form.title)}" /></label>
            <label class="field"><span>Fecha</span><input data-meta="date" type="date" value="${esc(form.date)}" /></label>
          </div>
          ${s.total ? `<div class="check-summary"><span class="ok">✓ ${s.ok} conformes</span><span class="nc">✗ ${s.nc} no conformes</span><span>${s.na} no aplica</span>${s.pending ? `<span class="muted">${s.pending} sin revisar</span>` : ''}</div>` : ''}
        </section>
        ${form.template.sections.map((sec) => `
          <section class="card form-section">
            <h3>${esc(sec.title)}</h3>
            ${sec.fields.map(fieldHTML).join('')}
          </section>`).join('')}
        <section class="card form-section">
          <h3>Fotos y vídeos <span class="muted small">${form.photoIds.length || ''}</span></h3>
          <div class="photos">
            ${media.map((m, i) => `<div class="photo${m.video ? ' is-video' : ''}">${mediaThumb(m, `data-fphoto="${i}"`, `${m.video ? 'Vídeo' : 'Foto'} ${i + 1}`)}${editable ? `<button type="button" class="photo-del" data-fdel="${esc(form.photoIds[i])}" aria-label="Eliminar">✕</button>` : ''}</div>`).join('')}
            ${editable ? '<button type="button" class="photo-add" id="f-photo">＋<small>Foto o vídeo</small></button>' : ''}
          </div>
        </section>
      </fieldset>
      ${signFields.length ? '' : `<section class="card form-section">
        <h3>Firma</h3>
        ${form.signature ? `<div class="sign-view"><img src="${signUrl}" alt="Firma" /><div><strong>${esc(form.signature.name)}</strong><br><span class="muted small">${esc(fmtDateTime(form.signature.at))}</span></div></div>` : '<p class="muted small">Sin firmar.</p>'}
        ${editable ? `<button type="button" class="btn" id="f-sign">✍ ${form.signature ? 'Volver a firmar' : 'Firmar'}</button>` : ''}
      </section>`}
      <div class="form-actions">
        ${isExcel ? '<button type="button" class="btn btn-primary" id="f-xlsx">⬇ Descargar Excel</button>' : ''}
        <button type="button" class="btn" id="f-print">🖨 Imprimir / PDF</button>
        ${canEdit(pid) && form.status !== 'closed' ? '<button type="button" class="btn btn-primary" id="f-close">Cerrar parte</button>' : ''}
        ${canEdit(pid) && form.status === 'closed' ? '<button type="button" class="btn" id="f-reopen">Reabrir</button>' : ''}
        ${(form.status !== 'closed' && canEdit(pid)) || isAdmin(pid) ? '<button type="button" class="btn btn-danger" id="f-delete">Eliminar</button>' : ''}
      </div>
    </div>`;

  // ---------- Guardado automático ----------
  const saveState = view.querySelector('#save-state');
  let pending = null;
  const save = async (rerender = false) => {
    form.updatedAt = Date.now();
    await db.put('forms', form);
    saveState.textContent = '· Guardado';
    if (rerender) renderFormDetail(view, ctx, formId);
  };
  const saveSoon = () => {
    saveState.textContent = '· Guardando...';
    clearTimeout(pending);
    pending = setTimeout(save, 600);
  };

  view.querySelectorAll('[data-meta]').forEach((el) => el.addEventListener('input', () => { form[el.dataset.meta] = el.value; saveSoon(); }));
  view.querySelectorAll('[data-field]').forEach((el) =>
    el.addEventListener(el.tagName === 'SELECT' || el.type === 'date' ? 'change' : 'input', () => {
      form.values[el.dataset.field] = el.type === 'number' ? (el.value === '' ? '' : Number(el.value)) : el.value;
      saveSoon();
    })
  );
  view.querySelectorAll('[data-yesno]').forEach((b) =>
    (b.onclick = () => {
      const val = b.dataset.val === 'true';
      form.values[b.dataset.yesno] = form.values[b.dataset.yesno] === val ? null : val;
      save(true);
    })
  );
  view.querySelectorAll('[data-check]').forEach((b) =>
    (b.onclick = () => {
      const id = b.dataset.check;
      const cur = form.values[id] || {};
      form.values[id] = { ...cur, result: cur.result === b.dataset.res ? null : b.dataset.res };
      save(true);
    })
  );
  view.querySelectorAll('[data-note]').forEach((t) =>
    t.addEventListener('input', () => {
      form.values[t.dataset.note] = { ...(form.values[t.dataset.note] || {}), note: t.value };
      saveSoon();
    })
  );
  // Tabla de personal
  const crewRows = (id) => (Array.isArray(form.values[id]) && form.values[id].length ? form.values[id] : [{ company: '', trade: '', workers: '', hours: '' }]);
  view.querySelectorAll('.crew-row input').forEach((inp) =>
    inp.addEventListener('input', () => {
      const row = inp.closest('.crew-row');
      const rows = crewRows(row.dataset.crew);
      rows[Number(row.dataset.row)][inp.dataset.k] = inp.value;
      form.values[row.dataset.crew] = rows;
      const total = rows.reduce((n, x) => n + (Number(x.workers) || 0), 0);
      row.closest('.crew').querySelector('.crew-foot strong').textContent = total;
      saveSoon();
    })
  );
  view.querySelectorAll('[data-crewadd]').forEach((b) =>
    (b.onclick = () => {
      form.values[b.dataset.crewadd] = [...crewRows(b.dataset.crewadd), { company: '', trade: '', workers: '', hours: '' }];
      save(true);
    })
  );
  view.querySelectorAll('[data-crewdel]').forEach((b) =>
    (b.onclick = () => {
      const rows = crewRows(b.dataset.crewdel);
      rows.splice(Number(b.dataset.row), 1);
      form.values[b.dataset.crewdel] = rows;
      save(true);
    })
  );

  // Tabla de un formato de Excel
  view.querySelectorAll('[data-grid]').forEach((inp) =>
    inp.addEventListener('input', () => {
      const id = inp.dataset.grid;
      const rows = Array.isArray(form.values[id]) ? form.values[id] : [];
      const r = Number(inp.dataset.r);
      rows[r] = Array.isArray(rows[r]) ? rows[r] : [];
      rows[r][Number(inp.dataset.c)] = inp.value;
      form.values[id] = Array.from(rows, (x) => x || []);
      saveSoon();
    })
  );
  // Firmas dentro del formato
  view.querySelectorAll('[data-sign]').forEach((b) =>
    (b.onclick = async () => {
      const id = b.dataset.sign;
      const old = form.values[id];
      const sig = await captureSignature({ defaultName: old?.name || userName() });
      if (!sig) return;
      if (old?.fileId) await deleteFile(old.fileId);
      form.values[id] = { fileId: await saveFile(pid, sig.blob, 'firma.png'), name: sig.name, at: Date.now() };
      // El nombre y la fecha de esa misma persona (p. ej. «Supervisor · Nombre»), si están vacíos, se llenan solos
      const who = allFields.find((x) => x.id === id).label.replace(/(^|\s·\s)firma.*$/i, '');
      for (const x of allFields) {
        const cut = x.label.lastIndexOf(' · ');
        const base = cut < 0 ? '' : x.label.slice(0, cut);
        const last = x.label.slice(cut < 0 ? 0 : cut + 3);
        if (base !== who || form.values[x.id]) continue;
        if (/^nombre/i.test(last) && x.type === 'text') form.values[x.id] = sig.name;
        if (/^fecha/i.test(last) && x.type === 'date') form.values[x.id] = todayISO();
      }
      await save(true);
      toast('Firma guardada');
    })
  );
  view.querySelector('#f-xlsx')?.addEventListener('click', async () => {
    clearTimeout(pending);
    await save();
    const job = progressToast('Preparando el Excel', form.title);
    try {
      const { buildFilledExcel } = await import('../project/excelfill.js');
      const blob = await buildFilledExcel(form);
      download(`${fileSafe(form.title) || 'Protocolo'}_${form.number}.xlsx`, blob);
      job.done('Excel descargado con los datos del protocolo');
    } catch (e) {
      job.fail(e.message || String(e), 'No se pudo crear el Excel');
    }
  });

  // ---------- No conformidad → tarea ----------
  view.querySelectorAll('[data-mktask]').forEach((b) =>
    (b.onclick = async () => {
      const id = b.dataset.mktask;
      const fd = form.template.sections.flatMap((x) => x.fields).find((x) => x.id === id);
      const v = form.values[id] || {};
      // Zona: el primer campo de texto corto del parte (p. ej. «Zona / unidad inspeccionada»)
      const zoneField = form.template.sections.flatMap((x) => x.fields).find((x) => x.type === 'text');
      const zone = (zoneField && form.values[zoneField.id]) || '';
      const task = await createTask(ctx.project, {
        title: `No conformidad: ${fd.label}`,
        status: 'p1',
        description: `${v.note || ''}\n\nDetectado en ${form.title} nº ${form.number} (${form.date})${zone ? ` · ${zone}` : ''}.`.trim(),
      }, userName());
      form.values[id] = { ...v, taskId: task.id };
      form.linkedTaskIds = [...new Set([...(form.linkedTaskIds || []), task.id])];
      await save();
      toast(`Tarea #${task.number} creada`);
      await ctx.reload();
      renderFormDetail(view, ctx, formId);
      openTaskDrawer(ctx, task.id);
    })
  );
  view.querySelectorAll('[data-opentask]').forEach((b) => (b.onclick = () => openTaskDrawer(ctx, b.dataset.opentask)));

  // ---------- Fotos ----------
  view.querySelector('#f-photo')?.addEventListener('click', async () => {
    const files = await choosePhotos({ title: `Fotos y vídeos del parte nº ${form.number}`, video: true });
    if (!files.length) return;
    const ids = await savePhotos(pid, files);
    if (!ids.length) return toast('No se pudo leer ningún archivo', 'error');
    form.photoIds.push(...ids);
    await save(true);
    toast(ids.length > 1 ? `${ids.length} fotos o vídeos añadidos` : 'Foto o vídeo añadido');
  });
  view.querySelectorAll('[data-fphoto]').forEach((img) =>
    (img.onclick = () => {
      const fileId = form.photoIds[Number(img.dataset.fphoto)];
      const isVid = img.tagName === 'VIDEO';
      const show = () => {
        const { el, close } = modal({
          title: `${isVid ? 'Vídeo' : 'Foto'} ${Number(img.dataset.fphoto) + 1} · Parte nº ${form.number}`,
          full: true,
          body: `<div class="pv"><div class="pv-stage"><div class="pv-photo" id="fp-photo"></div></div>
            ${editable && !isVid ? '<div class="pv-info"><div class="pv-actions"><button type="button" class="btn btn-primary" id="fp-annotate">✎ Anotar foto</button></div></div>' : ''}</div>`,
        });
        mountAnnotatedPhoto(el.querySelector('#fp-photo'), ctx, fileId, { zoomable: true });
        el.querySelector('#fp-annotate')?.addEventListener('click', async () => {
          await openPhotoAnnotator(ctx, fileId);
          close();
          show();
        });
      };
      show();
    })
  );
  view.querySelectorAll('[data-fdel]').forEach((b) =>
    (b.onclick = async () => {
      if (!(await confirmDialog('¿Eliminar esta foto o vídeo del parte?'))) return;
      form.photoIds = form.photoIds.filter((x) => x !== b.dataset.fdel);
      await deleteFile(b.dataset.fdel);
      await deletePhotoMarkups(pid, b.dataset.fdel);
      await save(true);
    })
  );

  // ---------- Firma, cierre, impresión ----------
  view.querySelector('#f-sign')?.addEventListener('click', async () => {
    const sig = await captureSignature({ defaultName: form.signature?.name || userName() });
    if (!sig) return;
    if (form.signature?.fileId) await deleteFile(form.signature.fileId);
    form.signature = { fileId: await saveFile(pid, sig.blob, 'firma.png'), name: sig.name, at: Date.now() };
    await save(true);
    toast('Firma guardada');
  });
  view.querySelector('#f-close')?.addEventListener('click', async () => {
    const missing = missingRequired(form);
    if (missing.length) return toast(`Faltan campos obligatorios: ${missing.join(', ')}`, 'error');
    if (!form.signature && !signFields.some((x) => form.values[x.id]?.fileId) && !(await confirmDialog('El parte no está firmado. ¿Cerrarlo igualmente?', { okLabel: 'Cerrar sin firma', danger: false }))) return;
    form.status = 'closed';
    form.closedAt = Date.now();
    await save(true);
    toast('Parte cerrado');
  });
  view.querySelector('#f-reopen')?.addEventListener('click', async () => {
    form.status = 'draft';
    form.closedAt = null;
    await save(true);
    toast('Parte reabierto');
  });
  view.querySelector('#f-print').addEventListener('click', async () => {
    const ok = await printForm(form, ctx.project, ctx.members);
    if (!ok) toast('Permite las ventanas emergentes para imprimir el parte', 'error');
  });
  view.querySelector('#f-delete')?.addEventListener('click', async () => {
    if (!(await confirmDialog(`¿Eliminar el parte nº ${form.number}? No se puede deshacer.`))) return;
    for (const id of form.photoIds) {
      await deleteFile(id);
      await deletePhotoMarkups(pid, id);
    }
    if (form.signature?.fileId) await deleteFile(form.signature.fileId);
    for (const fd of signFields) if (form.values[fd.id]?.fileId) await deleteFile(form.values[fd.id].fileId);
    await db.del('forms', form.id);
    toast('Parte eliminado');
    location.hash = `#/p/${pid}/forms`;
  });
}
