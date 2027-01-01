import { db } from './core/db.js';
import { esc, toast, initials, trackOverlay, logError, appBusy, drawingNow } from './core/ui.js';
import { icon } from './core/icons.js';
import { applyTheme } from './core/theme.js';
import { startPerf } from './core/perf.js';
import { statusOf, isOverdue } from './core/db.js';
import { session, initSession, onSync, logout, canEdit, roleOf, ROLE_LABELS, syncNow, acceptInvite, updateAccount, api } from './core/sync.js';
import { renderAuth } from './views/auth.js';
import { renderAccount } from './views/account.js';
import { renderProjects, projectForm, importFiles } from './views/projects.js';
import { renderHomeTasks, renderHomePhotos } from './views/homelists.js';
import { renderDashboard } from './views/dashboard.js';
import { renderPlans } from './views/plans.js';
import { renderViewer } from './views/viewer.js';
import { prepareOpen } from './plans/sheetpreview.js';
import { renderTasks } from './views/tasks.js';
import { renderTeam } from './views/team.js';
import { renderSettings } from './views/settings.js';
import { renderTrash } from './views/trash.js';
import { renderModels, isOldSampleHouse, purgeModel } from './views/models.js';
import { renderEquipment } from './views/equipment.js';
import { renderRfis } from './views/rfis.js';
import { closeRfiCard, refreshRfiCard, openRfiCard } from './views/rficard.js';
import { isRfiOverdue } from './project/rfis.js';
import { renderSpecs } from './views/specs.js';
import { readSpecs } from './project/spectext.js';
import { renderMetrados } from './views/metrados.js';
import { renderPhotos } from './views/photos.js';
import { renderAppSettings, appMenuHTML } from './views/appsettings.js';
import { renderReceive } from './views/receive.js';
import { startPrefsSync } from './core/prefs.js';
import { renderForms } from './views/forms.js';
import { renderFormDetail } from './views/formDetail.js';
import { renderTemplateEditor } from './views/templateEditor.js';
import { closeTaskDrawer, refreshTaskDrawer, openTaskDrawer } from './views/taskDetail.js';
import { start as startReminders } from './project/reminders.js';
import { startBackupScheduler } from './backup/backupui.js';
import { startSelectMenus } from './core/selectmenu.js';
import { initInstall } from './core/install.js';

const app = document.getElementById('app');

/** Menú del proyecto por grupos que se pliegan (nº 270). */
const NAV_GROUPS = [
  { id: 'field', label: 'Trabajo en obra', items: [
    { id: 'plans', label: 'Planos', icon: 'plans' },
    { id: 'tasks', label: 'Tareas', icon: 'tasks' },
    { id: 'rfis', label: 'RFI', icon: 'rfi' },
    { id: 'photos', label: 'Fotos', icon: 'camera' },
    { id: 'forms', label: 'Partes e inspecciones', icon: 'forms' },
    { id: 'models', label: 'Modelos 3D', icon: 'cube' },
  ] },
  { id: 'systems', label: 'Instalaciones', items: [
    { id: 'equipment', label: 'Equipos', icon: 'fan' },
    { id: 'boards', label: 'Tableros', icon: 'sidepanel' },
    { id: 'metrados', label: 'Metrados', icon: 'tape', beta: true },
  ] },
  { id: 'manage', label: 'Gestión del proyecto', items: [
    { id: 'dashboard', label: 'Panel', icon: 'dashboard' },
    { id: 'specs', label: 'Especificaciones del proyecto', icon: 'specs' },
    { id: 'team', label: 'Personas', icon: 'team' }, // no «Equipo»: se confundía con «Equipos»
    { id: 'settings', label: 'Ajustes', icon: 'settings' },
    { id: 'trash', label: 'Papelera', icon: 'trash' },
  ] },
];
const SECTION = Object.fromEntries(NAV_GROUPS.flatMap((g) => g.items).map((n) => [n.id, n]));
const NAV_CLOSED_KEY = 'obraplan.navClosed'; // grupos plegados en este dispositivo
function closedGroups() {
  try {
    return new Set(JSON.parse(localStorage.getItem(NAV_CLOSED_KEY) || '[]'));
  } catch {
    return new Set();
  }
}

