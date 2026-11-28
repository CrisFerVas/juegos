import { db, exportProject, deleteProject } from '../db.js';
import { esc, toast, confirmDialog, download, userName, setUserName } from '../ui.js';
import { renderBackupCard } from '../backupui.js';
import { MODES, PRESETS, DEFAULT_CUSTOM, getThemeConfig, saveThemeConfig } from '../theme.js';
import { session, isAdmin, logout } from '../sync.js';
import { photoQuality, setPhotoQuality } from '../media.js';
import {
  remindersSupported, permission, getReminderSettings, saveReminderSettings, enableReminders, testReminder, reminderPlan, slotsFor, fmtMin,
} from '../reminders.js';

export function renderSettings(view, ctx) {
  ctx.onTaskChanged = null;
  const p = ctx.project;
  const admin = isAdmin(p.id);
  const server = session.mode === 'server';
  const lock = admin ? '' : 'disabled';
  const adminNote = admin ? '' : '<p class="muted small">Solo los administradores pueden cambiar esto.</p>';
  view.innerHTML = `
    <div class="page-head"><div><h1 class="sec-title">Ajustes</h1><p class="muted">Configuración del proyecto y copia de seguridad.</p></div></div>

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

      ${server ? `
      <section class="card">
        <h3>Tu cuenta</h3>
        <p><strong>${esc(session.user.name)}</strong><br /><span class="muted small">${esc(session.user.email)}</span></p>
        <p class="muted small">Tu nombre aparece en comentarios y en el historial de cambios.</p>
        <div class="btn-row">
          <a class="btn" href="#/account">Mi cuenta</a>
          <button class="btn" id="logout" type="button">Cerrar sesión</button>
        </div>
      </section>` : `
      <form class="card" id="user-form">
        <h3>Tu nombre</h3>
        <p class="muted small">Aparece en comentarios y en el historial de cambios.</p>
        <input name="user" value="${esc(userName())}" />
        <button class="btn btn-primary">Guardar</button>
      </form>`}

      <section class="card" id="reminders-card">
        <h3>Avisos de tareas pendientes</h3>
        <div id="reminders-body"><p class="muted small">Cargando...</p></div>
      </section>

      <section class="card" id="theme-card">
        <h3>Apariencia</h3>
        <p class="muted small">Se guarda en este dispositivo.</p>
        <div id="theme-body"></div>
      </section>

      <section class="card" id="photo-quality">
        <h3>Calidad de las fotos</h3>
        <p class="muted small">Se aplica a las fotos que hagas o subas desde este dispositivo.</p>
        <div class="seg-choice" role="group" aria-label="Calidad de las fotos">
          <button type="button" data-q="original" class="${photoQuality() === 'original' ? 'on' : ''}">Original</button>
          <button type="button" data-q="optimized" class="${photoQuality() === 'optimized' ? 'on' : ''}">Optimizada</button>
        </div>
        <p class="muted small" id="photo-quality-help"></p>
      </section>

      <section class="card">
        <h3>Versión de la app</h3>
        <p class="small">Instalada: <strong id="app-version">…</strong></p>
        <p class="muted small">Si acabas de recibir una actualización y no la ves, cierra la app (o la pestaña) y vuelve a abrirla.</p>
      </section>

      <section class="card" id="drive-card">
        <h3>Copia en Google Drive</h3>
        <div id="drive-body"></div>
      </section>

      <section class="card">
        <h3>Copia de seguridad</h3>
        <p class="muted small">Los datos se guardan en este navegador. Exporta el proyecto (incluye planos y fotos) para guardarlo o compartirlo; se importa desde la pantalla de proyectos.</p>
        <button class="btn" id="export">⇩ Exportar proyecto (.json)</button>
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
  view.querySelector('#logout')?.addEventListener('click', () => logout());
  view.querySelector('#user-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = e.target.user.value.trim();
    if (!v) return;
    setUserName(v);
    toast('Nombre guardado');
  });
  renderReminders(view.querySelector('#reminders-body'), ctx);
  (async () => {
    // La versión es el nombre de la caché del service worker (obraplan-vNN), que cambia con cada actualización
    let v = 'sin conexión de servicio';
    try {
      const keys = (await caches.keys()).filter((k) => /^obraplan-v\d+$/.test(k)).sort((a, b) => Number(b.slice(10)) - Number(a.slice(10)));
      if (keys[0]) v = keys[0].replace('obraplan-', '');
    } catch {
      /* sin Cache API */
    }
    const el = view.querySelector('#app-version');
    if (el) el.textContent = v;
  })();

  renderThemeCard(view.querySelector('#theme-body'));
  renderBackupCard(view.querySelector('#drive-body'));
  const qCard = view.querySelector('#photo-quality');
  const qHelp = () => {
    qCard.querySelector('#photo-quality-help').textContent = photoQuality() === 'original'
      ? 'Máxima resolución de la cámara del dispositivo, sin recomprimir (≈ 3-10 MB por foto). Ideal para ver detalles.'
      : 'Fotos reducidas a 2560 px (≈ 0,5-1 MB por foto). Sincronizan más rápido con datos móviles.';
  };
  qHelp();
  qCard.querySelectorAll('[data-q]').forEach((b) =>
    b.addEventListener('click', () => {
      setPhotoQuality(b.dataset.q);
      qCard.querySelectorAll('[data-q]').forEach((x) => x.classList.toggle('on', x === b));
      qHelp();
      toast(b.dataset.q === 'original' ? 'Fotos en calidad original' : 'Fotos optimizadas');
    })
  );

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
  view.querySelector('#delete')?.addEventListener('click', async () => {
    if (!(await confirmDialog(`¿Eliminar "${p.name}" con todos sus planos, tareas y fotos? No se puede deshacer.`))) return;
    await deleteProject(p.id);
    toast('Proyecto eliminado');
    location.hash = '#/';
  });
}

// ---------- Avisos de tareas ----------
const HOURS = Array.from({ length: 17 }, (_, i) => i + 5); // 5:00 a 21:00

async function renderReminders(box, ctx) {
  const cfg = await getReminderSettings();
  const perm = permission();
  const on = cfg.enabled && perm === 'granted';
  const server = session.mode === 'server';
  const p = reminderPlan(ctx.tasks.map((t) => ({ ...t, projectName: ctx.project.name })), cfg);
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
      <div><span class="dot" style="background:#dc2626"></span><strong>Urgentes</strong> (${times('urgent')}): ${p.urgent.length} tarea(s) en este proyecto${p.urgent.some((x) => x.escalated) ? `, ${p.urgent.filter((x) => x.escalated).length} por fecha límite` : ''}</div>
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

/** Ajustes › Apariencia: modo, temas predefinidos y tema personalizado (con vista previa al momento). */
export function renderThemeCard(box) {
  const cfg = getThemeConfig();
  const custom = { ...DEFAULT_CUSTOM, ...cfg.custom };
  const pv = (p) => {
    const bg = p.bg || (cfg.mode === 'light' ? '#eef0f3' : '#1c1d20');
    return `--pv-bg:${bg};--pv-bar:${p.bar};--pv-accent:${p.accent}`;
  };
  const fixedScheme = (p) => (p.bg ? ' · fondo propio' : '');
  box.innerHTML = `
    <p class="pop-title">Modo</p>
    <div class="seg-choice" role="group" aria-label="Modo claro u oscuro">
      ${MODES.map((m) => `<button type="button" data-mode="${m.id}" class="${cfg.mode === m.id ? 'on' : ''}">${m.label}</button>`).join('')}
    </div>
    <p class="pop-title" style="margin-top:14px">Tema</p>
    <div class="theme-grid" role="radiogroup" aria-label="Tema de color">
      ${PRESETS.map((p) => `
        <button type="button" class="theme-swatch ${cfg.preset === p.id ? 'on' : ''}" data-preset="${p.id}" role="radio" aria-checked="${cfg.preset === p.id}" title="${p.name}${fixedScheme(p)}">
          <span class="theme-preview" style="${pv(p)}"><i></i><s></s><b></b></span>${p.name}
        </button>`).join('')}
      <button type="button" class="theme-swatch ${cfg.preset === 'custom' ? 'on' : ''}" data-preset="custom" role="radio" aria-checked="${cfg.preset === 'custom'}">
        <span class="theme-preview"><span class="theme-custom-ico">🎨</span></span>Personalizado
      </button>
    </div>
    ${PRESETS.find((p) => p.id === cfg.preset)?.bg ? '<p class="muted small">Este tema tiene su propio fondo: el modo claro/oscuro no le afecta.</p>' : ''}
    ${cfg.preset === 'custom' ? `
    <div class="theme-custom">
      <label class="color-row"><span><strong>Color principal</strong><small>Botones, selección, enlaces</small></span><input type="color" data-c="accent" value="${custom.accent}" /></label>
      <label class="color-row"><span><strong>Barras</strong><small>Barra superior, menú y barra de herramientas</small></span><input type="color" data-c="bar" value="${custom.bar}" /></label>
      <div class="color-row">
        <span><strong>Fondo</strong><small>${custom.bg ? 'Fondo propio (el texto se adapta solo)' : 'El del modo claro u oscuro'}</small></span>
        ${custom.bg ? '<button type="button" class="btn btn-sm" data-clear-bg>Quitar</button>' : ''}
        <input type="color" data-c="bg" value="${custom.bg || (cfg.mode === 'light' ? '#eef0f3' : '#1c1d20')}" />
      </div>
      <button type="button" class="btn btn-sm" data-reset>Restablecer colores</button>
    </div>` : ''}`;

  box.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
    saveThemeConfig({ mode: b.dataset.mode });
    renderThemeCard(box);
  }));
  box.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
    saveThemeConfig({ preset: b.dataset.preset });
    renderThemeCard(box);
  }));
  // Los colores se aplican mientras se elige (input) y se guardan al terminar (change)
  box.querySelectorAll('[data-c]').forEach((inp) => {
    const update = () => saveThemeConfig({ preset: 'custom', custom: { ...getThemeConfig().custom, [inp.dataset.c]: inp.value } });
    inp.addEventListener('input', update);
    inp.addEventListener('change', () => {
      update();
      if (inp.dataset.c === 'bg') renderThemeCard(box);
    });
  });
  box.querySelector('[data-clear-bg]')?.addEventListener('click', () => {
    saveThemeConfig({ custom: { ...getThemeConfig().custom, bg: '' } });
    renderThemeCard(box);
  });
  box.querySelector('[data-reset]')?.addEventListener('click', () => {
    saveThemeConfig({ custom: { ...DEFAULT_CUSTOM } });
    renderThemeCard(box);
  });
}
