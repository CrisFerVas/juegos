import { db, exportProject, todayISO, saveFile, deleteFile, fileUrl } from '../core/db.js';
import { esc, toast, download } from '../core/ui.js';
import { session, isAdmin, isOwner } from '../core/sync.js';
import { mountScaleCard } from './scaledialogs.js';
import {
  remindersSupported, permission, getReminderSettings, saveReminderSettings, enableReminders, testReminder, reminderPlan, slotsFor, fmtMin,
} from '../project/reminders.js';

export function renderSettings(view, ctx) {
  ctx.onTaskChanged = null;
  const p = ctx.project;
  const admin = isAdmin(p.id);
  const server = session.mode === 'server';
  const lock = admin ? '' : 'disabled';
  const adminNote = admin ? '' : '<p class="muted small">Solo los administradores pueden cambiar esto.</p>';
  view.innerHTML = `
    <div class="page-head"><div><h1 class="sec-title">Ajustes</h1><p class="muted">Datos del proyecto, escala de los planos, categorías y exportación.</p></div></div>

    <div class="grid settings-grid">
      <form class="card" id="project-form">
        <h3>Datos del proyecto</h3>
        ${adminNote}
        <fieldset class="plain" ${lock}>
        <label class="field"><span>Nombre *</span><input name="name" required value="${esc(p.name)}" /></label>
        <div class="row2">
          <label class="field"><span>Código</span><input name="code" value="${esc(p.code)}" /></label>
          <label class="field"><span>Cliente</span><input name="client" value="${esc(p.client)}" /></label>
        </div>
        <label class="field"><span>Dirección</span><input name="address" value="${esc(p.address)}" /></label>
        <button class="btn btn-primary">Guardar</button>
        </fieldset>
      </form>

      <section class="card" id="logos-card">
        <h3>Logos para informes y partes</h3>
        <p class="muted small">Aparecen en la cabecera del informe fotográfico (PDF y Word) y al imprimir partes diarios o inspecciones.</p>
        ${adminNote}
        <fieldset class="plain" ${lock}>
          <div class="logo-slots" id="logo-slots"></div>
        </fieldset>
      </section>

      <section class="card" id="scale-card"></section>

      <form class="card" id="cat-form">
        <h3>Categorías de tareas</h3>
        <p class="muted small">Una por línea. Se usan para clasificar tareas (oficios, especialidades...).</p>
        ${adminNote}
        <fieldset class="plain" ${lock}>
        <textarea name="categories" rows="8" aria-label="Categorías, una por línea">${esc(p.categories.join('\n'))}</textarea>
        <button class="btn btn-primary">Guardar categorías</button>
        </fieldset>
      </form>

      <section class="card app-config-link">
        <h3>Configuración de la app</h3>
        <p class="muted small">Tu nombre, fotos y cámara, avisos de tareas, copia de seguridad, tutoriales, comentarios, almacenamiento y restablecer.
          Es la misma para todos tus proyectos.</p>
        <a class="btn btn-primary" href="#/config">Abrir configuración</a>
      </section>

      <section class="card">
        <h3>Copia de seguridad de este proyecto</h3>
        <p class="muted small">Un archivo .zip con todo el proyecto (planos, tareas, fotos, vídeos, partes y modelos). Se carga con el botón ⤓ de
          «Proyectos» o en ⚙ › Copia de seguridad, y el proyecto vuelve completo.</p>
        <button class="btn btn-primary" id="backup-zip">⇩ Descargar copia (.zip)</button>
        <button class="btn" id="export">⇩ Exportar (.json)</button>
        ${isOwner(p.id) ? `
        <hr />
        <h3 class="text-danger">Zona peligrosa</h3>
        <p class="muted small">${server ? 'Se eliminará para todas las personas con acceso.' : ''}</p>
        <button class="btn btn-danger" id="delete">Eliminar proyecto</button>` : ''}
      </section>
    </div>`;

  mountScaleCard(view.querySelector('#scale-card'), ctx);
  mountLogosCard(view.querySelector('#logo-slots'), ctx, admin);
  view.querySelector('#project-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    if (!v.name.trim()) return toast('El nombre es obligatorio', 'error');
    Object.assign(ctx.project, { name: v.name.trim(), code: v.code.trim(), client: v.client.trim(), address: v.address.trim(), updatedAt: Date.now() });
    await db.put('projects', ctx.project);
    toast('Proyecto actualizado');
    ctx.rerender();
  });
  view.querySelector('#cat-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const cats = [...new Set(e.target.categories.value.split('\n').map((s) => s.trim()).filter(Boolean))];
    if (!cats.length) return toast('Añade al menos una categoría', 'error');
    ctx.project.categories = cats; // `ctx.project`, no `p`: cambia al guardar la escala general
    await db.put('projects', ctx.project);
    toast('Categorías guardadas');
  });
  view.querySelector('#export').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Exportando...';
    try {
      const data = await exportProject(p.id);
      const name = p.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-');
      download(`obraplan-${name}-${todayISO()}.json`, JSON.stringify(data), 'application/json');
      toast('Proyecto exportado');
    } finally {
      btn.disabled = false;
      btn.textContent = '⇩ Exportar (.json)';
    }
  });
  view.querySelector('#backup-zip').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const { downloadProjectBackup } = await import('../project/projectactions.js');
      await downloadProjectBackup(p);
    } finally {
      btn.disabled = false;
    }
  });
  view.querySelector('#delete')?.addEventListener('click', async () => {
    const { deleteProjectDialog } = await import('../project/projectactions.js');
    deleteProjectDialog(p, { onDeleted: () => (location.hash = '#/') });
  });
}