/** Accesos directos a la lista de tareas con un filtro (menú lateral), con su número. */
function taskShortcuts(ctx) {
  const open = ctx.tasks.filter((t) => statusOf(t.status).open);
  const me = session.mode === 'server' && session.user ? ctx.members.find((m) => (m.email || '').toLowerCase() === session.user.email.toLowerCase()) : null;
  return [
    me && { id: 'mine', label: 'Mis tareas', icon: 'star', n: open.filter((t) => t.assigneeId === me.id).length, q: `assignee=${me.id}` },
    { id: 'open', label: 'Abiertas', icon: 'open', n: open.length, q: 'status=open' },
    { id: 'overdue', label: 'Vencidas', icon: 'alert', late: true, n: open.filter(isOverdue).length, q: 'overdue=1' },
    { id: 'verify', label: 'Por verificar', icon: 'check', n: ctx.tasks.filter((t) => t.status === 'done').length, q: 'status=done' },
    { id: 'all', label: 'Todas las tareas', icon: 'list', n: ctx.tasks.length, q: 'status=all' },
  ].filter(Boolean);
}

function sidebarHTML(ctx, section, query) {
  const base = `#/p/${ctx.project.id}`;
  const closed = closedGroups();
  const link = (href, active, item, extra = '') => `
            <a href="${href}" class="nav-item ${active ? 'active' : ''}" ${active ? 'aria-current="page"' : ''}>
              <span class="nav-icon">${icon(item.icon)}</span><span>${item.label}</span>${extra}
            </a>`;
  const rfis = ctx.rfis.filter((r) => r.status === 'open');
  const extraOf = (n) => (n.id === 'rfis' ? (rfis.length ? `<span class="nav-count ${rfis.some(isRfiOverdue) ? 'late' : ''}" title="RFI sin responder">${rfis.length}</span>` : '') : n.beta ? '<span class="beta-tag">Beta</span>' : n.id === 'trash' && ctx.trashTotal() ? `<span class="nav-count">${ctx.trashTotal()}</span>` : '');
  const groups = [
    ...NAV_GROUPS.map((g) => ({ ...g, html: g.items.map((n) => link(`${base}/${n.id}`, section === n.id && !(n.id === 'tasks' && query), n, extraOf(n))).join('') })),
    { id: 'tasks', label: 'Tareas', html: taskShortcuts(ctx).map((t) => link(`${base}/tasks?${t.q}`, section === 'tasks' && query === t.q, t,
      `<span class="nav-count ${t.late && t.n ? 'late' : ''}">${t.n}</span>`)).join('') },
  ];
  return `<aside class="sidebar" aria-label="Menú del proyecto">
        <div class="sidebar-head">
          <a href="#/" class="icon-btn" title="Todos los proyectos" aria-label="Todos los proyectos">${icon('home')}</a>
          <button type="button" class="project-switch" data-projects aria-expanded="false" title="Cambiar de proyecto">
            <strong>${esc(ctx.project.name)}</strong>${icon('chevronDown')}
          </button>
        </div>
        <nav class="project-list" aria-label="Proyectos" hidden></nav>
        ${groups.map((g) => `
        <section class="nav-group ${closed.has(g.id) ? 'closed' : ''}">
          <button type="button" class="nav-title" data-nav-group="${g.id}" aria-expanded="${!closed.has(g.id)}"><span>${g.label}</span>${icon('chevronUp')}</button>
          <nav class="nav" aria-label="${g.label}">${g.html}
          </nav>
        </section>`).join('')}
        <div class="sidebar-foot">
          ${session.mode === 'server' ? `<span class="small nav-role">Tu rol: ${esc(ROLE_LABELS[roleOf(ctx.project.id)])}</span>` : ''}
          ${syncBadge()}
          ${userMenu()}
          <a href="#/config" class="nav-item"><span class="nav-icon">${icon('settings')}</span><span>Configuración de la app</span></a>
        </div>
      </aside>`;
}

/** Plegar los grupos (se recuerda) y, al tocar el nombre del proyecto, la lista para pasar a otro. */
function bindSidebar(project, section, scrollTop) {
  const side = app.querySelector('.sidebar');
  side.scrollTop = scrollTop; // al cambiar de sección el menú no salta arriba
  side.querySelectorAll('[data-nav-group]').forEach((btn) => btn.addEventListener('click', () => {
    const isClosed = btn.parentElement.classList.toggle('closed');
    btn.setAttribute('aria-expanded', String(!isClosed));
    const closed = closedGroups();
    if (isClosed) closed.add(btn.dataset.navGroup);
    else closed.delete(btn.dataset.navGroup);
    try {
      localStorage.setItem(NAV_CLOSED_KEY, JSON.stringify([...closed]));
    } catch {
      /* sin almacenamiento: solo hasta cambiar de pantalla */
    }
  }));
  const btn = side.querySelector('[data-projects]');
  const list = side.querySelector('.project-list');
  btn.addEventListener('click', async () => {
    const show = list.hidden;
    if (show) {
      const others = (await db.all('projects')).filter((p) => p.id !== project.id).sort((a, b) => b.updatedAt - a.updatedAt);
      list.innerHTML = `${others.map((p) => `<a href="#/p/${p.id}/${SECTION[section] ? section : 'plans'}" class="nav-item"><span>${esc(p.name)}</span></a>`).join('')}
        <a href="#/" class="nav-item"><span class="nav-icon">${icon('back')}</span><span>Todos los proyectos</span></a>`;
      side.scrollTop = 0;
    }
    list.hidden = !show;
    btn.setAttribute('aria-expanded', String(show));
  });
}

