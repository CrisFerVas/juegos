import { db } from './core/db.js';
import { esc, toast, initials, trackOverlay, logError, appBusy } from './core/ui.js';
import { icon } from './core/icons.js';
import { applyTheme } from './core/theme.js';
import { statusOf, isOverdue } from './core/db.js';
import { session, initSession, onSync, logout, canEdit, roleOf, ROLE_LABELS, syncNow, acceptInvite, api } from './core/sync.js';
import { renderAuth } from './views/auth.js';
import { renderAccount } from './views/account.js';
import { renderProjects } from './views/projects.js';
import { renderDashboard } from './views/dashboard.js';
import { renderPlans } from './views/plans.js';
import { renderViewer } from './views/viewer.js';
import { renderTasks } from './views/tasks.js';
import { renderTeam } from './views/team.js';
import { renderSettings } from './views/settings.js';
import { renderTrash } from './views/trash.js';
import { renderModels, isOldSampleHouse, purgeModel } from './views/models.js';
import { renderEquipment } from './views/equipment.js';
import { renderMetrados } from './views/metrados.js';
import { renderAppSettings, appMenuHTML } from './views/appsettings.js';
import { renderReceive } from './views/receive.js';
import { startPrefsSync } from './core/prefs.js';
import { renderForms } from './views/forms.js';
import { renderFormDetail } from './views/formDetail.js';
import { renderTemplateEditor } from './views/templateEditor.js';
import { closeTaskDrawer, refreshTaskDrawer, openTaskDrawer } from './views/taskDetail.js';
import { start as startReminders } from './project/reminders.js';
import { startBackupScheduler } from './backup/backupui.js';
import { startDesktopFx } from './core/fx.js';
import { startSelectMenus } from './core/selectmenu.js';
import { maybeTutorial } from './core/tutorials.js';
import { unseenNews } from './core/changelog.js';

const app = document.getElementById('app');

const NAV = [
  { id: 'dashboard', label: 'Panel', icon: 'dashboard' },
  { id: 'plans', label: 'Planos', icon: 'plans' },
  { id: 'tasks', label: 'Tareas', icon: 'tasks' },
  { id: 'equipment', label: 'Equipos', icon: 'fan' },
  { id: 'boards', label: 'Tableros', icon: 'grid' },
  { id: 'metrados', label: 'Metrados', icon: 'ruler' },
  { id: 'models', label: 'Modelos 3D', icon: 'cube' },
  { id: 'forms', label: 'Partes e inspecciones', short: 'Partes', icon: 'forms' },
  { id: 'team', label: 'Equipo', icon: 'team' },
  { id: 'settings', label: 'Ajustes', icon: 'settings' },
];