const LOGO_SLOTS = [
  { id: 'company', key: 'logoCompanyId', label: 'Logo de empresa', fileName: 'logo-empresa' },
  { id: 'client', key: 'logoClientId', label: 'Logo de cliente', fileName: 'logo-cliente' },
];

/** (nº 281) Subir o quitar el logo de empresa y el del cliente para informes y partes. */
function mountLogosCard(box, ctx, admin) {
  if (!box) return;
  const paint = async () => {
    const urls = await Promise.all(LOGO_SLOTS.map((s) => (ctx.project[s.key] ? fileUrl(ctx.project[s.key]).catch(() => '') : '')));
    if (!box.isConnected) return;
    box.innerHTML = LOGO_SLOTS.map((s, i) => `
      <div class="logo-slot" data-logo-slot="${s.id}">
        <span class="logo-slot-label">${s.label}</span>
        <div class="logo-preview">${urls[i] ? `<img src="${urls[i]}" alt="${s.label}" />` : '<span class="muted small">Sin logo</span>'}</div>
        <div class="logo-slot-actions">
          <input type="file" accept="image/png,image/jpeg,image/webp" hidden data-logo-file="${s.id}" />
          <button type="button" class="btn btn-sm" data-logo-pick="${s.id}" ${admin ? '' : 'disabled'}>${urls[i] ? 'Cambiar' : 'Subir'}</button>
          ${urls[i] ? `<button type="button" class="btn btn-sm" data-logo-del="${s.id}" ${admin ? '' : 'disabled'}>Quitar</button>` : ''}
        </div>
      </div>`).join('');
    if (!admin) return;
    for (const s of LOGO_SLOTS) {
      const input = box.querySelector(`[data-logo-file="${s.id}"]`);
      box.querySelector(`[data-logo-pick="${s.id}"]`)?.addEventListener('click', () => input?.click());
      input?.addEventListener('change', async () => {
        const file = input.files?.[0];
        if (!file) return;
        if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return toast('Elige una imagen (PNG, JPG o WebP)', 'error');
        const ext = file.type.split('/')[1].replace('jpeg', 'jpg');
        const prev = ctx.project[s.key];
        const id = await saveFile(ctx.project.id, file, `${s.fileName}.${ext}`);
        ctx.project[s.key] = id;
        ctx.project.updatedAt = Date.now();
        await db.put('projects', ctx.project);
        if (prev && prev !== id) await deleteFile(prev).catch(() => {});
        toast(`${s.label} guardado`);
        paint();
      });
      box.querySelector(`[data-logo-del="${s.id}"]`)?.addEventListener('click', async () => {
        const prev = ctx.project[s.key];
        ctx.project[s.key] = '';
        ctx.project.updatedAt = Date.now();
        await db.put('projects', ctx.project);
        if (prev) await deleteFile(prev).catch(() => {});
        toast(`${s.label} quitado`);
        paint();
      });
    }
  };
  paint();
}

// ---------- Avisos de tareas ----------
const HOURS = Array.from({ length: 17 }, (_, i) => i + 5); // 5:00 a 21:00