/** Menú desplegable ⚙ (arriba a la derecha): atajos a la configuración de la app. */
function openAppMenu(btn) {
  if (document.querySelector('.app-menu-wrap')) return;
  const wrap = document.createElement('div');
  wrap.className = 'app-menu-wrap';
  wrap.innerHTML = appMenuHTML();
  const r = btn.getBoundingClientRect();
  const menu = wrap.firstElementChild;
  menu.style.top = `${r.bottom + 8}px`;
  menu.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
  document.body.append(wrap);
  btn.setAttribute('aria-expanded', 'true');
  const close = () => {
    btn.setAttribute('aria-expanded', 'false');
    wrap.classList.add('closing');
    setTimeout(() => wrap.remove(), 100);
  };
  wrap.addEventListener('click', (e) => (e.target === wrap || e.target.closest('a')) && close());
  trackOverlay(wrap, close);
}

/** Menú lateral: fijo en pantallas grandes; en el móvil se abre con ☰ (y se cierra con Atrás). */
function openDrawer() {
  const shell = document.querySelector('.shell');
  if (!shell || shell.classList.contains('nav-open')) return;
  shell.classList.add('nav-open');
  const scrim = document.createElement('div');
  scrim.className = 'drawer-scrim';
  shell.append(scrim);
  const close = () => {
    shell.classList.remove('nav-open');
    scrim.remove();
  };
  scrim.addEventListener('click', close);
  shell.querySelector('.sidebar').addEventListener('click', (e) => e.target.closest('a[href]') && close());
  trackOverlay(scrim, close);
}

function navigate(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

/** Carga todos los datos de un proyecto en un contexto que comparten las vistas. */
async function loadContext(projectId) {
  const project = await db.get('projects', projectId);
  if (!project) return null;
  const [members, allSheets, allTasks, folders, markups, allModels, allRfis, allSpecs] = await Promise.all([
    db.byProject('members', projectId),
    db.byProject('sheets', projectId),
    db.byProject('tasks', projectId),
    db.byProject('folders', projectId),
    db.byProject('markups', projectId),
    db.byProject('models', projectId),
    db.byProject('rfis', projectId),
    db.byProject('specs', projectId),
  ]);
  // Tareas, fotos, adjuntos y enlaces en la papelera (nº 81): solo se ven en la Papelera
  const tasks = allTasks.filter((t) => !t.trashedAt);
  const trashTasks = allTasks.filter((t) => t.trashedAt).sort((a, b) => b.trashedAt - a.trashedAt);
  const trashPins = markups.filter((m) => m.trashedAt && ['photo', 'attach', 'link'].includes(m.type)).sort((a, b) => b.trashedAt - a.trashedAt);
  members.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  // Los planos de la papelera no aparecen en ningún sitio salvo en la Papelera
  const sheets = allSheets.filter((s) => !s.trashedAt);
  const trash = allSheets.filter((s) => s.trashedAt).sort((a, b) => b.trashedAt - a.trashedAt);
  sheets.sort((a, b) => (a.folder || '').localeCompare(b.folder || '') || (a.name || '').localeCompare(b.name || '', 'es', { numeric: true }));
  tasks.sort((a, b) => (b.number || 0) - (a.number || 0));
  const ctx = {
    project,
    members,
    sheets,
    trash,
    trashTasks,
    trashPins,
    models: allModels.filter((m) => !m.trashedAt && !isOldSampleHouse(m)),
    oldSamples: allModels.filter(isOldSampleHouse), // la casa de ejemplo de v91–v96: se quita al abrir el proyecto
    trashModels: allModels.filter((m) => m.trashedAt).sort((a, b) => b.trashedAt - a.trashedAt),
    trashTotal() { return this.trash.length + this.trashTasks.length + this.trashPins.length + this.trashModels.length + this.trashRfis.length + this.trashSpecs.length; },
    tasks,
    rfis: allRfis.filter((r) => !r.trashedAt).sort((a, b) => (b.number || 0) - (a.number || 0)),
    trashRfis: allRfis.filter((r) => r.trashedAt).sort((a, b) => b.trashedAt - a.trashedAt),
    specs: allSpecs.filter((s) => !s.trashedAt).sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true })),
    trashSpecs: allSpecs.filter((s) => s.trashedAt).sort((a, b) => b.trashedAt - a.trashedAt),
    folders,
    member: (id) => members.find((m) => m.id === id),
    sheet: (id) => sheets.find((s) => s.id === id),
    async reload() {
      const fresh = await loadContext(projectId);
      Object.assign(ctx, fresh, { reload: ctx.reload, rerender: ctx.rerender });
    },
    rerender: () => {},
  };
  return ctx;
}