/** Accesos directos a la lista de tareas con un filtro (menú lateral), con su número. */
function taskShortcuts(ctx) {
  const open = ctx.tasks.filter((t) => statusOf(t.status).open);
  const me = session.mode === 'server' && session.user ? ctx.members.find((m) => (m.email || '').toLowerCase() === session.user.email.toLowerCase()) : null;
  return [
    me && { id: 'mine', label: 'Mis tareas', icon: 'star', n: open.filter((t) => t.assigneeId === me.id).length, q: `assignee=${me.id}` },
    { id: 'open', label: 'Tareas abiertas', icon: 'open', n: open.length, q: 'status=open' },
    { id: 'overdue', label: 'Vencidas', icon: 'alert', n: open.filter(isOverdue).length, q: 'overdue=1' },
    { id: 'verify', label: 'Por verificar', icon: 'clock', n: ctx.tasks.filter((t) => t.status === 'done').length, q: 'status=done' },
    { id: 'all', label: 'Todas las tareas', icon: 'grid', n: ctx.tasks.length, q: 'status=all' },
  ].filter(Boolean);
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
    setTimeout(() => wrap.remove(), 160);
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

export function navigate(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

/** Carga todos los datos de un proyecto en un contexto que comparten las vistas. */
async function loadContext(projectId) {
  const project = await db.get('projects', projectId);
  if (!project) return null;
  const [members, allSheets, allTasks, folders, markups, allModels] = await Promise.all([
    db.byProject('members', projectId),
    db.byProject('sheets', projectId),
    db.byProject('tasks', projectId),
    db.byProject('folders', projectId),
    db.byProject('markups', projectId),
    db.byProject('models', projectId),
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
    trashTotal() { return this.trash.length + this.trashTasks.length + this.trashPins.length + this.trashModels.length; },
    tasks,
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
        <span class="avatar avatar-sm" style="background:var(--accent)">${esc(initials(session.user.name))}</span>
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
    (ctx.onTaskChanged ? ctx.onTaskChanged() : ctx.rerender()).then?.(() => refreshTaskDrawer(ctx));
  }
}

async function route() {
  const token = ++renderToken;
  const [path, query = ''] = location.hash.split('?');
  const parts = path.replace(/^#\/?/, '').split('/').filter(Boolean);
  closeTaskDrawer();
  document.getElementById('modal-root').innerHTML = ''; // los diálogos no sobreviven a un cambio de pantalla
  window.dispatchEvent(new Event('obraplan:route')); // ya se cerraron: quien quiera abrir una ventana tras navegar puede hacerlo

  // La pantalla de inicio (lista de proyectos) lleva el fondo del color del tema
  document.body.classList.toggle('home-screen', !parts[0]);
  if (parts[0] === 'invite' && parts[1]) return openInvite(parts[1]);

  if (parts[0] !== 'p' || !parts[1]) {
    const account = parts[0] === 'account';
    const config = parts[0] === 'config';
    const receive = parts[0] === 'recibir'; // enlace o QR de «Compartir proyecto» (nº 128)
    document.title = account ? 'PlanMark · Mi cuenta' : config ? 'PlanMark · Configuración' : receive ? 'PlanMark · Recibir un proyecto' : 'PlanMark · Proyectos';
    current = account || config || receive ? null : { projects: true };
    document.body.classList.remove('readonly');
    app.innerHTML = `
      <header class="topbar">
        <a class="brand" href="#/"><img src="icons/icon-64.png" alt="" /> PlanMark</a>
        <span class="spacer"></span>
        ${syncBadge()}
        <button class="icon-btn app-menu-btn" data-appmenu title="Configuración de la app" aria-label="Configuración de la app" aria-haspopup="menu">${icon('settings')}</button>
        ${userMenu()}
      </header>
      <main class="page" id="view"></main>`;
    bindChrome();
    if (account) await renderAccount(document.getElementById('view'));
    else if (receive) await renderReceive(document.getElementById('view'), new URLSearchParams(query));
    else if (config) {
      await renderAppSettings(document.getElementById('view'), parts[1] || '');
      if (parts[1] === 'copia') maybeTutorial('copias');
    } else {
      await renderProjects(document.getElementById('view'));
      maybeTutorial('bienvenida');
    }
    if (token === renderToken) setTimeout(markEntered, 450);
    return;
  }

  const [, projectId, section = 'plans', ...rest] = parts;
  // Deslizando entre planos (nº 167) se reutilizan los datos ya cargados del proyecto: no han cambiado y leerlos otra vez de
  // IndexedDB (todos los planos, tareas y anotaciones) era la mayor parte de la espera
  const reuse = document.documentElement.dataset.nav === 'sheet' && current?.ctx?.project.id === projectId;
  const ctx = reuse ? current.ctx : await loadContext(projectId);
  if (token !== renderToken) return;
  if (!ctx) {
    navigate('#/');
    return;
  }

  current = { ctx };
  // Lo que lleva más de 30 días en la papelera se borra definitivamente (en segundo plano)
  if (ctx.oldSamples.length) Promise.all(ctx.oldSamples.map((m) => purgeModel(m))).then(() => (ctx.oldSamples = [])).catch(logError('Modelos 3D: quitar casa de ejemplo'));
  if ([...ctx.trash, ...ctx.trashTasks, ...ctx.trashPins, ...ctx.trashModels].some((t) => t.trashedAt < Date.now() - 30 * 86400000)) import('./views/trash.js').then((m) => m.purgeExpired(ctx)).catch(logError('Papelera: borrar caducados'));
  const readonly = !canEdit(projectId);
  document.body.classList.toggle('readonly', readonly);
  const fullBleed = section === 'plans' && rest[0];
  const shortcuts = taskShortcuts(ctx);
  const sectionLabel = section === 'trash' ? 'Papelera' : NAV.find((n) => n.id === section)?.label || '';
  app.innerHTML = `
    <div class="shell ${fullBleed ? 'shell-full' : ''}">
      <aside class="sidebar" aria-label="Menú del proyecto">
        <div class="sidebar-head">
          <strong title="${esc(ctx.project.name)}">${esc(ctx.project.name)}</strong>
          <a href="#/" class="icon-btn" title="Todos los proyectos" aria-label="Todos los proyectos">${icon('home')}</a>
        </div>
        <nav class="nav">
          ${NAV.map((n) => `
            <a href="#/p/${projectId}/${n.id}" class="nav-item ${section === n.id && !(n.id === 'tasks' && query) ? 'active' : ''}">
              <span class="nav-icon">${icon(n.icon)}</span><span>${n.label}</span>
            </a>`).join('')}
        </nav>
        <a href="#/p/${projectId}/trash" class="nav-item ${section === 'trash' ? 'active' : ''}" data-trash-link>
          <span class="nav-icon">${icon('trash')}</span><span>Papelera</span>${ctx.trashTotal() ? `<span class="nav-count">${ctx.trashTotal()}</span>` : ''}
        </a>
        <div class="nav-title">Tareas</div>
        <nav class="nav">
          ${shortcuts.map((t) => `
            <a href="#/p/${projectId}/tasks?${t.q}" class="nav-item ${section === 'tasks' && query === t.q ? 'active' : ''}">
              <span class="nav-icon">${icon(t.icon)}</span><span>${t.label}</span><span class="nav-count">${t.n}</span>
            </a>`).join('')}
        </nav>
        <div class="sidebar-foot">
          ${session.mode === 'server' ? `<span class="muted small">Tu rol: ${esc(ROLE_LABELS[roleOf(projectId)])}</span>` : ''}
          ${syncBadge()}
          ${userMenu()}
          <a href="#/config" class="nav-item"><span class="nav-icon">${icon('settings')}</span><span>Configuración de la app</span></a>
          <a href="#/" class="nav-item"><span class="nav-icon">${icon('back')}</span><span>Todos los proyectos</span></a>
        </div>
      </aside>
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
  app.querySelector('[data-drawer]')?.addEventListener('click', openDrawer);

  bindChrome();
  const view = document.getElementById('view');
  const label = section === 'trash' ? 'Papelera' : NAV.find((n) => n.id === section)?.label || '';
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
  };
  const render = renderers[section] || renderers.plans;
  ctx.rerender = async () => {
    // Si mientras tanto se cambió de pantalla, no se vuelve a pintar esta encima de la nueva
    if (token !== renderToken) return;
    await ctx.reload();
    if (token !== renderToken) return;
    await render();
  };
  await render();
  if (token === renderToken) setTimeout(markEntered, 450);
  // Tutorial de la sección la primera vez que se abre (nº 84); el visor lanza los suyos
  const TUT = { plans: rest[0] ? null : 'planos', tasks: 'tareas', dashboard: 'panel', forms: 'partes', trash: 'papelera', models: 'modelos3d', equipment: 'equipos' };
  if (token === renderToken && TUT[section]) maybeTutorial(TUT[section]);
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
    toast(`Te has unido a «${r.projectName}»`);
    await syncNow();
    location.replace(`#/p/${r.project.id}`);
  } catch (err) {
    toast(err.status ? err.message : 'Sin conexión: no se pudo aceptar la invitación', 'error');
    location.replace('#/');
  }
}

// ---------- Transiciones entre pantallas (al estilo macOS) ----------
/** Profundidad de una dirección: inicio 0; sección de proyecto o configuración 1; plano, parte o plantilla abiertos 2. */
function navDepth(hash) {
  const parts = hash.split('?')[0].replace(/^#\/?/, '').split('/').filter(Boolean);
  if (!parts.length) return 0;
  if (parts[0] === 'p') return parts.length > 3 ? 2 : 1;
  if (parts[0] === 'config') return parts.length > 1 ? 2 : 1; // cada opción de la configuración entra como una pantalla
  return 1;
}
let lastHash = location.hash || '#/';
/**
 * Cambia de pantalla con una transición de la API View Transitions (Chrome 111+): abrir un proyecto «amplía»
 * como una app de macOS, entrar en un plano o un parte se desliza hacia dentro, volver se desliza hacia fuera y
 * cambiar de sección es un fundido. Sin la API o con «reducir movimiento», cambia sin animación.
 */
/** La pantalla actual ya hizo su entrada: no se repite al acabar la transición ni al volver a pintarla (ctx.rerender). */
const markEntered = () => document.getElementById('view')?.classList.add('entered');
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
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) delete document.documentElement.dataset.navNext;
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) return run();
  const a = navDepth(from);
  const b = navDepth(to);
  // Una pantalla puede pedir la dirección de la siguiente transición (p. ej. deslizar entre planos, nº 160)
  const forced = root.dataset.navNext;
  delete root.dataset.navNext;
  const kind = forced || (a === 0 && b > 0 ? 'zoom-in' : b === 0 && a > 0 ? 'zoom-out' : b > a ? 'push' : b < a ? 'pop' : 'fade');
  root.dataset.nav = kind;
  // La captura de la pantalla nueva se toma cuando está pintada o, como mucho, a los 350 ms (no bloquea si tarda)
  const t = document.startViewTransition(() => Promise.race([run(), new Promise((r) => setTimeout(r, 350))]));
  t.finished.catch(() => {}).finally(() => {
    // Antes de reactivar las animaciones, la pantalla nueva queda como «ya entrada»: si no, su animación de entrada
    // (opacidad desde 0) arrancaba al terminar la transición y toda la pantalla parpadeaba (nº 115)
    markEntered();
    if (root.dataset.nav === kind) delete root.dataset.nav;
  });
  t.ready.catch(() => {});
};

// ---------- Arranque ----------
async function boot() {
  window.__obraplanBooted = true; // la pantalla de rescate de errorlog.js ya no hace falta
  watchErrors();
  applyTheme();
  startDesktopFx();
  startSelectMenus();
  // Pide al navegador que no borre los datos locales (IndexedDB) cuando le falte espacio.
  navigator.storage?.persist?.().catch(() => {});
  const mode = await initSession();
  if (mode === 'login') {
    const invite = location.hash.match(/^#\/invite\/([A-Za-z0-9_-]+)/)?.[1];
    return showLogin('', invite);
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
    else if (type === 'rejected') toast('Algunos cambios no se guardaron porque no tienes permiso. Se ha restaurado la versión del servidor.', 'error');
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
  announceNews();
  startReminders();
  // Preferencias de la cuenta (tema, fotos, avisos...): se aplican aquí y los cambios se guardan en el servidor
  if (session.mode === 'server') api('/me').then((r) => startPrefsSync(api, r.prefs)).catch(logError('Preferencias de la cuenta'));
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

/** Tras actualizar, una vez: aviso con las novedades de la versión (⚙ › Novedades, nº 110). */
function announceNews() {
  db.all('projects')
    .then((list) => {
      const v = unseenNews(list.length > 0);
      if (!v) return;
      setTimeout(() => toast('Mira lo nuevo y cuéntanos si funciona.', 'info', {
        title: `PlanMark se actualizó a la versión ${v}`,
        duration: 10000,
        action: { label: 'Ver novedades', run: () => navigate('#/config/novedades') },
      }), 1500);
    })
    .catch(logError('Novedades'));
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

function showLogin(message, invite = null) {
  closeTaskDrawer();
  document.title = 'PlanMark · Iniciar sesión';
  renderAuth(app, {
    message,
    invite,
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
    const busy = (appBusy() && Date.now() - waitingSince < 15 * 60e3) || document.querySelector('#modal-root > *, .camera, .photo-editor, .drawer') || document.activeElement?.matches('input, textarea, select');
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
