// Acciones de un proyecto desde su tarjeta del inicio (nº 116): menú ⋮ con Ajustes, copia de seguridad del proyecto (.zip)
// y eliminar. Un proyecto eliminado NO va a la papelera: se borra para siempre (por eso se ofrece la copia antes).
import { db, deleteProject, todayISO } from '../core/db.js';
import { esc, modal, toast, progressToast, fmtSize } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { session, isAdmin, isOwner } from '../core/sync.js';
import { buildBackupZip } from '../backup/devicebackup.js';
import { logError } from '../core/errors.js';

const ascii = (s) => String(s || 'proyecto').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'proyecto';
const day = todayISO;

/** Cuánto ocupa y qué contiene un proyecto. */
async function projectStats(pid, project = null) {
  const [sheets, tasks, files, forms, models] = await Promise.all(['sheets', 'tasks', 'files', 'forms', 'models'].map((s) => db.byProject(s, pid)));
  // Las imágenes de los planos, miniaturas y logos no cuentan como fotos
  const nonPhotos = new Set(sheets.flatMap((s) => [s, ...(s.versions || [])].flatMap((v) => [v.fileId, v.thumbId, v.pdfFileId])).concat(models.map((m) => m.thumbId), [project?.logoCompanyId, project?.logoClientId].filter(Boolean)));
  return {
    sheets: sheets.filter((s) => !s.trashedAt).length, tasks: tasks.filter((t) => !t.trashedAt).length, forms: forms.length, models: models.filter((m) => !m.trashedAt).length,
    photos: files.filter((f) => /^(image|video)\//.test(f.type || '') && !nonPhotos.has(f.id)).length,
    bytes: files.reduce((a, f) => a + (f.size || f.blob?.size || 0), 0),
  };
}

/** Descarga la copia de seguridad (.zip) de un solo proyecto. Se restaura desde el inicio (importar) o ⚙ › Copia de seguridad. */
export async function downloadProjectBackup(project) {
  const pt = progressToast('Copia del proyecto', `Preparando «${project.name}»...`);
  try {
    const zip = await buildBackupZip((msg, f) => pt.update(msg, f), { projectId: project.id });
    const name = `PlanMark-${ascii(project.code || project.name)}-${day()}.zip`;
    const url = URL.createObjectURL(zip);
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    pt.done(`${name} · ${fmtSize(zip.size)} en Descargas`, 'Copia descargada');
    return true;
  } catch (err) {
    logError('Copia del proyecto')(err);
    pt.fail(err.message || 'No se pudo crear la copia');
    return false;
  }
}

/** Ventana para eliminar un proyecto para siempre, con la opción de descargar antes su copia. */
export async function deleteProjectDialog(project, { onDeleted } = {}) {
  const st = await projectStats(project.id, project);
  const server = session.mode === 'server';
  const parts = [`${st.sheets} plano${st.sheets === 1 ? '' : 's'}`, `${st.tasks} tarea${st.tasks === 1 ? '' : 's'}`, st.photos ? `${st.photos} fotos y vídeos` : '', st.forms ? `${st.forms} parte${st.forms === 1 ? '' : 's'}` : '', st.models ? `${st.models} modelo${st.models === 1 ? '' : 's'} 3D` : ''].filter(Boolean);
  let saved = false;
  const { el, close } = modal({
    title: 'Eliminar proyecto',
    sheet: true,
    body: `
      <div class="pdel">
        <p><strong>${esc(project.name)}</strong></p>
        <div class="pdel-warn">${icon('alert', 20)}<div>
          <strong>No va a la papelera: se borra para siempre.</strong>
          <span>Se eliminan ${esc(parts.join(', '))}${server ? ' para todas las personas del proyecto' : ''}. Así liberas ${esc(fmtSize(st.bytes))} en este teléfono.</span>
        </div></div>
        <p class="muted small">Antes de borrarlo puedes descargar su <strong>copia de seguridad</strong> (.zip). Si algún día la necesitas, la cargas con el botón
          ⤓ de «Proyectos» o en ⚙ › Copia de seguridad y el proyecto vuelve completo.</p>
        <button type="button" class="btn btn-block" data-pd="backup">${icon('download', 18)} Descargar la copia de este proyecto</button>
        <p class="muted small pdel-saved" hidden>✓ Copia descargada. Ya puedes eliminarlo con tranquilidad.</p>
        <label class="check pdel-confirm"><input type="checkbox" data-pd="sure" /> Entiendo que se borrará para siempre</label>
        <div class="row-gap pdel-actions">
          <button type="button" class="btn" data-close>Cancelar</button>
          <button type="button" class="btn btn-danger" data-pd="delete" disabled>${icon('trash', 18)} Eliminar definitivamente</button>
        </div>
      </div>`,
  });
  const del = el.querySelector('[data-pd=delete]');
  el.querySelector('[data-pd=sure]').addEventListener('change', (e) => (del.disabled = !e.target.checked));
  el.querySelector('[data-pd=backup]').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      saved = await downloadProjectBackup(project);
      el.querySelector('.pdel-saved').hidden = !saved;
    } finally {
      btn.disabled = false;
    }
  });
  del.addEventListener('click', async () => {
    del.disabled = true;
    try {
      await deleteProject(project.id);
      close();
      toast(`«${project.name}» eliminado definitivamente${saved ? ' (tienes su copia en Descargas)' : ''}`, 'ok', { title: 'Proyecto eliminado' });
      onDeleted?.();
    } catch (err) {
      del.disabled = false;
      logError('Eliminar proyecto')(err);
    }
  });
}

/** Menú ⋮ de la tarjeta de un proyecto. */
export function projectMenu(project, { onDeleted } = {}) {
  const team = session.mode === 'server'; // con servidor se invita a trabajar en el mismo proyecto, no se envía una copia (nº 251)
  const items = [
    ...(team && isAdmin(project.id) ? [{ id: 'invite', icon: 'team', label: 'Invitar al proyecto' }] : []),
    ...(team ? [] : [{ id: 'share', icon: 'team', label: 'Compartir proyecto (enlace o QR)' }]),
    { id: 'settings', icon: 'settings', label: 'Ajustes del proyecto' },
    { id: 'backup', icon: 'download', label: 'Descargar copia de seguridad (.zip)' },
    ...(isOwner(project.id) ? [{ id: 'delete', icon: 'trash', label: 'Eliminar proyecto', danger: true }] : []),
  ];
  const { el, close } = modal({
    title: project.name,
    sheet: true,
    body: `<div class="action-list">${items.map((it) => `<button type="button" class="action-item ${it.danger ? 'text-danger' : ''}" data-pm="${it.id}">${icon(it.icon)}<span>${esc(it.label)}</span></button>`).join('')}</div>`,
  });
  el.querySelectorAll('[data-pm]').forEach((b) =>
    b.addEventListener('click', () => {
      close();
      const act = b.dataset.pm;
      if (act === 'share') setTimeout(() => import('../backup/shareproject.js').then((m) => m.shareProjectDialog(project)), 200);
      else if (act === 'invite') setTimeout(() => import('./invites.js').then((m) => m.inviteDialog(project)), 200);
      else if (act === 'settings') location.hash = `#/p/${project.id}/settings`;
      else if (act === 'backup') downloadProjectBackup(project);
      else if (act === 'delete') setTimeout(() => deleteProjectDialog(project, { onDeleted }), 200);
    })
  );
}