let renderToken = 0;
let current = null; // { ctx } de la vista de proyecto actual, o { projects: true }

// ---------- Estado de sincronización ----------
function syncBadge() {
  if (session.mode !== 'server') return '';
  const s = session.status;
  const map = {
    syncing: ['sync-busy', 'Sincronizando...'],
    ok: ['sync-ok', session.pending ? `${session.pending} cambio(s) por enviar` : 'Sincronizado'],
    offline: ['sync-off', `Sin conexión${session.pending ? ` · ${session.pending} pendiente(s)` : ''}`],
    error: ['sync-error', 'Error al sincronizar'],
    idle: ['sync-busy', 'Conectando...'],
  };
  const [cls, label] = map[s] || map.idle;
  return `<button class="sync-badge ${cls}" data-sync title="Sincronizar ahora"><span class="sync-dot"></span><span>${esc(label)}</span></button>`;
}
function userMenu() {
  if (session.mode !== 'server' || !session.user) return '';
  return `
    <div class="user-menu">
      <a class="user-link" href="#/account" title="Mi cuenta · ${esc(session.user.email)}">
        <span class="avatar avatar-sm" style="background:var(--accent);color:var(--on-accent)">${esc(initials(session.user.name))}</span>
        <span class="user-name">${esc(session.user.name)}</span>
      </a>
      <button class="link small" data-logout>Cerrar sesión</button>
    </div>`;
}
function bindChrome() {
  document.querySelectorAll('[data-appmenu]').forEach((b) => (b.onclick = () => openAppMenu(b)));
  document.querySelectorAll('[data-sync]').forEach((b) => (b.onclick = () => syncNow()));
  document.querySelectorAll('[data-logout]').forEach((b) => (b.onclick = () => logout()));
}
function updateBadges() {
  document.querySelectorAll('[data-sync]').forEach((b) => (b.outerHTML = syncBadge()));
  bindChrome();
}

/** Aplica cambios llegados de otros usuarios sin interrumpir a quien está escribiendo. */
let refreshTimer = null;
function refreshFromRemote() {
  clearTimeout(refreshTimer);
  const busy = document.querySelector('.modal-backdrop') || document.activeElement?.matches('input, textarea, select');
  if (busy) {
    refreshTimer = setTimeout(refreshFromRemote, 1500);
    return;
  }
  if (current?.projects) route();
  else if (current?.ctx) {
    const ctx = current.ctx;
    (ctx.onTaskChanged ? ctx.onTaskChanged() : ctx.rerender()).then?.(() => Promise.all([refreshTaskDrawer(ctx), refreshRfiCard(ctx)]));
  }
}

