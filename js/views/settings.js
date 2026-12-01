import { db, exportProject } from '../core/db.js';
import { esc, toast, download } from '../core/ui.js';
import { MODES, THEMES, getThemeConfig, saveThemeConfig, effectiveScheme } from '../core/theme.js';
import { session, isAdmin } from '../core/sync.js';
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
    <div class="page-head"><div><h1 class="sec-title">Ajustes</h1><p class="muted">Datos del proyecto, categorías y exportación.</p></div></div>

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

      <form class="card" id="cat-form">
        <h3>Categorías de tareas</h3>
        <p class="muted small">Una por línea. Se usan para clasificar tareas (oficios, especialidades...).</p>
        ${adminNote}
        <fieldset class="plain" ${lock}>
        <textarea name="categories" rows="8">${esc(p.categories.join('\n'))}</textarea>
        <button class="btn btn-primary">Guardar categorías</button>
        </fieldset>
      </form>

      <section class="card app-config-link">
        <h3>Configuración de la app</h3>
        <p class="muted small">Tu nombre, apariencia y temas, fotos y cámara, avisos de tareas, copia de seguridad, novedades, comentarios, almacenamiento y restablecer.
          Es la misma para todos tus proyectos.</p>
        <a class="btn btn-primary" href="#/config">Abrir configuración</a>
      </section>

      <section class="card">
        <h3>Copia de seguridad de este proyecto</h3>
        <p class="muted small">Un archivo .zip con todo el proyecto (planos, tareas, fotos, vídeos, partes y modelos). Se carga con el botón ⤓ de
          «Proyectos» o en ⚙ › Copia de seguridad, y el proyecto vuelve completo.</p>
        <button class="btn btn-primary" id="backup-zip">⇩ Descargar copia (.zip)</button>
        <button class="btn" id="export">⇩ Exportar (.json)</button>
        <hr />
        ${admin ? `
        <h3 class="text-danger">Zona peligrosa</h3>
        <p class="muted small">${server ? 'Se eliminará para todas las personas con acceso.' : ''}</p>
        <button class="btn btn-danger" id="delete">Eliminar proyecto</button>` : ''}
      </section>
    </div>`;

  view.querySelector('#project-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    if (!v.name.trim()) return toast('El nombre es obligatorio', 'error');
    Object.assign(p, { name: v.name.trim(), code: v.code.trim(), client: v.client.trim(), address: v.address.trim(), updatedAt: Date.now() });
    await db.put('projects', p);
    toast('Proyecto actualizado');
    ctx.rerender();
  });
  view.querySelector('#cat-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const cats = [...new Set(e.target.categories.value.split('\n').map((s) => s.trim()).filter(Boolean))];
    if (!cats.length) return toast('Añade al menos una categoría', 'error');
    p.categories = cats;
    await db.put('projects', p);
    toast('Categorías guardadas');
  });
  view.querySelector('#export').addEventListener('click', async (e) => {
    e.target.disabled = true;
    e.target.textContent = 'Exportando...';
    try {
      const data = await exportProject(p.id);
      const name = p.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-');
      download(`obraplan-${name}-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data), 'application/json');
      toast('Proyecto exportado');
    } finally {
      e.target.disabled = false;
      e.target.textContent = '⇩ Exportar proyecto (.json)';
    }
  });
  view.querySelector('#backup-zip').addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    const { downloadProjectBackup } = await import('../project/projectactions.js');
    await downloadProjectBackup(p);
    e.target.disabled = false;
  });
  view.querySelector('#delete')?.addEventListener('click', async () => {
    const { deleteProjectDialog } = await import('../project/projectactions.js');
    deleteProjectDialog(p, { onDeleted: () => (location.hash = '#/') });
  });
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
      : `<button type="button" class="btn btn-primary" id="rem-enable">🔔 Activar avisos</button>`}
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

/** Configuración › Apariencia y temas: modo (claro, oscuro, sistema) y uno de los 4 temas, con vista previa. */
export function renderThemeCard(box) {
  const cfg = getThemeConfig();
  const scheme = effectiveScheme(cfg.mode);
  // Muestra de cada tema en el esquema que se ve ahora: barra, degradado, tarjeta y color principal
  const pv = (t) => {
    const p = t[scheme];
    return `--pv-bg:${p.bg};--pv-bar:${p.bar};--pv-accent:${p.accent};--pv-surface:${p.surface};--pv-grad:linear-gradient(135deg,${p.grad[0]},${p.grad[1]})`;
  };
  box.innerHTML = `
    <p class="pop-title">Modo</p>
    <div class="seg-choice" role="group" aria-label="Modo claro u oscuro">
      ${MODES.map((m) => `<button type="button" data-mode="${m.id}" class="${cfg.mode === m.id ? 'on' : ''}">${m.label}</button>`).join('')}
    </div>
    <p class="pop-title" style="margin-top:14px">Tema</p>
    <div class="theme-grid" role="radiogroup" aria-label="Tema de color">
      ${THEMES.map((t) => `
        <button type="button" class="theme-swatch ${cfg.preset === t.id ? 'on' : ''}" data-preset="${t.id}" role="radio" aria-checked="${cfg.preset === t.id}" title="${t.desc}">
          <span class="theme-preview" style="${pv(t)}"><i></i><u></u><em></em><b></b></span>
          <span class="theme-name">${t.name}</span><small class="theme-desc">${t.desc}</small>
        </button>`).join('')}
    </div>
    <p class="muted small">Cada tema tiene versión clara y oscura${cfg.mode === 'system' ? ': con «Como el sistema» cambia sola cuando el teléfono pasa a modo oscuro' : ''}.</p>`;

  box.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
    saveThemeConfig({ mode: b.dataset.mode });
    renderThemeCard(box);
  }));
  box.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
    saveThemeConfig({ preset: b.dataset.preset });
    renderThemeCard(box);
  }));
}