export async function renderReminders(box, ctx = null) {
  const cfg = await getReminderSettings();
  const perm = permission();
  const on = cfg.enabled && perm === 'granted';
  const server = session.mode === 'server';
  // Dentro de un proyecto, sus tareas; en la configuración de la app, las de todos los proyectos
  let tasks;
  if (ctx) tasks = ctx.tasks.map((t) => ({ ...t, projectName: ctx.project.name }));
  else {
    const projects = new Map((await db.all('projects')).map((x) => [x.id, x.name]));
    tasks = (await db.all('tasks')).filter((t) => !t.trashedAt).map((t) => ({ ...t, projectName: projects.get(t.projectId) || '' }));
  }
  const scope = ctx ? 'en este proyecto' : 'en tus proyectos';
  const p = reminderPlan(tasks, cfg);
  const times = (lvl) => slotsFor(lvl, cfg).map(fmtMin).join(' · ');
  const hourSel = (name, val) => `<select name="${name}">${HOURS.map((h) => `<option value="${h}" ${h === cfg[name] ? 'selected' : ''}>${h}:00</option>`).join('')}</select>`;
  box.innerHTML = `
    <p class="muted small">Recordatorios de las tareas sin completar: <strong>urgentes 4 veces al día</strong> y de
      <strong>prioridad media 2 veces al día</strong>, en horario laboral. Una tarea pasa a urgente cuando
      <strong>falta 1 día o menos</strong> para su fecha límite (o ya está vencida). Las de prioridad baja no avisan.</p>
    ${!remindersSupported() ? '<p class="text-danger small">Este navegador no admite notificaciones.</p>'
      : perm === 'denied' ? '<p class="text-danger small">Las notificaciones están bloqueadas para esta web. Actívalas en los ajustes del navegador (candado de la barra de direcciones › Permisos › Notificaciones) y vuelve aquí.</p>'
      : on ? `<p class="small"><span class="pill pill-on">Activados</span> en este dispositivo.</p>`
      : `<button type="button" class="btn btn-primary" id="rem-enable">Activar avisos</button>`}
    <form id="rem-form" class="rem-form">
      <div class="row2">
        <label class="field"><span>Desde</span>${hourSel('start', cfg.start)}</label>
        <label class="field"><span>Hasta</span>${hourSel('end', cfg.end)}</label>
      </div>
      <label class="check-label"><input type="checkbox" name="saturday" ${cfg.saturday ? 'checked' : ''} /> Avisar también los sábados</label>
      <label class="check-label"><input type="checkbox" name="sunday" ${cfg.sunday ? 'checked' : ''} /> Avisar también los domingos</label>
      ${server ? `<label class="check-label"><input type="checkbox" name="onlyMine" ${cfg.onlyMine ? 'checked' : ''} /> Solo tareas asignadas a mí (y sin asignar)</label>` : ''}
    </form>
    <div class="rem-plan small">
      <div><span class="dot" style="background:#dc2626"></span><strong>Urgentes</strong> (${times('urgent')}): ${p.urgent.length} tarea(s) ${scope}${p.urgent.some((x) => x.escalated) ? `, ${p.urgent.filter((x) => x.escalated).length} por fecha límite` : ''}</div>
      <div><span class="dot" style="background:#ea580c"></span><strong>Prioridad media</strong> (${times('medium')}): ${p.medium.length} tarea(s)</div>
      ${!p.workday ? '<div class="muted">Hoy no es día laborable: no hay avisos.</div>' : ''}
    </div>
    ${on ? '<div class="actions-row"><button type="button" class="btn btn-sm" id="rem-test">Probar aviso</button><button type="button" class="btn btn-sm" id="rem-off">Desactivar</button></div>' : ''}
    <p class="muted small">Sin servidor, los avisos salen de este dispositivo: llegan con la app abierta o en segundo plano y,
      si la <strong>instalas</strong> (menú ⋮ de Chrome › Instalar app), también con ella cerrada, aunque entonces Android
      decide cuándo comprobar y pueden retrasarse. Al abrir la app se avisa de lo que tocó hoy.</p>`;

  box.querySelector('#rem-enable')?.addEventListener('click', async () => {
    const res = await enableReminders();
    if (res === 'granted') toast('Avisos activados');
    else if (res === 'denied') toast('Has bloqueado las notificaciones', 'error');
    renderReminders(box, ctx);
  });
  box.querySelector('#rem-off')?.addEventListener('click', async () => {
    await saveReminderSettings({ enabled: false });
    toast('Avisos desactivados');
    renderReminders(box, ctx);
  });
  box.querySelector('#rem-test')?.addEventListener('click', () => testReminder().catch(() => toast('No se pudo mostrar el aviso', 'error')));
  box.querySelector('#rem-form').addEventListener('change', async (e) => {
    const f = e.currentTarget;
    let start = Number(f.start.value), end = Number(f.end.value);
    if (end <= start) end = Math.min(21, start + 1);
    await saveReminderSettings({ start, end, saturday: f.saturday.checked, sunday: f.sunday.checked, ...(f.onlyMine ? { onlyMine: f.onlyMine.checked } : {}) });
    renderReminders(box, ctx);
  });
}