/** Proyecto al que se acaba de unir (nº 251): aún no está en este dispositivo, se espera a que la sincronización lo traiga. */
async function downloadProject(id, token) {
  if (session.mode !== 'server' || !session.roles[id]) return false;
  app.innerHTML = '<div class="auth"><p class="muted" role="status">Descargando el proyecto...</p></div>';
  const end = Date.now() + 30000;
  syncNow();
  while (Date.now() < end && token === renderToken) {
    if (await db.get('projects', id)) return true;
    if (session.status === 'offline' || session.status === 'error') return false;
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

/** Cambió el rol en algún proyecto: se vuelve a pintar entera la pantalla (menús y permisos), sin interrumpir lo que se esté haciendo. */
function refreshRoles() {
  if (document.querySelector('.modal-backdrop') || document.activeElement?.matches('input, textarea, select') || appBusy() || drawingNow()) setTimeout(refreshRoles, 1500);
  else if (current) route();
}

async function route() {
  const token = ++renderToken;
  const [path, query = ''] = location.hash.split('?');
  const parts = path.replace(/^#\/?/, '').split('/').filter(Boolean);
  closeTaskDrawer();
  closeRfiCard();
  document.getElementById('modal-root').innerHTML = ''; // los diálogos no sobreviven a un cambio de pantalla
  window.dispatchEvent(new Event('obraplan:route')); // ya se cerraron: quien quiera abrir una ventana tras navegar puede hacerlo

  // La pantalla de inicio (lista de proyectos) lleva el fondo del color del tema
  document.body.classList.toggle('home-screen', !parts[0]);
  if (parts[0] === 'invite' && parts[1]) return openInvite(parts[1]);

  if (parts[0] !== 'p' || !parts[1]) {
    const account = parts[0] === 'account';
    const config = parts[0] === 'config';
    const receive = parts[0] === 'recibir'; // enlace o QR de «Compartir proyecto» (nº 128)
    const list = { tareas: 'Tareas', fotos: 'Fotos recientes' }[parts[0]]; // de todos los proyectos (nº 282)
    const home = !account && !config && !receive; // con el menú lateral en PC
    document.title = list ? `PlanMark · ${list}` : account ? 'PlanMark · Mi cuenta' : config ? 'PlanMark · Configuración' : receive ? 'PlanMark · Recibir un proyecto' : 'PlanMark · Proyectos';
    current = home ? { projects: true } : null;
    document.body.classList.remove('readonly');
    app.innerHTML = `
      <header class="topbar">
        <a class="brand" href="#/"><img src="icons/icon-64.png" alt="" /> PlanMark</a>
        <span class="spacer"></span>
        ${syncBadge()}
        <button class="icon-btn app-menu-btn" data-appmenu title="Configuración de la app" aria-label="Configuración de la app" aria-haspopup="menu">${icon('settings')}</button>
        ${userMenu()}
      </header>
      ${home ? '<div class="home-shell"><aside class="sidebar home-side" aria-label="Menú de inicio"></aside>' : ''}
      <main class="page" id="view"></main>${home ? '</div>' : ''}`;
    bindChrome();
    app.querySelector('.home-side')?.addEventListener('click', (e) => {
      const act = e.target.closest('[data-side]')?.dataset.side;
      if (act === 'new') projectForm();
      else if (act === 'import') importFiles(() => (location.hash.replace(/^#\/?/, '') ? navigate('#/') : route()));
    });
    if (account) await renderAccount(document.getElementById('view'));
    else if (receive) await renderReceive(document.getElementById('view'), new URLSearchParams(query));
    else if (config) {
      await renderAppSettings(document.getElementById('view'), parts[1] || '');
    } else if (parts[0] === 'tareas') await renderHomeTasks(document.getElementById('view'), parts[1] || '');
    else if (parts[0] === 'fotos') await renderHomePhotos(document.getElementById('view'), loadContext);
    else {
      await renderProjects(document.getElementById('view'));
    }
    if (token === renderToken) setTimeout(markEntered, 180);
    return;
  }

  const [, projectId, section = 'plans', ...rest] = parts;
  // Deslizando entre planos (nº 167) se reutilizan los datos ya cargados del proyecto: no han cambiado y leerlos otra vez de
  // IndexedDB (todos los planos, tareas y anotaciones) era la mayor parte de la espera
  const reuse = document.documentElement.dataset.nav === 'sheet' && current?.ctx?.project.id === projectId;
  let ctx = reuse ? current.ctx : await loadContext(projectId);
  if (!ctx && token === renderToken && (await downloadProject(projectId, token))) ctx = await loadContext(projectId);
  if (token !== renderToken) return;
  if (!ctx) {
    navigate('#/');
    return;
  }

  current = { ctx };
  // Lo que lleva más de 30 días en la papelera se borra definitivamente (en segundo plano)
  if (ctx.oldSamples.length) Promise.all(ctx.oldSamples.map((m) => purgeModel(m))).then(() => (ctx.oldSamples = [])).catch(logError('Modelos 3D: quitar casa de ejemplo'));
  if ([...ctx.trash, ...ctx.trashTasks, ...ctx.trashPins, ...ctx.trashModels, ...ctx.trashRfis, ...ctx.trashSpecs].some((t) => t.trashedAt < Date.now() - 30 * 86400000)) import('./views/trash.js').then((m) => m.purgeExpired(ctx)).catch(logError('Papelera: borrar caducados'));
  if (!reuse && ctx.specs.length) setTimeout(() => readSpecs(ctx.specs), 4000); // que se pueda preguntar aunque luego no haya cobertura
  const readonly = !canEdit(projectId);
  document.body.classList.toggle('readonly', readonly);
  const fullBleed = section === 'plans' && rest[0];
  const sectionLabel = SECTION[section]?.label || '';
  // Deslizando entre planos se conserva la pantalla y solo se cambia el visor (nº 243): el plano a la vista no desaparece ni un fotograma
  const keepShell = reuse && fullBleed && !!document.querySelector('#view > .viewer');
  // Al abrir un plano, la pantalla de antes sigue a la vista hasta que el plano está listo: aparece de una vez, sin blanco (nº 256)
  if (fullBleed && !keepShell && ctx.sheet(rest[0])) {
    await prepareOpen(ctx.sheet(rest[0]));
    if (token !== renderToken) return;
  }
  const menuScroll = document.querySelector('.sidebar')?.scrollTop || 0;
  if (!keepShell) app.innerHTML = `
    <div class="shell ${fullBleed ? 'shell-full' : ''}">
      ${sidebarHTML(ctx, section, query)}
      <main class="content">
        ${fullBleed ? '' : `
        <header class="appbar">
          <button class="icon-btn" data-drawer aria-label="Abrir el menú">${icon('menu')}</button>
          <div class="appbar-title">
            <strong>${esc(sectionLabel)}</strong>
            <small title="${esc(ctx.project.name)}">${esc(ctx.project.name)}</small>
          </div>
          ${syncBadge()}
          <a href="#/" class="icon-btn appbar-home" title="Inicio: todos los proyectos" aria-label="Inicio: todos los proyectos">${icon('home')}</a>
        </header>`}
        ${readonly ? '<div class="readonly-banner">Solo lectura: eres seguidor de este proyecto. Pide a un administrador que cambie tu rol si necesitas editar.</div>' : ''}
        <div id="view" class="view"></div>
      </main>
    </div>`;
  if (!keepShell) {
    app.querySelector('[data-drawer]')?.addEventListener('click', openDrawer);
    bindSidebar(ctx.project, section, menuScroll);
    bindChrome();
  }
  const view = document.getElementById('view');
  const label = SECTION[section]?.label || '';
  document.title = `${label} · ${ctx.project.name} · PlanMark`;

  const renderers = {
    dashboard: () => renderDashboard(view, ctx),
    plans: () => (rest[0] ? renderViewer(view, ctx, rest[0], new URLSearchParams(query)) : renderPlans(view, ctx, new URLSearchParams(query))),
    tasks: async () => {
      await renderTasks(view, ctx, new URLSearchParams(query));
      // Enlace directo a una tarea (p. ej. desde un aviso): #/p/:id/tasks?task=<id>
      const taskId = new URLSearchParams(query).get('task');
      if (taskId && ctx.tasks.some((t) => t.id === taskId)) openTaskDrawer(ctx, taskId);
    },
    forms: () =>
      rest[0] === 'templates' && rest[1] ? renderTemplateEditor(view, ctx, rest[1]) : rest[0] ? renderFormDetail(view, ctx, rest[0]) : renderForms(view, ctx),
    team: () => renderTeam(view, ctx),
    settings: () => renderSettings(view, ctx),
    trash: () => renderTrash(view, ctx),
    models: () => renderModels(view, ctx),
    equipment: () => renderEquipment(view, ctx, new URLSearchParams(query)),
    boards: () => renderEquipment(view, ctx, new URLSearchParams(query), 'board'),
    metrados: () => renderMetrados(view, ctx),
    rfis: () => {
      renderRfis(view, ctx);
      const id = new URLSearchParams(query).get('rfi'); // enlace directo a un RFI
      if (id && ctx.rfis.some((r) => r.id === id)) return openRfiCard(ctx, id);
    },
    specs: () => renderSpecs(view, ctx),
    photos: () => renderPhotos(view, ctx, new URLSearchParams(query)),
  };
  const render = Object.hasOwn(renderers, section) ? renderers[section] : renderers.plans; // «#/p/…/constructor» no es una pantalla
  ctx.rerender = async () => {
    // Si mientras tanto se cambió de pantalla, no se vuelve a pintar esta encima de la nueva
    if (token !== renderToken) return;
    await ctx.reload();
    if (token !== renderToken) return;
    await render();
  };
  await render();
  if (token === renderToken) setTimeout(markEntered, 180);
}

/** Enlace de invitación (#/invite/<token>) con la sesión ya iniciada. */
async function openInvite(token) {
  if (session.mode !== 'server') {
    app.innerHTML = `
      <div class="auth"><div class="auth-card card">
        <div class="brand auth-brand"><img src="icons/icon-64.png" alt="" /> PlanMark</div>
        <p class="auth-error">Esta invitación es para el servidor de un equipo y esta copia de la app funciona sin servidor (modo local).
          Abre el enlace completo que te enviaron, con la dirección del servidor de tu empresa.</p>
        <a class="btn btn-block" href="#/">Ir a mis proyectos</a>
      </div></div>`;
    return;
  }
  app.innerHTML = '<div class="auth"><p class="muted">Uniéndote al proyecto...</p></div>';
  try {
    const r = await acceptInvite(token);
    toast(`Te has unido a «${r.projectName}»`, 'ok', { important: true });
    await syncNow();
    location.replace(`#/p/${r.project.id}`);
  } catch (err) {
    if (err.status === 403) {
      // La invitación es para otro email: se ofrece entrar con esa cuenta
      app.innerHTML = `
        <div class="auth"><div class="auth-card card">
          <div class="brand auth-brand"><img src="icons/icon-64.png" alt="" /> PlanMark</div>
          <p class="auth-error">${esc(err.message)}</p>
          <p class="muted">Ahora estás dentro como <strong>${esc(session.user.email)}</strong>.</p>
          <button type="button" class="btn btn-primary btn-block" id="switch-account">Entrar con otra cuenta</button>
          <a class="btn btn-block" href="#/">Ir a mis proyectos</a>
        </div></div>`;
      app.querySelector('#switch-account').addEventListener('click', () => logout(`#/invite/${token}`));
      return;
    }
    toast(err.status ? err.message : 'Sin conexión: no se pudo aceptar la invitación', 'error');
    location.replace('#/');
  }
}

// ---------- Transiciones entre pantallas ----------
/** Profundidad de una dirección: inicio 0; sección de proyecto o configuración 1; plano, parte o plantilla abiertos 2. */
function navDepth(hash) {
  const parts = hash.split('?')[0].replace(/^#\/?/, '').split('/').filter(Boolean);
  if (!parts.length) return 0;
  if (parts[0] === 'p') return parts.length > 3 ? 2 : 1;
  if (parts[0] === 'config') return parts.length > 1 ? 2 : 1; // cada opción de la configuración entra como una pantalla
  return 1;
}
let lastHash = location.hash || '#/';
let navSeq = 0;
/** La pantalla actual ya hizo su entrada: no se repite al acabar la transición ni al volver a pintarla (ctx.rerender). */
const markEntered = () => document.getElementById('view')?.classList.add('entered');
/**
 * Cambia de pantalla al momento (nº 231): la nueva se pinta en cuanto está lista y responde a los toques desde el primer
 * instante. El CSS (`view-in`) la acompaña con un acento de 0,15 s: entra desde la derecha al abrir algo, desde la izquierda al
 * volver y desde abajo al cambiar de sección.
 */
navigate.transition = (render) => {
  const from = lastHash;
  const to = location.hash || '#/';
  lastHash = to;
  const run = () => Promise.resolve(render()).catch((err) => self.ObraErrors?.log('Navegación', err));
  const root = document.documentElement;
  // Deslizar entre planos (nº 165): el plano nuevo ya está en su sitio, se cambia sin transición ni animaciones de entrada
  if (root.dataset.navNext === 'sheet') {
    delete root.dataset.navNext;
    root.dataset.nav = 'sheet';
    return run().finally(() => {
      markEntered();
      if (root.dataset.nav === 'sheet') delete root.dataset.nav;
    });
  }
  const step = navDepth(to) - navDepth(from);
  root.style.setProperty('--nav-x', step ? `${Math.sign(step) * 14}px` : '0px');
  root.style.setProperty('--nav-y', step ? '0px' : '6px');
  root.dataset.nav = 'go';
  const seq = ++navSeq;
  return run().finally(() => seq === navSeq && delete root.dataset.nav);
};

// ---------- Arranque ----------
async function boot() {
  window.__obraplanBooted = true; // la pantalla de rescate de errorlog.js ya no hace falta
  watchErrors();
  applyTheme();
  startSelectMenus();
  // Pide al navegador que no borre los datos locales (IndexedDB) cuando le falte espacio.
  navigator.storage?.persist?.().catch(() => {});
  const mode = await initSession();
  if (mode === 'login' || mode === 'verify') {
    const invite = location.hash.match(/^#\/invite\/([A-Za-z0-9_-]+)/)?.[1];
    return showLogin('', invite, mode === 'verify');
  }
  // Al abrir la app (no al recargar la pestaña) se empieza por la lista de proyectos, salvo que se abra
  // un enlace concreto (p. ej. desde un aviso de tarea, que lleva ?task=).
  try {
    if (!sessionStorage.getItem('obraplan.started')) {
      sessionStorage.setItem('obraplan.started', '1');
      if (location.hash.startsWith('#/p/') && !location.hash.includes('?')) history.replaceState(null, '', '#/');
    }
  } catch {
    /* sin sessionStorage */
  }
  onSync((type, detail) => {
    if (type === 'status') updateBadges();
    else if (type === 'remote-change') refreshFromRemote();
    else if (type === 'roles') refreshRoles();
    else if (type === 'rejected') toast('Algunos cambios no se guardaron porque no tienes permiso. Se ha restaurado la versión del servidor.', 'error');
    else if (type === 'server-full') toast(detail, 'error');
    else if (type === 'project-removed' && current?.ctx?.project.id === detail) {
      toast('Ya no tienes acceso a este proyecto', 'error');
      navigate('#/');
    } else if (type === 'auth-expired') showLogin('Tu sesión ha caducado. Vuelve a iniciar sesión; los cambios pendientes se enviarán después.');
  });
  window.addEventListener('hashchange', () => navigate.transition(route));
  // OCR pendiente (nº 144): si la app se cerró a mitad del reconocimiento, continúa
  import('./plans/ocr.js').then((m) => m.startOcrResume()).catch(logError('OCR de planos'));
  route();
  afterRecovery();
  startReminders();
  // Preferencias de la cuenta (tema, fotos, avisos...): se aplican aquí y los cambios se guardan en el servidor
  if (session.mode === 'server') api('/me').then((r) => {
    updateAccount(r.user, r.projects);
    if (r.user.verified === false) return location.reload(); // el servidor ahora pide confirmar el email
    return startPrefsSync(api, r.prefs);
  }).catch(logError('Preferencias de la cuenta'));
  if (session.mode !== 'server') startBackupScheduler(); // con servidor, los datos ya se copian en él
}

/** Avisa (como mucho una vez cada 30 s) de los errores inesperados, con acceso al registro de Diagnóstico. */
function watchErrors() {
  let lastToast = 0;
  self.ObraErrors?.onError((entry) => {
    if (Date.now() - lastToast < 30000) return;
    lastToast = Date.now();
    toast(entry.msg, 'error', {
      title: 'Algo ha fallado',
      action: { label: 'Ver detalles', run: () => navigate('#/config/diagnostico') },
    });
  });
}

/** Tras recuperar la contraseña con un código, recuerda cuántos quedan. */
function afterRecovery() {
  let left = null;
  try {
    left = sessionStorage.getItem('obraplan.recovered');
    sessionStorage.removeItem('obraplan.recovered');
  } catch {
    /* sin sessionStorage */
  }
  if (left === null) return;
  const n = Number(left);
  toast(left === '' ? 'Contraseña cambiada' : n > 2 ? `Contraseña cambiada. Te quedan ${n} códigos de recuperación.`
    : `Contraseña cambiada. Te quedan ${n} códigos de recuperación: crea unos nuevos en Mi cuenta.`, n > 2 || left === '' ? 'ok' : 'error');
}

function showLogin(message, invite = null, verify = false) {
  closeTaskDrawer();
  closeRfiCard();
  document.title = 'PlanMark · Iniciar sesión';
  renderAuth(app, {
    message,
    invite,
    verify,
    onDone: (projectId) => {
      // Tras unirse con un enlace se abre ese proyecto; si no, la pantalla de inicio.
      history.replaceState(null, '', projectId ? `#/p/${projectId}` : '#/');
      try {
        sessionStorage.setItem('obraplan.started', '1'); // que el arranque no cambie la dirección
      } catch {
        /* sin sessionStorage */
      }
      location.reload();
    },
  });
}

initInstall();
startPerf();
boot();

// Safari (iPhone/iPad) ignora user-scalable=no: se bloquea el gesto de ampliar la página
document.addEventListener('gesturestart', (e) => e.preventDefault());

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  // updateViaCache 'none': al buscar actualizaciones no se usa la caché del navegador (ni para sw.js ni
  // para los scripts que importa). Se vuelve a comprobar cada vez que se vuelve a la app.
  navigator.serviceWorker
    .register('sw.js', { updateViaCache: 'none' })
    .then((reg) => document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && reg.update().catch(() => {})))
    .catch(() => {});
  // Cuando se instala una versión nueva de la app, se recarga para usarla (solo si había una versión
  // anterior controlando la página y no hay nada abierto encima: cámara, diálogos, editor, ficha...).
  const hadController = !!navigator.serviceWorker.controller;
  let reloadPending = false;
  let waitingSince = 0;
  const reloadIfIdle = () => {
    // También espera a lo que trabaja en segundo plano (subir planos, OCR, copias): recargar lo cortaría a medias (nº 172)
    const busy = drawingNow() || (appBusy() && Date.now() - waitingSince < 15 * 60e3) || document.querySelector('#modal-root > *, .m3d, .camera, .photo-editor, .drawer') || document.activeElement?.matches('input, textarea, select');
    if (busy) return setTimeout(reloadIfIdle, 3000);
    location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloadPending) return;
    reloadPending = true;
    waitingSince = Date.now();
    reloadIfIdle();
  });
}
